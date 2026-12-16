const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const room = load('src/lib/scene/interior.ts').createInterior({
    loadAssets: false,
  });
  await room.readyPromise;
  room.root.visible = true;
  room.root.updateMatrixWorld(true);
  const desk = room.root.getObjectByName('arc-memory-desk');
  const desired = desk.userData.roomFocus;
  const obstacles = [];
  room.root.traverse(object => {
    if (!object.userData.walkObstacle) return;
    const box = new THREE.Box3().setFromObject(object);
    obstacles.push({
      minX: box.min.x,
      maxX: box.max.x,
      minZ: box.min.z,
      maxZ: box.max.z,
    });
  });
  const bounds = { minX: -5.65, maxX: 5.65, minZ: -4.27, maxZ: 5.12 };
  const { canWalkAt, canWalkSafelyAt } = load('src/lib/scene/WalkControls.ts');
  const safe = (x, z) => canWalkSafelyAt(x, z, true, obstacles, bounds);
  const camera = new THREE.PerspectiveCamera(65, 1.5, 0.1, 180);
  camera.position.set(0, 2.05, 4.4);
  const controls = {
    target: new THREE.Vector3(0, 1.55, -2.9),
    enabled: true,
    update() {},
  };
  const { ExhibitFocus } = load('src/lib/scene/ExhibitFocus.ts');
  const focus = new ExhibitFocus(
    camera,
    controls,
    (x, z) => canWalkAt(x, z, true, obstacles, bounds),
    bounds,
  );
  assert.equal(
    focus.request(desired.id, desired.position, desired.target),
    'moving',
  );
  for (let i = 0; i < 180 && focus.busy; i++) {
    focus.update(1 / 60);
    assert(
      safe(camera.position.x, camera.position.z),
      '桌前路线始终保留人物净空',
    );
  }
  assert.equal(focus.focusedId, 'upper-desk');
  assert(camera.position.distanceTo(desired.position) < 1e-8);
  const view = desired.target.clone().sub(camera.position).normalize();
  assert(view.y < -0.75, '到达后明确俯看桌面');
  camera.lookAt(controls.target);
  camera.updateMatrixWorld(true);
  const tabletop = room.root.getObjectByName('arc-continuous-desktop');
  const position = new THREE.Vector3(2.85, 0.821, -3.15);
  const pointer = position.clone().project(camera);
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(pointer.x, pointer.y), camera);
  const hit = ray.intersectObject(tabletop, true)[0];
  assert(hit, '实际桌面可被摄像机射线命中');
  let parent = hit.object;
  while (parent && !parent.userData.roomFocus) parent = parent.parent;
  assert.equal(parent, desk, '桌面命中保留书桌交互所属关系');
  console.log('真实桌前路线净空、到位俯视与桌面射线拾取通过。');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
