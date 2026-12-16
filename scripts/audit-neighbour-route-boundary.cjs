const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const productionWalkSource = fs.readFileSync('src/lib/scene/WalkControls.ts', 'utf8');
  const oldBoundary = 'Math.abs(x) > 22 || z < -16 || z > 25';
  const newBoundary = 'Math.abs(x) > 22 || z < -23 || z > 25';
  assert(productionWalkSource.includes(newBoundary), '生产近邻北界必须为-23');
  const oldWalkSource = productionWalkSource.replace(newBoundary, oldBoundary);
  assert.notEqual(oldWalkSource, productionWalkSource, '旧-16限制必须作为独立负例');
  const { load, THREE } = await createSceneLoader();
  const world = load('src/lib/scene/landscape.ts').createLandscape();
  world.root.updateMatrixWorld(true);
  const path = world.root.getObjectByName('neighbour-snow-footpath');
  const position = path.geometry.attributes.position;
  assert.equal(position.count, 130);
  const points = Array.from({ length: 65 }, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(position, i * 2)
      .add(new THREE.Vector3().fromBufferAttribute(position, i * 2 + 1)).multiplyScalar(.5));
  const walkModule = {};
  const document = { hidden: false, activeElement: null, querySelector: () => null,
    addEventListener() {}, removeEventListener() {} };
  const window = { addEventListener() {}, removeEventListener() {} };
  vm.runInNewContext(ts.transpileModule(oldWalkSource,
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: walkModule, document, window, require: name => { assert.equal(name, 'three'); return THREE; } });
  const camera = new THREE.PerspectiveCamera(), controls = { target: new THREE.Vector3(), autoRotate: false };
  const walk = new walkModule.WalkControls(camera, controls, () => false, () => false);
  walk.setExteriorObstacles(world.walkObstacles);
  const collision = load('src/lib/scene/CameraCollision.ts');
  const boxes = collision.cameraObstacleBoxes(world.root);
  const crossingIndex = points.findIndex(point => point.z < -16);
  assert(crossingIndex > 0);
  const a = points[crossingIndex - 1], b = points[crossingIndex];
  const crossing = a.clone().lerp(b, (-16 - a.z) / (b.z - a.z));
  const direction = b.clone().sub(a).normalize();
  const before = crossing.clone().addScaledVector(direction, -.025);
  const after = crossing.clone().addScaledVector(direction, .025);
  assert(walk.canWalk(before.x, before.z));
  assert(!walk.canWalk(after.x, after.z));
  const eyeBefore = before.clone(); eyeBefore.y = world.terrainHeight(before.x, before.z) + 1.65;
  const eyeAfter = after.clone(); eyeAfter.y = world.terrainHeight(after.x, after.z) + 1.65;
  const safe = collision.constrainCameraMove(eyeBefore, eyeAfter, boxes, .23);
  assert(safe.distanceTo(eyeAfter) < 1e-7, '跨边界处相机可通过，停步来自WASD边界而非实体墙');
  camera.position.copy(eyeBefore); controls.target.copy(eyeBefore).add(direction);
  camera.lookAt(controls.target); camera.updateMatrixWorld(); walk.setIntent('forward', true);
  const updateMoved = walk.update(.05);
  const resultingPosition = camera.position.toArray();
  assert(camera.position.z >= -16, '真实 WalkControls.update 不能沿雪路越过边界');
  const endpoint = points.at(-1);
  let blockedTailLengthXZ = Math.hypot(b.x - crossing.x, b.z - crossing.z);
  for (let i = crossingIndex + 1; i < points.length; i++)
    blockedTailLengthXZ += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  let totalLengthXZ = 0;
  for (let i = 1; i < points.length; i++)
    totalLengthXZ += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  const home = world.root.getObjectByName('neighbour-house-2');
  const doorstep = home.getObjectByName('doorstep').getWorldPosition(new THREE.Vector3());
  const door = home.getObjectByName('front-door').getWorldPosition(new THREE.Vector3());
  const homes = [1, 2, 3].map(index => {
    const object = world.root.getObjectByName(`neighbour-house-${index}`);
    const box = new THREE.Box3().setFromObject(object);
    return { name: object.name, position: object.position.toArray(), bounds: { min: box.min.toArray(), max: box.max.toArray() },
      intersectsWalkBounds: box.max.x >= -22 && box.min.x <= 22 && box.max.z >= -16 && box.min.z <= 25 };
  });
  assert(homes.every(home => !home.intersectsWalkBounds));
  // 本轮新增要求：保留既有高度/相机语义，仅离线寻找可达门前的最小北界候选。
  const endpointEye = endpoint.clone(); endpointEye.y = world.terrainHeight(endpoint.x, endpoint.z) + 1.65;
  const requestedDoorApproach = home.localToWorld(new THREE.Vector3(0, 0, 3));
  requestedDoorApproach.y = world.terrainHeight(requestedDoorApproach.x, requestedDoorApproach.z) + 1.65;
  const safeDoorApproach = collision.constrainCameraMove(endpointEye, requestedDoorApproach, boxes, .23);
  const proposedBounds = { minX: -22, maxX: 22, minZ: Math.floor((safeDoorApproach.z - .05) * 10) / 10, maxZ: 25 };
  const rectangleOverlap = box => {
    const minX = Math.max(box.min.x, proposedBounds.minX), maxX = Math.min(box.max.x, proposedBounds.maxX);
    const minZ = Math.max(box.min.z, proposedBounds.minZ), maxZ = Math.min(box.max.z, proposedBounds.maxZ);
    return { intersects: minX < maxX && minZ < maxZ, areaXZ: Math.max(0, maxX - minX) * Math.max(0, maxZ - minZ),
      intersection: minX < maxX && minZ < maxZ ? { minX, maxX, minZ, maxZ } : null };
  };
  const nearIntersections = [1, 2, 3].map(index => {
    const object = world.root.getObjectByName(`neighbour-house-${index}`);
    const box = new THREE.Box3().setFromObject(object);
    return { name: object.name, footprint: { minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z },
      ...rectangleOverlap(box) };
  });
  const village = world.root.getObjectByName('distant-village-solid-houses');
  village.geometry.computeBoundingBox();
  const villageMatrix = new THREE.Matrix4();
  const distantIntersections = Array.from({ length: village.count }, (_, i) => {
    village.getMatrixAt(i, villageMatrix);
    const box = village.geometry.boundingBox.clone().applyMatrix4(villageMatrix.clone().premultiply(village.matrixWorld));
    return { index: i, footprint: { minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z },
      ...rectangleOverlap(box), clearanceToBoundsXZ: Math.hypot(
        Math.max(proposedBounds.minX - box.max.x, box.min.x - proposedBounds.maxX, 0),
        Math.max(proposedBounds.minZ - box.max.z, box.min.z - proposedBounds.maxZ, 0)) };
  });
  assert.equal(distantIntersections.length, 42);
  assert(distantIntersections.every(site => !site.intersects), '拟扩边界不能进入禁用碰撞的远村LOD屋体');
  const boundedSource = oldWalkSource.replace(oldBoundary,
    `Math.abs(x) > 22 || z < ${proposedBounds.minZ} || z > 25`);
  assert.equal(boundedSource, productionWalkSource, '实际生产仅北界变化，不能把新源码误作旧基线');
  const proposedWalkModule = {};
  vm.runInNewContext(ts.transpileModule(boundedSource,
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: proposedWalkModule, document, window, require: name => { assert.equal(name, 'three'); return THREE; } });
  const proposedCamera = new THREE.PerspectiveCamera(), proposedControls = { target: new THREE.Vector3(), autoRotate: false };
  const proposedWalk = new proposedWalkModule.WalkControls(proposedCamera, proposedControls, () => false, () => false);
  proposedWalk.setExteriorObstacles(world.walkObstacles);
  assert(proposedWalk.canWalk(endpoint.x, endpoint.z));
  assert(proposedWalk.canWalk(safeDoorApproach.x, safeDoorApproach.z));
  const segments = [...points.slice(crossingIndex - 1), safeDoorApproach];
  let cameraMaxRouteError = 0, proposedAllowedPoints = 0;
  for (let i = 1; i < segments.length; i++) {
    const from = segments[i - 1].clone(), desired = segments[i].clone();
    from.y = world.terrainHeight(from.x, from.z) + 1.65;
    desired.y = world.terrainHeight(desired.x, desired.z) + 1.65;
    const safe = collision.constrainCameraMove(from, desired, boxes, .23);
    cameraMaxRouteError = Math.max(cameraMaxRouteError, safe.distanceTo(desired));
    if (proposedWalk.canWalk(desired.x, desired.z)) proposedAllowedPoints++;
  }
  assert.equal(proposedAllowedPoints, segments.length - 1);
  assert(cameraMaxRouteError < 1e-6, '拟扩路尾与门前线路仍须通过完整相机实体碰撞');
  const homeMeshRecords = [];
  home.traverse(object => {
    if (!object.isMesh) return;
    object.geometry.computeBoundingBox();
    const box = object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld);
    homeMeshRecords.push({ name: object.name, box });
  });
  const insideWall = home.localToWorld(new THREE.Vector3(0, 1.5, 2.04));
  insideWall.y = safeDoorApproach.y;
  const wallStop = collision.constrainCameraMove(safeDoorApproach, insideWall, boxes, .23);
  assert(wallStop.distanceTo(insideWall) > .1, '近邻屋墙必须继续挡住相机');
  const blockedByMesh = homeMeshRecords.filter(({ box }) =>
    collision.constrainCameraMove(safeDoorApproach, insideWall, [box], .23).distanceTo(insideWall) > .01)
    .map(({ name }) => name);
  for (const [x, z, allowed] of [[0, -23, true], [0, -23.001, false], [22, 0, true], [22.001, 0, false],
    [-22, 0, true], [-22.001, 0, false], [0, 25, true], [0, 25.001, false]])
    assert.equal(proposedWalkModule.canWalkAt(x, z, false, []), allowed, `室外边界${x}/${z}`);
  for (const [x, z, allowed] of [[0, 0, true], [3.921, 0, false], [0, -3.271, false], [0, 4.121, false]])
    assert.equal(proposedWalkModule.canWalkAt(x, z, true, []), allowed, '室内边界保持');
  assert(!proposedWalk.canWalk(0, 0)); assert(!proposedWalk.canWalk(5.6, -4.8));
  assert(distantIntersections.every(site => !proposedWalk.canWalk(
    (site.footprint.minX + site.footprint.maxX) / 2, (site.footprint.minZ + site.footprint.maxZ) / 2)),
  '42远村实体中心仍在原控制器不可达区');
  assert.equal(world.root.getObjectByName('distant-village').userData.cameraObstacle, false);
  const movingCamera = new THREE.PerspectiveCamera(), movingControls = { target: new THREE.Vector3(), autoRotate: false };
  const continuousWalk = new proposedWalkModule.WalkControls(movingCamera, movingControls, () => false, () => false,
    () => {}, () => [world.groundHeight(movingCamera.position.x, movingCamera.position.z) + .9,
      world.groundHeight(movingCamera.position.x, movingCamera.position.z) + 4.3]);
  continuousWalk.setExteriorObstacles(world.walkObstacles);
  movingCamera.position.copy(segments[0]);
  movingCamera.position.y = world.groundHeight(movingCamera.position.x, movingCamera.position.z) + 1.65;
  continuousWalk.setIntent('forward', true);
  let continuousFrames = 0, maxContinuousCameraCorrection = 0, minimumRelativeHeight = Infinity, maximumRelativeHeight = -Infinity;
  const continuousPositions = [movingCamera.position.toArray()];
  for (const target of segments.slice(1)) {
    const goal = target.clone(); goal.y = world.groundHeight(goal.x, goal.z) + 1.65;
    let frames = 0;
    while (movingCamera.position.distanceTo(goal) > .004 && frames++ < 160) {
      movingControls.target.copy(goal); movingCamera.lookAt(goal); movingCamera.updateMatrixWorld(true);
      const from = movingCamera.position.clone(), distance = from.distanceTo(goal);
      continuousWalk.update(Math.min(.05, distance / 2.2));
      const desired = movingCamera.position.clone();
      desired.y = Math.max(desired.y, world.groundHeight(desired.x, desired.z) + .6);
      const safe = collision.constrainCameraMove(from, desired, boxes, .23);
      maxContinuousCameraCorrection = Math.max(maxContinuousCameraCorrection, safe.distanceTo(desired));
      movingControls.target.add(safe.clone().sub(movingCamera.position)); movingCamera.position.copy(safe);
      const relativeHeight = movingCamera.position.y - world.groundHeight(movingCamera.position.x, movingCamera.position.z);
      minimumRelativeHeight = Math.min(minimumRelativeHeight, relativeHeight);
      maximumRelativeHeight = Math.max(maximumRelativeHeight, relativeHeight);
      assert(relativeHeight >= .9 - 1e-6 && relativeHeight <= 4.3 + 1e-6, '原地面相对高度范围保持');
      assert(movingCamera.position.z >= -23 && Math.abs(movingCamera.position.x) <= 22 && movingCamera.position.z <= 25);
      assert(from.distanceTo(movingCamera.position) <= .111, '镜头只由真实逐帧行走移动');
      continuousFrames++;
    }
    assert(frames < 160, '真实连续行走必须到达每个路尾/门前目标');
    continuousPositions.push(movingCamera.position.toArray());
  }
  assert(movingCamera.position.distanceTo(safeDoorApproach) < .004);
  const accessibleNearHouseSweeps = [1, 2].map(index => {
    const cabin = world.root.getObjectByName(`neighbour-house-${index}`);
    const from = cabin.localToWorld(new THREE.Vector3(0, 0, 4));
    from.y = world.groundHeight(from.x, from.z) + 1.65;
    const attempted = cabin.localToWorld(new THREE.Vector3(0, 0, 2.04)); attempted.y = from.y;
    const stopped = collision.constrainCameraMove(from, attempted, boxes, .23);
    assert(stopped.distanceTo(attempted) > .3, '新增可达区的近邻实体墙仍须由完整场景相机碰撞保护');
    const meshBoxes = [];
    cabin.traverse(object => {
      if (!object.isMesh) return;
      object.geometry.computeBoundingBox(); meshBoxes.push(object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld));
    });
    assert(meshBoxes.every(box => boxes.some(candidate => candidate.equals(box))), '全部近邻实体mesh的相机盒保持');
    return { name: cabin.name, from: from.toArray(), attempted: attempted.toArray(), stopped: stopped.toArray(),
      stoppedDistanceM: stopped.distanceTo(attempted), actualMeshBoxes: meshBoxes.length, allIncluded: true };
  });
  continuousWalk.dispose();
  proposedWalk.dispose();
  console.log(JSON.stringify({ ok: true, candidate: '近邻雪路穿过既有WASD北界，形成可见但不能继续行走的路尾',
    inspectedImage: 'docs/exploration/evidence/west-trail-after.jpg',
    actualPathRows: points.length, boundaryZ: -16, crossing: crossing.toArray(), crossingIndex,
    firstOutsideRow: b.toArray(), endpoint: endpoint.toArray(), totalLengthXZ, blockedTailLengthXZ,
    blockedTailFraction: blockedTailLengthXZ / totalLengthXZ, outsideRows: points.filter(p => p.z < -16).length,
    crossingBeforeAllowed: true, crossingAfterAllowed: false, cameraCrossingError: safe.distanceTo(eyeAfter),
    realWalkUpdateMoved: updateMoved, realWalkUpdatePosition: resultingPosition,
    secondHomeDoor: door.toArray(), secondHomeDoorstep: doorstep.toArray(),
    endpointToDoorstepXZ: Math.hypot(endpoint.x - doorstep.x, endpoint.z - doorstep.z),
    crossingToDoorstepXZ: Math.hypot(crossing.x - doorstep.x, crossing.z - doorstep.z),
    homes, oldNearestNeighbourReachableByWalking: false, productionNearestNeighbourDoorfrontReachable: true,
    proposedBounds, proposedBoundsMethod: '仅延长北界，容纳完整相机碰撞允许的第2屋门前点，留5厘米并向外取整到0.1米；非数学全局最优',
    proposedCameraEyeBounds: [.9, 4.3], requestedDoorApproach: requestedDoorApproach.toArray(),
    safeDoorApproach: safeDoorApproach.toArray(), safeDoorApproachDistanceToDoorXZ: Math.hypot(
      safeDoorApproach.x - door.x, safeDoorApproach.z - door.z),
    proposedTailAndDoorApproachPoints: segments.length, proposedAllowedPoints, cameraMaxRouteError,
    nearIntersections, distantIntersections,
    distantIntersectionCount: distantIntersections.filter(site => site.intersects).length,
    closestDistantClearanceXZ: Math.min(...distantIntersections.map(site => site.clearanceToBoundsXZ)),
    actualHouseWallStop: wallStop.toArray(), attemptedInsideWall: insideWall.toArray(), blockedByMesh,
    wallStopDistanceToAttemptM: wallStop.distanceTo(insideWall),
    actualNearHouseCameraBoxesIncluded: homeMeshRecords.every(({ box }) => boxes.some(candidate => candidate.equals(box))),
    accessibleNearHouseSweeps,
    continuousWalk: { frames: continuousFrames, positions: continuousPositions, minimumRelativeHeight,
      maximumRelativeHeight, maxContinuousCameraCorrection, actualProductionSource: true, oldNegativePreserved: true,
      outdoorOtherBoundsPreserved: true, indoorBoundsPreserved: true, originalTreeAndChaletWalkBlockersPreserved: true,
      allDistantHouseCentersUnwalkable: true, originalRelativeEyeHeightBounds: [.9, 4.3] },
    cameraObstacleBoxes: boxes.length, implemented: true, oldBaselineMethod: '仅将实际生产北界-23还原为-16的内存源码，保留全部同期修改',
    completeLandscapeConstructions: 1,
    sourceSha256: Object.fromEntries(['src/lib/scene/exterior/Neighbourhood.ts', 'src/lib/scene/exterior/DistantVillage.ts',
      'src/lib/scene/WalkControls.ts'].map(path => [path, crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex')])) }, null, 2));
  walk.dispose();
})().catch(error => { console.error(error); process.exitCode = 1; });
