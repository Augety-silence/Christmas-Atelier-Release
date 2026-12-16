const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const world = load('src/lib/scene/landscape.ts').createLandscape(), addition = world.exploration, bridge = addition.bridge;
  const { cameraObstacleBoxes, constrainCameraMove } = load('src/lib/scene/CameraCollision.ts');
  const { canWalkAt } = load('src/lib/scene/WalkControls.ts');
  const cameraBoxes = cameraObstacleBoxes(addition.root);
  assert.equal(cameraBoxes.length, 96, '实际采集两侧64段护墙与32岸石，不能排除整个组合或合成整桥包围盒');
  const obstacles = world.walkObstacles;
  // 使用真实人物控制器及 engine 注册语句，避免只验证几何数组却遗漏实际接入。
  const engineSource = ts.createSourceFile('engine.ts', fs.readFileSync('src/lib/scene/engine.ts', 'utf8'),
    ts.ScriptTarget.Latest, true);
  const engineClass = engineSource.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'ChristmasScene');
  const setup = engineClass.members.find(ts.isConstructorDeclaration).body.statements.find(node =>
    node.getText(engineSource).startsWith('this.walking.setExteriorObstacles('));
  assert(setup, '实际构造器必须注册宏观世界障碍');
  const eventTarget = { addEventListener() {}, removeEventListener() {} };
  const controlExports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/WalkControls.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: controlExports, require: () => THREE,
    window: eventTarget, document: { ...eventTarget, hidden: false, activeElement: null, querySelector: () => null } });
  const camera = new THREE.PerspectiveCamera();
  const controller = new controlExports.WalkControls(camera, { target: new THREE.Vector3() }, () => false, () => false);
  const probe = { walking: controller, world };
  vm.runInNewContext(`(function () { ${setup.getText(engineSource)} }).call(probe)`, { probe });
  assert.equal(controller.exteriorObstacles.length, 98, '保留树及木屋，并合并96个新实体');
  controller.setExteriorObstacles(obstacles);
  assert.equal(controller.exteriorObstacles.length, 98, '重复注册不累计碰撞盒');
  assert(!controller.canWalk(0, 0) && !controller.canWalk(5, -4), '旧树及木屋仍阻挡行走');
  const bridgeMiddle = bridge.toWorld(0, 0), bridgeWall = bridge.toWorld(0, .975);
  assert(controller.canWalk(bridgeMiddle.x, bridgeMiddle.z), '实际人物控制器可走桥中线');
  assert(!controller.canWalk(bridgeWall.x, bridgeWall.z), '实际人物控制器拒绝实体护墙');
  let cabinRouteSamples = 0;
  for (let i = 0; i <= 128; i++) {
    const p = addition.cabinTrail.getPointAt(i / 128);
    assert(controller.canWalk(p.x, p.z), '实际人物控制器全程可走木屋门廊至原西桥雪路'); cabinRouteSamples++;
  }
  controller.dispose();
  assert(obstacles === addition.walkObstacles && obstacles === addition.root.userData.walkObstacles);
  assert.equal(obstacles.length, cameraBoxes.length);
  for (let i = 0; i < obstacles.length; i++) {
    const b = cameraBoxes[i], o = obstacles[i];
    assert.deepEqual([o.minX, o.maxX, o.minZ, o.maxZ], [b.min.x, b.max.x, b.min.z, b.max.z],
      '行走障碍与实际cameraObstacleBoxes实体采集使用同一体积');
  }
  const proxies = addition.root.getObjectByName('exploration-bridge-parapet-colliders');
  assert(proxies.isInstancedMesh && proxies.count === 64);
  assert.equal(proxies.material.visible, false, '碰撞代理不增加可见绘制');
  assert(proxies.visible && proxies.userData.cameraObstacle === true);
  const visibleMeshes = [];
  addition.root.traverse(mesh => { if (mesh.isMesh && mesh.material.visible) visibleMeshes.push(mesh); });
  assert.equal(visibleMeshes.length, 7);
  const visibleTriangles = visibleMeshes.reduce((sum, mesh) => sum +
    (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3 * (mesh.isInstancedMesh ? mesh.count : 1), 0);
  assert.equal(visibleTriangles, 21456 + 512, '雪路新增512三角，代理仍不增加可见绘制');
  let routeSamples = 0, wallSamples = 0;
  for (let i = 0; i <= 64; i++) {
    const u = (i / 64 * 2 - 1) * 2.45;
    for (const v of [-.6, 0, .6]) {
      const p = bridge.toWorld(u, v); assert(canWalkAt(p.x, p.z, false, obstacles), '桥上三条净宽通路全程可行走'); routeSamples++;
    }
    for (const v of [-.975, .975]) {
      const p = bridge.toWorld(u, v); assert(!canWalkAt(p.x, p.z, false, obstacles), '实际护墙不允许穿行'); wallSamples++;
    }
  }
  const point = (u, v, y) => { const p = bridge.toWorld(u, v); return new THREE.Vector3(p.x, y, p.z); };
  const c = bridge.toWorld(0, 0), y = bridge.height(c.x, c.z) + .22;
  const source = point(0, 0, y), wall = addition.root.getObjectByName('exploration-rounded-stone-bridge-parapets');
  for (const side of [-1, 1]) {
    const target = point(0, side * 1.8, y), direction = target.clone().sub(source).normalize();
    assert(new THREE.Raycaster(source, direction).intersectObject(wall, false).length, '跨墙路径确实命中真实护墙几何');
    const guarded = constrainCameraMove(source, target, cameraBoxes);
    assert(Math.abs(bridge.toLocal(guarded.x, guarded.z).v) < .7, '高速横移连续扫掠拦在护墙前');
    const leaving = constrainCameraMove(guarded, source, cameraBoxes);
    assert(leaving.distanceTo(source) < 1e-7, '从护墙外界反向离开不粘住');
    assert(constrainCameraMove(source, target, []).distanceTo(target) < 1e-8, '原无碰撞注册负例会贯穿真实护墙');
    const center = bridge.toWorld(0, side * .975); assert(canWalkAt(center.x, center.z, false, []), '原空障碍负例允许走进实体护墙');
  }
  const crossing = constrainCameraMove(point(-2.7, 0, y), point(2.7, 0, y), cameraBoxes);
  assert(crossing.distanceTo(point(2.7, 0, y)) < 1e-7, '连续扫掠保留从一岸到另一岸的桥中通路');
  const sliding = constrainCameraMove(source, point(1.1, 1.8, y), cameraBoxes), localSlide = bridge.toLocal(sliding.x, sliding.z);
  assert(localSlide.u > .5 && localSlide.v < .7, '斜向移动沿护墙滑动');
  const stones = addition.root.getObjectByName('exploration-grounded-riverbank-stones'), matrix = new THREE.Matrix4();
  let stoneSamples = 0;
  for (let i = 0; i < stones.count; i++) {
    stones.getMatrixAt(i, matrix); const p = new THREE.Vector3().setFromMatrixPosition(matrix);
    assert(canWalkAt(p.x, p.z, false, []), '岸石中心位于原外景行走边界内，排除边界造成的假通过');
    assert(!canWalkAt(p.x, p.z, false, obstacles), '32块实际岸石中心全部阻止人物穿行');
    const box = cameraBoxes[64 + i], center = box.getCenter(new THREE.Vector3());
    const from = center.clone().add(new THREE.Vector3(1.3, 0, 0)), to = center.clone().add(new THREE.Vector3(-1.3, 0, 0));
    const guarded = constrainCameraMove(from, to, [box]);
    assert(guarded.x >= box.max.x + .229, '高速移动不能穿透实际岸石体积'); stoneSamples++;
  }
  for (const name of ['exploration-frozen-meandering-creek', 'exploration-continuous-sculpted-snowbanks',
    'exploration-two-bank-walking-trails', 'exploration-low-arch-stone-bridge-deck', 'exploration-snow-capped-bridge-parapets'])
    assert.equal(addition.root.getObjectByName(name).userData.cameraObstacle, false, '冰／雪／可行走桥面不作为大包围盒障碍');
  assert.equal(new THREE.Raycaster(source, new THREE.Vector3(0, -1, 0)).intersectObject(proxies, false).length, 0,
    '不可见代理不参与物品射线与拾取');
  console.log(JSON.stringify({ ok: true, cameraBoxes: cameraBoxes.length, walkObstacles: obstacles.length,
    parapetSegments: proxies.count, routeSamples, cabinRouteSamples, wallSamples, stoneSamples,
    visibleDrawCalls: visibleMeshes.length, visibleTriangles,
    emptyObstacleNegative: true, continuousWallSweep: true, clearBridgeCrossing: true }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
