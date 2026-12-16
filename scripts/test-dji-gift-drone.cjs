const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const drone = load(
    'src/lib/scene/props/DjiGiftDrone.ts',
  ).createDjiGiftDrone();
  drone.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(drone);
  const size = box.getSize(new THREE.Vector3());
  assert(Math.abs(box.min.y) < 1e-7, '底部支脚接触陈列板');
  assert(size.x > 0.128 && size.x < 0.133, '机宽按掌上无人机真实尺度');
  assert(size.z > 0.154 && size.z < 0.16, '机长约15.7厘米');
  assert(size.y > 0.041 && size.y < 0.05, '完整机高在5厘米内');
  assert.equal(drone.userData.frontAxis, '+Z');
  const guards = drone.children.filter(o =>
    o.name.startsWith('drone-propeller-guard-'),
  );
  assert.equal(guards.length, 4, '四个护桨环实际接入模型');
  for (const guard of guards)
    assert(guard.userData.radialSegments >= 96, '环形轮廓足够光顺');

  const propellers = drone.getObjectByName('drone-three-blade-propellers');
  assert(
    propellers?.isInstancedMesh && propellers.count === 12,
    '四组黑色三叶桨共享绘制',
  );
  const p = propellers.geometry.getAttribute('position');
  const matrix = new THREE.Matrix4();
  const v = new THREE.Vector3();
  for (let instance = 0; instance < propellers.count; instance++) {
    propellers.getMatrixAt(instance, matrix);
    const center = new THREE.Vector3(
      ...drone.userData.rotorCentres[Math.floor(instance / 3)],
    );
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(matrix);
      assert(
        Math.hypot(v.x - center.x, v.z - center.z) < 0.0286,
        '全部桨叶顶点位于护桨环内侧，不穿机圈',
      );
      assert(v.y > 0.021 && v.y < 0.026, '桨片位于上保护辐条下方、底护网之上');
    }
  }
  const lens = drone.getObjectByName('drone-camera-optical-glass');
  const lensBounds = new THREE.Box3().setFromObject(lens);
  assert(lensBounds.max.z > 0.078, '光学镜头从机头露出');
  assert(lensBounds.min.y > 0.006, '云台镜头未沉入落地板');
  const shell = drone.getObjectByName('drone-continuous-grey-airframe');
  const ray = new THREE.Raycaster(
    new THREE.Vector3(0.02, 0.0282, 0.01),
    new THREE.Vector3(-1, 0, 0),
  );
  const hit = ray.intersectObject(shell)[0];
  assert(
    hit && hit.face.normal.x > 0.9,
    '机壳外表法线向外，正面材质可从侧面看见',
  );
  let triangles = 0;
  let meshes = 0;
  drone.traverse(o => {
    assert(!o.isLight, '模型复用展柜灯光');
    if (!o.isMesh) return;
    meshes++;
    const normal = o.geometry.getAttribute('normal');
    for (let i = 0; i < normal.count; i++) {
      const length =
        normal.getX(i) ** 2 + normal.getY(i) ** 2 + normal.getZ(i) ** 2;
      assert(
        Number.isFinite(length) && length > 0.9 && length < 1.1,
        '光顺法线有效且归一化',
      );
    }
    triangles +=
      ((o.geometry.index?.count ?? o.geometry.getAttribute('position').count) /
        3) *
      (o.isInstancedMesh ? o.count : 1);
  });
  assert(meshes <= 12 && triangles < 90000, '精细无人机保持绘制预算');
  assert.equal(meshes, drone.userData.meshCount);
  assert.equal(triangles, drone.userData.triangleCount);
  const clone = drone.clone(true);
  assert(
    clone.getObjectByName('drone-three-blade-propellers').count === 12,
    '展柜查看器克隆后保留全部桨片',
  );
  console.log(
    JSON.stringify(
      { ok: true, dimensions: size.toArray(), meshes, triangles },
      null,
      2,
    ),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
