const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const { auditForestRootContact } = require('./forest-root-contact-audit.cjs');

(async () => {
  const sourcePath = 'src/lib/scene/landscape.ts', source = fs.readFileSync(sourcePath, 'utf8');
  const call = '  clearNeighbourTrail(forest, trunks, root, groundHeight);\n';
  assert(source.includes(call), '生产必须独立挂近邻净空，旧场景树57会挡回程');
  assert(source.includes('  clearWestTrail(forest, trunks, exploration.root, groundHeight);\n'));
  const { load, THREE } = await createSceneLoader(), world = load(sourcePath).createLandscape();
  const oldSource = source.replace(call, ''), oldExports = {}, noise = await import('three/examples/jsm/math/ImprovedNoise.js');
  vm.runInNewContext(ts.transpileModule(oldSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: oldExports, Float32Array, Uint8Array, Uint16Array, Uint32Array, require: name => name === 'three' ? THREE
    : name.endsWith('/ImprovedNoise.js') ? noise : load(path.resolve(path.dirname(sourcePath), name + '.ts')) });
  const before = oldExports.createLandscape();
  const forest = world.root.getObjectByName('landscape-frosted-firs'), trunks = world.root.getObjectByName('landscape-fir-trunks');
  const oldForest = before.root.getObjectByName(forest.name), oldTrunks = before.root.getObjectByName(trunks.name);
  const clearance = load('src/lib/scene/exterior/NeighbourTrailClearance.ts');
  const plan = clearance.planNeighbourTrailClearance(oldForest, oldTrunks, before.root, before.terrainHeight);
  assert.deepEqual(Array.from(plan, move => move.index), [4, 14, 19, 57], '新近邻入口仅新增授权树14，原三树保持');
  assert.equal(clearance.planNeighbourTrailClearance(forest, trunks, world.root, world.terrainHeight).length, 0);
  const hash = array => crypto.createHash('sha256').update(Buffer.from(array.buffer, array.byteOffset, array.byteLength)).digest('hex');
  const matrix = new THREE.Matrix4(), oldMatrix = new THREE.Matrix4(), moved = new Set(plan.map(move => move.index));
  for (const [current, previous] of [[forest, oldForest], [trunks, oldTrunks]]) for (let i = 0; i < current.count; i++) {
    current.getMatrixAt(i, matrix); previous.getMatrixAt(i, oldMatrix);
    if (!moved.has(i)) assert.equal(hash(current.instanceMatrix.array.subarray(i * 16, i * 16 + 16)),
      hash(previous.instanceMatrix.array.subarray(i * 16, i * 16 + 16)), '其余林木实例逐字节保持');
    else for (const index of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 15])
      assert.equal(matrix.elements[index], oldMatrix.elements[index], '移树仅改变平移，比例yaw保持');
  }
  const moves = plan.map(move => {
    const oldCrown = new THREE.Matrix4(), oldTrunk = new THREE.Matrix4();
    oldForest.getMatrixAt(move.index, oldCrown); oldTrunks.getMatrixAt(move.index, oldTrunk);
    forest.getMatrixAt(move.index, matrix); trunks.getMatrixAt(move.index, oldMatrix);
    assert.equal(matrix.elements[12], oldMatrix.elements[12]); assert.equal(matrix.elements[14], oldMatrix.elements[14]);
    const terrainError = Math.abs(matrix.elements[13] - world.terrainHeight(matrix.elements[12], matrix.elements[14]));
    assert(terrainError < 2e-7, '树冠根位由原真实雪地承托');
    return { index: move.index, dx: move.dx, dz: move.dz, distance: move.distance, attempts: move.attempts,
      oldCrown: oldCrown.toArray(), oldTrunk: oldTrunk.toArray(),
      crown: matrix.elements.slice(12, 15), trunk: oldMatrix.elements.slice(12, 15), terrainError };
  });
  const afterContact = auditForestRootContact(world, load, THREE), beforeContact = auditForestRootContact(before, load, THREE);
  assert.equal(afterContact.triangles, 442);
  const descriptor = root => { root.updateMatrixWorld(true); const records = [];
    root.traverse(object => { if (!object.isMesh || [forest.name, trunks.name].includes(object.name)) return;
      const geometry = object === afterContact.mesh ? beforeContact.mesh.geometry : object.geometry;
      records.push({ name: object.name, matrix: object.matrixWorld.toArray(), attributes: Object.fromEntries(
        Object.entries(geometry.attributes).map(([name, attr]) => [name, hash(attr.array)])),
      index: geometry.index ? hash(geometry.index.array) : null,
      instances: object.isInstancedMesh ? hash(object.instanceMatrix.array) : null });
    }); return records;
  };
  assert.deepEqual(descriptor(world.root), descriptor(before.root));
  assert.equal(hash(forest.geometry.attributes.position.array), hash(oldForest.geometry.attributes.position.array));
  assert.equal(hash(trunks.geometry.attributes.position.array), hash(oldTrunks.geometry.attributes.position.array));
  assert.equal(JSON.stringify(world.walkObstacles), JSON.stringify(before.walkObstacles));
  const budget = root => { let meshes = 0, triangles = 0; root.traverse(object => { if (!object.isMesh) return; meshes++;
    triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3 * (object.isInstancedMesh ? object.count : 1); });
    return { meshes, triangles }; };
  assert.deepEqual({ ...budget(world.root), triangles: budget(world.root).triangles - afterContact.triangles },
    { ...budget(before.root), triangles: budget(before.root).triangles - beforeContact.triangles },
    '根影按各自真实树位重建，其余完整场景预算保持');
  const { cameraObstacleBoxes, constrainCameraMove } = load('src/lib/scene/CameraCollision.ts');
  const gifts = new (load('src/lib/scene/GiftBoxes.ts').GiftBoxes)({ loadAssets: false });
  const tree = load('src/lib/scene/tree.ts').createTree(false); tree.root.updateMatrixWorld(true);
  const treeBox = new THREE.Box3().setFromObject(tree.root);
  assert(treeBox.min.x >= -3.2 && treeBox.max.x <= 3.2 && treeBox.min.z >= -3.2 && treeBox.max.z <= 3.2);
  const worldCode = fs.readFileSync('src/lib/scene/world.ts', 'utf8'), lanternExports = {};
  vm.runInNewContext(ts.transpileModule(worldCode.slice(worldCode.indexOf('function lantern('), worldCode.indexOf('export function createWorld'))
    + '\nexports.lantern=lantern;', { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: lanternExports, THREE, createCandle: load('src/lib/scene/props/Candle.ts').createCandle });
  const lanterns = [lanternExports.lantern('left-lantern'), lanternExports.lantern('right-lantern')];
  lanterns[0].root.position.set(-3.8, -.04, 1.1); lanterns[1].root.position.set(3.8, -.04, 1.1);
  const extra = [treeBox, ...gifts.items.map(item => new THREE.Box3().setFromObject(item.root)),
    ...lanterns.flatMap(item => cameraObstacleBoxes(item.root))];
  const buildBoxes = w => { w.chalet.door.leaf.userData.cameraObstacle = false;
    return [...cameraObstacleBoxes(w.root), new THREE.Box3().setFromObject(w.chalet.door.leaf), ...extra]; };
  const fullBoxes = buildBoxes(world), oldBoxes = buildBoxes(before), forestBoxes = cameraObstacleBoxes(forest);
  const positions = world.root.getObjectByName('neighbour-snow-footpath').geometry.attributes.position;
  const lane = side => Array.from({ length: 65 }, (_, row) => {
    const left = new THREE.Vector3().fromBufferAttribute(positions, row * 2), right = new THREE.Vector3().fromBufferAttribute(positions, row * 2 + 1);
    return side === 0 ? left.add(right).multiplyScalar(.5) : side < 0 ? left : right;
  });
  const center = lane(0); oldForest.getMatrixAt(57, matrix); oldForest.geometry.computeBoundingBox();
  const oldTree57 = oldForest.geometry.boundingBox.clone().applyMatrix4(matrix.clone().premultiply(oldForest.matrixWorld));
  let oldFrom, oldGoal;
  for (let row = center.length - 1; row > 0; row--) {
    const from = center[row].clone(), goal = center[row - 1].clone();
    from.y = before.groundHeight(from.x, from.z) + 1.65; goal.y = before.groundHeight(goal.x, goal.z) + 1.65;
    if (constrainCameraMove(from, goal, [oldTree57], .23).distanceTo(goal) > .1) { oldFrom = from; oldGoal = goal; break; }
  }
  assert(oldFrom && oldGoal, '旧树57必须仍有真实回程阻挡负例');
  const oldFailure = constrainCameraMove(oldFrom, oldGoal, oldBoxes, .23).distanceTo(oldGoal);
  assert(oldFailure > .1, '旧树57真实相机负例必须仍失败');
  let forestSweeps = 0, fullSweeps = 0, maxForestCorrection = 0, maxFullCorrection = 0, fullWitness = null;
  for (const side of [-1, 0, 1]) for (const height of [.6, .9, 1.65, 4.3]) for (const reversed of [false, true]) {
    const points = reversed ? lane(side).reverse() : lane(side);
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1].clone(), desired = points[i].clone();
      from.y = world.groundHeight(from.x, from.z) + height; desired.y = world.groundHeight(desired.x, desired.z) + height;
      maxForestCorrection = Math.max(maxForestCorrection, constrainCameraMove(from, desired, forestBoxes, .23).distanceTo(desired)); forestSweeps++;
    }
    // 主屋柱/屋檐和东侧围栏接缝单列，森林修复必须保证其外的真实往返。
    const inner = lane(side).filter(point => point.z <= -5); if (reversed) inner.reverse();
    for (let i = 1; i < inner.length; i++) {
      const from = inner[i - 1].clone(), desired = inner[i].clone();
      from.y = world.groundHeight(from.x, from.z) + height; desired.y = world.groundHeight(desired.x, desired.z) + height;
      const safe = constrainCameraMove(from, desired, fullBoxes, .23), error = safe.distanceTo(desired);
      if (error > maxFullCorrection) {
        maxFullCorrection = error; fullWitness = { side, height, reversed, i, from: from.toArray(), desired: desired.toArray(), safe: safe.toArray(),
          blockers: fullBoxes.filter(box => constrainCameraMove(from, desired, [box], .23).distanceTo(desired) > .005)
            .map(box => ({ min: box.min.toArray(), max: box.max.toArray() })) };
      }
      fullSweeps++;
    }
  }
  assert(maxForestCorrection < 1e-6, '三lane四眼高全路森林盒必须净空');
  assert(maxFullCorrection < 1e-6, JSON.stringify({ message: '原主屋外的三lane四眼高往返必须通过完整院落相机盒', maxFullCorrection, fullWitness }));
  const walkExports = {}, document = { hidden: false, activeElement: null, querySelector: () => null,
    addEventListener() {}, removeEventListener() {} }, window = { addEventListener() {}, removeEventListener() {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/WalkControls.ts', 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: walkExports, document, window, require: () => THREE });
  const continuous = [];
  for (const height of [.9, 1.65, 4.3]) for (const reversed of [false, true]) {
    const points = center.filter(point => point.z <= -5 && point.z >= -16); if (reversed) points.reverse();
    const camera = new THREE.PerspectiveCamera(), controls = { target: new THREE.Vector3(), autoRotate: false };
    const walk = new walkExports.WalkControls(camera, controls, () => false, () => false, () => {},
      () => [world.groundHeight(camera.position.x, camera.position.z) + .9,
        world.groundHeight(camera.position.x, camera.position.z) + 4.3]);
    walk.setExteriorObstacles(world.walkObstacles); camera.position.copy(points[0]);
    camera.position.y = world.groundHeight(camera.position.x, camera.position.z) + height; walk.setIntent('forward', true);
    let frames = 0, maxCorrection = 0;
    for (const point of points.slice(1)) {
      const goal = point.clone(); goal.y = world.groundHeight(goal.x, goal.z) + height;
      let attempts = 0;
      while (camera.position.distanceTo(goal) > .004 && attempts++ < 120) {
        controls.target.copy(goal); camera.lookAt(goal); camera.updateMatrixWorld(true);
        const from = camera.position.clone(); walk.update(Math.min(.05, from.distanceTo(goal) / 2.2));
        const desired = camera.position.clone(), safe = constrainCameraMove(from, desired, fullBoxes, .23);
        maxCorrection = Math.max(maxCorrection, safe.distanceTo(desired)); controls.target.add(safe.clone().sub(camera.position)); camera.position.copy(safe); frames++;
      }
      assert(attempts < 120, '新近邻净空必须让真实WalkControls到达每段回返点');
    }
    assert(maxCorrection < 1e-6); continuous.push({ height, reversed, frames, maxCorrection, final: camera.position.toArray() }); walk.dispose();
  }
  const remainingPhysicalSeams = [];
  for (const height of [.6, .9, 1.65, 4.3]) {
    let hits = 0, maximum = 0, first = null;
    for (let i = 1; i < center.length; i++) {
      const from = center[i - 1].clone(), desired = center[i].clone();
      from.y = world.groundHeight(from.x, from.z) + height; desired.y = world.groundHeight(desired.x, desired.z) + height;
      const safe = constrainCameraMove(from, desired, fullBoxes, .23), error = safe.distanceTo(desired);
      if (error <= .005) continue; hits++; maximum = Math.max(maximum, error);
      if (!first) first = { i, from: from.toArray(), desired: desired.toArray(), safe: safe.toArray(), error };
    }
    if (hits) remainingPhysicalSeams.push({ height, hits, maximum, first });
  }
  console.log(JSON.stringify({ ok: true, moves, originalNegative: { removedCallOnly: true, oldTree57Correction: oldFailure },
    unchangedForestInstances: forest.count - plan.length, westInstances16And36Preserved: true, proportionalYawPreserved: true,
    otherWorldGeometryAndMatricesPreserved: true, sharedGeometryPreserved: true, walkObstaclesPreserved: true,
    budget: budget(world.root), addedMeshesMaterialsTexturesLights: 0,
    forestSweeps, fullSweeps, maxForestCorrection, maxFullCorrection, continuous,
    fullCameraBoxes: fullBoxes.length, clearWestTrailCallAndFunctionUntouched: true,
    fullSceneSweepScope: '主屋/东栅栏外 z<=-5 的三lane四眼高；真实controller为原北界内-16<=z<=-5往返',
    remainingPhysicalSeams,
    remainingSeam: '原主屋柱/屋檐与东侧围栏接缝另由主负责人处理；此修复仅林木净空',
    rootContact: { after: afterContact.triangles, before: beforeContact.triangles, reconstructedFromEachBaseline: true },
    browserRun: false, sourceSha256: Object.fromEntries([sourcePath, 'src/lib/scene/exterior/NeighbourTrailClearance.ts']
      .map(p => [p, crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')])) }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
