const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { mineralSurface, ceramicSurface } = load('src/lib/scene/materials.ts');
  const originalPaint = mineralSurface('#d8c4a5', 'paint');
  const stone = mineralSurface('#e4dac7', 'stone');
  const stoneMaps = { map: stone.map, bumpMap: stone.bumpMap, roughnessMap: stone.roughnessMap };
  const originalPaintMaps = { map: originalPaint.map, bumpMap: originalPaint.bumpMap, roughnessMap: originalPaint.roughnessMap };
  const ceramic = ceramicSurface('#efe4d3', true, 'satin');
  const ceramicBump = ceramic.bumpMap;
  const kitchen = load('src/lib/scene/home/HomeFurnishings.ts').createKitchenBlock();
  await kitchen.ready;
  const doors = kitchen.getObjectByName('kitchen-sage-cabinet-doors');
  assert(doors, '实际上下柜漆门合并构件存在');
  const paint = doors.material;
  assert.notEqual(paint, originalPaint, '厨房使用局部材质实例');
  assert.equal(paint.metalness, 0);
  assert.equal(paint.map, null, '柜门不呈现石材颜色云纹');
  assert.equal(paint.bumpMap, null, '柜门不呈现石纹法线起伏');
  assert.equal(paint.roughnessMap, null, '缎面高光不被石纹粗糙度调制');
  assert(paint.roughness >= .8 && paint.envMapIntensity <= .3, '均匀低反光漆面');
  assert.equal(paint.color.getHexString(), 'd8c4a5');
  const doorBounds = new THREE.Box3().setFromObject(doors, true);
  assert(doorBounds.min.y < .14 && doorBounds.max.y > 2.07, '暖漆面实际覆盖上下柜门');
  for (const key of ['map', 'bumpMap', 'roughnessMap']) {
    assert.equal(stone[key], stoneMaps[key], '台面石材纹理保持原对象');
    assert.equal(originalPaint[key], originalPaintMaps[key], '其他漆面共享缓存没有被修改');
  }
  const counter = kitchen.getObjectByName('kitchen-stone-countertops');
  const sink = kitchen.getObjectByName('kitchen-real-hollow-sink');
  assert.equal(counter.material, stone, '实际台面仍为原石材');
  assert(sink.material.map && sink.material.bumpMap && sink.material.roughnessMap, '实际水槽仍保留矿物微表面');
  assert.equal(ceramic.bumpMap, ceramicBump, '陶器微表面保持原对象');
  assert.equal(mineralSurface('#d8c4a5', 'paint'), originalPaint, '克隆不会替换共享缓存');
  const materials = new Set(), textures = new Set(); let meshes = 0, triangles = 0, lights = 0;
  kitchen.traverse(object => {
    if (object.isLight) lights++;
    if (!object.isMesh) return;
    meshes++;
    triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    }
  });
  console.log(JSON.stringify({ paint: paint.color.getHexString(), roughness: paint.roughness, envMapIntensity: paint.envMapIntensity,
    bounds: doorBounds, meshes, triangles, materials: materials.size, textures: textures.size, lights, newTextures: 0, newDraws: 0 }));
})().catch(error => { console.error(error); process.exitCode = 1; });
