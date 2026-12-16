const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const root = load('src/lib/scene/props/DessertPlatter.ts').createHomeDessertPlatter();
  root.updateMatrixWorld(true);
  const data = root.userData.food, tolerance = 0.000001;
  const mesh = name => {
    const object = root.getObjectByName(name); assert(object?.isMesh, name); return object;
  };
  const plate = mesh('dessert-warm-white-footed-platter');
  const bases = mesh('dessert-six-mini-cheesecake-thin-brown-bases');
  const centres = mesh('dessert-six-mini-cheesecake-thick-ivory-centres');
  const tops = mesh('dessert-six-mini-cheesecake-black-crumb-tops');
  const shells = mesh('dessert-whole-and-half-cocoa-mochi-shells');
  const core = mesh('dessert-half-mochi-closed-green-pistachio-core');
  const down = new THREE.Vector3(0, -1, 0);
  const verticalHit = (object, x, z, ceiling = 0.2) => new THREE.Raycaster(new THREE.Vector3(x, ceiling, z), down).intersectObject(object, false);
  const exactPoints = object => {
    const points = []; object.updateMatrixWorld(true);
    object.traverse(part => {
      if (!part.isMesh) return;
      for (let instance = 0; instance < (part.isInstancedMesh ? part.count : 1); instance++) {
        const transform = new THREE.Matrix4(); if (part.isInstancedMesh) part.getMatrixAt(instance, transform);
        transform.premultiply(part.matrixWorld);
        const p = part.geometry.attributes.position;
        for (let i = 0; i < p.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(transform));
      }
    }); return points;
  };
  const bounds = object => new THREE.Box3().setFromPoints(exactPoints(object));
  let meshes = 0, triangles = 0, lights = 0;
  const materials = new Set(), textures = new Set(), statistics = [];
  root.traverse(part => {
    if (part.isLight) lights++;
    if (!part.isMesh) return;
    meshes++;
    const count = (part.geometry.index?.count ?? part.geometry.attributes.position.count) / 3 * (part.isInstancedMesh ? part.count : 1);
    triangles += count; statistics.push({ name: part.name, triangles: count });
    for (const value of part.geometry.attributes.position.array) assert(Number.isFinite(value));
    for (const material of Array.isArray(part.material) ? part.material : [part.material]) {
      materials.add(material); assert(!material.transparent && !material.transmission);
      assert(material.roughness >= 0.2); assert.equal(material.side, THREE.FrontSide);
      for (const texture of [material.map, material.bumpMap, material.normalMap, material.roughnessMap]) if (texture) textures.add(texture);
      if (material.bumpMap) assert.equal(material.bumpMap, material.roughnessMap, '微粒bump和roughness共享唯一静态纹理');
    }
  });
  assert.equal(root.name, 'snacks-plate'); assert.equal(root.userData.contactY, 0);
  assert.equal(root.userData.detailProp, 'oreo-cheesecake-mochi');
  assert.equal(lights, 0); assert.equal(textures.size, 1); assert(materials.size <= 3);
  assert(meshes <= 12 && triangles < 40000, '包含全部实例后的实际绘制三角形预算');
  const [texture] = textures;
  assert.equal(texture.image.width, 128); assert.equal(texture.image.height, 128);
  assert.equal(texture.image.data.byteLength, 65536, '单张精细微粒纹理仅64KB');
  assert(new Set(texture.image.data).size > 30, '纹理保存真实像素微粒，不依赖测试画布空绘制');
  const total = bounds(root);
  assert(Math.abs(total.min.y) < tolerance, '陶盘真实脚底在0');
  assert(total.max.y >= 0.09 && total.max.y <= 0.105, '双层迷你芝士拼盘高度约9.5厘米');
  for (const point of exactPoints(root)) assert(Math.hypot(point.x, point.z) <= 0.230001, '实际所有顶点限制在半径0.23内');
  const translated = root.clone(); translated.position.y = 0.38;
  assert(Math.abs(bounds(translated).min.y - 0.38) < tolerance, '桌上原0.38支撑仍可直接使用');

  // Weld positions to inspect the real surface topology, including the shell's cut ring.
  const closedVolumes = [];
  for (const object of [plate, bases, centres, tops, shells, core]) {
    const p = object.geometry.attributes.position, indices = object.geometry.index?.array ?? Array.from({ length: p.count }, (_, i) => i);
    const pointKey = i => [p.getX(i), p.getY(i), p.getZ(i)].map(value => Math.round(value * 1e7)).join(',');
    const edges = new Map(), parent = new Map(); let degenerate = 0;
    const find = key => { if (!parent.has(key)) parent.set(key, key); while (parent.get(key) !== key) key = parent.get(key); return key; };
    for (let i = 0; i < indices.length; i += 3) {
      const keys = [pointKey(indices[i]), pointKey(indices[i + 1]), pointKey(indices[i + 2])];
      if (new Set(keys).size < 3) { degenerate++; continue; }
      for (let k = 1; k < keys.length; k++) parent.set(find(keys[k]), find(keys[0]));
      for (let edge = 0; edge < 3; edge++) {
        const key = [keys[edge], keys[(edge + 1) % 3]].sort().join('|');
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    const boundary = [...edges.values()].filter(count => count !== 2).length;
    assert.equal(degenerate, 0, `${object.name} 没有零面积极点三角形`);
    assert.equal(boundary, 0, `${object.name} 所有真实曲面和可见断面均封闭`);
    const components = new Set([...parent.keys()].map(find)).size;
    assert.equal(components, [bases, centres, tops].includes(object) ? 6 : object === shells ? 3 : 1,
      `${object.name} 实际独立闭合体数量正确`);
    closedVolumes.push({ name: object.name, weldedEdges: edges.size, components });
  }

  assert.equal(data.items.length, 9); assert.equal(data.cheesecakeCount, 6); assert.equal(data.wholeMochiCount, 2);
  assert.equal(data.halfMochiCount, 1); assert.equal(data.stacks.length, 3);
  let stackSamples = 0, maxStackGap = 0;
  for (const item of data.items.filter(item => item.kind === 'mini-oreo-cheesecake')) {
    assert.equal(item.layers.length, 3);
    for (const layer of item.layers) {
      const object = mesh(layer.mesh), p = object.geometry.attributes.position, box = new THREE.Box3();
      for (let i = layer.start; i < layer.start + layer.count; i++) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(p, i));
      assert(Math.abs(box.min.y - layer.minY) < tolerance && Math.abs(box.max.y - layer.maxY) < tolerance,
        '每件点心的三层高度来自合批后真实几何');
    }
    const baseLayer = item.layers[0], p = bases.geometry.attributes.position;
    for (let i = baseLayer.start; i < baseLayer.start + baseLayer.count; i++) if (Math.abs(p.getY(i) - item.bottomY) < tolerance) {
      const hits = verticalHit(item.level ? tops : plate, p.getX(i), p.getZ(i), item.bottomY + 0.0001);
      assert(hits.length && Math.abs(hits[0].point.y - p.getY(i)) < tolerance,
        '全部上层与下层芝士真实底点都贴住承托体');
      if (item.level) { stackSamples++; maxStackGap = Math.max(maxStackGap, Math.abs(hits[0].point.y - p.getY(i))); }
    }
  }
  assert(stackSamples >= 1000 && maxStackGap < tolerance);
  for (const stack of data.stacks) {
    assert(Math.hypot(...stack.offset) > 0.003 && Math.hypot(...stack.offset) < 0.005, '三组自然轻微错位');
    assert(stack.supportSamples.length > 300); assert.equal(stack.maxGap, 0);
    const lower = data.items.find(item => item.id === stack.lower), upper = data.items.find(item => item.id === stack.upper);
    assert.equal(upper.supportedBy, lower.id); assert.equal(upper.bottomY, lower.topY);
  }
  const p = bases.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) if (Math.abs(p.getY(i) - data.bedY) < tolerance) {
    const hits = verticalHit(plate, p.getX(i), p.getZ(i));
    assert(hits.length && Math.abs(hits[0].point.y - p.getY(i)) < tolerance, '所有芝士底点承在真实陶盘平底上');
  }
  for (const object of [shells, core]) {
    const box = bounds(object);
    assert(box.min.y >= data.bedY - tolerance);
  }
  for (const point of exactPoints(shells)) if (Math.abs(point.y - data.bedY) < tolerance) {
    const hits = verticalHit(plate, point.x, point.z);
    assert(hits.length && Math.abs(hits[0].point.y - point.y) < tolerance, '完整大福与半大福底点均贴盘');
  }
  assert(Math.abs(bounds(core).min.y - data.bedY - 0.005) < tolerance, '绿色填心有真实5毫米巧克力底皮');
  const green = core.geometry.attributes.color;
  assert(Array.from({ length: green.count }, (_, i) => green.getY(i) > green.getX(i) && green.getY(i) > green.getZ(i)).every(Boolean),
    '整个露出内芯为开心果绿色');
  const outward = new THREE.Vector3().fromArray(data.cutNormal), h = data.half;
  const cutHit = (object, lx, height) => {
    const point = new THREE.Vector3(h.x + lx * Math.cos(h.yaw), data.bedY + height, h.z - lx * Math.sin(h.yaw));
    return new THREE.Raycaster(point.clone().addScaledVector(outward, 0.02), outward.clone().negate()).intersectObject(object, false);
  };
  const coreHits = cutHit(core, 0, 0.026), shellHits = cutHit(shells, 0.039, 0.024);
  assert(coreHits.length && Math.abs(coreHits[0].distance - 0.02) < tolerance, '内芯正向射线命中封闭切面');
  assert(shellHits.length && Math.abs(shellHits[0].distance - 0.02) < tolerance, '切口环有真实约8毫米巧克力外皮');
  const throughCore = cutHit(shells, 0, 0.026);
  assert(!throughCore.length || throughCore[0].distance > 0.04,
    '外皮切面中央留真实内芯孔，穿孔后才遇内部壳壁');
  const bitten = data.cakes.find(cake => cake.bite);
  const biteDirection = new THREE.Vector3(Math.sin(bitten.yaw), 0, Math.cos(bitten.yaw));
  const bitePoint = new THREE.Vector3(bitten.x, bitten.bottomY + 0.017, bitten.z).addScaledVector(biteDirection, bitten.radius - 0.002);
  assert.equal(verticalHit(centres, bitePoint.x, bitePoint.z, bitten.bottomY + 0.030)
    .filter(hit => hit.point.y > bitten.bottomY).length, 0,
    '至少一枚上层小圆芝士浅咬口真实缺失，直接对上层高度射线检查');
  assert(new THREE.Raycaster(bitePoint, biteDirection.clone().negate()).intersectObject(centres, false).length,
    '浅咬口有朝外封闭芝士断面');

  let supportedCrumbs = 0, supportedCocoa = 0, supportedGrains = 0;
  for (const [name, supports, supporting] of [
    ['dessert-instanced-fine-black-cookie-crumbs', data.crumbSupports, tops],
    ['dessert-instanced-soft-cocoa-surface-powder', data.cocoaSupports, shells],
  ]) {
    const instances = mesh(name), p = instances.geometry.attributes.position;
    assert.equal(instances.count, supports.length);
    for (let i = 0; i < instances.count; i++) {
      const matrix = new THREE.Matrix4(); instances.getMatrixAt(i, matrix); let bottom = Infinity;
      for (let vertex = 0; vertex < p.count; vertex++) bottom = Math.min(bottom,
        new THREE.Vector3().fromBufferAttribute(p, vertex).applyMatrix4(matrix).y);
      const [x, support, z] = supports[i], hits = verticalHit(supporting, x, z, support + 0.0001);
      assert(hits.length && Math.abs(hits[0].point.y - support) < tolerance, '实例承托值来自真实几何射线');
      assert(Math.abs(bottom - support) < tolerance, '碎屑倾转后的实际最低点贴食物表面');
      if (supporting === tops) supportedCrumbs++; else supportedCocoa++;
    }
  }
  for (let cakeIndex = 0; cakeIndex < data.cakes.length; cakeIndex += 2) {
    const lower = data.items[cakeIndex], upper = data.cakes[cakeIndex + 1], instances = mesh('dessert-instanced-fine-black-cookie-crumbs');
    for (let i = lower.crumbs.start; i < lower.crumbs.start + lower.crumbs.count; i++) {
      const matrix = new THREE.Matrix4(); instances.getMatrixAt(i, matrix);
      for (let vertex = 0; vertex < instances.geometry.attributes.position.count; vertex++) {
        const point = new THREE.Vector3().fromBufferAttribute(instances.geometry.attributes.position, vertex).applyMatrix4(matrix);
        assert(Math.hypot(point.x - upper.x, point.z - upper.z) > upper.radius,
          '下层真实颗粒位于上层轮廓外，不穿入堆叠底面');
      }
    }
  }
  const grains = mesh('dessert-instanced-pistachio-filling-grain'), gp = grains.geometry.attributes.position;
  for (let i = 0; i < grains.count; i++) {
    const matrix = new THREE.Matrix4(); grains.getMatrixAt(i, matrix); let closest = Infinity;
    const support = new THREE.Vector3().fromArray(data.grainSupports[i]);
    for (let vertex = 0; vertex < gp.count; vertex++) closest = Math.min(closest,
      new THREE.Vector3().fromBufferAttribute(gp, vertex).applyMatrix4(matrix).sub(support).dot(outward));
    assert(Math.abs(closest) < tolerance, '细开心果填心颗粒贴在实际切面'); supportedGrains++;
  }
  for (let i = 0; i < data.cakes.length; i++) for (let j = i + 1; j < data.cakes.length; j++) {
    const first = data.cakes[i], second = data.cakes[j];
    if (first.stack !== second.stack) assert(Math.hypot(first.x - second.x, first.z - second.z) > first.radius + second.radius,
      '三组堆叠实体不互穿');
  }
  for (const cake of data.cakes) for (const mochi of [...data.wholes, data.half])
    assert(Math.hypot(cake.x - mochi.x, cake.z - mochi.z) > cake.radius + 0.045, '芝士与大福不互穿');
  const mochi = data.items.filter(item => item.kind.includes('mochi'));
  for (let i = 0; i < mochi.length; i++) for (let j = i + 1; j < mochi.length; j++)
    assert(Math.hypot(mochi[i].x - mochi[j].x, mochi[i].z - mochi[j].z) > mochi[i].radius + mochi[j].radius, '三枚大福不互穿');
  const textureVersion = texture.version, second = load('src/lib/scene/props/DessertPlatter.ts').createHomeDessertPlatter();
  assert.equal(second.getObjectByName(centres.name).material.bumpMap, texture, '多次创建共用一次生成的纹理和材质');
  assert.equal(texture.version, textureVersion, '后续创建不重复上传纹理');
  assert.equal(data.audit.triangles, triangles); assert.equal(data.audit.meshes, meshes);
  assert.equal(data.audit.stackSampleCount, stackSamples);
  console.log(JSON.stringify({ result: '迷你奥利奥芝士与可可开心果大福拼盘：封闭体、断面、真实承托及预算通过',
    meshes, triangles, materials: materials.size, textures: textures.size, lights, maxHeight: total.max.y,
    stackSamples, maxStackGap, supportedCrumbs, supportedCocoa, supportedGrains, statistics, closedVolumes,
    audit: data.audit }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
