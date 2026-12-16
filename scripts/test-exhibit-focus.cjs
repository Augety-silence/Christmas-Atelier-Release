const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { ExhibitFocus } = load('src/lib/scene/ExhibitFocus.ts');
  const bounds = { minX: -3, maxX: 3, minZ: -3, maxZ: 3 };
  const obstacles = [{ minX: -0.55, maxX: 0.55, minZ: -1.1, maxZ: 1.1 }];
  const canWalk = (x, z) =>
    !obstacles.some(
      box => x >= box.minX && x <= box.maxX && z >= box.minZ && z <= box.maxZ,
    );
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 1.68, 2.4);
  const controls = {
    enabled: true,
    target: new THREE.Vector3(0, 1.68, 0),
    update() {
      // 模拟尚未清空的 OrbitControls 阻尼，控制器必须仍提交安全姿态。
      camera.position.x += 0.004;
      controls.target.x += 0.004;
      return false;
    },
  };
  const focus = new ExhibitFocus(camera, controls, canWalk, bounds);
  const desired = new THREE.Vector3(0, 1.85, -2.4);
  const target = new THREE.Vector3(0, 2.1, -2.8);
  assert.equal(
    focus.request('photos', desired, target),
    'moving',
    '第一次只靠近',
  );
  assert(focus.busy && !controls.enabled);
  assert.equal(focus.focusedId, null, '行进中不能标为已对位');
  assert.equal(
    focus.request('photos', desired, target),
    'blocked',
    '忙碌期间拒绝重复点击',
  );
  const route = focus.plannedPath;
  assert(route.length >= 3, '绕开家具而不是直线穿过');
  const auditSegment = (a, b) => {
    const count = Math.ceil(a.distanceTo(b) / 0.008);
    for (let i = 0; i <= count; i++) {
      const point = a.clone().lerp(b, count ? i / count : 0);
      assert(canWalk(point.x, point.z), '实际计划线段每8毫米净空可走');
      assert(
        point.x >= bounds.minX &&
          point.x <= bounds.maxX &&
          point.z >= bounds.minZ &&
          point.z <= bounds.maxZ,
        '始终在室内边界内',
      );
    }
  };
  for (let i = 1; i < route.length; i++) auditSegment(route[i - 1], route[i]);
  route[0].set(100, 100, 100);
  assert(focus.plannedPath[0].x !== 100, '调用方拿到路径副本');
  for (let frame = 0; frame < 120 && focus.busy; frame++) {
    focus.update(0.016);
    assert(canWalk(camera.position.x, camera.position.z), '逐帧相机不进入家具');
    assert(
      camera.position.y >= 1.68 && camera.position.y <= 1.85,
      '眼高平滑保留',
    );
  }
  assert(!focus.busy && controls.enabled, '到达后恢复控制');
  assert(camera.position.distanceTo(desired) < 1e-8);
  assert(controls.target.distanceTo(target) < 1e-8);
  assert.equal(focus.focusedId, 'photos');
  assert.equal(
    focus.request('photos', desired, target),
    'detail',
    '第二次点击才进入详情',
  );
  camera.position.x = 0.4;
  assert.equal(focus.focusedId, null, '挪动后对位失效');
  assert.equal(
    focus.request('photos', desired, target),
    'moving',
    '漂移后需要重新靠近',
  );
  focus.update(9);
  assert(!focus.busy && controls.enabled, '慢帧可完整到达并释放');
  assert.equal(focus.request('photos', desired, target), 'detail');
  controls.target.x += 0.3;
  assert.equal(
    focus.request('photos', desired, target),
    'moving',
    '观察目标偏离也重新对位',
  );
  focus.update(0, true);
  assert(!focus.busy && controls.enabled, '减少动态模式立即完成安全路线');
  assert(controls.target.distanceTo(target) < 1e-8);
  focus.clear();
  assert.equal(focus.focusedId, null);
  assert.equal(
    focus.request('photos', desired, target),
    'detail',
    '详情清除状态后实际已经站稳，不再原地靠近',
  );
  focus.cancel();
  assert(
    !focus.busy && controls.enabled && focus.focusedId === null,
    '中断清除并解锁',
  );
  controls.enabled = false;
  assert.equal(focus.request('photos', desired, target), 'detail');
  focus.cancel();
  assert(!controls.enabled, '保留外部已有的控制锁');
  controls.enabled = true;
  camera.position.set(0, 1.68, 2.4);
  assert.equal(focus.request('photos', desired, target), 'moving');
  focus.update(-1);
  assert(camera.position.z === 2.4 && focus.busy, '负dt不倒退');
  focus.clear();
  const start = camera.position.clone();
  assert.equal(
    focus.request('unreachable', new THREE.Vector3(0, 1.68, 0), target),
    'blocked',
    '目标在家具中被拒绝',
  );
  assert(camera.position.equals(start) && controls.enabled && !focus.busy);
  camera.position.set(0, 1.68, 0);
  assert.equal(
    focus.request('photos', desired, target),
    'blocked',
    '非法起点拒绝，不穿出家具',
  );
  assert(camera.position.z === 0 && !focus.busy);
  camera.position.set(0, 1.68, 2.4);
  obstacles.push({ minX: -3, maxX: 3, minZ: -0.12, maxZ: 0.12 });
  assert.equal(
    focus.request('photos', desired, target),
    'blocked',
    '断路时不执行危险直通段',
  );
  obstacles.pop();
  assert.equal(focus.request('photos', desired, target), 'moving');
  obstacles.push({ minX: -3, maxX: 3, minZ: -0.12, maxZ: 0.12 });
  focus.update(9);
  assert(
    !focus.busy && controls.enabled && camera.position.z === 2.4,
    '途中出现障碍慢帧也不跳过',
  );
  obstacles.pop();
  assert.equal(focus.request('', desired, target), 'blocked');
  assert.equal(
    focus.request('bad', new THREE.Vector3(NaN, 1, 0), target),
    'blocked',
  );
  assert.equal(
    focus.request('outside', new THREE.Vector3(3.1, 1, 0), target),
    'blocked',
  );
  console.log(
    '展板首次靠近/二次详情、8毫米连续路径审计、漂移重对位、慢帧/减少动态/阻尼、动态障碍和中断归还控制通过。',
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
