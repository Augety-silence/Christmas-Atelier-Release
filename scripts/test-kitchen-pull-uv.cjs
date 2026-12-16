const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { woodSurface } = load('src/lib/scene/materials.ts');
  const walnut = woodSurface('#826346', 948);
  const maps = { map: walnut.map, bumpMap: walnut.bumpMap, roughnessMap: walnut.roughnessMap };
  const kitchen = load('src/lib/scene/home/HomeFurnishings.ts').createKitchenBlock();
  await kitchen.ready;
  const pull = kitchen.getObjectByName('kitchen-graphite-edge-pulls');
  assert(pull?.isMesh, '上下柜六根拉手保留独立实际构件');
  assert.notEqual(pull.material, walnut, '拉手材质克隆与柜体材质保持分组');
  assert.equal(pull.material.name, 'home-waxed-wood', '拉手沿用尺寸木纹识别');
  assert(pull.castShadow && pull.receiveShadow, '原阴影行为保留');
  for (const key of Object.keys(maps)) {
    assert.equal(pull.material[key], maps[key], '拉手复用原木材贴图');
    assert.equal(walnut[key], maps[key], '共享缓存未修改');
  }
  const specs = [
    ...[-1.075, -.365, .365, 1.075].map(x => ({ x, y: .829, z: .284, width: .26 })),
    ...[-1.065, 1.065].map(x => ({ x, y: 1.305, z: .079, width: .22 })),
  ];
  const positions = pull.geometry.getAttribute('position'), normals = pull.geometry.getAttribute('normal');
  const uv = pull.geometry.getAttribute('uv');
  const groups = specs.map(() => ({ vertices: 0, testedSides: 0, minX: Infinity, maxX: -Infinity, minV: Infinity, maxV: -Infinity }));
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
    let id = -1, distance = Infinity;
    specs.forEach((spec, index) => {
      if (Math.abs(spec.y - y) > .01) return;
      const delta = Math.abs(spec.x - x);
      if (delta < distance) { distance = delta; id = index; }
    });
    assert(id >= 0, '每个原顶点属于实际上下柜拉手');
    const spec = specs[id], group = groups[id];
    group.vertices++; group.minX = Math.min(group.minX, x); group.maxX = Math.max(group.maxX, x);
    // 长边正面、背面与上下侧用同一1.8m木纹长度，不把整张图压到单件。
    if (Math.abs(normals.getX(i)) >= .8) continue;
    group.testedSides++;
    const localX = x - spec.x, localY = y - spec.y, localZ = z - spec.z;
    const across = Math.abs(normals.getY(i)) > Math.abs(normals.getZ(i)) ? localZ : localY;
    assert(Math.abs(uv.getY(i) - localX / 1.8) < 1e-6, '拉手长向纹理按实际米尺度');
    assert(Math.abs(uv.getX(i) - across / .6) < 1e-6, '拉手厚向与原木材尺寸约定一致');
    group.minV = Math.min(group.minV, uv.getY(i)); group.maxV = Math.max(group.maxV, uv.getY(i));
  }
  groups.forEach((group, i) => {
    assert(group.vertices > 100 && group.testedSides > 100, '每根拉手有实际面覆盖');
    assert(Math.abs(group.maxX - group.minX - specs[i].width) < 1e-6, '拉手实体宽度保留');
    assert(group.maxV - group.minV > specs[i].width / 1.8 - .006 && group.maxV - group.minV < .15,
      '22/26cm拉手只使用实际木纹小片，不重复整张图');
  });
  const materialSet = new Set(); let meshes = 0, triangles = 0;
  kitchen.traverse(object => {
    if (!object.isMesh) return;
    meshes++; triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) materialSet.add(material);
  });
  assert.equal(meshes, 21, '材质名字恢复不会改变原分组绘制');
  assert.equal(triangles, 58628, '只调整UV，不修改实际几何');
  assert.equal(materialSet.size, 15, '拉手独立克隆和原材质数量保留');
  console.log(JSON.stringify({ pulls: groups.map((group, i) => ({ width: specs[i].width, vertices: group.vertices,
    testedSides: group.testedSides, longTextureSpan: group.maxV-group.minV })), meshes, triangles, materials: materialSet.size,
    sharedMaps: true, shadows: true, newTextures: 0, newDraws: 0 }));
})().catch(error => { console.error(error); process.exitCode = 1; });
