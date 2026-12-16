const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

const reportPath = 'docs/exploration/neighbour-material-surface-cross-audit.json';
const sourceFiles = [
  'src/lib/scene/chalet.ts', 'src/lib/scene/exterior/Neighbourhood.ts',
  'src/lib/scene/exterior/WindowSurfaces.ts', 'src/lib/scene/landscape.ts',
  'src/lib/scene/exterior/ExplorationWorld.ts', 'src/lib/scene/exterior/DistantVillage.ts',
  'src/lib/scene/exterior/NeighbourApproach.ts', 'src/lib/scene/exterior/NeighbourSnowSurface.ts',
  'src/lib/scene/renderBudget.ts', 'src/lib/scene/materials.ts',
  'src/lib/scene/CameraCollision.ts', 'src/lib/scene/engine.ts',
];
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const arrayHash = array => sha(Buffer.from(array.buffer, array.byteOffset, array.byteLength));
const sourceHashes = () => Object.fromEntries(sourceFiles.map(file => [file, sha(fs.readFileSync(file))]));

(async () => {
  const sourceBefore = sourceHashes();
  const { load, THREE } = await createSceneLoader();
  const file = 'src/lib/scene/exterior/Neighbourhood.ts';
  const original = fs.readFileSync(file, 'utf8');
  let baselineSource = original;
  const removedChanges = [];
  const replaceExact = (from, to, description) => {
    assert.equal(baselineSource.split(from).length - 1, 1, `基线改动必须唯一：${description}`);
    baselineSource = baselineSource.replace(from, to);
    removedChanges.push(description);
  };
  replaceExact("import { createExteriorWindowSurface } from './WindowSurfaces';\n", '', '去掉近邻新增窗图导入');
  replaceExact("import { timberTexture, timberMicroSurface } from '../chalet';\n", '', '去掉近邻新增缓存木纹导入');
  replaceExact(
    "  // 复用主屋板材；补偿纹理的底色，使原暗木色仍保持同一明度范围。\n"
      + "  const timberColor = new THREE.Color('#58483c'), timberBase = new THREE.Color('#b29b7e');\n"
      + '  timberColor.setRGB(timberColor.r / timberBase.r, timberColor.g / timberBase.g, timberColor.b / timberBase.b);\n'
      + '  const timber = new THREE.MeshStandardMaterial({ color: timberColor, roughness: 0.95,\n'
      + '    map: timberTexture(), bumpMap: timberMicroSurface(), roughnessMap: timberMicroSurface(), bumpScale: .0007 });',
    "  const timber = new THREE.MeshStandardMaterial({ color: '#58483c', roughness: 0.95 });",
    '仅恢复原木墙color与无贴图材质',
  );
  replaceExact('  const windowMap = createExteriorWindowSurface().map;\n', '', '去掉近邻窗map缓存引用');
  assert.equal(baselineSource.split('    map: windowMap, emissiveMap: windowMap,\n').length - 1, 2);
  baselineSource = baselineSource.replaceAll('    map: windowMap, emissiveMap: windowMap,\n', '');
  removedChanges.push('仅去掉两份原暖窗材质map/emissiveMap');
  const baselineExports = {};
  vm.runInNewContext(ts.transpileModule(baselineSource, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText, { exports: baselineExports, Float32Array, Uint8Array,
    require: name => name === 'three' ? THREE : load(path.resolve(path.dirname(file), `${name}.ts`)),
  }, { filename: `${file}:仅撤销材质变化基线` });
  const neighbourhoodModule = load(file);
  const createCurrent = neighbourhoodModule.createNeighbourhood;
  const landscape = load('src/lib/scene/landscape.ts');
  const after = landscape.createLandscape();
  let before;
  try {
    neighbourhoodModule.createNeighbourhood = baselineExports.createNeighbourhood;
    before = landscape.createLandscape();
  } finally { neighbourhoodModule.createNeighbourhood = createCurrent; }
  const neighbourAfter = after.root.getObjectByName('winter-neighbourhood');
  const neighbourBefore = before.root.getObjectByName('winter-neighbourhood');
  assert(neighbourAfter && neighbourBefore);
  const timberOf = root => root.getObjectByName('neighbour-house-1').getObjectByName('timber-house').material;
  const warmOf = root => root.getObjectByName('neighbour-house-1').getObjectByName('lit-window').material;
  const softOf = root => root.getObjectByName('neighbour-house-1').getObjectByName('attic-window').material;
  const targetPairs = [[timberOf(neighbourAfter), timberOf(neighbourBefore)],
    [warmOf(neighbourAfter), warmOf(neighbourBefore)], [softOf(neighbourAfter), softOf(neighbourBefore)]];
  assert.equal(new Set(targetPairs.map(pair => pair[0])).size, 3);
  const [timber, warm, soft] = targetPairs.map(pair => pair[0]);
  const timberApi = load('src/lib/scene/chalet.ts');
  const timberMap = timberApi.timberTexture(), timberMicro = timberApi.timberMicroSurface();
  const windowMap = load('src/lib/scene/exterior/WindowSurfaces.ts').createExteriorWindowSurface().map;
  assert.equal(timber.map, timberMap); assert.equal(timber.bumpMap, timberMicro);
  assert.equal(timber.roughnessMap, timberMicro);
  assert.equal(timberApi.timberTexture(), timberMap); assert.equal(timberApi.timberMicroSurface(), timberMicro);
  for (const material of [warm, soft]) {
    assert.equal(material.map, windowMap); assert.equal(material.emissiveMap, windowMap);
  }
  const chaletMaterials = new Set();
  after.chalet.root.traverse(object => {
    if (object.material) for (const material of Array.isArray(object.material) ? object.material : [object.material])
      chaletMaterials.add(material);
  });
  assert([...chaletMaterials].some(material => material.map === timberMap && material.bumpMap === timberMicro
    && material.roughnessMap === timberMicro), '必须与主屋实际材质同缓存对象');
  assert([...chaletMaterials].some(material => material.map === windowMap && material.emissiveMap === windowMap));
  const expectedColor = new THREE.Color('#58483c'), baseColor = new THREE.Color('#b29b7e');
  expectedColor.setRGB(expectedColor.r / baseColor.r, expectedColor.g / baseColor.g, expectedColor.b / baseColor.b);
  assert.deepEqual(timber.color.toArray(), expectedColor.toArray());
  assert.equal(timber.bumpScale, .0007);

  const textureDescription = texture => ({ name: texture.name, type: texture.type, format: texture.format,
    colorSpace: texture.colorSpace, mapping: texture.mapping, wrapS: texture.wrapS, wrapT: texture.wrapT,
    repeat: texture.repeat.toArray(), offset: texture.offset.toArray(), center: texture.center.toArray(),
    rotation: texture.rotation, matrix: texture.matrix.toArray(), matrixAutoUpdate: texture.matrixAutoUpdate,
    minFilter: texture.minFilter, magFilter: texture.magFilter, anisotropy: texture.anisotropy,
    flipY: texture.flipY, generateMipmaps: texture.generateMipmaps,
    image: { width: texture.image?.width, height: texture.image?.height,
      data: texture.image?.data ? arrayHash(texture.image.data) : null } });
  const stable = (value, seen = new Set()) => {
    if (value === undefined) return '__undefined';
    if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
    if (typeof value === 'function') return value.toString();
    if (value.isTexture) return textureDescription(value);
    if (ArrayBuffer.isView(value)) return { type: value.constructor.name, hash: arrayHash(value) };
    if (value.toArray && !Array.isArray(value)) return value.toArray();
    if (seen.has(value)) return '__circular';
    seen.add(value);
    const result = Array.isArray(value) ? value.map(item => stable(item, seen))
      : Object.fromEntries(Object.keys(value).sort().filter(key => !['id', 'uuid', '_listeners'].includes(key))
        .map(key => [key, stable(value[key], seen)]));
    seen.delete(value); return result;
  };
  const materialDescription = material => stable(Object.fromEntries(Object.entries(material)
    .filter(([key]) => !['id', 'uuid', '_listeners'].includes(key))));
  const normalization = new Map(targetPairs.map(([current, prior], index) => [current,
    { prior, fields: index === 0 ? ['color', 'map', 'bumpMap', 'roughnessMap', 'bumpScale'] : ['map', 'emissiveMap'] }]));
  const normalizedMaterial = material => {
    const result = materialDescription(material), entry = normalization.get(material);
    if (entry) for (const field of entry.fields) result[field] = stable(entry.prior[field]);
    return result;
  };
  for (const [current, prior] of targetPairs)
    assert.deepEqual(normalizedMaterial(current), materialDescription(prior), '只允许明确列出的材质字段改变');
  const geometryDescription = geometry => ({
    attributes: Object.fromEntries(Object.entries(geometry.attributes).map(([key, attr]) => [key,
      { itemSize: attr.itemSize, normalized: attr.normalized, count: attr.count, hash: arrayHash(attr.array) }])),
    index: geometry.index ? { type: geometry.index.array.constructor.name, hash: arrayHash(geometry.index.array) } : null,
    groups: stable(geometry.groups), drawRange: stable(geometry.drawRange), morphAttributes: stable(geometry.morphAttributes),
  });
  const describeScene = (root, normalize = false) => {
    root.updateMatrixWorld(true); const records = [];
    root.traverse(object => records.push({ name: object.name, type: object.type, visible: object.visible,
      matrix: object.matrix.toArray(), matrixWorld: object.matrixWorld.toArray(),
      castShadow: object.castShadow, receiveShadow: object.receiveShadow, renderOrder: object.renderOrder,
      geometry: object.geometry ? geometryDescription(object.geometry) : null,
      instanceMatrix: object.instanceMatrix ? arrayHash(object.instanceMatrix.array) : null,
      instanceColor: object.instanceColor ? arrayHash(object.instanceColor.array) : null,
      count: object.isInstancedMesh ? object.count : null,
      materials: object.material ? (Array.isArray(object.material) ? object.material : [object.material])
        .map(normalize ? normalizedMaterial : materialDescription) : null,
      light: object.isLight ? { color: object.color.toArray(), intensity: object.intensity } : null,
    })); return records;
  };
  assert.deepEqual(describeScene(after.root, true), describeScene(before.root), '完整世界几何/属性/实例/变换/其余材质/灯保持');
  const terrainSamples = [];
  for (let z = -80; z <= 80; z += 5) for (let x = -80; x <= 80; x += 5) {
    assert.equal(after.terrainHeight(x, z), before.terrainHeight(x, z));
    assert.equal(after.groundHeight(x, z), before.groundHeight(x, z));
    terrainSamples.push([x, z, after.terrainHeight(x, z), after.groundHeight(x, z)]);
  }
  assert.deepEqual(stable(after.walkObstacles), stable(before.walkObstacles));
  const cameraBoxes = load('src/lib/scene/CameraCollision.ts').cameraObstacleBoxes;
  const boxesAfter = cameraBoxes(after.root), boxesBefore = cameraBoxes(before.root);
  const boxRecords = boxes => boxes.map(box => [...box.min.toArray(), ...box.max.toArray()]);
  assert.deepEqual(boxRecords(boxesAfter), boxRecords(boxesBefore));
  const resources = root => {
    const geometries = new Set(), materials = new Set(), textures = new Set(), instances = new Set(); let meshes = 0, lights = 0, triangles = 0;
    root.traverse(object => {
      if (object.isLight) lights++;
      if (!object.isMesh) return;
      meshes++; geometries.add(object.geometry);
      if (object.isInstancedMesh) instances.add(object);
      triangles += (object.geometry.index ? object.geometry.index.count : object.geometry.attributes.position.count) / 3 * (object.isInstancedMesh ? object.count : 1);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material);
        for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
      }
    }); return { geometries, materials, textures, instances, meshes, lights, triangles };
  };
  const budget = root => { const r = resources(root); return { meshes: r.meshes, geometries: r.geometries.size,
    materials: r.materials.size, textures: r.textures.size, instances: r.instances.size, lights: r.lights, triangles: r.triangles }; };
  assert.deepEqual(budget(after.root), budget(before.root));
  assert.equal(resources(neighbourAfter).materials.size, 9);
  assert.equal(resources(neighbourBefore).materials.size, 9);
  assert.equal(resources(neighbourAfter).lights, 0); assert.equal(resources(neighbourBefore).lights, 0);
  const worldTextures = resources(after.root).textures;
  const saved = [];
  try {
    for (const [material, { prior, fields }] of normalization) for (const field of fields) {
      saved.push([material, field, material[field]]); material[field] = prior[field];
    }
    const sameWorldBaselineTextures = resources(after.root).textures;
    assert.equal(worldTextures.size, sameWorldBaselineTextures.size);
    assert([...worldTextures].every(texture => sameWorldBaselineTextures.has(texture)), '同一完整世界撤销新材质引用后Texture对象集合必须逐对象相同');
  } finally { for (const [material, field, value] of saved) material[field] = value; }
  const textureSignatures = root => [...resources(root).textures].map(texture => JSON.stringify(textureDescription(texture))).sort();
  assert.deepEqual(textureSignatures(after.root), textureSignatures(before.root));
  const unbatched = budget(after.root);
  const batchStaticGeometry = load('src/lib/scene/renderBudget.ts').batchStaticGeometry;
  const batchAfter = batchStaticGeometry(after.root), batchBefore = batchStaticGeometry(before.root);
  assert.deepEqual(describeScene(after.root, true), describeScene(before.root), '真实合批之后全部几何/UV/index/变换/材质引用保持');
  assert.deepEqual(budget(after.root), budget(before.root));
  assert.equal(batchAfter.before, batchBefore.before); assert.equal(batchAfter.after, batchBefore.after);
  assert.equal(batchAfter.retired.size, batchBefore.retired.size);
  assert.equal(worldTextures.size, resources(after.root).textures.size);
  assert([...worldTextures].every(texture => resources(after.root).textures.has(texture)));
  const targetMeshes = (root, selected) => { const meshes = []; root.traverse(object => {
    if (object.isMesh && selected.has(object.material)) meshes.push(object);
  }); return { meshes: meshes.length, materials: new Set(meshes.map(mesh => mesh.material)).size }; };
  const windowBatches = targetMeshes(neighbourAfter, new Set([warm, soft]));
  const timberBatches = targetMeshes(neighbourAfter, new Set([timber]));
  assert.deepEqual(windowBatches, { meshes: 6, materials: 2 });
  assert.deepEqual(timberBatches, { meshes: 6, materials: 1 });
  assert.deepEqual(windowBatches, targetMeshes(neighbourBefore, new Set([targetPairs[1][1], targetPairs[2][1]])));
  assert.deepEqual(timberBatches, targetMeshes(neighbourBefore, new Set([targetPairs[0][1]])));
  const releaseAudit = (world, batch) => {
    const r = resources(world.root), counters = { geometries: new Map(), materials: new Map(), textures: new Map(), instances: new Map() }, listeners = [];
    for (const key of Object.keys(counters)) for (const object of r[key]) {
      counters[key].set(object, 0); const callback = () => counters[key].set(object, counters[key].get(object) + 1);
      object.addEventListener('dispose', callback); listeners.push([object, callback]);
    }
    load('src/lib/scene/materials.ts').disposeObject(world.root);
    for (const [key, values] of Object.entries(counters)) assert([...values.values()].every(value => value === 1), `disposeObject共享${key}释放一次`);
    const disposeObjectCounts = Object.fromEntries(Object.entries(counters).map(([key, values]) => [key, values.size]));
    const overlap = [...batch.retired].filter(geometry => r.geometries.has(geometry));
    // 引擎现有退役几何释放顺序照原样复核；不能通过跳过交集掩盖重复。
    for (const geometry of batch.retired) geometry.dispose();
    const repeatedActiveGeometryEvents = [...counters.geometries.values()].filter(count => count > 1).length;
    for (const [object, callback] of listeners) object.removeEventListener('dispose', callback);
    assert.equal(repeatedActiveGeometryEvents, overlap.length);
    return { disposeObjectCounts, sharedTexturesAndMaterialsDisposedOnce: true,
      activeRetiredGeometryOverlap: overlap.length, engineTailRepeatedActiveGeometryEvents: repeatedActiveGeometryEvents,
      scope: '真实disposeObject单次调用；另按engine现有retiredGeometry循环记录原有几何交集，GPU资源释放未验证' };
  };
  const releasedAfter = releaseAudit(after, batchAfter), releasedBefore = releaseAudit(before, batchBefore);
  assert.deepEqual(releasedAfter, releasedBefore, '材质变化不得新增释放差异');
  const imageNotes = {
    'neighbour-window-full-route-before': '路上主窗近乎纯白，阁楼窗为浅亮片；暖光可识别。',
    'neighbour-window-full-route-candidate': '路上主窗呈暖黄并读得到窗棂，阁楼与侧窗同步变暖；主屋前墙因窗光晕缩小显得更暗。',
    'neighbour-window-full-window-before': '窗前四块玻璃近乎纯白，薄帘细节不可读，外围光晕较强。',
    'neighbour-window-full-window-candidate': '窗前可读竖向薄帘与暖黄渐变，窗棂更清楚，仍维持暖窗辨识。',
    'neighbour-timber-route-before': '路上近邻木墙偏整块暗色，近景窗光与远村构图清楚。',
    'neighbour-timber-route-candidate': '路上前墙和山墙出现轻微横向板缝，整体改动较轻；窗光仍与原图相同。',
    'neighbour-timber-window-before': '窗前墙面大体平坦，窗旁和右侧未亮窗附近缺少木纹层次。',
    'neighbour-timber-window-candidate': '窗前能读到横向板缝及细纤维，右侧暗墙也有层次；高亮窗仍过曝，木纹候选未包含窗光候选。',
  };
  const visualEvidence = [];
  for (const metadataFile of ['docs/exploration/neighbour-window-full-static.json', 'docs/exploration/neighbour-timber-candidate-static.json']) {
    const metadata = JSON.parse(fs.readFileSync(metadataFile, 'utf8'));
    assert(metadata.ok && metadata.errors.length === 0 && metadata.pictures.length === 4);
    const images = metadata.pictures.map(picture => {
      const bytes = fs.readFileSync(picture.path);
      assert.equal(bytes.length, picture.bytes); assert.equal(sha(bytes), picture.sha256);
      assert(imageNotes[picture.name]);
      return { ...picture, independentlyViewed: true, observation: imageNotes[picture.name], metadataHashVerified: true };
    });
    for (let i = 0; i < 4; i += 2) {
      assert.deepEqual(images[i].position, images[i + 1].position); assert.deepEqual(images[i].target, images[i + 1].target);
      for (const key of ['draws', 'textures', 'triangles']) assert.equal(images[i][key], images[i + 1][key]);
    }
    visualEvidence.push({ metadataFile, metadataSha256: sha(fs.readFileSync(metadataFile)),
      build: metadata.build, changed: metadata.changed, pixels: metadata.pixels, time: metadata.time,
      materials: metadata.materials, meshes: metadata.panes, images,
      conclusion: '同Bm0构建真实合批后的材质克隆候选图；尚未以图证明新源码dist视觉或性能验收。' });
  }
  const sourceAfter = sourceHashes(); assert.deepEqual(sourceBefore, sourceAfter, '本轮读取与执行期间生产源码保持');
  const report = { ok: true, scope: '当前真实createLandscape与只撤销近邻木墙/暖窗材质变化的基线；生产只读，无build或浏览器操作',
    sourceBefore, sourceAfter, sameSources: true, baselineSourceSha256: sha(baselineSource), removedChanges,
    originalNeighbourMaterials: 9, currentNeighbourMaterials: 9, neighbourRealtimeLights: 0,
    completeWorldGeometryAttributesIndexInstancesTransformsAndOtherMaterialsPreserved: true,
    terrainAndWalkHeightSamples: terrainSamples.length, terrainAndWalkHeightSamplesSha256: sha(JSON.stringify(terrainSamples)),
    cameraBoxCount: boxesAfter.length, cameraBoxesSha256: sha(JSON.stringify(boxRecords(boxesAfter))), walkObstaclesPreserved: true,
    unbatchedBudget: unbatched, batchedBudget: budget(after.root), batchCounts: { before: batchAfter.before, after: batchAfter.after, retiredGeometries: batchAfter.retired.size },
    sameWorldTextureObjectSetBeforeAndAfterMaterialChange: true, completeWorldTextureCount: worldTextures.size,
    noNewTextureObjectsFromNeighbourMaterials: true, batchTextureObjectSetPreserved: true,
    cacheObjectsSharedWithActualChalet: true, timberAlbedo: textureDescription(timberMap), timberMicro: textureDescription(timberMicro),
    windowMap: textureDescription(windowMap), targetWindowBatches: windowBatches, targetTimberBatches: timberBatches,
    timberColorLinearRatio: expectedColor.toArray(), timberColorCompensationScope: '按#b29b7e静态底色的linear RGB近似补偿；不等于全图平均亮度一致',
    release: { current: releasedAfter, baseline: releasedBefore, noNewReleaseDifference: true,
      engineTailScope: '若activeRetiredGeometryOverlap非零，这是同基线已有的引擎几何重复dispose事件；不能声明引擎全部资源零重复。' },
    visualEvidence, finalDistVisualAccepted: false, gpuPerformanceAccepted: false,
    scriptSha256: sha(fs.readFileSync(__filename)), command: 'node scripts/audit-neighbour-material-surface.cjs',
  };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ok: true, report: reportPath, unbatched, batched: report.batchedBudget,
    neighbourMaterials: 9, neighbourLights: 0, textures: worldTextures.size, windowBatches, timberBatches,
    release: releasedAfter, independentlyViewedImages: 8, sameSources: true }));
})().catch(error => { console.error(error); process.exitCode = 1; });
