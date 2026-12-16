const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const room = load('src/lib/scene/interior.ts').createInterior({
    loadAssets: false,
  });
  const access = load('src/lib/scene/Basement.ts').createBasementAccess();
  room.root.add(access);
  const { canWalkAt } = load('src/lib/scene/WalkControls.ts');
  const { ExhibitFocus } = load('src/lib/scene/ExhibitFocus.ts');
  const bounds = { minX: -5.65, maxX: 5.65, minZ: -4.27, maxZ: 5.12 };
  const obstacles = [];
  room.root.updateMatrixWorld(true);
  room.root.traverse(o => {
    if (!o.userData.walkObstacle) return;
    const b = new THREE.Box3().setFromObject(o);
    if (!b.isEmpty())
      obstacles.push({
        minX: b.min.x,
        maxX: b.max.x,
        minZ: b.min.z,
        maxZ: b.max.z,
      });
  });
  const safe = (x, z) => canWalkAt(x, z, true, obstacles, bounds);
  const camera = new THREE.PerspectiveCamera();
  const controls = {
    enabled: true,
    target: new THREE.Vector3(0, 1.55, -2.9),
    update() {},
  };
  const focus = new ExhibitFocus(camera, controls, safe, bounds);
  for (const [id, position, target] of [
    ['photos', [2.2, 1.85, -2.56], [2.2, 2.15, -4.42]],
    ['cabinet', [3.15, 1.55, -1.4], [5.3, 1.2, -1.4]],
  ]) {
    camera.position.set(0, 2.05, 4.4);
    focus.clear();
    const p = new THREE.Vector3(...position);
    const t = new THREE.Vector3(...target);
    assert(safe(p.x, p.z), `${id} 正面落点有完整人物净空`);
    assert.equal(focus.request(id, p, t), 'moving', `${id} 首次点击只靠近`);
    for (let i = 0; i < 120; i++) {
      focus.update(1 / 60);
      assert(
        safe(camera.position.x, camera.position.z),
        `${id} 移动避开真实家具`,
      );
    }
    assert.equal(focus.focusedId, id);
    assert.equal(
      focus.request(id, p, t),
      'detail',
      `${id} 正前方第二次才开详情`,
    );
    assert(controls.enabled);
  }
  console.log('两块展板的真实家具避让、正面净空、二次详情与控制恢复通过。');
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
