const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const chalet = load('src/lib/scene/chalet.ts').createChalet();
  chalet.root.updateMatrixWorld(true);
  const box = chalet.root.getObjectByName('porch-wall-letterbox');
  assert(box, '门廊具备实体壁挂信箱');
  const shell = box.getObjectByName('letterbox-shell');
  const geometry = chalet.root.getObjectByName('porch-bench-seat').geometry;
  let triangles = 0, lights = 0;
  box.traverse(o => {
    if (o.isLight) lights++;
    if (!o.isMesh) return;
    assert.equal(o.geometry, geometry, '固定件和外壳复用已有单位立方体');
    assert(!o.castShadow, '薄附属件不增加阴影绘制');
    assert(Array.from(o.instanceMatrix.array).every(Number.isFinite));
    triangles += o.count * o.geometry.index.count / 3;
  });
  const bounds = new THREE.Box3().setFromObject(box);
  assert(bounds.min.x > .63 && bounds.max.x < .895, '真实窗套与门框之间保留净空');
  assert(bounds.max.z < 2.40 && bounds.min.z >= 2.25 - 1e-6);
  const meshes = []; chalet.root.traverse(o => { if (o.isMesh && o !== shell && !box.getObjectById(o.id)) meshes.push(o); });
  const ray = new THREE.Raycaster();
  let mountContacts = 0;
  for (const position of box.userData.mountingCentres) {
    const point = box.localToWorld(new THREE.Vector3(...position));
    ray.set(point.clone().add(new THREE.Vector3(0, 0, .001)), new THREE.Vector3(0, 0, -1));
    const hit = ray.intersectObjects(meshes, false)[0];
    assert(hit && Math.abs(hit.point.z - point.z) < 1e-5, '固定座真实接触墙面');
    mountContacts++;
  }
  const hitAt = y => {
    ray.set(box.localToWorld(new THREE.Vector3(0, y, .5)), new THREE.Vector3(0, 0, -1));
    return ray.intersectObject(box, true)[0];
  };
  const slot = hitAt(.232), front = hitAt(.12);
  assert.equal(slot.object.name, 'letterbox-recess', '投信口是可看见后壁的真实缝隙');
  assert.equal(front.object.name, 'letterbox-shell');
  assert(front.point.z - slot.point.z > .08, '缝隙深度大于8cm');
  for (let i = 0; i <= 16; i++) {
    chalet.door.setOpen(i / 16); chalet.door.update(1, true); chalet.root.updateMatrixWorld(true);
    assert(!bounds.intersectsBox(new THREE.Box3().setFromObject(chalet.door.leaf)), '完整门扇扫掠不穿信箱');
  }
  assert.equal(lights, 0); assert(triangles <= 240);
  console.log(JSON.stringify({ mountContacts, slotDepth: front.point.z - slot.point.z,
    doorSamples: 17, batches: box.children.length, triangles, lights }));
})().catch(error => { console.error(error); process.exitCode = 1; });
