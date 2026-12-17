const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const room = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false });
  await room.readyPromise; room.root.updateMatrixWorld(true);
  const table = room.root.getObjectByName('coffee-table');
  const desk = room.root.getObjectByName('arc-memory-desk');
  const groups = ['living-linen-napkin', 'living-drink-coaster', 'living-teaspoon',
    'living-winter-bud-vase', 'desk-ceramic-pencil-pot', 'desk-handwritten-note'];
  const box = (object, parent) => {
    const result = new THREE.Box3(), inverse = parent.matrixWorld.clone().invert();
    object.traverse(mesh => {
      if (!mesh.isMesh) return;
      const p = mesh.geometry.attributes.position;
      const instances = mesh.isInstancedMesh ? mesh.count : 1;
      for (let k = 0; k < instances; k++) {
        const instance = new THREE.Matrix4(); if (mesh.isInstancedMesh) mesh.getMatrixAt(k, instance);
        const matrix = inverse.clone().multiply(mesh.matrixWorld).multiply(instance);
        for (let i = 0; i < p.count; i++)
          result.expandByPoint(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(matrix));
      }
    });
    return result;
  };
  let meshes = 0, triangles = 0;
  const resources = new Map();
  for (const name of groups) {
    const item = room.root.getObjectByName(name);
    assert(item, name + ' 接入实际场景');
    const parent = name.startsWith('desk-') ? desk : table;
    assert.equal(item.parent, parent);
    const b = box(item, parent), top = parent === table ? table.userData.tableTop : .78;
    assert(Math.abs(b.min.y - top) < 1e-6, name + ' 的实际底面接触桌面');
    if (parent === table) {
      for (const x of [b.min.x, b.max.x]) for (const z of [b.min.z, b.max.z])
        assert(Math.hypot(x, z) < .695, name + ' 保留圆桌边缘净空');
      for (const old of ['table-album', 'snacks-plate', 'table-candle'])
        assert(!b.intersectsBox(box(table.getObjectByName(old), table)), name + ' 避开 ' + old);
    } else {
      const desktop = desk.getObjectByName('arc-continuous-desktop');
      for (const x of [b.min.x, b.max.x]) for (const z of [b.min.z, b.max.z])
        assert(new THREE.Raycaster(desk.localToWorld(new THREE.Vector3(x, 1.5, z)), new THREE.Vector3(0, -1, 0))
          .intersectObject(desktop).length, name + ' 位于真实U形桌面内');
      for (const old of desk.children.filter(o => /cet6-exam-paper|arc-desk-mac|adjustable-lamp|study-monitor/.test(o.name)))
        assert(!b.intersectsBox(box(old, desk)), name + ' 避开试卷、灯和电脑');
    }
    item.traverse(o => {
      assert(!o.isLight, '桌面细节不新增实时灯');
      if (!o.isMesh) return;
      meshes++; triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
      for (const n of o.geometry.attributes.position.array) assert(Number.isFinite(n));
      resources.set(o, { geometry: o.geometry, material: o.material });
    });
  }
  const cup = table.getObjectByName('table-hot-drink');
  const coaster = table.getObjectByName('living-drink-coaster');
  assert(Math.abs(box(cup, table).min.y - box(coaster, table).max.y) < 1e-6,
    '杯底贴实际杯垫上面');
  const before = cup.position.clone();
  const details = load('src/lib/scene/home/WarmTabletopDetails.ts');
  details.addLivingTabletopDetails(table, cup); details.addDeskTabletopDetails(desk);
  assert(cup.position.equals(before), '重复添加不反复抬高杯子');
  for (const name of groups) assert.equal(room.root.getObjectsByProperty('name', name).length, 1);
  for (const t of [0, 1, 1e8]) room.update(t);
  for (const [mesh, saved] of resources) {
    assert.equal(mesh.geometry, saved.geometry); assert.equal(mesh.material, saved.material);
  }
  assert(meshes <= 16 && triangles < 16000, '静态桌面细节守住绘制与三角预算');
  console.log(JSON.stringify({ groups: groups.length, meshes, triangles, surfaceContact: true,
    tableClearance: true, deskClearance: true, idempotent: true, newLights: 0 }));
})().catch(e => { console.error(e); process.exitCode = 1; });
