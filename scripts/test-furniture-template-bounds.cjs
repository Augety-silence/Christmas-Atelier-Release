const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const furniture = load('src/lib/scene/home/ImportedFurniture.ts');
  const originalImageLoad = THREE.ImageLoader.prototype.loadAsync;
  const imageRequests = [];
  THREE.ImageLoader.prototype.loadAsync = async url => {
    imageRequests.push(url);
    return { width: 1024, height: 1024 };
  };
  // 修改前的独立 fit 基准。两次精确扫描只用于复核，不参与产品实现。
  const oldFit = (root, model, width) => {
    root.add(model); root.updateMatrixWorld(true);
    const original = new THREE.Box3().setFromObject(model, true);
    const scale = width / original.getSize(new THREE.Vector3()).x;
    model.scale.multiplyScalar(scale);
    const center = original.getCenter(new THREE.Vector3());
    model.position.set(-center.x * scale, -original.min.y * scale, -center.z * scale);
    root.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(model, true).getSize(new THREE.Vector3()).toArray();
  };
  const parts = root => {
    const found = [];
    root.traverse(object => { if (object.isMesh) found.push(object); });
    return found;
  };
  const near = (actual, expected, label) => {
    for (let i = 0; i < actual.length; i++)
      assert(Math.abs(actual[i] - expected[i]) < 1e-7, `${label}轴${i}: ${actual[i]} ≠ ${expected[i]}`);
  };
  const factories = [
    ['sofa', 2.55, flag => furniture.createModernSofa('bounds-sofa', flag)],
    ...[.92, .94, .98].map(width => ['papasan-'+width, width, flag => furniture.createModernLounge('bounds-chair', width, flag)]),
    ['armchair', .86, flag => furniture.createModernArmchair('bounds-armchair', .86, flag)],
    ['table', 1.4, flag => furniture.createModernCoffeeTable(flag)],
    ['sideboard', 2.4, flag => furniture.createModernSideboard(flag)],
    ['ottoman', .64, flag => furniture.createModernOttoman(flag)],
    ['floor-lamp', .52, flag => furniture.createModernFloorLamp(flag)],
  ];
  const checked = [];
  try {
    for (const flag of [false, true]) {
      for (const [name, width, create] of factories) {
        const actual = create(flag); await actual.ready;
        const again = create(flag); await again.ready;
        const mesh = parts(actual.getObjectByName('imported-furniture-model'));
        const reused = parts(again.getObjectByName('imported-furniture-model'));
        for (let i = 0; i < mesh.length; i++) {
          assert.equal(mesh[i].geometry, reused[i].geometry, `${name}共享原实体几何`);
          assert.equal(mesh[i].material, reused[i].material, `${name}共享材质`);
        }
        const original = actual.clone(true);
        const originalModel = original.getObjectByName('imported-furniture-model');
        originalModel.position.set(0, 0, 0); originalModel.scale.set(1, 1, 1);
        // 用户已要求藤椅放大1.5倍；原fit算法仍按实际目标宽度独立复核。
        const targetWidth = name.startsWith('papasan-') ? width * 1.5 : width;
        if (name.startsWith('papasan-')) assert.equal(actual.userData.requestedSizeMultiplier, 1.5);
        const oldSize = oldFit(original, originalModel, targetWidth);
        near(actual.userData.furnitureDimensions, oldSize, `${name}真实尺寸与原fit一致`);
        near(actual.userData.furnitureDimensions,
          new THREE.Box3().setFromObject(actual.getObjectByName('imported-furniture-model'), true)
            .getSize(new THREE.Vector3()).toArray(), `${name}元数据与实际顶点一致`);
        for (const yaw of [0, .43, Math.PI/2]) {
          const scene = new THREE.Group();
          const parent = new THREE.Group(), referenceParent = new THREE.Group();
          parent.position.set(2.1, .033, -1.7); referenceParent.position.copy(parent.position);
          parent.rotation.y = yaw; referenceParent.rotation.y = yaw;
          actual.rotation.y = -.27; original.rotation.y = -.27;
          actual.position.set(-.4, 0, .2); original.position.copy(actual.position);
          parent.add(actual); referenceParent.add(original); scene.add(parent, referenceParent);
          scene.updateMatrixWorld(true);
          const a = new THREE.Box3().setFromObject(actual, true), b = new THREE.Box3().setFromObject(original, true);
          near(a.min.toArray(), b.min.toArray(), `${name}父级旋转后的实体min`);
          near(a.max.toArray(), b.max.toArray(), `${name}父级旋转后的实体max`);
          assert(Math.abs(a.min.y - .033) < 1e-7, `${name}父级旋转后实体仍贴地`);
        }
        assert.equal(actual.userData.importedFurniture.status, flag ? 'loaded' : 'geometry-only');
        checked.push({ name, loadAssets: flag, width, size: oldSize });
      }
      const first = furniture.createModernSofa('retiring', flag); await first.ready;
      const retiring = parts(first)[0];
      retiring.material.dispose();
      const fresh = furniture.createModernSofa('rebuilt', flag); await fresh.ready;
      assert.notEqual(parts(fresh)[0].material, retiring.material, '释放重建不使用旧材质');
      assert.notEqual(parts(fresh)[0].geometry, retiring.geometry, '模板失效后从原资产重建几何');
      const rebuiltBounds = new THREE.Box3().setFromObject(fresh, true);
      near(rebuiltBounds.getSize(new THREE.Vector3()).toArray(), fresh.userData.furnitureDimensions,
        '模板失效后精确边界与新实体一致');
      assert(Math.abs(rebuiltBounds.min.y) < 1e-7);
    }
    const cold = furniture.createModernLounge('separate-cold', .94, false);
    const warm = furniture.createModernLounge('separate-warm', .94, true);
    await Promise.all([cold.ready, warm.ready]);
    assert.notEqual(parts(cold)[0].material, parts(warm)[0].material, '素材开关各用独立模板');
    assert.equal(parts(cold)[0].material.map, null);
    assert(parts(warm)[0].material.map.image.width > 0);
    console.log(JSON.stringify({ checkedModels: checked, parentRotationsPerModel: 3,
      preciseBoundsMatch: true, grounded: true, sharedInstances: true, rebuild: true,
      independentAssetModes: true, imageRequests: imageRequests.length }));
  } finally { THREE.ImageLoader.prototype.loadAsync = originalImageLoad; }
})().catch(error => { console.error(error); process.exitCode = 1; });
