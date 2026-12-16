const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const reportPath = 'docs/exploration/neighbour-release-fixed-cross-audit.json';
const files = ['src/lib/scene/materials.ts', 'src/lib/scene/engine.ts', 'src/lib/scene/renderBudget.ts',
  'src/lib/scene/landscape.ts', 'src/lib/scene/chalet.ts', 'src/lib/scene/exterior/Neighbourhood.ts'];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const fingerprints = () => Object.fromEntries(files.map(file => [file, hash(fs.readFileSync(file))]));
(async () => {
  const sourceBefore = fingerprints(), { load } = await createSceneLoader();
  const world = load('src/lib/scene/landscape.ts').createLandscape();
  const batch = load('src/lib/scene/renderBudget.ts').batchStaticGeometry(world.root);
  const active = new Set(), materials = new Set(), textures = new Set(), instances = new Set();
  const meshMaterials = new Set(), meshTextures = new Set();
  world.root.traverse(object => {
    if (object.geometry) active.add(object.geometry);
    if (object.isInstancedMesh) instances.add(object);
    if (object.material) for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material); if (object.isMesh) meshMaterials.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) {
        textures.add(value); if (object.isMesh) meshTextures.add(value);
      }
    }
  });
  assert.equal(meshMaterials.size, 45); assert.equal(meshTextures.size, 18); assert.equal(instances.size, 17);
  const neighbour = world.root.getObjectByName('winter-neighbourhood'), neighbourMaterials = new Set();
  neighbour.traverse(object => { if (object.material) for (const material of Array.isArray(object.material) ? object.material : [object.material]) neighbourMaterials.add(material); });
  const timberMap = load('src/lib/scene/chalet.ts').timberTexture();
  const windowMap = load('src/lib/scene/exterior/WindowSurfaces.ts').createExteriorWindowSurface().map;
  const timber = [...neighbourMaterials].filter(material => material.map === timberMap);
  const windows = [...neighbourMaterials].filter(material => material.map === windowMap);
  assert.equal(timber.length, 1); assert.equal(windows.length, 2);
  const saved = [];
  try {
    for (const material of timber) for (const field of ['map', 'bumpMap', 'roughnessMap']) { saved.push([material, field, material[field]]); material[field] = null; }
    for (const material of windows) for (const field of ['map', 'emissiveMap']) { saved.push([material, field, material[field]]); material[field] = null; }
    const revertedTextures = new Set();
    for (const material of materials) for (const value of Object.values(material)) if (value?.isTexture) revertedTextures.add(value);
    assert.equal(revertedTextures.size, textures.size);
    assert([...textures].every(texture => revertedTextures.has(texture)), '包含Points的完整世界撤销近邻新引用后Texture对象集合逐对象保持');
  } finally { for (const [material, field, value] of saved) material[field] = value; }
  const overlap = [...batch.retired].filter(geometry => active.has(geometry));
  const retiredOnly = [...batch.retired].filter(geometry => !active.has(geometry));
  assert.equal(overlap.length, 2, '必须保留真实active与retired交集，不能避开旧重复负例');
  assert(retiredOnly.length > 0);
  const geometries = new Set([...active, ...batch.retired]), counters = new Map();
  for (const object of [...geometries, ...materials, ...textures, ...instances]) {
    counters.set(object, 0); object.addEventListener('dispose', () => counters.set(object, counters.get(object) + 1));
  }
  load('src/lib/scene/materials.ts').disposeObject(world.root, batch.retired);
  assert([...counters.values()].every(count => count === 1), '真实当前disposeObject(root,retired)所有资源逐对象各一次');
  const engine = fs.readFileSync('src/lib/scene/engine.ts', 'utf8');
  assert.equal(engine.split('disposeObject(this.scene, this.retiredGeometry, { closeImageBitmaps: true });').length - 1, 1);
  assert(!engine.includes('for (const geometry of this.retiredGeometry) geometry.dispose();'));
  const oldReportPath = 'docs/exploration/neighbour-material-surface-cross-audit.json';
  const oldReportBytes = fs.readFileSync(oldReportPath), prior = JSON.parse(oldReportBytes);
  assert.equal(prior.release.current.engineTailRepeatedActiveGeometryEvents, 2);
  const sourceAfter = fingerprints(); assert.deepEqual(sourceBefore, sourceAfter);
  const report = { ok: true, scope: '真实当前createLandscape合批后调用新disposeObject(root,retired)；生产只读、无build或浏览器操作',
    sourceBefore, sourceAfter, sameSources: true, batchCounts: { before: batch.before, after: batch.after },
    activeGeometries: active.size, retiredGeometries: batch.retired.size, activeRetiredOverlap: overlap.length,
    retiredOnlyGeometries: retiredOnly.length, unionGeometryDisposeOnce: geometries.size,
    materialDisposeOnce: materials.size, textureDisposeOnce: textures.size, instancedObjectDisposeOnce: instances.size,
    meshMaterialDisposeOnce: meshMaterials.size, meshTextureDisposeOnce: meshTextures.size,
    collectionScope: 'mesh范围为45材质/18纹理；另外包含Points等非mesh几何、材质和纹理，按disposeObject真实遍历集合验收。',
    completeWorldTextureCount: textures.size, completeWorldTextureSetUnchangedWhenRevertingNeighbourMaps: true,
    historicalMaterialBudgetScopeCorrection: '历史材质报告resources只遍历mesh，18纹理/45材质属于mesh计数；本报告完整遍历计数为19纹理/54材质，并补验同一完整世界撤销近邻贴图引用后的对象集合相同。历史报告保留原版本。',
    allResourceObjectsDisposedExactlyOnce: true, overlapDisposedExactlyOnce: true, retiredOnlyDisposedExactlyOnce: true,
    currentEngineUsesUnifiedDisposeCall: true, separateRetiredLoopRemoved: true,
    historicalReport: { path: oldReportPath, sha256: hash(oldReportBytes), oldRepeatedGeometryEvents: 2, preserved: true },
    gpuReleaseVerified: false, limitation: '验证真实Node事件与当前引擎调用路径，不等于GPU释放验证。',
    scriptSha256: hash(fs.readFileSync(__filename)), command: 'node scripts/audit-neighbour-release-cross.cjs' };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ok: true, report: reportPath, unionGeometries: geometries.size,
    active: active.size, retired: batch.retired.size, overlap: overlap.length, retiredOnly: retiredOnly.length,
    materials: materials.size, textures: textures.size, meshMaterials: meshMaterials.size,
    meshTextures: meshTextures.size, instances: instances.size, sameSources: true }));
})().catch(error => { console.error(error); process.exitCode = 1; });
