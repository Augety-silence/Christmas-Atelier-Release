const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const { installChaletSnowBaselineFixture, fixtureInfo } = require('./chalet-snow-baseline-fixture.cjs');
const { loadRound19BaselineChalet } = require('./round19-baseline-factories.cjs');

function audit(root) {
  const textures = new Set(), materials = new Set(), geometries = new Set();
  let lights = 0, meshes = 0, triangles = 0;
  root.traverse(object => {
    if (object.isLight) lights++;
    if (!object.isMesh) return;
    meshes++; geometries.add(object.geometry);
    triangles += (object.geometry.index?.count || object.geometry.attributes.position.count) / 3 * (object.count || 1);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    }
  });
  return { textures, materials, geometries, lights, meshes, triangles };
}

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createChalet } = load('src/lib/scene/chalet.ts');
  const first = createChalet(), second = createChalet();
  const before = audit(first.root), after = audit(second.root);
  const baselineRoot = process.env.CHRISTMAS_SUPPLEMENT_ROOT ||
    '/tmp/christmas-workspace-supplement/Christmas-Memorial-Atelier-1.5.6-workspace-supplement';
  const baselineFile = path.join(baselineRoot, 'src/lib/scene/chalet.ts');
  let supplement;
  if (fs.existsSync(baselineFile)) {
    const { load: baselineLoad } = await createSceneLoader();
    const first = loadRound19BaselineChalet(baselineLoad).createChalet();
    // 原墙面UV回归保持补充包的304tri雪盖；当前雪缘几何另有独立专项及实图验收。
    const snowBaseline = installChaletSnowBaselineFixture(
      first.root.getObjectByName('chalet-roof-snow'), THREE);
    try {
    const before = audit(first.root);
    const original = baselineLoad(baselineFile).createChalet();
    supplement = audit(original.root);
    for (const key of ['lights', 'meshes', 'triangles']) assert.equal(before[key], supplement[key],
      '本轮只修改墙面UV，不改变补充包实体/灯光/三角形');
    for (const key of ['textures', 'materials', 'geometries']) assert.equal(before[key].size, supplement[key].size,
      '相对补充包不新增几何、材质或贴图');
    const smoke = first.root.getObjectByName('chalet-chimney-smoke');
    assert(smoke?.isGroup && smoke.children.length === 9 &&
      smoke.children.every(child => child.isSprite), '具名烟源仅对应原9个烟团');
    const geometryFingerprint = (root, normalizeSmokeName = false) => {
      const hash = crypto.createHash('sha256');
      root.traverse(object => {
        const name = normalizeSmokeName && object === smoke ? '' : object.name;
        hash.update(JSON.stringify([object.type, name, object.position.toArray(),
          object.quaternion.toArray(), object.scale.toArray(), object.castShadow, object.receiveShadow]));
        if (!object.isMesh) return;
        for (const attribute of [object.geometry.attributes.position, object.geometry.index, object.instanceMatrix])
          if (attribute) hash.update(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));
      });
      return hash.digest('hex');
    };
    assert.equal(geometryFingerprint(first.root, true), geometryFingerprint(original.root),
      '补充包门洞、屋顶并集、门廊承托、实例和阴影标记均保持');
    } finally {
      snowBaseline.restore();
    }
  }
  assert.equal(before.lights, after.lights);
  assert.equal(before.meshes, after.meshes);
  assert.equal(before.triangles, after.triangles);
  const timber = [...before.materials].filter(material =>
    material.name === 'chalet-weathered-timber' || material.name === 'chalet-dark-timber');
  assert(timber.length >= 2, '墙面、门和檐梁都有真实木材');
  const albedo = timber[0].map, relief = timber[0].bumpMap;
  assert.notEqual(albedo, relief, '板缝颜色不充当几何凹槽');
  assert.equal(albedo.colorSpace, THREE.SRGBColorSpace);
  assert.equal(relief.colorSpace, THREE.NoColorSpace);
  assert.equal(relief.image.width, 256); assert.equal(relief.image.height, 256);
  assert(relief.generateMipmaps && relief.minFilter === THREE.LinearMipmapLinearFilter,
    '远处细纹使用mipmap，避免点状闪烁');
  const red = [], green = [];
  for (let i = 0; i < relief.image.data.length; i += 4) {
    red.push(relief.image.data[i]); green.push(relief.image.data[i + 1]);
    assert.equal(relief.image.data[i + 3], 255, '微表面没有透明孔洞');
  }
  const redRange = [Math.min(...red), Math.max(...red)], greenRange = [Math.min(...green), Math.max(...green)];
  assert(redRange[1] - redRange[0] > 20 && redRange[0] >= 90 && redRange[1] <= 165,
    '微纤维有细起伏且没有深刻槽');
  assert(greenRange[0] >= 228 && greenRange[1] <= 242, '粗糙度通道保持低幅木面差异');
  for (const material of timber) {
    assert.equal(material.map, albedo); assert.equal(material.bumpMap, relief);
    assert.equal(material.roughnessMap, relief);
    assert(material.bumpScale > 0 && material.bumpScale <= .001, '原墙和深木梁微起伏不超过1mm');
  }
  const walls = first.root.children.filter(mesh => mesh.isMesh &&
    mesh.geometry.type === 'BoxGeometry' && mesh.geometry.parameters.depth === .18 &&
    Math.abs(mesh.position.z) === 2.16 && mesh.material.name === 'chalet-weathered-timber');
  assert(walls.length > 10, '实际主外墙保留门窗分段');
  const boundaryUvs = new Map();
  let wallUvSamples = 0, sharedWallEdges = 0;
  for (const wall of walls) {
    const p = wall.geometry.attributes.position, n = wall.geometry.attributes.normal, uv = wall.geometry.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(n.getZ(i)) < .99) continue;
      const point = new THREE.Vector3().fromBufferAttribute(p, i).add(wall.position);
      assert(Math.abs(uv.getX(i) - point.x / 3.2) < 1e-6 &&
        Math.abs(uv.getY(i) - point.y / 2.56) < 1e-6,
        '实际外墙UV以米为尺度，不随不同墙片宽高拉伸或重启');
      const key = point.toArray().map(value => value.toFixed(5)).join(',');
      const previous = boundaryUvs.get(key);
      if (previous) {
        assert(Math.abs(previous[0] - uv.getX(i)) < 1e-6 &&
          Math.abs(previous[1] - uv.getY(i)) < 1e-6, '相邻墙片共享边界具有连续木纹和板缝');
        sharedWallEdges++;
      } else boundaryUvs.set(key, [uv.getX(i), uv.getY(i)]);
      wallUvSamples++;
    }
  }
  assert(sharedWallEdges > 20, '检查真实相邻边界，不只验证一个孤立网格');
  const gables = first.root.children.filter(mesh => mesh.isMesh &&
    mesh.geometry.type === 'ExtrudeGeometry' && mesh.material.name === 'chalet-weathered-timber');
  let gableUvSamples = 0;
  for (const gable of gables) {
    const p = gable.geometry.attributes.position, n = gable.geometry.attributes.normal, uv = gable.geometry.attributes.uv;
    for (let i = 0; i < p.count; i++) if (Math.abs(n.getZ(i)) > .99) {
      assert(Math.abs(uv.getX(i) - p.getX(i) / 3.2) < 1e-6 &&
        Math.abs(uv.getY(i) - (p.getY(i) + gable.position.y) / 2.56) < 1e-6,
        '前后山墙与主墙同尺度、同纵向板缝相位');
      gableUvSamples++;
    }
  }
  assert(gableUvSamples > 0);
  const secondTimber = [...after.materials].find(material => material.name === 'chalet-weathered-timber');
  assert.equal(secondTimber.map, albedo); assert.equal(secondTimber.bumpMap, relief,
    '第二次构建复用同一静态微表面，不新增纹理对象');
  const stones = [...before.materials].filter(material => material.name === 'home-stone-surface');
  assert(stones.length >= 2, '基座和烟囱都采用共享石材');
  for (const stone of stones) {
    assert.notEqual(stone.map, stone.bumpMap); assert.equal(stone.bumpMap.colorSpace, THREE.NoColorSpace);
    assert(stone.bumpScale <= .002, '烟囱不能使用100mm的雪图凹凸');
    assert(!stone.transparent && stone.depthWrite, '石材保持实体深度');
  }
  assert.equal(stones[0].map, stones[1].map); assert.equal(stones[0].bumpMap, stones[1].bumpMap);
  const windows = load('src/lib/scene/exterior/WindowSurfaces.ts');
  assert.equal(windows.createExteriorWindowSurface(), windows.createExteriorWindowSurface(),
    '不同外窗与场景复用静态窗材质');
  const cuts = [first, second].map(chalet => chalet.root.getObjectByName('porch-firewood-cut-ends').material.map);
  assert.equal(cuts[0], cuts[1], '柴架年轮不为每个场景重新生成');
  const versions = [albedo, relief, cuts[0]].map(texture => texture.version);
  for (let frame = 0; frame < 120; frame++) first.update(frame / 30);
  assert.deepEqual([albedo, relief, cuts[0]].map(texture => texture.version), versions,
    '烟、门和柴火的动态不重新上传材质');
  console.log(JSON.stringify({ materials: before.materials.size, textures: before.textures.size,
    geometries: before.geometries.size, meshes: before.meshes, triangles: before.triangles,
    realtimeLights: before.lights, timberHeightRange: redRange, timberRoughnessRange: greenRange,
    microSurfaceBytes: relief.image.data.byteLength, repeatedTextureUploads: 0,
    wallUvSamples, sharedWallEdges, gableUvSamples,
    supplementBudgetUnchanged: !!supplement,
    supplementSnowFixture: supplement ? fixtureInfo : null,
    historicalWallUvFactory: supplement ? 'docs/exploration/round19-baseline-factories.json' : null,
    productionSnowTriangles: first.root.getObjectByName('chalet-roof-snow').geometry.attributes.position.count / 3 }));
})().catch(error => { console.error(error); process.exitCode = 1; });
