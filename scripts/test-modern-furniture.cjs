const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const furniture = load('src/lib/scene/home/ImportedFurniture.ts');
  const a = furniture.createModernSofa('first', false);
  const b = furniture.createModernSofa('second', false);
  await Promise.all([a.ready, b.ready]);
  const meshes = root => {
    const result = [];
    root.traverse(object => { if (object.isMesh) result.push(object); });
    return result;
  };
  const am = meshes(a), bm = meshes(b);
  assert.equal(a.userData.importedFurniture.source, 'soft-loveseat.glb');
  const sofaSource = require('../src/assets/models/home/modern-sofa.json');
  for (const mesh of am) {
    const source = sofaSource.materials.find(item => mesh.material.name === `imported-${item.name || 'first'}`);
    assert(source, '每个材质可追溯至模型');
    assert.equal(mesh.material.metalness, source.pbrMetallicRoughness?.metallicFactor ?? 1);
    assert.equal(mesh.material.roughness, source.pbrMetallicRoughness?.roughnessFactor ?? 1);
    assert.equal(mesh.material.envMapIntensity, .2);
  }
  const dimensions = a.userData.furnitureDimensions;
  assert(dimensions[1] >= .9 && dimensions[1] <= 1.1, '低靠背沙发有合理整体高度');
  assert.equal(am.length, bm.length);
  for (let i = 0; i < am.length; i++) {
    assert.notEqual(am[i], bm[i], '每件家具拥有独立位置与节点');
    assert.equal(am[i].geometry, bm[i].geometry, '相同模型共享原顶点资源');
    assert.equal(am[i].material, bm[i].material, '相同模型共享材质');
  }
  a.position.x = 3;
  assert.equal(b.position.x, 0, '移动一件家具不牵动另一件');
  for (const width of [.92, .94, .98]) {
    const chair = furniture.createModernLounge('chair', width, false);
    const bounds = new THREE.Box3().setFromObject(chair, true);
    assert(Math.abs(bounds.getSize(new THREE.Vector3()).x - width) < 1e-6);
    assert(Math.abs(bounds.min.y) < 1e-6, '等比缩放后底部仍贴地');
  }
  const room = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false });
  await room.readyPromise;
  room.root.updateMatrixWorld(true);
  const table = room.root.getObjectByName('coffee-table');
  const model = table.getObjectByName('imported-furniture-model');
  const top = new THREE.Box3().setFromObject(model, true).max.y;
  const inverse = table.matrixWorld.clone().invert();
  for (const name of ['table-album', 'table-candle', 'table-hot-drink', 'snacks-plate']) {
    const object = table.getObjectByName(name);
    const bounds = new THREE.Box3().setFromObject(object, true);
    assert(Math.abs(bounds.min.y - top) < 1e-5, name + '实际贴合圆形桌面');
    if (object.userData.roomFocus) {
      const target = object.userData.roomFocus.target;
      assert(target.distanceTo(bounds.getCenter(new THREE.Vector3())) < 1e-7,
        name + '观察中心对准承托后的实际物体');
    }
    const local = bounds.applyMatrix4(inverse);
    for (const x of [local.min.x, local.max.x]) for (const z of [local.min.z, local.max.z])
      assert(Math.hypot(x, z) < table.userData.tableRadius, name + '完整位于桌面内');
  }
  const sideboard = room.root.getObjectByName('memory-sideboard');
  assert.equal(sideboard.userData.importedFurniture.triangles, 24976);
  const cabinetTop = new THREE.Box3().setFromObject(sideboard.getObjectByName('imported-furniture-model'), true).max.y;
  for (const name of ['sideboard-album', 'flower-vase']) {
    const object = sideboard.getObjectByName(name);
    assert(object, name + '原摆件保留');
    assert(Math.abs(new THREE.Box3().setFromObject(object, true).min.y - cabinetTop) < .001);
  }
  assert(Math.abs(new THREE.Box3().setFromObject(room.root.getObjectByName('upper-floor'), true).max.y - .033) < 1e-6);
  am[0].material.dispose();
  const fresh = furniture.createModernSofa('fresh', false);
  assert.notEqual(meshes(fresh)[0].material, am[0].material, '销毁后重建不复用已释放资源');
  await fresh.ready;
  console.log('现成家具尺寸、共享资源、重建生命周期、圆桌承托与原摆件保留检查通过');
})().catch(error => { console.error(error); process.exitCode = 1; });
