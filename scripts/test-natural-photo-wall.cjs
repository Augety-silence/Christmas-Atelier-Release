const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createSceneLoader } = require('./scene-test-loader.cjs');

function webpSize(file) {
  const data = fs.readFileSync(file);
  assert.equal(data.toString('ascii', 8, 12), 'WEBP', '素材是可识别的 WebP');
  for (let offset = 12; offset + 8 <= data.length;) {
    const kind = data.toString('ascii', offset, offset + 4);
    const length = data.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (kind === 'VP8X') return {
      width: data.readUIntLE(start + 4, 3) + 1,
      height: data.readUIntLE(start + 7, 3) + 1,
    };
    if (kind === 'VP8 ') return {
      width: data.readUInt16LE(start + 6) & 0x3fff,
      height: data.readUInt16LE(start + 8) & 0x3fff,
    };
    if (kind === 'VP8L') {
      const bits = data.readUInt32LE(start + 1);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    offset = start + length + (length % 2);
  }
  throw new Error(`无法读取素材尺寸：${file}`);
}

const area = polygon => Math.abs(polygon.reduce((sum, point, i) => {
  const next = polygon[(i + 1) % polygon.length];
  return sum + point.x * next.y - point.y * next.x;
}, 0)) / 2;

function intersectionArea(subject, clip) {
  let result = subject;
  const cross = (a, b, p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  for (let i = 0; i < clip.length && result.length; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length];
    const input = result;
    result = [];
    for (let j = 0; j < input.length; j++) {
      const previous = input[(j + input.length - 1) % input.length];
      const current = input[j];
      const before = cross(a, b, previous), after = cross(a, b, current);
      if ((before >= -1e-10) !== (after >= -1e-10)) {
        const t = before / (before - after);
        result.push({ x: previous.x + (current.x - previous.x) * t,
          y: previous.y + (current.y - previous.y) * t });
      }
      if (after >= -1e-10) result.push(current);
    }
  }
  return result.length ? area(result) : 0;
}

// 以相纸真实轮廓采样布面，寻找最大连续空矩形；能发现整体占满但内部稀疏的排布。
function wallCoverage(prints) {
  const columns = 150, rows = 100;
  const left = 0.13, bottom = 0.94, width = 3.74, height = 2.52;
  const inside = (polygon, x, y) => polygon.every((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= -1e-9;
  });
  const histogram = Array(columns).fill(0);
  let occupied = 0, largestEmptyArea = 0;
  for (let row = 0; row < rows; row++) {
    const y = bottom + (row + 0.5) * height / rows;
    for (let column = 0; column < columns; column++) {
      const x = left + (column + 0.5) * width / columns;
      const filled = prints.some(print => inside(print.paper.polygon, x, y));
      if (filled) occupied++;
      histogram[column] = filled ? 0 : histogram[column] + 1;
    }
    const stack = [];
    for (let column = 0; column <= columns; column++) {
      const current = column < columns ? histogram[column] : 0;
      while (stack.length && histogram[stack.at(-1)] > current) {
        const h = histogram[stack.pop()];
        const w = column - (stack.length ? stack.at(-1) + 1 : 0);
        largestEmptyArea = Math.max(largestEmptyArea, h * w * width * height / (columns * rows));
      }
      stack.push(column);
    }
  }
  return { paperCoverage: occupied / (columns * rows), largestEmptyArea };
}

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { PhotoWall } = load('src/lib/scene/PhotoWall.ts');
  const { photoCollageLayout } = load('src/lib/scene/photoCollage.ts');
  for (const count of [36, 50]) {
  const photos = Array.from({ length: count }, (_, i) => {
    const name = `photo-${String(i + 1).padStart(2, '0')}.webp`;
    const size = webpSize(path.join('src/assets/memories/couple', name));
    return { record: { id: name, name, src: name, aspect: size.width / size.height, story: '' },
      texture: new THREE.Texture(size) };
  });
  const wall = new PhotoWall();
  wall.setPhotos(photos);
  wall.root.updateMatrixWorld(true);
  assert.equal(wall.root.userData.memoryCount, count);
  assert.equal(wall.root.userData.printCount, count, '每张照片只印一次，50 张不被旧的 48 上限截断');
  const collage = wall.root.getObjectByName('polaroid-collage');
  assert.equal(collage.children.length, count);
  assert.equal(new Set(collage.children.map(group => group.userData.memoryId)).size, count);
  const frame = new THREE.Box2(new THREE.Vector2(0.0625, 0.8825), new THREE.Vector2(3.9375, 3.5175));
  const whole = new THREE.Box3();
  const prints = [];
  const matrix = new THREE.Matrix4();
  function geometry(mesh, index) {
    mesh.getMatrixAt(index, matrix);
    matrix.premultiply(mesh.matrixWorld);
    const bounds = new THREE.Box3();
    const points = new Map();
    const position = mesh.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const point = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(matrix);
      bounds.expandByPoint(point);
      points.set(`${point.x.toFixed(9)},${point.y.toFixed(9)}`, { x: point.x, y: point.y });
    }
    const polygon = [...points.values()];
    const center = polygon.reduce((p, q) => ({ x: p.x + q.x / polygon.length, y: p.y + q.y / polygon.length }), { x: 0, y: 0 });
    polygon.sort((a, b) => Math.atan2(a.y - center.y, a.x - center.x) - Math.atan2(b.y - center.y, b.x - center.x));
    return { bounds, polygon };
  }
  let imageArea = 0, baselineArea = 0, minImageGap = Infinity;
  let tapeOcclusion = 0;
  const legacy = photoCollageLayout(count);
  for (const [index, group] of collage.children.entries()) {
    assert.equal(group.children.length, 4, '每条照片仍复用四个实例批次');
    const paperMesh = group.getObjectByName('polaroid-paper');
    const imageMesh = group.getObjectByName('polaroid-picture');
    const tapeMesh = group.getObjectByName('polaroid-tape');
    assert.equal(paperMesh.count, 1);
    assert.equal(imageMesh.count, 1);
    assert.equal(tapeMesh.count, 2);
    const paper = geometry(paperMesh, 0), image = geometry(imageMesh, 0);
    const back = geometry(group.getObjectByName('polaroid-back'), 0);
    const tapes = [geometry(tapeMesh, 0), geometry(tapeMesh, 1)];
    const ratio = photos[index].record.aspect;
    assert(Math.abs(imageMesh.geometry.parameters.width / imageMesh.geometry.parameters.height - ratio) < 1e-10, '原生横竖比例准确，人物不拉伸');
    assert(intersectionArea(image.polygon, paper.polygon) > area(image.polygon) - 1e-9, '整张图片位于相纸内');
    assert(tapeMesh.material.depthWrite && !tapeMesh.material.transparent, '胶带不引入透明排序');
    for (const part of [paper, image, back, ...tapes]) {
      whole.union(part.bounds);
      for (const point of part.polygon) assert(frame.containsPoint(new THREE.Vector2(point.x, point.y)), `${group.userData.memoryId} 的相纸、图像和胶带全部在木框内`);
      assert(part.bounds.min.z > -3.425, '不穿入布面背板');
    }
    const gap = image.bounds.min.z - paper.bounds.max.z;
    minImageGap = Math.min(minImageGap, gap);
    assert(gap > 0.0015, '图片与相纸有实际深度间隔');
    for (const tape of tapes) {
      assert(tape.bounds.min.z - image.bounds.max.z > 0.002, '胶带与图片有实际深度间隔');
      tapeOcclusion += intersectionArea(image.polygon, tape.polygon);
    }
    imageArea += area(image.polygon);
    baselineArea += imageMesh.geometry.parameters.width * imageMesh.geometry.parameters.height * legacy[index].scale ** 2;
    prints.push({ id: group.userData.memoryId, paper, image, back, tapes });
  }
  let otherOcclusion = 0, overlaps = 0, nonPaperIntersections = 0, maxImageOcclusion = 0, minLayerGap = Infinity;
  for (let i = 0; i < prints.length; i++) {
    let covered = 0;
    for (let j = 0; j < prints.length; j++) {
      if (i === j) continue;
      const source = prints[i].image;
      const masks = [prints[j].paper, prints[j].back, ...prints[j].tapes];
      const front = masks.filter(mask => mask.bounds.max.z > source.bounds.min.z);
      const paperCover = Math.max(0, ...front.filter(mask => mask === prints[j].paper || mask === prints[j].back)
        .map(mask => intersectionArea(source.polygon, mask.polygon)));
      covered += paperCover + front.filter(mask => prints[j].tapes.includes(mask))
        .reduce((sum, mask) => sum + intersectionArea(source.polygon, mask.polygon), 0);
      if (j > i) {
        const a = [prints[i].paper, prints[i].image, prints[i].back, ...prints[i].tapes];
        const b = masks.concat(prints[j].image);
        const paperOverlap = intersectionArea(prints[i].paper.polygon, prints[j].paper.polygon) > 1e-9;
        if (paperOverlap) overlaps++;
        if (a.some(part => b.some(mask => intersectionArea(part.polygon, mask.polygon) > 1e-9))) {
          if (!paperOverlap) nonPaperIntersections++;
          const gap = Math.max(Math.min(...a.map(part => part.bounds.min.z)) - Math.max(...b.map(part => part.bounds.max.z)),
            Math.min(...b.map(part => part.bounds.min.z)) - Math.max(...a.map(part => part.bounds.max.z)));
          minLayerGap = Math.min(minLayerGap, gap);
          assert(gap > 0.001, '任意相纸、背纸、图片或胶带相交时，整套薄层保持真实净空');
        }
      }
    }
    otherOcclusion += covered;
    maxImageOcclusion = Math.max(maxImageOcclusion, covered / area(prints[i].image.polygon));
  }
  assert(tapeOcclusion < 1e-8, '短胶带只贴白边，不盖住人物或风景');
  assert(imageArea / baselineArea > 1.8, '按横竖尺寸排布后，照片实际总面积至少增加80%');
  assert(whole.max.x - whole.min.x > 3.5 && whole.max.y - whole.min.y > 2.3, '充分利用现有展板宽高');
  assert(whole.max.z - whole.min.z < 0.065, '整墙薄层保持紧贴背板，不积成厚板');
  let lights = 0, meshes = 0;
  wall.root.traverse(object => { if (object.isLight) lights++; if (object.isMesh) meshes++; });
  assert.equal(lights, 0, '排布不增加灯光');
  assert.equal(meshes, 5 + count * 4, '排布不增加模型网格');
  assert.equal(photoCollageLayout(4).length, 24, '旧小数量预设保持印刷副本兼容');
  assert.equal(photoCollageLayout(15).length, 30);
  assert(overlaps >= Math.floor(count * 0.7), '照片有实际白边叠放，墙面不退回分隔网格');
  assert(otherOcclusion / imageArea < 0.005, '所有照片总图像遮挡小于 0.5%');
  assert(maxImageOcclusion < 0.02, '每张照片至少保留 98% 可见图像');
  assert(nonPaperIntersections > 0, '净空检测覆盖仅背纸或胶带相交的实际案例');
  const coverage = wallCoverage(prints);
  assert(coverage.largestEmptyArea < 0.12, '布面最大连续空白小于 0.12 平方场景单位，避免照片组之间留下整张照片大小的空洞');
  assert(coverage.paperCoverage > (count === 50 ? 0.85 : 0.8), '压缩局部空洞时保留照片墙的丰满度');
  console.log(JSON.stringify({ ok: true, photos: prints.length, ...coverage,
    imageArea, baselineArea, areaGain: imageArea / baselineArea,
    otherOcclusion, occlusionRatio: otherOcclusion / imageArea, maxImageOcclusion, tapeOcclusion, paperOverlaps: overlaps, nonPaperIntersections, minLayerGap,
    wallExtent: whole.getSize(new THREE.Vector3()).toArray(),
    bounds: { min: whole.min.toArray(), max: whole.max.toArray() },
    minImageGap, meshes, lights }, null, 2));
  }
  assert.equal(photoCollageLayout(50).length, 50, '数值接口也保留全部 50 张');
})().catch(error => { console.error(error); process.exitCode = 1; });
