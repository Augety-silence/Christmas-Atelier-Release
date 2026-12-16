const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createModernCoffeeTable, createModernFloorLamp } = load('src/lib/scene/home/ImportedFurniture.ts');
  const loadImage = THREE.ImageLoader.prototype.loadAsync;
  const requested = [];
  THREE.ImageLoader.prototype.loadAsync = async url => {
    requested.push(url);
    return { width: 1024, height: 1024 };
  };
  try {
    const table = createModernCoffeeTable(true), lamp = createModernFloorLamp(true);
    await Promise.all([table.ready, lamp.ready]);
    const parts = root => {
      const result = [];
      root.traverse(object => { if (object.isMesh) result.push(object); });
      return result;
    };
    const tabletop = parts(table), fixture = parts(lamp);
    assert.equal(tabletop.length, 1, '原茶几单网格保留');
    assert.equal(fixture.length, 1, '原布罩落地灯单网格保留');
    assert.equal(table.userData.importedFurniture.triangles, 4044);
    assert.equal(lamp.userData.importedFurniture.triangles, 18784);
    for (const mesh of [...tabletop, ...fixture]) {
      assert(mesh.material.roughness >= .8, '暖涂装与石纹保持哑光');
      assert.equal(mesh.material.roughnessMap, null, '粗糙度不被旧贴图再次乘低');
      assert(mesh.material.map.image.width === 1024 && mesh.material.normalMap.image.height === 1024,
        '色图与原法线异步就绪后仍实际接入材质');
    }
    assert.equal(tabletop[0].material.metalness, 0, '茶几底架为非金属暖涂装响应');
    assert.equal(tabletop[0].material.metalnessMap, null);
    assert(fixture[0].material.metalness <= .12);
    assert(fixture[0].material.metalnessMap, '灯杆原金属遮罩仍控制局部反射');
    assert.equal(requested.length, 5, '两件只加载2+3张实际使用贴图');
    const second = createModernFloorLamp(true);
    await second.ready;
    assert.equal(requested.length, 5, '另一实例复用灯具贴图');
    assert.equal(parts(second)[0].geometry, fixture[0].geometry);
    assert.equal(parts(second)[0].material, fixture[0].material);
    fixture[0].material.dispose();
    const rebuilt = createModernFloorLamp(true);
    await rebuilt.ready;
    assert.notEqual(parts(rebuilt)[0].material, fixture[0].material, '销毁后重建原模型不会复用已释放材质');
    assert.equal(rebuilt.userData.importedFurniture.status, 'loaded');
    const size = root => new THREE.Box3().setFromObject(root, true).getSize(new THREE.Vector3()).toArray();
    console.log(JSON.stringify({ tableTriangles: 4044, lampTriangles: 18784, tableSize: size(table), lampSize: size(lamp), activeTextures: 5, extraLights: 0, extraDraws: 0 }));
  } finally {
    THREE.ImageLoader.prototype.loadAsync = loadImage;
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
