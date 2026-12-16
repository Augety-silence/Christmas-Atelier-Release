const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const landscapePath = 'src/lib/scene/landscape.ts', production = fs.readFileSync(landscapePath, 'utf8');
  const oldSource = production.replace('  clearNeighbourTrail(forest, trunks, root, groundHeight);\n', '');
  const reference = {}, noise = await import('three/examples/jsm/math/ImprovedNoise.js');
  vm.runInNewContext(ts.transpileModule(oldSource,
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: reference, Float32Array, Uint8Array, Uint16Array, Uint32Array, require: name => name === 'three' ? THREE
    : name.endsWith('/ImprovedNoise.js') ? noise : load(path.resolve(path.dirname(landscapePath), name + '.ts')) });
  const world = reference.createLandscape();
  // 保持engine的院落碰撞语义：礼物与树使用整体盒，门叶独立动态盒。
  const gifts = new (load('src/lib/scene/GiftBoxes.ts').GiftBoxes)({ loadAssets: false });
  gifts.items.forEach(item => { item.root.userData.cameraObstacle = false; }); world.root.add(gifts.root);
  const tree = load('src/lib/scene/tree.ts').createTree(false);
  const lanternModule = {}, worldSource = fs.readFileSync('src/lib/scene/world.ts', 'utf8');
  const lanternSource = worldSource.slice(worldSource.indexOf('function lantern('), worldSource.indexOf('export function createWorld'));
  vm.runInNewContext(ts.transpileModule(lanternSource + '\nexports.lantern=lantern;',
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: lanternModule, THREE, createCandle: load('src/lib/scene/props/Candle.ts').createCandle });
  const left = lanternModule.lantern('left-lantern'), right = lanternModule.lantern('right-lantern');
  left.root.position.set(-3.8, -.04, 1.1); right.root.position.set(3.8, -.04, 1.1); world.root.add(left.root, right.root);
  world.chalet.door.leaf.userData.cameraObstacle = false; world.root.updateMatrixWorld(true); tree.root.updateMatrixWorld(true);
  const collision = load('src/lib/scene/CameraCollision.ts'), boxes = collision.cameraObstacleBoxes(world.root);
  const extra = [{ name: 'chalet-door-leaf', object: world.chalet.door.leaf },
    ...gifts.items.map((item, i) => ({ name: `gift-whole-${i}`, object: item.root })), { name: 'christmas-tree-whole', object: tree.root }];
  extra.forEach(({ object }) => boxes.push(new THREE.Box3().setFromObject(object)));
  const key = box => [...box.min.toArray(), ...box.max.toArray()].map(v => v.toPrecision(15)).join(',');
  const provenance = new Map(), boxKeys = new Set(boxes.map(key)), matrix = new THREE.Matrix4();
  const register = (box, record) => { const k = key(box); if (!boxKeys.has(k)) return;
    if (!provenance.has(k)) provenance.set(k, []); provenance.get(k).push(record); };
  world.root.traverse(object => {
    if (!object.isMesh) return; object.geometry.computeBoundingBox();
    const chain = []; for (let parent = object; parent; parent = parent.parent) if (parent.name) chain.push(parent.name);
    if (object.isInstancedMesh) for (let i = 0; i < object.count; i++) {
      object.getMatrixAt(i, matrix); register(object.geometry.boundingBox.clone().applyMatrix4(matrix.clone().premultiply(object.matrixWorld)),
        { name: object.name, chain, instance: i });
    } else register(object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld), { name: object.name, chain });
  });
  extra.forEach(({ object, name }) => register(new THREE.Box3().setFromObject(object), { name, whole: true }));
  const walkModule = {}, document = { hidden: false, activeElement: null, querySelector: () => null,
    addEventListener() {}, removeEventListener() {} }, window = { addEventListener() {}, removeEventListener() {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/WalkControls.ts', 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: walkModule, document, window, require: () => THREE });
  const camera = new THREE.PerspectiveCamera(), controls = { target: new THREE.Vector3() };
  const walk = new walkModule.WalkControls(camera, controls, () => false, () => false); walk.setExteriorObstacles(world.walkObstacles);
  const neighbour = world.root.getObjectByName('neighbour-snow-footpath').geometry.attributes.position;
  const neighbourPoints = Array.from({ length: 47 }, (_, i) => new THREE.Vector3().fromBufferAttribute(neighbour, i * 2)
    .add(new THREE.Vector3().fromBufferAttribute(neighbour, i * 2 + 1)).multiplyScalar(.5));
  const exploration = world.root.getObjectByName('exploration-two-bank-walking-trails').geometry.attributes.position;
  const trail = part => Array.from({ length: 65 }, (_, row) => new THREE.Vector3().fromBufferAttribute(exploration, part * 325 + row * 5 + 2));
  const east = trail(0), west = trail(1), cabin = trail(2);
  const connector = Array.from({ length: 33 }, (_, i) => neighbourPoints[0].clone().lerp(cabin[0], i / 32));
  const bridge = Array.from({ length: 65 }, (_, i) => {
    const p = world.exploration.bridge.toWorld(-2.5 + i / 64 * 5, 0); return new THREE.Vector3(p.x, 0, p.z);
  });
  const routes = [{ name: 'near-neighbour-inner-return', points: neighbourPoints }, { name: 'neighbour-to-main-porch', points: connector },
    { name: 'main-porch-to-creek-east', points: cabin }, { name: 'creek-east-trail', points: east },
    { name: 'bridge-centre', points: bridge }, { name: 'west-creek-trail', points: west }];
  const traces = [], witnesses = [];
  for (const route of routes) for (const height of [.6, .9, 1.65, 4.3]) for (const reversed of [false, true]) {
    const points = reversed ? [...route.points].reverse() : route.points;
    let cameraBlocked = 0, walkBlocked = 0, maxCorrection = 0, first = null;
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1].clone(), desired = points[i].clone();
      from.y = world.groundHeight(from.x, from.z) + height; desired.y = world.groundHeight(desired.x, desired.z) + height;
      const result = collision.constrainCameraMove(from, desired, boxes, .23), correction = result.distanceTo(desired);
      const allowed = walk.canWalk(desired.x, desired.z);
      if (!allowed) walkBlocked++;
      if (correction > .005) {
        cameraBlocked++; maxCorrection = Math.max(maxCorrection, correction);
        if (!first) {
          const individual = boxes.map(box => ({ box, error: collision.constrainCameraMove(from, desired, [box], .23).distanceTo(desired) }))
            .filter(record => record.error > .005).sort((a, b) => b.error - a.error).slice(0, 5);
          first = { route: route.name, height, reversed, segment: i, from: from.toArray(), desired: desired.toArray(),
            corrected: result.toArray(), correction, walkAllowsDestination: allowed,
            obstacles: individual.map(({ box, error }) => ({ error, min: box.min.toArray(), max: box.max.toArray(),
              sources: provenance.get(key(box)) ?? [] })) };
          witnesses.push(first);
        }
      }
    }
    traces.push({ name: route.name, height, reversed, segments: points.length - 1, cameraBlocked, walkBlocked, maxCorrection });
  }
  assert.equal(traces.length, 48);
  const returnWitness = witnesses.find(record => record.route === 'near-neighbour-inner-return'
    && record.height === 1.65 && record.reversed);
  assert(returnWitness?.obstacles[0]?.sources.some(source => source.name === 'landscape-frosted-firs' && source.instance === 57));
  const culpritBox = new THREE.Box3(new THREE.Vector3(...returnWitness.obstacles[0].min), new THREE.Vector3(...returnWitness.obstacles[0].max));
  const withoutCulprit = boxes.filter(box => key(box) !== key(culpritBox));
  const reproduce = activeBoxes => {
    const moving = new THREE.PerspectiveCamera(), orbit = { target: new THREE.Vector3(), autoRotate: false };
    const movement = new walkModule.WalkControls(moving, orbit, () => false, () => false, () => {},
      () => [world.groundHeight(moving.position.x, moving.position.z) + .9,
        world.groundHeight(moving.position.x, moving.position.z) + 4.3]);
    movement.setExteriorObstacles(world.walkObstacles);
    moving.position.fromArray(returnWitness.from);
    const goal = new THREE.Vector3(...returnWitness.desired); movement.setIntent('forward', true);
    let clippedFrames = 0, frames = 0;
    while (moving.position.distanceTo(goal) > .003 && frames++ < 40) {
      orbit.target.copy(goal); moving.lookAt(goal); moving.updateMatrixWorld(true);
      const from = moving.position.clone(); movement.update(Math.min(.05, from.distanceTo(goal) / 2.2));
      const desired = moving.position.clone(); desired.y = Math.max(desired.y, world.groundHeight(desired.x, desired.z) + .6);
      const safe = collision.constrainCameraMove(from, desired, activeBoxes, .23);
      if (safe.distanceTo(desired) > .005) clippedFrames++;
      orbit.target.add(safe.clone().sub(moving.position)); moving.position.copy(safe);
    }
    const result = { frames, clippedFrames, final: moving.position.toArray(), distanceToGoal: moving.position.distanceTo(goal),
      endpointWalkAllowed: movement.canWalk(goal.x, goal.z), relativeHeight: moving.position.y - world.groundHeight(moving.position.x, moving.position.z) };
    movement.dispose(); return result;
  };
  const actualReturn = reproduce(boxes), counterfactualReturn = reproduce(withoutCulprit);
  assert(actualReturn.distanceToGoal > .1, '真实controller回程必须复现树冠代理卡住');
  assert(counterfactualReturn.distanceToGoal < .003, '仅内存移除树57代理后同一真实controller段到达，确认因果');
  console.log(JSON.stringify({ ok: true, scope: '新北界路尾与42远村表不重复；仅原北界内近邻回程、主屋连接、溪桥与三路接缝',
    cameraBoxes: boxes.length, actualEngineYardGeometryIncluded: true, giftsAssetsLoaded: false, treeCompact: false,
    heights: { .6: 'engine最低地面兜底', .9: '手动行走相对地面最低高度', 1.65: '通常眼高', 4.3: '手动行走相对地面最高高度' },
    traces, witnesses, actualReturn, counterfactualReturn, culprit: { name: 'landscape-frosted-firs', instance: 57,
      bounds: { min: culpritBox.min.toArray(), max: culpritBox.max.toArray() },
      counterfactual: '仅在独立fixture内删除一个相机盒，非生产修改或建议移除碰撞' },
    implementation: false, historicalBeforeNeighbourTrailClearance: true,
    referenceMethod: '仅从当前生产源码移除近邻净空调用，保留原西岸及所有其他修改，明确复现旧57缺陷', completeLandscapeConstructions: 1,
    limit: '相机盒是真实物理代理；没有新浏览器画面，不能把透明针叶的代理命中直接说成像素遮挡。',
    sources: ['src/lib/scene/WalkControls.ts', 'src/lib/scene/CameraCollision.ts', 'src/lib/scene/engine.ts'] }, null, 2));
  walk.dispose();
})().catch(error => { console.error(error); process.exitCode = 1; });
