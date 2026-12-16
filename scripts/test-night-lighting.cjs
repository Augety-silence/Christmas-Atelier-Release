const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { NIGHT_PALETTES } = load('src/lib/scene/nightPalette.ts');
  for (const palette of Object.values(NIGHT_PALETTES)) {
    for (const color of [palette.top, palette.bottom, palette.fog]) {
      const c = new THREE.Color(color);
      assert(
        c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722 < 0.04,
        '每套预设的天空、地平线、雾都保持夜色',
      );
    }
    assert(
      palette.intensity < 0.4 && palette.ambient < 0.3,
      '全域照明服从局部灯光',
    );
  }
  const world = load('src/lib/scene/landscape.ts').createLandscape();
  const terrain = world.root.children.find(
    o => o.isMesh && o.geometry.parameters?.width === 180,
  );
  const gifts = new THREE.Group();
  const dummyGift = new THREE.Mesh(
    new THREE.BoxGeometry(0.6, 0.4, 0.6),
    new THREE.MeshBasicMaterial(),
  );
  dummyGift.position.set(0, 0.2, 2.9);
  gifts.add(dummyGift);
  const lanterns = [-3.8, 3.8].map(x => {
    const root = new THREE.Group();
    root.position.set(x, -0.04, 1.1);
    return root;
  });
  const night = load('src/lib/scene/NightLighting.ts').createNightLighting({
    terrain,
    chalet: world.chalet.root,
    lanterns,
    gifts,
  });
  assert.equal(night.pools.length, 8);
  assert.equal(night.root.children.filter(o => o.isPointLight).length, 2);
  const porchHalo = night.root.getObjectByName('porch-soft-halo');
  const haloLocal = world.chalet.root.worldToLocal(porchHalo.position.clone());
  assert(haloLocal.y > 2.5 && haloLocal.z > 3.4 && porchHalo.scale.x < 0.45 && porchHalo.material.opacity < 0.04,
    '门廊光晕贴合灯串，不能大面积盖在花环和门窗前');
  assert(
    night.root.children.filter(o => o.isPointLight).every(o => !o.castShadow),
  );
  const meshes = night.root.children.filter(o => o.isMesh);
  assert.equal(meshes.length, 2, '八处柔光池只用两批绘制');
  assert.equal(night.root.userData.surfaceLift, 0.0015);
  assert.equal(night.root.userData.poolSupportSurfaces.length, 3, '原地表与两雪路都承托暖光');
  assert(night.root.userData.poolTriangles < 4096, '精确裁面仍低于旧光池网格三角预算');
  const snowRoads = ['exploration-two-bank-walking-trails', 'neighbour-snow-footpath'].map(name => world.root.getObjectByName(name));
  world.root.updateWorldMatrix(true, true);
  const ray = new THREE.Raycaster();
  let checked = 0, occluded = 0, roadChecked = 0;
  for (const mesh of meshes) {
    assert(
      mesh.material.transparent && !mesh.material.depthWrite,
      '柔光不遮住地形与礼物',
    );
    const p = mesh.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 7) {
      ray.set(
        new THREE.Vector3(p.getX(i), 20, p.getZ(i)),
        new THREE.Vector3(0, -1, 0),
      );
      const hit = ray.intersectObjects([terrain, ...snowRoads], false)[0];
      assert(hit, '光池有真实不透明承托面');
      const gap = p.getY(i) - hit.point.y;
      if (gap < 0) occluded++;
      else assert(Math.abs(gap - night.root.userData.surfaceLift) < 1e-5, '可见光片贴合最高承托面');
      checked++;
    }
  }
  for (const road of snowRoads) {
    const p = road.geometry.attributes.position, index = road.geometry.index;
    for (let face = 0; face < index.count; face += 18) {
      const center = new THREE.Vector3();
      for (let k = 0; k < 3; k++) center.add(new THREE.Vector3().fromBufferAttribute(p, index.getX(face + k)).applyMatrix4(road.matrixWorld));
      center.multiplyScalar(1 / 3);
      ray.set(new THREE.Vector3(center.x, 20, center.z), new THREE.Vector3(0, -1, 0));
      const light = ray.intersectObjects(meshes, false)[0];
      if (!light) continue;
      const support = ray.intersectObjects([terrain, ...snowRoads], false)[0];
      assert(Math.abs(light.point.y - support.point.y - night.root.userData.surfaceLift) < 1e-5,
        '道路上方有连续暖光，不能被12/25/27毫米的道路整片遮断');
      roadChecked++;
    }
  }
  assert(roadChecked > 0);
  night.setEnabled(false); assert.equal(night.root.visible, false);
  night.setEnabled(true); assert.equal(night.root.visible, true);
  console.log(
    JSON.stringify({
      nightPresets: Object.keys(NIGHT_PALETTES).length,
      pools: night.pools.length,
      batches: meshes.length,
      addedLights: 2,
      terrainSamples: checked,
      occludedTerrainSamples: occluded,
      roadLightSamples: roadChecked,
      poolTriangles: night.root.userData.poolTriangles,
    }),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
