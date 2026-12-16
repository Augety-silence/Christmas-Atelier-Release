const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const clock = load('src/lib/scene/props/WallClock.ts').createWallClock();
  clock.updateMatrixWorld(true);
  const part = name => {
    const found = clock.getObjectByName(name);
    assert(found, `${name} 存在`);
    return found;
  };
  const shell = part('wall-clock-wood-case');
  const dial = part('wall-clock-ivory-dial');
  const marks = part('wall-clock-marks-and-hands');
  const metal = part('wall-clock-brass-bezel-and-axle');
  const glass = part('wall-clock-glass-cover');
  const bounds = new THREE.Box3().setFromObject(clock);
  assert(Math.abs(bounds.min.z) < 1e-8, '背面真实接墙');
  assert(bounds.max.z <= 0.1, '表壳厚度不超过10厘米');
  assert(bounds.getSize(new THREE.Vector3()).x <= 0.66, '保持室内陈列尺度');
  const ray = new THREE.Raycaster(
    new THREE.Vector3(0, 0, 0.3),
    new THREE.Vector3(0, 0, -1),
  );
  const diskHit = ray.intersectObject(dial)[0];
  assert(Math.abs(diskHit.point.z - 0.045) < 1e-7, '表盘位于凹座内部');
  const rearHit = ray.intersectObject(shell)[0];
  assert(Math.abs(rearHit.point.z - 0.021) < 1e-7, '凹座中心保留真实后壁');
  const wallRay = new THREE.Raycaster(
    new THREE.Vector3(0.295, 0, 0.3),
    new THREE.Vector3(0, 0, -1),
  );
  assert(wallRay.intersectObject(shell)[0].point.z > 0.071, '盘外具有环形壳座');
  assert.equal(marks.userData.tickCount, 60, '刻度完整');
  assert.equal(marks.userData.handPivots.length, 2, '时分针独立共轴');
  const pivots = marks.userData.handPivots;
  for (const hand of pivots) {
    assert.equal(hand.pivot[0], 0);
    assert.equal(hand.pivot[1], 0);
    assert(hand.pivot[2] > diskHit.point.z && hand.pivot[2] < 0.066);
    const handRay = new THREE.Raycaster(
      new THREE.Vector3(
        -Math.sin(hand.angle) * hand.length * 0.75,
        Math.cos(hand.angle) * hand.length * 0.75,
        0.3,
      ),
      new THREE.Vector3(0, 0, -1),
    );
    const hits = handRay.intersectObject(marks);
    assert(
      hits.some(hit => hit.point.z > hand.pivot[2] + 0.001),
      '实际指针从中心伸到对应方位',
    );
  }
  assert(pivots[0].angle > 0 && pivots[1].angle < 0, '10:10朝上展开');
  assert(pivots[1].pivot[2] - pivots[0].pivot[2] > 0.006, '针层分离避免共面');
  assert(
    metal.userData.axleCenter.slice(0, 2).every(value => value === 0),
    '铜轴与两针共中心',
  );
  assert(
    new THREE.Box3().setFromObject(glass).min.z > 0.08,
    '玻璃盖离开轴帽和指针',
  );
  assert(
    glass.material.transparent && !glass.material.depthWrite,
    '薄玻璃不写深度',
  );
  assert(!glass.castShadow, '玻璃避免不合理实心阴影');
  let triangles = 0;
  let draws = 0;
  clock.traverse(object => {
    if (!object.isMesh) return;
    const positions = object.geometry.getAttribute('position');
    const normals = object.geometry.getAttribute('normal');
    assert(normals && positions, '几何保留平滑法线');
    for (let i = 0; i < positions.count; i++) {
      assert(
        Number.isFinite(positions.getX(i)) &&
          Number.isFinite(positions.getY(i)) &&
          Number.isFinite(positions.getZ(i)),
      );
      const normal = new THREE.Vector3().fromBufferAttribute(normals, i);
      assert(Number.isFinite(normal.lengthSq()), '法线有限');
    }
    if (object.geometry.type === 'LatheGeometry')
      assert(object.geometry.parameters.segments >= 96, '圆壳足够平滑');
    assert(!object.material.transmission, '无昂贵折射');
    triangles += (object.geometry.index?.count ?? positions.count) / 3;
    draws++;
  });
  assert(
    triangles <= 18000 && draws <= 6,
    `预算: ${triangles} tris / ${draws} draws`,
  );
  assert.equal(clock.userData.meshCount, draws);
  assert.equal(clock.userData.triangleCount, triangles);
  // 用实际客厅几何复核整壳、盘面与横条，覆盖截图中的两道穿模线。
  const room = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false });
  room.root.updateMatrixWorld(true);
  const mounted = room.root.getObjectByName('wall-clock');
  const mount = room.root.getObjectByName('wall-clock-mount');
  assert(mounted && mount, '场景内墙钟和隐藏挂座实际存在');
  const mountedBounds = new THREE.Box3().setFromObject(mounted);
  const mountBounds = new THREE.Box3().setFromObject(mount);
  assert(Math.abs(mountBounds.min.x - mountedBounds.max.x) < 1e-7, '挂座接钟背');
  assert(Math.abs(mountBounds.max.x - 5.92) < 1e-7, '挂座接实际墙内面');
  const surfaces = [];
  room.root.traverse(object => {
    if (!object.isMesh || object === mount) return;
    const b = new THREE.Box3().setFromObject(object);
    if (b.min.x > 5.85 && b.max.x < 6.1 && b.min.y < mountedBounds.max.y && b.max.y > mountedBounds.min.y && b.min.z < mountedBounds.max.z && b.max.z > mountedBounds.min.z) {
      surfaces.push(object);
      assert(b.min.x - mountedBounds.max.x >= 0.0019, '整壳与实际右墙、墙条留净空');
    }
  });
  assert(surfaces.length >= 4, '覆盖实际侧墙及穿过钟高度的三道横条');
  const mountedDial = mounted.getObjectByName('wall-clock-ivory-dial');
  for (const y of [2.6, 2.83]) {
    const frontRay = new THREE.Raycaster(new THREE.Vector3(5.5, y, 0.8), new THREE.Vector3(1, 0, 0));
    const dialHit = frontRay.intersectObject(mountedDial)[0];
    const wallHit = frontRay.intersectObjects(surfaces)[0];
    assert(dialHit && wallHit && dialHit.distance < wallHit.distance - 0.04, '截图横条位置的盘面位于墙条之前');
  }
  console.log(
    JSON.stringify({
      ok: true,
      triangles,
      draws,
      bounds: clock.userData.bounds,
    }),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
