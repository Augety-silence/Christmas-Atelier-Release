const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { createSceneLoader } = require('./scene-test-loader.cjs');

// 实际顶点量测：无腿软座应接近真实木地板，而非仅检查根节点高度。
(async () => {
  const { load, THREE } = await createSceneLoader();
  const room = load('src/lib/scene/interior.ts').createInterior({
    loadAssets: false,
  });
  await room.readyPromise;
  room.root.updateWorldMatrix(true, true);
  const floor = room.root.getObjectByName('upper-floor');
  assert(floor?.isMesh && floor.material?.name === 'honey-oak-floor',
    '使用当前实拍橡木材质与实际地板完成面');
  const floorY = new THREE.Box3().setFromObject(floor, true).max.y;
  const grounded = [];
  for (const name of [
    'window-reading-chair',
    'memory-floor-nest',
    'lazy-chaise',
    'floor-cushion-pair',
    'floor-pouf',
  ]) {
    const object = room.root.getObjectByName(name);
    assert(object, `${name} 保留原有家具`);
    const bounds = new THREE.Box3().setFromObject(object, true);
    const clearance = bounds.min.y - floorY;
    assert(clearance >= -0.0005 && clearance <= 0.005, `${name} 实体底面贴地`);
    assert(object.userData.walkObstacle, `${name} 保持原有碰撞`);
    grounded.push({ name, clearance: +clearance.toFixed(5) });
  }
  const pair = room.root.getObjectByName('floor-cushion-pair');
  const lower = pair.getObjectByName('floor-cushion-lower');
  const upper = pair.getObjectByName('floor-cushion-upper');
  assert(lower && upper, '叠放地垫保留两层独立软体');
  const lowerBounds = new THREE.Box3().setFromObject(lower, true);
  const upperBounds = new THREE.Box3().setFromObject(upper, true);
  assert(upper.userData.softTopperContact?.perFrameBufferUploads === 0,
    '叠垫装配时贴合真实下层曲面，不每帧修改布体');
  assert(upperBounds.min.x >= lowerBounds.min.x && upperBounds.max.x <= lowerBounds.max.x &&
    upperBounds.min.z >= lowerBounds.min.z && upperBounds.max.z <= lowerBounds.max.z,
    '上层软垫保留在下层支撑范围内');
  const seatingFile = path.resolve('src/lib/scene/home/SoftSeating.ts');
  const seatingSource = fs.readFileSync(seatingFile, 'utf8');
  const call = '      fitSoftTopperContact(group, upper, lower, .11);';
  assert.equal(seatingSource.split(call).length - 1, 1);
  const baselineLoader = await createSceneLoader(), originalRead = fs.readFileSync;
  const beforeRoot = new THREE.Group();
  try {
    fs.readFileSync = function (file, ...args) {
      return path.resolve(String(file)) === seatingFile
        ? seatingSource.replace(call, '') : originalRead.call(this, file, ...args);
    };
    baselineLoader.load(seatingFile).addFloorCushions(beforeRoot);
  } finally { fs.readFileSync = originalRead; }
  const beforeUpper = beforeRoot.getObjectByName('floor-cushion-upper');
  const parts = object => { const result = []; object.traverse(o => { if (o.isMesh) result.push(o); }); return result; };
  const afterParts = parts(upper), beforeParts = parts(beforeUpper);
  assert.equal(afterParts.length, beforeParts.length, '叠垫网格数量保持');
  for (let i = 0; i < afterParts.length; i++) {
    const a = afterParts[i].geometry, b = beforeParts[i].geometry;
    assert.deepEqual(a.index.array, b.index.array, '闭合拓扑保持');
    assert.deepEqual(a.attributes.uv.array, b.attributes.uv.array, '原织纹与滚边UV保持');
    for (let j = 0; j < a.attributes.position.count; j++) {
      assert.equal(a.attributes.position.getX(j), b.attributes.position.getX(j));
      assert.equal(a.attributes.position.getZ(j), b.attributes.position.getZ(j));
    }
  }
  const centre = upperBounds.getCenter(new THREE.Vector3());
  const hit = new THREE.Raycaster(new THREE.Vector3(centre.x, lowerBounds.max.y + .1, centre.z),
    new THREE.Vector3(0, -1, 0)).intersectObject(lower, true)[0];
  assert(hit, '叠垫中心存在实际下层承托面');
  const measureStack = (upper, lower) => {
  const upperBounds = new THREE.Box3().setFromObject(upper, true);
  const lowerBounds = new THREE.Box3().setFromObject(lower, true);
  const gaps = [];
  const ray = new THREE.Raycaster();
  for (let ix = 1; ix < 16; ix++) for (let iz = 1; iz < 16; iz++) {
    const x = THREE.MathUtils.lerp(upperBounds.min.x, upperBounds.max.x, ix / 16);
    const z = THREE.MathUtils.lerp(upperBounds.min.z, upperBounds.max.z, iz / 16);
    ray.set(new THREE.Vector3(x, upperBounds.min.y - .1, z), new THREE.Vector3(0, 1, 0));
    const bottom = ray.intersectObject(upper, true)[0];
    ray.set(new THREE.Vector3(x, lowerBounds.max.y + .1, z), new THREE.Vector3(0, -1, 0));
    const support = ray.intersectObject(lower, true)[0];
    if (bottom && support) gaps.push(bottom.point.y - support.point.y);
  }
  return gaps;
  };
  beforeRoot.updateWorldMatrix(true, true);
  const oldGaps = measureStack(beforeUpper, beforeRoot.getObjectByName('floor-cushion-lower'));
  assert(Math.max(...oldGaps) > .07, '实际曲面检查拒绝原按最高点摆放造成的7cm空隙');
  const gaps = measureStack(upper, lower);
  assert.equal(gaps.length, 201, '叠垫保留原201个有效曲面样本');
  assert(Math.min(...gaps) >= 0 && Math.max(...gaps) <= .003,
    `上层垫实际底面与下层曲面保持0至3mm间隙，实际${(Math.min(...gaps)*1000).toFixed(3)}至${(Math.max(...gaps)*1000).toFixed(3)}mm`);
  // 同一真实装配仅撤销顶面松弛，检查新压陷不会牵动底面、包边、UV与拓扑。
  const faceCall = '      relaxTopperFace(upper);';
  assert.equal(seatingSource.split(faceCall).length - 1, 1);
  const faceLoader = await createSceneLoader(), originalFaceRoot = new THREE.Group();
  try {
    fs.readFileSync = function(file, ...args) {
      return path.resolve(String(file)) === seatingFile
        ? seatingSource.replace(faceCall, '') : originalRead.call(this, file, ...args);
    };
    faceLoader.load(seatingFile).addFloorCushions(originalFaceRoot);
  } finally { fs.readFileSync = originalRead; }
  const originalFaceParts = parts(originalFaceRoot.getObjectByName('floor-cushion-upper'));
  let changedTopVertices = 0, maximumDepression = 0;
  for (let i = 0; i < afterParts.length; i++) {
    const a = afterParts[i].geometry, b = originalFaceParts[i].geometry;
    assert.deepEqual(a.index.array, b.index.array);
    for (const name of ['uv', 'color']) assert.deepEqual(a.attributes[name].array, b.attributes[name].array);
    const p = a.attributes.position, q = b.attributes.position;
    for (let j = 0; j < p.count; j++) {
      assert.equal(p.getX(j), q.getX(j)); assert.equal(p.getZ(j), q.getZ(j));
      const depression = q.getY(j) - p.getY(j);
      assert(depression >= -1e-7 && depression <= .014, '顶面仅增加最多14mm向下松弛');
      // 上一负例已撤销承托位移，按未贴合前的局部高度区分上下布面。
      if (afterParts[i].name === 'cushion-piped-seam' || beforeParts[i].geometry.attributes.position.getY(j) <= 0)
        assert(Math.abs(depression) < 1e-7, '原包边与下布面保持');
      if (depression > .001) changedTopVertices++;
      maximumDepression = Math.max(maximumDepression, depression);
    }
  }
  assert(changedTopVertices > 40 && maximumDepression > .008,
    '真实顶面形成毫米级偏心受压，不能只修改记录或材料');
  console.log(JSON.stringify({ result: '一层软座落地与叠垫实际支撑通过', floorY, grounded,
    stackGap: upperBounds.min.y - lowerBounds.max.y, stackSamples: gaps.length, stackMinimum: Math.min(...gaps), stackMaximum: Math.max(...gaps),
    relaxedFace: { changedTopVertices, maximumDepression, originalSupportAndPipingPreserved: true } }, null, 2));
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
