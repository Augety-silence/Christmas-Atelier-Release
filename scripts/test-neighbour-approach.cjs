const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const landscapePath = 'src/lib/scene/landscape.ts', nearPath = 'src/lib/scene/exterior/Neighbourhood.ts';
  const landscapeSource = fs.readFileSync(landscapePath, 'utf8'), nearSource = fs.readFileSync(nearPath, 'utf8');
  const refineCall = '  refineNeighbourApproachGeometry(pathGeometry, groundHeight);\n';
  const stoneCall = '  clearNeighbourTrailStones(rocks, root, groundHeight);\n';
  const openingCall = "  openNeighbourTrailFence(posts, rails, root.getObjectByName('neighbour-snow-footpath') as THREE.Mesh<THREE.BufferGeometry>);\n";
  assert(nearSource.includes(refineCall) && landscapeSource.includes(stoneCall) && landscapeSource.includes(openingCall),
    '必须直接测试真实生产分叉、散石净空、实体开口');
  const world = load(landscapePath).createLandscape(), noise = await import('three/examples/jsm/math/ImprovedNoise.js');
  const compile = (file, source, overrides = new Map()) => {
    const exports = {};
    vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    } }).outputText, { exports, Float32Array, Uint8Array, Uint16Array, Uint32Array, require: name => {
      if (name === 'three') return THREE;
      if (name.endsWith('/ImprovedNoise.js')) return noise;
      const target = path.resolve(path.dirname(file), name + '.ts');
      return overrides.get(target) ?? load(target);
    } });
    return exports;
  };
  // 同版本源仅移除三个新增调用，保留原西岸净空、原近邻三树修复及其它模型。
  const oldNear = compile(nearPath, nearSource.replace(refineCall, ''));
  const before = compile(landscapePath, landscapeSource.replace(stoneCall, '').replace(openingCall, ''),
    new Map([[path.resolve(nearPath), oldNear]])).createLandscape();
  const find = (w, name) => w.root.getObjectByName(name);
  const trail = find(world, 'neighbour-snow-footpath'), oldTrail = find(before, trail.name);
  const hash = a => crypto.createHash('sha256').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex');
  const p = trail.geometry.attributes.position, oldP = oldTrail.geometry.attributes.position;
  assert.equal(p.count, 130); assert.equal(trail.geometry.index.count, oldTrail.geometry.index.count);
  assert.equal(hash(p.array.subarray(16 * 6)), hash(oldP.array.subarray(16 * 6)), '原row16两侧及全部尾段位置逐字节保持');
  assert.equal(hash(trail.geometry.attributes.normal.array.subarray(17 * 6)),
    hash(oldTrail.geometry.attributes.normal.array.subarray(17 * 6)), '原row17之后的法线逐字节保持');
  assert.equal(hash(trail.geometry.attributes.uv.array), hash(oldTrail.geometry.attributes.uv.array));
  assert.equal(hash(trail.geometry.index.array), hash(oldTrail.geometry.index.array));
  assert.notEqual(hash(p.array.subarray(0, 16 * 6)), hash(oldP.array.subarray(0, 16 * 6)));
  const approach = load('src/lib/scene/exterior/NeighbourApproach.ts');
  const join = approach.readNeighbourApproachJoin(trail.geometry), curve = approach.createNeighbourApproachCurve(join);
  const lastCurve = curve.curves.at(-1), analyticEndTangent = lastCurve.v3.clone().sub(lastCurve.v2).normalize();
  assert(analyticEndTangent.dot(join.tangent) > 1 - 1e-12, '新Bezier解析末端与原第二点跨向匹配');
  assert(curve.getTangentAt(1).dot(join.tangent) > 1 - 1e-6, 'Three.js有限差分切线与解析末端一致');
  const fork = world.exploration.cabinTrail.getPoint(.2), start = curve.getPointAt(0);
  assert(Math.hypot(fork.x - start.x, fork.z - start.z) < 1e-8, '分叉共用原门廊到溪桥的第二控制点');
  assert.deepEqual(world.walkObstacles, before.walkObstacles, '原人物与桥岸碰撞接口保持');
  const posts = find(world, 'landscape-fence-posts'), oldPosts = find(before, posts.name);
  const rails = posts.parent.children.find(object => object.isInstancedMesh && object !== posts);
  const oldRails = oldPosts.parent.children.find(object => object.isInstancedMesh && object !== oldPosts);
  const opening = posts.parent.userData.neighbourTrailOpening;
  assert(opening && opening.removedPosts.length > 0 && opening.removedRails.length > 0);
  assert.equal(posts.count, 19, '最终实体开口严格保留19根原柱');
  assert.equal(rails.count, 32, '最终实体开口严格保留32根原横杆');
  assert.equal(load('src/lib/scene/exterior/NeighbourTrailOpening.ts').openNeighbourTrailFence(posts, rails, trail), opening);
  const matrix = new THREE.Matrix4(), oldMatrix = new THREE.Matrix4();
  for (const [mesh, old, indices] of [[posts, oldPosts, opening.retainedPosts], [rails, oldRails, opening.retainedRails]])
    indices.forEach((index, retained) => {
      mesh.getMatrixAt(retained, matrix); old.getMatrixAt(index, oldMatrix);
      assert.deepEqual(matrix.toArray(), oldMatrix.toArray(), '所有保留围栏实例矩阵保持');
    });
  const endpoints = opening.endCentres.map(v => v[0]).sort((a, b) => a - b);
  assert(Math.abs(endpoints[0] - 10.3) < 1e-5 && Math.abs(endpoints.at(-1) - 13) < 1e-5,
    JSON.stringify({message:'实际保留端柱形成2.7米开口',endpoints}));
  const stones = find(world, 'landscape-snow-side-stones'), oldStones = find(before, stones.name);
  const stoneState = stones.userData.neighbourTrailClearance;
  assert(stoneState?.moves.length > 0);
  const movedStones = new Set(stoneState.moves.map(move => move.index));
  for (let i = 0; i < stones.count; i++) {
    stones.getMatrixAt(i, matrix); oldStones.getMatrixAt(i, oldMatrix);
    for (const index of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 15]) assert.equal(matrix.elements[index], oldMatrix.elements[index]);
    if (!movedStones.has(i)) assert.deepEqual(matrix.toArray(), oldMatrix.toArray());
    else {
      const embeddedBefore = oldMatrix.elements[13] - before.groundHeight(oldMatrix.elements[12], oldMatrix.elements[14]);
      const embeddedAfter = matrix.elements[13] - world.groundHeight(matrix.elements[12], matrix.elements[14]);
      assert(Math.abs(embeddedAfter - embeddedBefore) < 1e-7, '移动原散石保留埋雪深度并由真实三角地面承托');
    }
  }
  assert.equal(hash(stones.geometry.attributes.position.array), hash(oldStones.geometry.attributes.position.array));
  const forest = find(world, 'landscape-frosted-firs'), oldForest = find(before, forest.name);
  const trunks = find(world, 'landscape-fir-trunks'), oldTrunks = find(before, trunks.name);
  const movedTrees = [];
  for (let i = 0; i < forest.count; i++) {
    forest.getMatrixAt(i, matrix); oldForest.getMatrixAt(i, oldMatrix);
    if (hash(forest.instanceMatrix.array.subarray(i*16, i*16+16)) === hash(oldForest.instanceMatrix.array.subarray(i*16, i*16+16))) continue;
    for (const index of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 15]) assert.equal(matrix.elements[index], oldMatrix.elements[index]);
    const dx = matrix.elements[12] - oldMatrix.elements[12], dz = matrix.elements[14] - oldMatrix.elements[14];
    trunks.getMatrixAt(i, matrix); oldTrunks.getMatrixAt(i, oldMatrix);
    assert(Math.abs(matrix.elements[12] - oldMatrix.elements[12] - dx) < 1e-7);
    assert(Math.abs(matrix.elements[14] - oldMatrix.elements[14] - dz) < 1e-7);
    movedTrees.push({ index: i, dx, dz });
  }
  assert.deepEqual(movedTrees.map(move => move.index), [14], '仅新增连接段侵入树14移动，原3树及西岸2树保持');
  const rootContact = find(world, 'forest-root-soft-contact-shadows').userData.forestRootContact;
  assert.equal(rootContact.roots.length, trunks.count);
  for (const root of rootContact.roots) {
    trunks.getMatrixAt(root.instance, matrix);
    assert(Math.abs(root.base[0] - matrix.elements[12]) < 1e-7 && Math.abs(root.base[2] - matrix.elements[14]) < 1e-7,
      '实际根影在全部移树后生成并跟随同号树干');
  }
  const { cameraObstacleBoxes, constrainCameraMove } = load('src/lib/scene/CameraCollision.ts');
  const gifts = new (load('src/lib/scene/GiftBoxes.ts').GiftBoxes)({ loadAssets: false });
  const tree = load('src/lib/scene/tree.ts').createTree(false), treeBox = new THREE.Box3().setFromObject(tree.root);
  const lanternExports = {}, worldSource = fs.readFileSync('src/lib/scene/world.ts', 'utf8');
  vm.runInNewContext(ts.transpileModule(worldSource.slice(worldSource.indexOf('function lantern('), worldSource.indexOf('export function createWorld'))
    + '\nexports.lantern=lantern;', { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: lanternExports, THREE, createCandle: load('src/lib/scene/props/Candle.ts').createCandle });
  const lanterns = [lanternExports.lantern('left-lantern'), lanternExports.lantern('right-lantern')];
  lanterns[0].root.position.set(-3.8, -.04, 1.1); lanterns[1].root.position.set(3.8, -.04, 1.1);
  const extra = [treeBox, ...gifts.items.map(item => new THREE.Box3().setFromObject(item.root)),
    ...lanterns.flatMap(item => cameraObstacleBoxes(item.root))];
  const boxes = [...cameraObstacleBoxes(world.root), ...extra], oldBoxes = [...cameraObstacleBoxes(before.root), ...extra];
  const walkExports = {}, document = { hidden: false, activeElement: null, querySelector: () => null,
    addEventListener() {}, removeEventListener() {} }, window = { addEventListener() {}, removeEventListener() {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/WalkControls.ts', 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: walkExports, document, window, require: () => THREE });
  const lane = (attribute, side) => Array.from({ length: 65 }, (_, row) => {
    const a = new THREE.Vector3().fromBufferAttribute(attribute, row * 2), b = new THREE.Vector3().fromBufferAttribute(attribute, row * 2 + 1);
    return side === 0 ? a.add(b).multiplyScalar(.5) : side < 0 ? a : b;
  });
  const dense = side => Array.from({ length: 257 }, (_, row) => {
    const t = row / 256, point = curve.getPointAt(t), tangent = curve.getTangentAt(t), width = .34 + Math.sin(t * .25 * Math.PI) * .14;
    return new THREE.Vector3(point.x - tangent.z * width * side, 0, point.z + tangent.x * width * side);
  });
  const sweeps = [], continuous = [];
  for (const side of [-1, 0, 1]) for (const height of [.9, 1.65]) for (const reverse of [false, true]) {
    let maximum = 0, checks = 0, first = null;
    for (const points of [lane(p, side), dense(side)]) {
      if (reverse) points.reverse();
      for (let row = 1; row < points.length; row++) {
        const from = points[row - 1].clone(), desired = points[row].clone();
        from.y = world.groundHeight(from.x, from.z) + height; desired.y = world.groundHeight(desired.x, desired.z) + height;
        const error = constrainCameraMove(from, desired, boxes, .23).distanceTo(desired);
        maximum = Math.max(maximum, error); checks++;
        if (error > .005 && !first) first = { row, from: from.toArray(), desired: desired.toArray(), error };
        assert(walkExports.canWalkAt(desired.x, desired.z, false, [{ minX:-2.1,maxX:2.1,minZ:-1.9,maxZ:2.15 },
          { minX:2.35,maxX:8.95,minZ:-8,maxZ:-2.2 }, ...world.walkObstacles]), '实际全路人物盒必须净空');
      }
    }
    sweeps.push({ side, height, reverse, maximum, checks, first });
    assert(maximum < 1e-6, JSON.stringify({ message: '最终同图完整相机盒必须通过', ...sweeps.at(-1) }));
    const points = lane(p, side); if (reverse) points.reverse();
    const camera = new THREE.PerspectiveCamera(), controls = { target: new THREE.Vector3(), autoRotate: false };
    const walk = new walkExports.WalkControls(camera, controls, () => false, () => false, () => {},
      () => [world.groundHeight(camera.position.x, camera.position.z) + .9, world.groundHeight(camera.position.x, camera.position.z) + 4.3]);
    walk.setExteriorObstacles(world.walkObstacles); camera.position.copy(points[0]);
    camera.position.y = world.groundHeight(camera.position.x, camera.position.z) + height; walk.setIntent('forward', true);
    let frames = 0, maximumCorrection = 0;
    for (const point of points.slice(1)) {
      const goal = point.clone(); goal.y = world.groundHeight(goal.x, goal.z) + height; let attempts = 0;
      while (camera.position.distanceTo(goal) > .004 && attempts++ < 120) {
        controls.target.copy(goal); camera.lookAt(goal); camera.updateMatrixWorld(true);
        const from = camera.position.clone(); walk.update(Math.min(.05, from.distanceTo(goal) / 2.2));
        const desired = camera.position.clone(), safe = constrainCameraMove(from, desired, boxes, .23);
        maximumCorrection = Math.max(maximumCorrection, safe.distanceTo(desired));
        controls.target.add(safe.clone().sub(camera.position)); camera.position.copy(safe); frames++;
      }
      assert(attempts < 120, JSON.stringify({ message: '真实控制器必须到达每一行', side, height, reverse, goal: goal.toArray(), camera: camera.position.toArray() }));
    }
    assert(maximumCorrection < 1e-6); continuous.push({ side, height, reverse, frames, maximumCorrection, final: camera.position.toArray() }); walk.dispose();
  }
  const negative = (attribute, obstacleBoxes, w) => {
    let maximum = 0, hits = 0, first = null;
    for (const side of [-1, 0, 1]) for (const height of [.9, 1.65]) for (const reverse of [false, true]) {
      const points = lane(attribute, side); if (reverse) points.reverse();
      for (let row = 1; row < points.length; row++) {
        const from = points[row-1].clone(), desired = points[row].clone();
        from.y = w.groundHeight(from.x,from.z)+height; desired.y = w.groundHeight(desired.x,desired.z)+height;
        const error=constrainCameraMove(from,desired,obstacleBoxes,.23).distanceTo(desired);
        maximum=Math.max(maximum,error);if(error>.005){hits++;if(!first)first={side,height,reverse,row,from:from.toArray(),desired:desired.toArray(),error};}
      }
    }
    return {maximum,hits,first};
  };
  const oldRouteNegative = negative(oldP, oldBoxes, before);
  const oldFenceNegative = negative(p, cameraObstacleBoxes(oldPosts.parent), world);
  const oldStoneNegative = negative(p, cameraObstacleBoxes(oldStones), world);
  for(const record of [oldRouteNegative,oldFenceNegative,oldStoneNegative])assert(record.maximum>.05&&record.hits>0,'旧路线/围栏/散石负例必须真实复现');
  const report = { ok: true, productionLayout: true, cameraRadius:.23, fullCameraBoxes:boxes.length, heights:[.9,1.65],
    flightHeightExcluded:4.3, start:start.toArray(), forkUsesOriginalCabinTrail:true, join:join.centre.toArray(), joinTangent:join.tangent.toArray(),
    curveLength:curve.getLength(), controlPoints:curve.curves.map(c=>[c.v0.toArray(),c.v1.toArray(),c.v2.toArray(),c.v3.toArray()]),
    modifiedRows:[0,15], unchangedPositionRows:[16,64], unchangedNormalRows:[17,64], uvAndIndicesUnchanged:true,
    actualOpening:{endpoints,posts:posts.count,rails:rails.count,removedPosts:opening.removedPosts,removedRails:opening.removedRails},
    stoneMoves:stoneState.moves,movedTrees,rootContactAfterTreeMoves:true,sweeps,continuous,
    negative:{oldRoute:oldRouteNegative,oldFence:oldFenceNegative,oldStones:oldStoneNegative},browser:false };
  fs.writeFileSync('docs/exploration/neighbour-approach-qa.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
