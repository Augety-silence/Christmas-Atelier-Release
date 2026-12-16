const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const room = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false });
  await room.readyPromise;
  room.root.visible = true;
  room.root.updateMatrixWorld(true);
  const bounds = { minX: -5.65, maxX: 5.65, minZ: -4.27, maxZ: 5.12 }, obstacles = [];
  room.root.traverse(object => {
    if (!object.userData.walkObstacle) return;
    const box = new THREE.Box3().setFromObject(object);
    if (!box.isEmpty()) obstacles.push({ minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z });
  });
  const { canWalkAt, canWalkSafelyAt } = load('src/lib/scene/WalkControls.ts');
  const { ExhibitFocus } = load('src/lib/scene/ExhibitFocus.ts');
  const desk = room.root.getObjectByName('arc-memory-desk').userData.roomFocus;
  const laptop = room.root.getObjectByName('arc-desk-mac-laptop').userData.roomFocus;
  const routes = [
    { id: 'desk', from: [0, 2.05, 4.4], to: desk.position, target: desk.target },
    { id: 'photos', from: [0, 2.05, 4.4], to: new THREE.Vector3(2.2, 1.85, -2.56), target: desk.target },
    { id: 'laptop', from: [0, 2.05, 4.4], to: laptop.position, target: laptop.target },
    { id: 'showcase', from: [0, 2.05, 4.4], to: new THREE.Vector3(3.9, 1.45, -1.4), target: desk.target },
    { id: 'bookshelf-desk-regression', from: [-4.9, 1.7, -3.15], to: desk.position, target: desk.target },
  ];
  const results = [];
  for (const route of routes) for (const mode of ['60hz', 'slow-frame', 'reduced-motion']) {
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(...route.from);
    const controls = { target: new THREE.Vector3(0, 1.55, -2.9), enabled: true,
      update() { camera.position.x += .004; this.target.x += .004; } };
    const focus = new ExhibitFocus(camera, controls,
      (x, z) => canWalkAt(x, z, true, obstacles, bounds), bounds);
    assert.equal(focus.request(route.id, route.to, route.target), 'moving');
    const points = focus.plannedPath.length;
    if (route.id === 'bookshelf-desk-regression') assert(points > 20, '原贴角失败路线回退安全格点，保持可达');
    let frames = 0;
    while (focus.busy && frames < 180) {
      focus.update(mode === 'slow-frame' ? 9 : 1 / 60, mode === 'reduced-motion');
      assert(canWalkSafelyAt(camera.position.x, camera.position.z, true, obstacles, bounds), '真实移动保留净空');
      frames++;
    }
    assert(!focus.busy && controls.enabled, '所有模式到达并恢复控制');
    assert(camera.position.distanceTo(route.to) < 1e-8, '不能因保守回退中途取消或伪报到达');
    assert(controls.target.distanceTo(route.target) < 1e-8);
    assert.equal(focus.focusedId, route.id);
    assert.equal(focus.request(route.id, route.to, route.target), 'detail');
    results.push({ id: route.id, mode, points, frames, arrived: true, secondRequestDetail: true });
  }
  console.log(JSON.stringify({ ok: true, obstacleCount: obstacles.length, results,
    scope: '真实室内五条路线、60Hz/慢帧/减少动态、模拟控制器阻尼；全部精确到达并可第二次打开详情。' }));
})().catch(error => { console.error(error); process.exitCode = 1; });
