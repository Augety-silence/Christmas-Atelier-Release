// 历史候选探索；最终真实生产验证使用 test-neighbour-approach.cjs。
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader(), world = load('src/lib/scene/landscape.ts').createLandscape();
  const { cameraObstacleBoxes, constrainCameraMove } = load('src/lib/scene/CameraCollision.ts');
  const allBoxes = cameraObstacleBoxes(world.root), posts = world.root.getObjectByName('landscape-fence-posts');
  const rails = posts.parent.children.find(object => object.isInstancedMesh && object !== posts);
  const key = box => [...box.min.toArray(), ...box.max.toArray()].map(v => v.toPrecision(15)).join(',');
  const matrix = new THREE.Matrix4();
  const provenance = new Map();
  world.root.traverse(object => {
    if (!object.isMesh) return;
    object.geometry.computeBoundingBox();
    if (!object.geometry.boundingBox) return;
    for (let index = 0; index < (object.isInstancedMesh ? object.count : 1); index++) {
      const transform = object.matrixWorld.clone();
      if (object.isInstancedMesh) { object.getMatrixAt(index, matrix); transform.multiply(matrix); }
      const box = object.geometry.boundingBox.clone().applyMatrix4(transform);
      provenance.set(key(box), { name: object.name, parent: object.parent?.name, index: object.isInstancedMesh ? index : undefined });
    }
  });
  const records = mesh => { mesh.geometry.computeBoundingBox(); return Array.from({ length: mesh.count }, (_, index) => {
    mesh.getMatrixAt(index, matrix); const box = mesh.geometry.boundingBox.clone().applyMatrix4(matrix.clone().premultiply(mesh.matrixWorld));
    return { index, matrix: matrix.toArray(), centre: new THREE.Vector3().setFromMatrixPosition(matrix).toArray(), box, key: key(box) };
  }); };
  const postRecords = records(posts), railRecords = records(rails);
  const position = world.root.getObjectByName('neighbour-snow-footpath').geometry.attributes.position;
  const lane = side => Array.from({ length: 65 }, (_, row) => {
    const a = new THREE.Vector3().fromBufferAttribute(position, row * 2), b = new THREE.Vector3().fromBufferAttribute(position, row * 2 + 1);
    return side === 0 ? a.add(b).multiplyScalar(.5) : side < 0 ? a : b;
  });
  const candidates = [];
  for (const [name, left, right] of [['two-spans-11.2-to-13', 11.2, 13], ['two-spans-10.3-to-12.1', 10.3, 12.1],
    ['three-spans-10.3-to-13', 10.3, 13], ['three-spans-11.2-to-13.9', 11.2, 13.9]]) {
    const removedPosts = postRecords.filter(record => record.centre[0] > left + .1 && record.centre[0] < right - .1);
    const removedRails = railRecords.filter(record => record.centre[0] > left + .1 && record.centre[0] < right - .1);
    const removed = new Set([...removedPosts, ...removedRails].map(record => record.key)), boxes = allBoxes.filter(box => !removed.has(key(box)));
    const traces = [], witnesses = [];
    for (const side of [-1, 0, 1]) for (const height of [.6, .9, 1.65, 4.3]) for (const reverse of [false, true]) {
      const points = lane(side).slice(12, 25); if (reverse) points.reverse();
      let hits = 0, maxCorrection = 0;
      for (let i = 1; i < points.length; i++) {
        const from = points[i - 1].clone(), desired = points[i].clone();
        from.y = world.groundHeight(from.x, from.z) + height; desired.y = world.groundHeight(desired.x, desired.z) + height;
        const safe = constrainCameraMove(from, desired, boxes, .23), error = safe.distanceTo(desired);
        if (error > .005) {
          hits++; maxCorrection = Math.max(maxCorrection, error);
          if (witnesses.length < 8) witnesses.push({ side, height, reverse, from: from.toArray(), desired: desired.toArray(), safe: safe.toArray(), error });
        }
      }
      traces.push({ side, height, reverse, hits, maxCorrection });
    }
    const endpointPosts = postRecords.filter(record => Math.abs(record.centre[0] - left) < .1 || Math.abs(record.centre[0] - right) < .1);
    candidates.push({ name, endpoints: endpointPosts.map(({ index, centre, box }) => ({ index, centre, min: box.min.toArray(), max: box.max.toArray() })),
      removedPostIndices: removedPosts.map(record => record.index), removedRailIndices: removedRails.map(record => record.index),
      rawWidth: right - left, nominalCameraCentreClearWidth: right - left - .136 - .46,
      pass: traces.every(trace => trace.hits === 0), traces, witnesses });
  }
  const front = load('src/lib/scene/exterior/NeighbourApproach.ts').createNeighbourApproachCurve();
  const start = front.curves[0].v0.clone();
  const bodyExports = {}, document = { hidden: false, activeElement: null, querySelector: () => null,
    addEventListener() {}, removeEventListener() {} }, window = { addEventListener() {}, removeEventListener() {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/WalkControls.ts', 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: bodyExports, document, window, require: () => THREE });
  const curveCandidates = [];
  const newLane = (side, samples) => Array.from({ length: samples + 1 }, (_, row) => {
    const t = row / samples, p = front.getPointAt(t), tangent = front.getTangentAt(t), normalWidth = .34 + Math.sin(t * .25 * Math.PI) * .14;
    const width = normalWidth;
    return new THREE.Vector3(p.x - tangent.z * width * side, 0, p.z + tangent.x * width * side);
  });
  const tailBefore = Buffer.from(position.array.buffer, position.array.byteOffset + 17 * 2 * 3 * 4,
    position.array.byteLength - 17 * 2 * 3 * 4).toString('base64');
  load('src/lib/scene/exterior/NeighbourApproach.ts').refineNeighbourApproachGeometry(
    world.root.getObjectByName('neighbour-snow-footpath').geometry, world.groundHeight);
  const tailPreserved = tailBefore === Buffer.from(position.array.buffer, position.array.byteOffset + 17 * 2 * 3 * 4,
    position.array.byteLength - 17 * 2 * 3 * 4).toString('base64');
  const forest = world.root.getObjectByName('landscape-frosted-firs'), trunks = world.root.getObjectByName('landscape-fir-trunks');
  const additionalMoves = load('src/lib/scene/exterior/NeighbourTrailClearance.ts')
    .planNeighbourTrailClearance(forest, trunks, world.root, world.groundHeight);
  const moved = additionalMoves.map(move => {
    forest.getMatrixAt(move.index, matrix); const beforeCrown = matrix.toArray();
    trunks.getMatrixAt(move.index, matrix); const beforeTrunk = matrix.toArray();
    forest.setMatrixAt(move.index, move.crown); trunks.setMatrixAt(move.index, move.trunk);
    return { index: move.index, dx: move.dx, dz: move.dz, distance: move.distance, attempts: move.attempts,
      beforeCrown, beforeTrunk, crown: move.crown.toArray(), trunk: move.trunk.toArray() };
  });
  const replannedBoxes = cameraObstacleBoxes(world.root);
  const stones = world.root.getObjectByName('landscape-snow-side-stones'), stoneRecords = records(stones);
  const stoneIntrusions = [];
  for (const record of stoneRecords) {
    let hits = 0, maximum = 0, first = null;
    for (const side of [-1, 0, 1]) for (const height of [.9, 1.65]) for (const reverse of [false, true]) {
      const paths = [lane(side), newLane(side, 256)]; if (reverse) paths.forEach(points => points.reverse());
      for (const points of paths) for (let row = 1; row < points.length; row++) {
        const from = points[row - 1].clone(), desired = points[row].clone();
        from.y = world.groundHeight(from.x, from.z) + height; desired.y = world.groundHeight(desired.x, desired.z) + height;
        const error = constrainCameraMove(from, desired, [record.box], .23).distanceTo(desired);
        if (error <= .005) continue;
        hits++; maximum = Math.max(maximum, error);
        if (!first) first = { side, height, reverse, row, from: from.toArray(), desired: desired.toArray(), error };
      }
    }
    if (hits) stoneIntrusions.push({ index: record.index, min: record.box.min.toArray(), max: record.box.max.toArray(), hits, maximum, first });
  }
  for (const stoneIsolationFixture of [false, true]) for (const [left, right] of [[11.2, 13], [10.3, 13], [9.4, 13]]) {
    const removed = new Set([...postRecords, ...railRecords].filter(record => record.centre[0] > left + .1 && record.centre[0] < right - .1)
      .map(record => record.key));
    if (stoneIsolationFixture) for (const stone of stoneRecords) if (stoneIntrusions.some(record => record.index === stone.index)) removed.add(stone.key);
    const boxes = replannedBoxes.filter(box => !removed.has(key(box)));
    let hits = 0, normalHits = 0, maxCorrection = 0, walkBlocked = 0, first = null, firstNormal = null;
    const heightHits = { .65: 0, .9: 0, 1.65: 0 };
    for (const side of [-1, 0, 1]) for (const height of [.65, .9, 1.65]) for (const reverse of [false, true]) {
      const coarse = lane(side), dense = newLane(side, 256);
      if (reverse) { coarse.reverse(); dense.reverse(); }
      for (const points of [coarse, dense]) for (let i = 1; i < points.length; i++) {
        const from = points[i - 1].clone(), desired = points[i].clone();
        from.y = world.groundHeight(from.x, from.z) + height; desired.y = world.groundHeight(desired.x, desired.z) + height;
        const safe = constrainCameraMove(from, desired, boxes, .23), error = safe.distanceTo(desired);
        if (!bodyExports.canWalkAt(desired.x, desired.z, false, [{ minX: -2.1, maxX: 2.1, minZ: -1.9, maxZ: 2.15 },
          { minX: 2.35, maxX: 8.95, minZ: -8, maxZ: -2.2 }, ...world.walkObstacles])) walkBlocked++;
        if (error > .005) { hits++; heightHits[height]++; if (height >= .9) normalHits++; maxCorrection = Math.max(maxCorrection, error);
          if (!first) first = { side, height, reverse, i, from: from.toArray(), desired: desired.toArray(), safe: safe.toArray(), error };
          if (!firstNormal && height >= .9) firstNormal = { side, height, reverse, i, from: from.toArray(), desired: desired.toArray(), safe: safe.toArray(), error,
            boxes: boxes.filter(box => constrainCameraMove(from, desired, [box], .23).distanceTo(desired) > .005).map(box => ({ ...provenance.get(key(box)), min: box.min.toArray(), max: box.max.toArray() })) }; }
      }
    }
    curveCandidates.push({ gate: [left, right], stoneIsolationFixture,
      isolatedStoneIndices: stoneIsolationFixture ? stoneIntrusions.map(record => record.index) : [],
      rawWidth: right - left, hits, normalHits, heightHits, maxCorrection, walkBlocked, first, firstNormal,
      frontLength: front.getLength(), pass: normalHits === 0 && walkBlocked === 0 });
  }
  const winner = curveCandidates.find(candidate => candidate.pass), continuous = [];
  if (winner) {
    const [left, right] = winner.gate, removed = new Set([...postRecords, ...railRecords]
      .filter(record => record.centre[0] > left + .1 && record.centre[0] < right - .1).map(record => record.key));
    if (winner.stoneIsolationFixture) for (const stone of stoneRecords) if (stoneIntrusions.some(record => record.index === stone.index)) removed.add(stone.key);
    const boxes = replannedBoxes.filter(box => !removed.has(key(box)));
    for (const height of [.9, 1.65]) for (const reverse of [false, true]) {
      const points = lane(0).slice(0, 17); if (reverse) points.reverse();
      const camera = new THREE.PerspectiveCamera(), controls = { target: new THREE.Vector3(), autoRotate: false };
      const walk = new bodyExports.WalkControls(camera, controls, () => false, () => false, () => {},
        () => [world.groundHeight(camera.position.x, camera.position.z) + .9, world.groundHeight(camera.position.x, camera.position.z) + 4.3]);
      walk.setExteriorObstacles(world.walkObstacles); camera.position.copy(points[0]);
      camera.position.y = world.groundHeight(camera.position.x, camera.position.z) + height; walk.setIntent('forward', true);
      let frames = 0, maximum = 0;
      for (const point of points.slice(1)) {
        const goal = point.clone(); goal.y = world.groundHeight(goal.x, goal.z) + height;
        let attempts = 0;
        while (camera.position.distanceTo(goal) > .004 && attempts++ < 120) {
          controls.target.copy(goal); camera.lookAt(goal); camera.updateMatrixWorld(true);
          const from = camera.position.clone(); walk.update(Math.min(.05, from.distanceTo(goal) / 2.2));
          const desired = camera.position.clone(), safe = constrainCameraMove(from, desired, boxes, .23);
          maximum = Math.max(maximum, safe.distanceTo(desired)); controls.target.add(safe.clone().sub(camera.position)); camera.position.copy(safe); frames++;
        }
        if (attempts >= 120) throw Error('候选真实controller未达到目标');
      }
      continuous.push({ height, reverse, frames, maximum, stoneIsolationFixture: winner.stoneIsolationFixture,
        gate: winner.gate, final: camera.position.toArray() }); walk.dispose();
    }
  }
  const meshes = []; world.chalet.root.traverse(object => { if (object.isMesh) meshes.push(object); });
  const ray = new THREE.Raycaster(); let minimumStepCameraBottomGap = Infinity, maximumStepLift = 0;
  for (const point of newLane(0, 128).slice(0, 33)) {
    ray.set(new THREE.Vector3(point.x, 20, point.z), new THREE.Vector3(0, -1, 0));
    const hit = ray.intersectObjects(meshes, false)[0]; if (!hit) continue;
    const ground = world.groundHeight(point.x, point.z);
    minimumStepCameraBottomGap = Math.min(minimumStepCameraBottomGap, ground + .9 - .23 - hit.point.y);
    maximumStepLift = Math.max(maximumStepLift, hit.point.y - ground);
  }
  const result = { ok: true, candidateOnly: true, candidateGeometryChangedInMemory: true,
    source: '原路局部负例与新分叉全65行Float32路面、256密样本曲线；仅在内存更新前17行、重规划树14与删除候选围栏盒',
    laneWidths: [12, 16, 17, 24].map(row => ({ row, left: lane(-1)[row].toArray(), centre: lane(0)[row].toArray(), right: lane(1)[row].toArray() })),
    physicalPostsAndRails: { posts: postRecords.length, rails: railRecords.length },
    postAtOldStart: { min: [7.613237793372181, .5005999545097353, -1.06519707985657], max: [7.8527467284428, 2.7902000454902653, -.8256881447859515] },
    candidates, curveCandidates, proposedFront: { start: start.toArray(), segments: front.curves.map(curve =>
      [curve.v0.toArray(), curve.v1.toArray(), curve.v2.toArray(), curve.v3.toArray()]),
      originalRows17To64Preserved: tailPreserved, originalSecondCentrePreserved: true, newFirstRows: 17,
      startUsesExistingMainPorchTrailFork: true }, moved, stoneIntrusions,
    continuous, minimumStepCameraBottomGap, maximumStepLift,
    productionModified: false, fullCameraBoxes: allBoxes.length, browser: false };
  console.log(JSON.stringify(result, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
