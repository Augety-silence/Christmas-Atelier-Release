const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const textiles = load('src/lib/scene/props/Textiles.ts');
  const seating = load('src/lib/scene/home/SculptedSeating.ts');
  function closed(geometry, originalCollapsed = 0) {
    const p = geometry.attributes.position, index = geometry.index, edges = new Map();
    const key = i => [p.getX(i), p.getY(i), p.getZ(i)].map(value => Math.round(value * 1e6)).join(':');
    const a = new THREE.Vector3(), b = a.clone(), c = a.clone();
    let volume = 0, collapsed = 0;
    for (let i = 0; i < index.count; i += 3) {
      const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      a.fromBufferAttribute(p, ids[0]); b.fromBufferAttribute(p, ids[1]); c.fromBufferAttribute(p, ids[2]);
      if (b.clone().sub(a).cross(c.clone().sub(a)).lengthSq() <= 1e-20) { collapsed++; continue; }
      volume += a.dot(b.clone().cross(c)) / 6;
      for (let j = 0; j < 3; j++) {
        const x = key(ids[j]), y = key(ids[(j + 1) % 3]), edge = x < y ? `${x}|${y}` : `${y}|${x}`;
        const counts = edges.get(edge) ?? [0, 0]; counts[x < y ? 0 : 1]++; edges.set(edge, counts);
      }
    }
    assert([...edges.values()].every(counts => counts[0] === 1 && counts[1] === 1), '实体焊接后所有边反向闭合');
    assert.equal(collapsed, originalCollapsed, '仅保留原胶囊极点已有的收敛面，不新增零面积面');
    assert(volume > 0, '软体有正体积与外向绕序');
    return volume;
  }
  function normals(geometry) {
    const p = geometry.attributes.position, n = geometry.attributes.normal, welded = new Map();
    for (const attribute of Object.values(geometry.attributes)) assert([...attribute.array].every(Number.isFinite));
    for (let i = 0; i < p.count; i++) {
      const normal = new THREE.Vector3().fromBufferAttribute(n, i);
      assert(Math.abs(normal.length() - 1) < 1e-5, '软体法线为有限单位向量');
      const key = [p.getX(i), p.getY(i), p.getZ(i)].map(value => Math.round(value * 1e6)).join(':');
      const before = welded.get(key);
      if (before) assert(before.distanceTo(normal) < 1e-5, 'UV拆分处位置与法线连续，不生成硬暗缝');
      else welded.set(key, normal);
    }
  }
  const options = { width: 1.065, height: .21, depth: 1.22, orientation: 'horizontal',
    softness: .15, indentationMeters: .019, creasePhase: .14, seamScale: .72 };
  const classic = textiles.createCushion(options), settled = textiles.createCushion({ ...options, fillProfile: 'settled' });
  function pressureProfile(root) {
    root.updateMatrixWorld(true);
    const body = root.getObjectByName('cushion-soft-body');
    const at = x => {
      const hit = new THREE.Raycaster(new THREE.Vector3(x, 1, 0), new THREE.Vector3(0, -1, 0)).intersectObject(body)[0];
      assert(hit, '宽缓座面须有真实可命中表面'); return hit.point.y;
    };
    const center = at(0), left = at(-options.width * .35), right = at(options.width * .35);
    assert((left + right) / 2 - center > .007, '填充肩部保留、偏心坐压形成至少7mm宽缓浅窝');
    const seam = root.getObjectByName('cushion-piped-seam').geometry.attributes.position;
    let min = Infinity, max = -Infinity;
    for (let row = 0; row <= 128; row++) {
      let y = 0; for (let radial = 0; radial < 8; radial++) y += seam.getY(row * 9 + radial) / 8;
      min = Math.min(min, y); max = Math.max(max, y);
    }
    assert(max - min > .004, '细缝随布袋松弛至少4mm，不能固定于一块平面');
    return { center, left, right, seamSettling: max - min };
  }
  assert.throws(() => pressureProfile(classic), /至少7mm/, '原圆鼓座面必须被实际轮廓验收拒绝');
  const cushionProfile = pressureProfile(settled);
  const body = settled.getObjectByName('cushion-soft-body'), oldBody = classic.getObjectByName('cushion-soft-body');
  assert.deepEqual(body.geometry.index.array, oldBody.geometry.index.array, '填充改进不增加实体三角形或改变拓扑');
  assert.equal(body.geometry.attributes.position.count, oldBody.geometry.attributes.position.count);
  const cushionVolume = closed(body.geometry); normals(body.geometry);
  let cushionTriangles = 0; settled.traverse(mesh => { if (mesh.isMesh) cushionTriangles += mesh.geometry.index.count / 3; });
  assert.equal(cushionTriangles, 4992); assert.equal(settled.children.length, 2);

  const arm = seating.createRolledArm('#6c7764'), armBody = arm.getObjectByName('rolled-arm-continuous-upholstery');
  const pristine = new THREE.CapsuleGeometry(.15, .90, 10, 40); pristine.rotateX(Math.PI / 2); pristine.scale(.91, 1, 1);
  assert.deepEqual(armBody.geometry.index.array, pristine.index.array, '扶手软化保留全部原面与封闭端冠');
  const ap = armBody.geometry.attributes.position;
  let elbowDepth = 0, unchangedEndVertices = 0;
  for (let i = 0; i < ap.count; i++) {
    const angle = Math.floor(i / 42) / 40 * Math.PI * 2;
    if (Math.abs(ap.getZ(i)) < .44) elbowDepth = Math.max(elbowDepth, -.15 * Math.cos(angle) - ap.getY(i));
    if (Math.abs(ap.getZ(i)) >= .44999) {
      const capRadius = Math.sqrt(Math.max(0, .15 ** 2 - (Math.abs(ap.getZ(i)) - .45) ** 2));
      assert(Math.abs(Math.hypot(ap.getX(i) / .91, ap.getY(i)) - capRadius) < 1e-6,
        '中段重新分配纬圈后，端冠仍在原胶囊解析曲面，不改变包边落点');
      unchangedEndVertices++;
    }
  }
  assert(elbowDepth > .015 && elbowDepth < .025, '扶手中段有15至25mm真实受压，端部滚边维持原接触');
  assert(unchangedEndVertices > 500); closed(armBody.geometry, 80); normals(armBody.geometry);
  const columns = 41, rows = ap.count / columns, uv = armBody.geometry.attributes.uv;
  let maxUVError = 0;
  for (let column = 1; column < columns; column++) for (let row = 1; row < rows; row++) {
    for (const [from, to, axis] of [[(column - 1) * rows + row, column * rows + row, 0],
      [column * rows + row - 1, column * rows + row, 1]]) {
      const distance = new THREE.Vector3().fromBufferAttribute(ap, from).distanceTo(new THREE.Vector3().fromBufferAttribute(ap, to));
      const mapped = Math.abs((axis ? uv.getY(to) - uv.getY(from) : uv.getX(to) - uv.getX(from)) * .08);
      maxUVError = Math.max(maxUVError, Math.abs(distance - mapped)); assert(Math.abs(distance - mapped) < 1e-6);
    }
  }

  const beddingFile = path.resolve('src/lib/scene/basement/Bedding.ts');
  let baselineSource = fs.readFileSync(beddingFile, 'utf8');
  for (const [from, to] of [
    ['(crown + folds + localGathers + settledCore + taperedGathers)', '(crown + folds + localGathers)'],
    ['0.091 + 0.48 * Math.max(0, folds) -\n      0.022 * bump(x + 0.27, 0.58) * bump(z - 0.57, 0.51)', '0.091 + 0.48 * Math.max(0, folds)'],
  ]) {
    assert.equal(baselineSource.split(from).length - 1, 1, '仅在真实模块中还原新增被心松弛，不复制旧源码');
    baselineSource = baselineSource.replace(from, to);
  }
  const baselineLoader = await createSceneLoader(), originalRead = fs.readFileSync;
  let oldDuvet;
  try {
    fs.readFileSync = function (file, ...args) {
      return path.resolve(String(file)) === beddingFile ? baselineSource : originalRead.call(this, file, ...args);
    };
    oldDuvet = baselineLoader.load(beddingFile).createDrapedDuvet();
  } finally { fs.readFileSync = originalRead; }
  const duvet = load(beddingFile).createDrapedDuvet().getObjectByName('cushion-soft-body');
  const dp = duvet.geometry.attributes.position, oldDp = oldDuvet.getObjectByName('cushion-soft-body').geometry.attributes.position;
  assert.deepEqual(duvet.geometry.index.array, oldDuvet.getObjectByName('cushion-soft-body').geometry.index.array);
  assert.deepEqual(duvet.geometry.attributes.uv.array, oldDuvet.getObjectByName('cushion-soft-body').geometry.attributes.uv.array,
    '被心塌落保留原展开织向，不改完整布面UV');
  function duvetDepth(candidate) {
    let depth = 0;
    for (let i = 0; i < duvet.userData.layerVertices; i++) {
      assert.equal(candidate.getX(i), oldDp.getX(i)); assert.equal(candidate.getZ(i), oldDp.getZ(i));
      if (Math.abs(candidate.getX(i)) < .65 && candidate.getZ(i) > .25 && candidate.getZ(i) < .95)
        depth = Math.max(depth, oldDp.getY(i) - candidate.getY(i));
    }
    assert(depth > .02 && depth < .06, '被心有20至60mm局部塌落，保持原大褶与支撑范围'); return depth;
  }
  assert.throws(() => duvetDepth(oldDp), /20至60mm/, '原被心负例必须被实际顶点比较拒绝');
  const settledDuvetDepth = duvetDepth(dp); closed(duvet.geometry);
  for (const attribute of Object.values(duvet.geometry.attributes)) assert([...attribute.array].every(Number.isFinite));
  assert.equal(dp.count, 11826); assert.equal(duvet.geometry.index.count / 3, 23648);
  console.log(JSON.stringify({ ok: true, negativeControlsRejected: 2, cushionProfile, cushionVolume,
    cushionTriangles, elbowDepth, unchangedEndVertices, maxUVError, settledDuvetDepth,
    duvetVertices: dp.count, duvetTriangles: duvet.geometry.index.count / 3 }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
