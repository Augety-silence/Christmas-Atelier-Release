const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const assert = require('node:assert/strict'), crypto = require('node:crypto'), ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const reportPath = 'docs/exploration/round19-default-integration-independent.json';
const plain = value => JSON.parse(JSON.stringify(value));
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const bytesHash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const attributeHash = a => bytesHash(Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength));
const arrayHashes = g => Object.fromEntries(['position', 'normal'].map(n => [n, attributeHash(g.attributes[n])]));
const report = { schemaVersion: 1, recordedUtc: new Date().toISOString(), ok: false,
  scope: '独立CPU默认集成验真：当前真实createWorld/createChalet、固定304→v3→已验v2逐字节数组、临时几何释放、原engine安装段与完整dispose方法。只新增脚本/报告，不修改核心、候选或浏览器；不是GPU draw/FPS或原生视觉验证。', stages: [] };
if (fs.existsSync(reportPath)) {
  const previous = JSON.parse(fs.readFileSync(reportPath));
  if (previous.priorAttempts) report.priorAttempts = previous.priorAttempts;
  if (previous.failure) report.priorAttempts = [...(report.priorAttempts ?? []), { recordedUtc: previous.recordedUtc,
    failure: previous.failure, stages: previous.stages,
    interpretation: '首次失败保留。若源于VM跨上下文数组原型，则逐项严格引用核对修正专项，不能当作生产失败或放宽保护范围。' }];
}
let stage = '读取版本';
const passed = name => { report.stages.push({ stage: name, passed: true }); };
const canvasDocument = () => {
  const gradient = { addColorStop() {} };
  const context = new Proxy({ measureText: x => ({ width: String(x).length * 16 }),
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }) },
  { get: (target, key) => target[key] || (String(key).startsWith('create') ? () => gradient : () => {}) });
  return { createElement: () => ({ width: 512, height: 512, getContext: () => context }) };
};
function compileFrozen(file, canonicalFile, loader) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports, Float32Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Uint8ClampedArray,
    document: canvasDocument(), require(name) {
      if (name === 'three') return loader.THREE;
      return loader.load(path.resolve(path.dirname(canonicalFile), `${name}.ts`));
    } }, { filename: file });
  return exports;
}
function inventory(root, THREE) {
  const geometries = new Set(), materials = new Set(), textures = new Set();
  let objects = 0, renderableObjects = 0, sprites = 0, instances = 0, triangles = 0;
  root.traverse(o => {
    objects++;
    if (o.isSprite) sprites++;
    if (!o.geometry || !o.material) return;
    renderableObjects++; geometries.add(o.geometry);
    if (o.isInstancedMesh) instances += o.count;
    triangles += (o.geometry.index?.count ?? o.geometry.attributes.position?.count ?? 0) / 3 * (o.isInstancedMesh ? o.count : 1);
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      materials.add(m);
      for (const v of Object.values(m)) if (v instanceof THREE.Texture) textures.add(v);
    }
  });
  return { counts: { objects, renderableObjects, sprites, instances, geometries: geometries.size,
    materials: materials.size, textures: textures.size, triangleInventory: triangles }, geometries, materials, textures };
}

async function appendNativeEvidence(target) {
  const evidenceBase = 'docs/exploration/';
  const evidenceFiles = ['round19-source-build.json', 'round19-runtime-state.json',
    'round19-production-static.json', 'round19-haze-live-programs.json'];
  const [build, runtime, capture, live] = evidenceFiles.map(file => JSON.parse(fs.readFileSync(evidenceBase + file)));
  for (const evidence of [build, runtime, capture, live]) assert.equal(evidence.ok, true);
  for (const [file, digest] of Object.entries(target.sourceHashes)) assert.equal(sha(file), digest);
  for (const [file, digest] of Object.entries(build.sourceHashes)) {
    assert.equal(sha(file), digest);
    if (target.sourceHashes[file]) assert.equal(target.sourceHashes[file], digest);
  }
  const bundle = `dist/assets/${build.build}`;
  assert.equal(sha(bundle), build.engineBundleSha256);
  for (const evidence of [runtime, capture, live]) {
    assert.equal(evidence.build.length, 1); assert(evidence.build[0].endsWith(`/assets/${build.build}`));
    assert.equal(evidence.browserSession, 'local'); assert.equal(evidence.browserTab, 1052637133);
    assert.equal(evidence.hidden, true);
  }
  assert.equal(runtime.software, false); assert.equal(runtime.ready, true); assert.equal(runtime.interactive, true);
  assert.deepEqual(runtime.errors, []); assert.deepEqual(capture.shaderErrors, []); assert.equal(capture.restored, true);
  assert.deepEqual({ position: capture.roof.positionHash, normal: capture.roof.normalHash }, target.snow.actualFactoryHashes);
  assert.deepEqual([capture.roof.triangles, capture.roof.topologyVersion, capture.roof.depositionVersion], [8882, 3, 2]);
  const loader = await createSceneLoader();
  const wind = loader.load('src/lib/scene/exterior/SmokeWindTrajectory.ts').sampleSmokeWindTrajectory;
  const shapeApi = loader.load('src/lib/scene/exterior/SmokeWispsCandidate.ts');
  const texture = shapeApi.createSmokeWispTextureData();
  const textureHash = bytesHash(Buffer.from(texture.data.buffer, texture.data.byteOffset, texture.data.byteLength));
  assert.deepEqual(capture.smokeTexture, { dataHash: textureHash, height: texture.height, version: 1, width: texture.width });
  assert.equal(capture.pictures.length, 9);
  let maxPuffError = 0, checkedPuffs = 0;
  const puffCases = capture.pictures.map(picture => {
    assert.equal(picture.puffs.length, 9);
    let maxError = 0;
    picture.puffs.forEach((puff, index) => {
      const w = wind(picture.time, index, -1.7), s = shapeApi.sampleSmokeWispShape(picture.time, index);
      const expected = [...[w.x, w.y, w.z], s.scaleX, s.scaleY, s.scaleZ, w.opacity, s.rotationOffset];
      const actual = [...puff.position, ...puff.scale, puff.opacity, puff.rotation];
      expected.forEach((value, i) => { const error = Math.abs(value - actual[i]);
        assert(Number.isFinite(error) && error <= 1e-12, `${picture.name} puff${index} 分量${i}偏差`);
        maxError = Math.max(maxError, error); });
      checkedPuffs++;
    });
    maxPuffError = Math.max(maxPuffError, maxError);
    return { name: picture.name, time: picture.time, puffs: 9, maxAbsoluteError: maxError };
  });
  assert.equal(checkedPuffs, 81);
  for (const key of ['burningOffImmediate', 'burningOffAcrossSeek', 'burningOnImmediate', 'nativeLodAbsent']) assert.equal(capture[key], true);
  assert.equal(capture.photos, 50);
  assert.deepEqual(capture.needles, [{ count: 39900, trianglesPerInstance: 4 }, { count: 4433, trianglesPerInstance: 4 }]);
  const findings = {
    overview: '主树、照片人物、暖屋仍可读，三效果同屏保持主体；背景远近层次存在，远树内部对比仍有压缩。照片内容与旧图不同，不作跨图照片像素保持结论。',
    'roof-approach': '近木屋、暖窗及雪缘完整，当前视角看不到主雪盖大面，不能据此判断全部雪面。',
    creek: '溪流及远林保持远近层次；远树灰化仍压缩内部对比，比v1的亮填色收敛。',
    neighbour: '邻屋、雪地与后景层次可读，未见明显新增遮挡或过亮背景抢眼。',
    'roof-oblique': 'v2宽雪枕与肩部平缓体积保留，v1三角暗折及门廊长斜折未重现。原三角楔形凸起和檐底细条纹仍在，不能称全部瑕疵修复。',
    'smoke-0': '细软不对称烟缕，可见轻微软分节；未见明显等距长椭圆、硬直柱或硬矩形边。',
    'smoke-3': '细软不对称烟缕，可见轻微软分节；未见明显等距长椭圆、硬直柱或硬矩形边。',
    'smoke-8': '细软不对称烟缕，可见轻微软分节；未见明显等距长椭圆、硬直柱或硬矩形边。',
    'smoke-16': '细软不对称烟缕，可见轻微软分节；未见明显等距长椭圆、硬直柱或硬矩形边。',
  };
  const pictures = capture.pictures.map(picture => {
    const file = evidenceBase + picture.file, name = picture.name.replace('round19-source-', '');
    assert(findings[name]); assert.equal(fs.statSync(file).size, picture.bytes);
    return { name, path: file, sha256: sha(file), bytes: picture.bytes, rgbaHash: picture.rgbaHash,
      personallyInspectedFullImage: true, findings: findings[name], time: picture.time,
      camera: { position: picture.position, target: picture.target, pixels: [1470, 695], fov: 43, exposure: picture.exposure },
      budget: { calls: picture.calls, triangles: picture.triangles, textures: picture.textures, points: picture.points, lines: picture.lines } };
  });
  const hazeV2Path = evidenceBase + 'ground-haze-scattering-v2-independent-visual.json';
  const hazeV2 = JSON.parse(fs.readFileSync(hazeV2Path));
  const matches = ['creek', 'neighbour'].map(name => {
    const now = pictures.find(p => p.name === name), prior = hazeV2.pairs.find(p => p.pose === name).v2Candidate;
    assert.equal(now.rgbaHash, prior.rgbaHash);
    return { name, currentRgbaHash: now.rgbaHash, previousCandidateRgbaHash: prior.rgbaHash,
      rgbaHashEqual: true, currentJpegSha256: now.sha256, previousCandidateJpegSha256: prior.sha256,
      jpegBytesEqual: now.sha256 === prior.sha256, limit: '32位RGBA摘要相等与JPEG指纹记录，仅此两镜位；三效果的新构建不构成全部视点单因素AB。' };
  });
  assert.equal(live.programs.length, 25); assert.equal(new Set(live.programs.map(p => p.programId)).size, 25);
  for (const program of live.programs) {
    for (const key of ['linked', 'fragmentHasScatteringBlend', 'fragmentHasScatteringUniform', 'vertexHasWorldTransform']) assert.equal(program[key], true);
    for (const key of ['vertexHash', 'fragmentHash']) assert(/^[a-f0-9]{64}$/.test(program[key]));
  }
  assert.deepEqual(live.color, capture.groundHaze.color);
  assert.deepEqual([live.stats.eligibleMaterials, live.stats.eligibleObjects, live.stats.patchedCompilations,
    live.stats.scatteringCompilations, live.stats.skippedCompilations, live.stats.scatteringSkipped], [26, 76, 26, 26, 0, 0]);
  target.nativeBindingAudit = { recordedUtc: new Date().toISOString(), ok: true,
    evidenceHashes: Object.fromEntries(evidenceFiles.map(file => [evidenceBase + file, sha(evidenceBase + file)])),
    bundle, bundleSha256: sha(bundle), sourceBuildAndCurrentCpuAuditBound: true,
    nativeRuntime: { gpu: runtime.gpu, hidden: runtime.hidden, software: runtime.software, ready: runtime.ready,
      interactive: runtime.interactive, browserSession: runtime.browserSession, browserTab: runtime.browserTab, errors: runtime.errors },
    roofArraysExactlyMatchCurrentFactory: true, roof: capture.roof,
    smokeTextureExactlyMatchesCurrentPureFactory: true, smokeTexture: { ...capture.smokeTexture, independentlyComputedDataHash: textureHash },
    checkedPuffs, maxPuffAbsoluteError: maxPuffError, puffCases,
    burningSwitchChecks: { offImmediate: capture.burningOffImmediate, offAcrossSeek: capture.burningOffAcrossSeek, onImmediate: capture.burningOnImmediate },
    photos: capture.photos, nativeLodAbsent: capture.nativeLodAbsent, needles: capture.needles };
  target.nativeVisualReview = { independentlyInspected: true, staticVisualAccepted: true, pictures,
    focusedMagnifiedReview: ['主雪面及旧三角暗折', '门廊旧长斜折', '原楔形凸起', '主树照片', 'smoke0/8', '溪流远树'],
    previousCandidateMatches: { evidencePath: hazeV2Path, evidenceSha256: sha(hazeV2Path), matches },
    conclusion: '九张新默认静态图可接受，雪盖v2、软烟缕和暗色散射薄雾同屏保持主体。v1硬折未重现；旧楔形与檐底细纹仍在。',
    limits: ['九图及烟0/3/8/16四个静态时刻不证明连续运动、回收边界、透明排序或FPS。',
      '新CSCP构建及照片与旧图不同，不把三效果同屏视作所有镜位的单变量AB。'] };
  target.nativeHazeEvidence = { freshEvidencePath: evidenceBase + evidenceFiles[3], freshEvidenceSha256: sha(evidenceBase + evidenceFiles[3]),
    readUtc: live.timeUtc, currentNativeStats: live.stats, relevantExistingLinkedPrograms: 25, uniqueProgramIds: 25,
    everyProgramLinkedAndContainsScatteringBlendUniformAndWorldTransform: true, programs: live.programs,
    earlierCaptureStats: capture.groundHaze.stats,
    explanation: 'production-static中的patched0是刷新前早期快照；fresh native记录为26累计patch/26散射hook、0skip，并读取25个现存相关linked program的真实GLSL。26累计hook与25现存program分别计数，前者含原hook内部采样机制，不能互换。',
    syntheticAuditDifference: 'CPU替代场景借用雪盖材质到保护root，25eligible/73objects且3原山体未知fog源码跳过；native完整保护root、实际已渲染视点为26eligible/76objects、0skip。两者场景与来源不同，不合并或冒称相同GPU结果。',
    limit: '25仅是此次读取到的薄雾相关现存program；不表示整个renderer每帧program数、GPU耗时或FPS。后台M5记录不作为前台性能验收。' };
  target.scope = '独立CPU默认集成审计，加新CSCP默认九图亲看、当前工厂/81puff/烟纹理绑定与fresh真实native program证据；不修改核心、候选或浏览器。';
  target.conclusion = '六阶段CPU核查通过；新默认九图静态可接受，原生雪盖数组、128纹理及81puff快照与当前纯工厂一致；fresh记录26累计hook与25现存相关linked program分开核查。连续运动与前台性能仍需主负责人验收。';
  target.limitations = [...target.limitations.filter(value => !value.includes('三效果同屏')),
    '九张新默认静态画面已亲看；连续运动、透明排序及前台FPS不由此报告证明。'];
}

(async () => {
  if (process.argv.includes('--native-only')) {
    Object.assign(report, JSON.parse(fs.readFileSync(reportPath)));
    assert.equal(report.ok, true, '只追加native证据须已有通过的CPU报告');
    await appendNativeEvidence(report);
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ path: reportPath, ok: report.ok, checkedPuffs: report.nativeBindingAudit.checkedPuffs,
      maxPuffError: report.nativeBindingAudit.maxPuffAbsoluteError, staticVisualAccepted: report.nativeVisualReview.staticVisualAccepted,
      linkedPrograms: report.nativeHazeEvidence.relevantExistingLinkedPrograms }));
    return;
  }
  const files = ['src/lib/scene/chalet.ts', 'src/lib/scene/chaletJoinery.ts', 'src/lib/scene/world.ts',
    'src/lib/scene/landscape.ts', 'src/lib/scene/engine.ts', 'src/lib/scene/exterior/SmokeWispsCandidate.ts',
    'src/lib/scene/exterior/SmokeWindTrajectory.ts', 'src/lib/scene/exterior/ChaletSnowRimCandidate.ts',
    'src/lib/scene/exterior/ChaletSnowDepositionCandidate.ts', 'src/lib/scene/exterior/GroundHazeScatteringCandidate.ts',
    'src/lib/scene/exterior/GroundHazeCandidate.ts', 'src/lib/scene/renderBudget.ts', 'src/lib/scene/materials.ts'];
  report.sourceHashes = Object.fromEntries(files.map(p => [p, sha(p)]));
  assert.equal(sha(files[5]), 'deff35ec423ec8f8f78a7d4a4f1a14561e334214c37107ca1cac519b9818ca44');
  assert.equal(sha(files[8]), 'a19fe357de36384f3d0b0eb8dd04ff46224474128efbbcc9f345f282ec843aa8');
  const baseline = JSON.parse(fs.readFileSync('docs/exploration/round19-baseline-factories.json'));
  for (const f of baseline.files) assert.equal(sha(f.fixture), f.sha256, '试接前工厂必须保持冻结指纹');
  passed(stage);

  stage = '固定304→v3→已验v2及临时geometry';
  const loader = await createSceneLoader(), { load, THREE } = loader;
  const fixturePath = 'docs/exploration/fixtures/chalet-joined-snow-304.json';
  assert.equal(sha(fixturePath), '039b2e86c210da83df8baf1fabf550b3f5778436069b1b8da980d6ca41a9c6bb');
  const fixture = JSON.parse(fs.readFileSync(fixturePath));
  const joined = new THREE.BufferGeometryLoader().parse(fixture.geometry);
  for (const [name, encoded] of Object.entries(fixture.attributeBytes)) {
    const bytes = Uint8Array.from(Buffer.from(encoded, 'base64'));
    joined.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(bytes.buffer), 3));
  }
  assert.deepEqual(arrayHashes(joined), fixture.attributeHashes);
  assert.equal(joined.attributes.position.count / 3, 304);
  const rimApi = load(files[7]), depApi = load(files[8]);
  const originalRim = rimApi.createChaletSnowRimCandidate, originalDep = depApi.createChaletSnowDepositionCandidate;
  const expectedRim = originalRim(joined), expectedV2 = originalDep(expectedRim.geometry);
  assert.equal(expectedRim.geometry.attributes.position.count / 3, 1972);
  assert.equal(expectedV2.geometry.attributes.position.count / 3, 8882);
  const finalHashes = arrayHashes(expectedV2.geometry), temporaryCases = [];
  let activeTemps, injected = null;
  rimApi.createChaletSnowRimCandidate = function(source) {
    activeTemps = { joinedHashes: arrayHashes(source), joinedDisposals: 0, rimDisposals: 0, finalDisposals: 0 };
    temporaryCases.push(activeTemps);
    source.addEventListener('dispose', () => activeTemps.joinedDisposals++);
    assert.deepEqual(activeTemps.joinedHashes, fixture.attributeHashes);
    if (injected === 'rim') throw new Error('independent-injected-rim');
    const r = originalRim(source), record = activeTemps;
    record.rimHashes = arrayHashes(r.geometry);
    r.geometry.addEventListener('dispose', () => record.rimDisposals++);
    return r;
  };
  depApi.createChaletSnowDepositionCandidate = function(source) {
    assert.deepEqual(arrayHashes(source), arrayHashes(expectedRim.geometry));
    if (injected === 'deposition') throw new Error('independent-injected-deposition');
    const r = originalDep(source), record = activeTemps;
    record.finalHashes = arrayHashes(r.geometry);
    r.geometry.addEventListener('dispose', () => record.finalDisposals++);
    return r;
  };
  const chaletApi = load(files[0]), chalet = chaletApi.createChalet();
  const roof = chalet.root.getObjectByName('chalet-roof-snow');
  assert.deepEqual(arrayHashes(roof.geometry), finalHashes);
  assert.equal(roof.userData.snowRimTopologyVersion, 3); assert.equal(roof.userData.snowDepositionVersion, 2);
  assert.equal(temporaryCases[0].joinedDisposals, 1); assert.equal(temporaryCases[0].rimDisposals, 1);
  assert.equal(temporaryCases[0].finalDisposals, 0);
  for (const mode of ['deposition', 'rim']) {
    injected = mode;
    assert.throws(() => chaletApi.createChalet(), new RegExp(`independent-injected-${mode}`));
    const record = temporaryCases.at(-1);
    assert.equal(record.joinedDisposals, 1);
    assert.equal(record.rimDisposals, mode === 'deposition' ? 1 : 0);
    assert.equal(record.finalDisposals, 0);
    record.injectedFailure = mode;
  }
  injected = null;
  report.snow = { fixturePath, fixtureSha256: sha(fixturePath), fixtureAttributeHashes: arrayHashes(joined),
    verifiedRimHashes: arrayHashes(expectedRim.geometry), verifiedV2Hashes: finalHashes,
    actualFactoryHashes: arrayHashes(roof.geometry), sourceTriangles: 304, rimTriangles: 1972,
    defaultTriangles: 8882, addedTrianglesVsPriorDefault: 6910, temporaryCases,
    limit: '已验模块SHA固定后由原304重算并逐字节匹配当前工厂；这些不是原生capture自行记录的历史最终数组hash。' };
  passed(stage);

  stage = '冻结旧工厂与当前工厂资源/材质';
  const oldLoader = await createSceneLoader();
  const oldJoinery = compileFrozen(baseline.files[1].fixture, files[1], oldLoader);
  oldLoader.load(files[1]).addChaletJoinery = oldJoinery.addChaletJoinery;
  const oldChaletApi = compileFrozen(baseline.files[0].fixture, files[0], oldLoader);
  const oldChalet = oldChaletApi.createChalet();
  const oldRoof = oldChalet.root.getObjectByName('chalet-roof-snow');
  assert.equal(oldRoof.geometry.attributes.position.count / 3, 1972);
  const oldInventory = inventory(oldChalet.root, THREE), nowInventory = inventory(chalet.root, THREE);
  for (const k of ['objects', 'renderableObjects', 'sprites', 'instances', 'geometries', 'materials', 'textures'])
    assert.equal(nowInventory.counts[k], oldInventory.counts[k], `工厂资源数量${k}保持`);
  assert(Math.abs(nowInventory.counts.triangleInventory - oldInventory.counts.triangleInventory - 6910) < 1e-9);
  const materialData = m => ({ type: m.type, color: m.color.toArray(), roughness: m.roughness,
    metalness: m.metalness, side: m.side, transparent: m.transparent, opacity: m.opacity,
    depthWrite: m.depthWrite, fog: m.fog });
  assert.deepEqual(materialData(roof.material), materialData(oldRoof.material));
  assert.deepEqual([roof.castShadow, roof.receiveShadow], [oldRoof.castShadow, oldRoof.receiveShadow]);
  const smoke = chalet.root.getObjectByName('chalet-chimney-smoke'), oldSmoke = oldChalet.root.getObjectByName('chalet-chimney-smoke');
  assert.equal(smoke.children.length, 9); assert.equal(oldSmoke.children.length, 9);
  const smokeMap = smoke.children[0].material.map;
  assert(smoke.children.every(p => p.material.map === smokeMap));
  assert.equal(smokeMap.image.width, 128); assert.equal(smokeMap.image.height, 128); assert.equal(smokeMap.version, 1);
  for (let i = 0; i < 9; i++) {
    const now = smoke.children[i].material, old = oldSmoke.children[i].material;
    for (const k of ['type', 'transparent', 'depthWrite', 'side', 'blending', 'fog']) assert.equal(now[k], old[k]);
    assert.deepEqual(now.color.toArray(), old.color.toArray());
  }
  report.factoryResourceComparison = { frozenFactoryHashes: baseline.files.map(f => ({ path: f.fixture, sha256: sha(f.fixture) })),
    before: oldInventory.counts, current: nowInventory.counts, materialValuesAndShadowFlagsPreserved: true,
    smoke: { sprites: 9, materialCount: new Set(smoke.children.map(p => p.material)).size, sharedMapCount: 1,
      oldSize: [oldSmoke.children[0].material.map.image.width, oldSmoke.children[0].material.map.image.height],
      newSize: [128, 128], cpuBytes: smokeMap.image.data.byteLength, textureVersion: smokeMap.version },
    limit: 'CPU对象/唯一资源清单和几何三角库存；不能冒称WebGL实际draw提交、纹理上传/驻留数或GPU耗时。' };
  passed(stage);

  stage = '真实world首帧/9采样/乱序/燃烧';
  const windApi = load(files[6]), shapeApi = load(files[5]);
  const actualWind = windApi.sampleSmokeWindTrajectory, actualShape = shapeApi.sampleSmokeWispShape;
  let windCalls = 0, shapeCalls = 0, positionWrites = 0;
  windApi.sampleSmokeWindTrajectory = function(...args) { windCalls++; return actualWind.apply(this, args); };
  shapeApi.sampleSmokeWispShape = function(...args) { shapeCalls++; return actualShape.apply(this, args); };
  const giftsApi = load('src/lib/scene/GiftBoxes.ts'), RealGiftBoxes = giftsApi.GiftBoxes;
  giftsApi.GiftBoxes = class extends RealGiftBoxes { constructor() { super({ loadAssets: false }); } };
  const candleApi = load('src/lib/scene/props/Candle.ts'), actualCandle = candleApi.createCandle, candleCalls = [];
  candleApi.createCandle = function(...args) {
    const c = actualCandle.apply(this, args), id = candleCalls.length, update = c.update;
    candleCalls.push(0); c.update = function(...values) { candleCalls[id]++; return update.apply(this, values); }; return c;
  };
  const beforeConstructor = [windCalls, shapeCalls], world = load(files[2]).createWorld();
  assert.deepEqual([windCalls - beforeConstructor[0], shapeCalls - beforeConstructor[1]], [9, 9]);
  assert.equal(candleCalls.length, 2);
  const realSmoke = world.chalet.root.getObjectByName('chalet-chimney-smoke'), puffs = [...realSmoke.children];
  const snapshot = () => plain(puffs.map(p => ({ position: p.position.toArray(), scale: p.scale.toArray(),
    opacity: p.material.opacity, rotation: p.material.rotation, map: p.material.map.uuid, materialVersion: p.material.version })));
  const originals = { update: world.update, seek: world.seek, chaletUpdate: world.chalet.update };
  const checkState = time => {
    const state = snapshot();
    state.forEach((p, i) => {
      const w = actualWind(time, i, -1.7), s = actualShape(time, i);
      assert.deepEqual(p.position, [w.x, w.y, w.z]); assert.equal(p.opacity, w.opacity);
      assert.deepEqual(p.scale, [s.scaleX, s.scaleY, s.scaleZ]); assert.equal(p.rotation, s.rotationOffset);
    }); return state;
  };
  const initialState = checkState(0);
  assert.equal(initialState[0].opacity, 0); assert(initialState.some(p => p.opacity !== .13));
  puffs.forEach(p => { const set = p.position.set; p.position.set = function(...v) { positionWrites++; return set.apply(this, v); }; });
  let giftCalls = 0; const giftUpdate = world.gifts.update;
  world.gifts.update = function(...args) { giftCalls++; return giftUpdate.apply(this, args); };
  const states = new Map([[0, initialState]]), timeline = [], versions = puffs.map(p => p.material.version), mapVersion = puffs[0].material.map.version;
  for (const [method, time] of [['update', 0], ['seek', 3], ['update', 16], ['seek', 36000.123], ['update', 180],
    ['seek', 3], ['update', 1e6 + .37], ['seek', 16], ['update', 0], ['seek', 1e6 + .37]]) {
    const before = [windCalls, shapeCalls, positionWrites, giftCalls, ...candleCalls]; world[method](time);
    const delta = [windCalls, shapeCalls, positionWrites, giftCalls, ...candleCalls].map((v, i) => v - before[i]);
    assert.deepEqual(delta, [9, 9, 9, method === 'update' ? 1 : 0, 1, 1]);
    const state = checkState(time), repeated = states.has(time);
    if (repeated) assert.deepEqual(state, states.get(time)); else states.set(time, state);
    assert.equal(puffs[0].material.map.version, mapVersion);
    assert.deepEqual(puffs.map(p => p.material.version), versions);
    timeline.push({ method, time, windSamples: delta[0], shapeSamples: delta[1], positionWrites: delta[2],
      giftUpdates: delta[3], candleUpdates: delta.slice(4), repeatedStateExactlyEqual: repeated ? true : null });
  }
  world.chalet.setBurning(false); world.update(3); assert.equal(realSmoke.visible, false);
  const darkState = snapshot(); world.chalet.setBurning(true); assert.equal(realSmoke.visible, true);
  assert.deepEqual(snapshot(), darkState, '燃烧开关不重置烟相位');
  assert.equal(world.update, originals.update); assert.equal(world.seek, originals.seek); assert.equal(world.chalet.update, originals.chaletUpdate);
  report.defaultWorldSmoke = { constructorWindSamples: 9, constructorShapeSamples: 9, initialTime: 0, initialState,
    firstFrameInitializedWithoutCandidateWrapper: true, timeline, burningSwitchPreserved: true,
    textureVersion: mapVersion, materialVersionsStable: true, currentWorldMethodsNotReplaced: true,
    note: '原world入口保持默认函数身份；wind/shape导出计数仅在本Node模块缓存内加计数，仍委托真实纯函数。' };
  passed(stage);

  stage = 'engine合批后安装/软件skip/实际hook恢复';
  const engineText = fs.readFileSync(files[4], 'utf8'), ast = ts.createSourceFile(files[4], engineText, ts.ScriptTarget.ES2022, true);
  let installIf, disposeMethod;
  const visit = node => {
    if (ts.isIfStatement(node) && node.thenStatement.getText(ast).includes('this.groundHaze = installGroundHazeScatteringCandidate')) installIf = node;
    if (ts.isMethodDeclaration(node) && node.name?.getText(ast) === 'dispose' && node.body?.getText(ast).includes('this.groundHaze?.dispose()')) disposeMethod = node;
    ts.forEachChild(node, visit);
  }; visit(ast);
  assert(installIf && disposeMethod); assert.equal(installIf.expression.getText(ast), '!this.softwareRendering');
  assert(engineText.indexOf("mark('static-batches-ready')") < installIf.getStart(ast));
  assert(engineText.indexOf('].map(batchStaticGeometry)') < installIf.getStart(ast));
  const batchApi = load(files[11]);
  const batch = batchApi.batchStaticGeometry(world.root);
  const shields = Array.from({ length: 6 }, () => new THREE.Group());
  // 原world材质借入外部保护根，证明跨root共享材质整项保护。
  const protectedMaterial = world.chalet.root.getObjectByName('chalet-roof-snow').material;
  shields[0].add(new THREE.Mesh(new THREE.BoxGeometry(.01, .01, .01), protectedMaterial));
  const context = { softwareRendering: false, world, tree: { root: shields[0] }, memories: { root: shields[1] },
    interior: { root: shields[2] }, basement: { root: shields[3] }, showcase: { root: shields[5] } };
  // 第五项必须采用真实礼物根，其余六个保护参数由engine原文求值。
  const originalHooks = new Map([...inventory(world.root, THREE).materials].map(m => [m, { compile: m.onBeforeCompile, key: m.customProgramCacheKey }]));
  const resourceBeforeHaze = inventory(world.root, THREE).counts;
  const hazeApi = load(files[9]); let calls = 0, options;
  const sourceBlock = installIf.getText(ast);
  const runInstall = receiver => vm.runInNewContext(`(function(){${sourceBlock}}).call(receiver);`,
    { receiver, THREE, installGroundHazeScatteringCandidate(root, args) { calls++; options = args; return hazeApi.installGroundHazeScatteringCandidate(root, args); } });
  runInstall(context); assert.equal(calls, 1); assert(context.groundHaze);
  assert.deepEqual(plain(options.parameters), { density: .018, height: 1.6, nearStart: 6, nearEnd: 20, maxOpacity: .24 });
  assert.deepEqual(options.color.toArray(), new THREE.Color('#5e7386').toArray());
  const expectedRoots = [shields[0], shields[1], shields[2], shields[3], world.gifts.root, shields[5]];
  assert.equal(options.protectedRoots.length, expectedRoots.length);
  expectedRoots.forEach((root, index) => assert.equal(options.protectedRoots[index], root,
    '跨VM数组逐项比较真实root引用，不依赖数组原型来自哪个上下文'));
  assert.equal(protectedMaterial.onBeforeCompile, originalHooks.get(protectedMaterial).compile);
  assert.deepEqual(inventory(world.root, THREE).counts, resourceBeforeHaze);
  const changed = [...originalHooks].filter(([m, h]) => m.onBeforeCompile !== h.compile);
  assert(changed.length > 0);
  const hookCases = [];
  for (const [m] of changed) {
    const beforeStats = context.groundHaze.stats();
    const shader = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} };
    m.onBeforeCompile.call(m, shader, {});
    const afterStats = context.groundHaze.stats(), ownerNames = [];
    world.root.traverse(o => {
      if ((Array.isArray(o.material) ? o.material : [o.material]).includes(m)) ownerNames.push(o.name);
    });
    hookCases.push({ materialName: m.name, ownerNames,
      patchedDelta: afterStats.patchedCompilations - beforeStats.patchedCompilations,
      skippedDelta: afterStats.skippedCompilations - beforeStats.skippedCompilations,
      scatteringDelta: afterStats.scatteringCompilations - beforeStats.scatteringCompilations,
      scatteringSkippedDelta: afterStats.scatteringSkipped - beforeStats.scatteringSkipped });
  }
  const nativeStats = plain(context.groundHaze.stats());
  const softwareContext = { ...context, softwareRendering: true, groundHaze: undefined };
  runInstall(softwareContext); assert.equal(calls, 1); assert.equal(softwareContext.groundHaze, undefined);
  report.engineInstallation = { sourceLine: ast.getLineAndCharacterOfPosition(installIf.getStart(ast)).line + 1,
    afterStaticBatchReady: true, nativeInstallCalls: 1, softwareInstallCalls: 0, options: {
      color: '#5e7386', linearColor: options.color.toArray(), parameters: plain(options.parameters), protectedRoots: 6 },
    actualWorldBatch: plain({ before: batch.before, after: batch.after, retiredGeometries: batch.retired.size }),
    actualWorldCountsBeforeAfterHazeEqual: true, changedMaterials: changed.length,
    protectedSharedRoofMaterialHookPreserved: true, hookStats: nativeStats, hookCases,
    limit: '执行engine原安装段与真实world/合批/候选hook；外部tree/室内等使用替代保护root，不构造完整WebGL engine，合成ShaderLib hook不是GPU编译。' };
  passed(stage);

  stage = '执行engine完整dispose/资源去重/幂等';
  const scene = new THREE.Scene(); scene.add(world.root); shields.forEach(g => scene.add(g));
  const retiredGeometry = new Set(batch.retired), allResources = inventory(scene, THREE);
  for (const g of retiredGeometry) allResources.geometries.add(g);
  const counts = { geometry: new Map(), material: new Map(), texture: new Map() };
  for (const [kind, resources] of [['geometry', allResources.geometries], ['material', allResources.materials], ['texture', allResources.textures]])
    for (const resource of resources) { counts[kind].set(resource, 0); resource.addEventListener('dispose', () => counts[kind].set(resource, counts[kind].get(resource) + 1)); }
  const noop = () => {}, disposable = { dispose: noop, clear: noop }, materialsApi = load(files[12]);
  let disposeObjectCalls = 0, rendererDisposeCalls = 0, hookRestoredBeforeObjectDisposal = false;
  const module = {};
  vm.runInNewContext(`class CleanupProbe { ${disposeMethod.getText(ast)} } exports.CleanupProbe = CleanupProbe;`,
    { exports: module, document: { removeEventListener: noop }, window: { removeEventListener: noop },
      disposeObject(root, retired) {
        assert([...originalHooks].every(([m, h]) => m.onBeforeCompile === h.compile && m.customProgramCacheKey === h.key));
        hookRestoredBeforeObjectDisposal = true; disposeObjectCalls++; materialsApi.disposeObject(root, retired);
      }, disposeSceneCompositor: noop });
  const cleanup = Object.assign(Object.create(module.CleanupProbe.prototype), context, {
    scene, retiredGeometry, disposed: false, warmup: { cancel: () => Promise.resolve() },
    renderer: { setAnimationLoop: noop, domElement: { removeEventListener: noop, remove: noop }, dispose: () => rendererDisposeCalls++ },
    observer: { disconnect: noop }, journey: disposable, floorJourney: disposable, presentation: disposable,
    exhibitFocus: disposable, basementFocus: disposable, clearPointerGesture: noop, walking: disposable,
    roomLook: disposable, controls: disposable, showcase: disposable, memories: disposable,
    environment: disposable, composer: {} });
  cleanup.dispose(); await Promise.resolve(); await Promise.resolve();
  assert.equal(disposeObjectCalls, 1); assert.equal(rendererDisposeCalls, 1); assert(hookRestoredBeforeObjectDisposal);
  for (const map of Object.values(counts)) assert([...map.values()].every(n => n === 1), 'scene+retired每项资源各释放一次');
  cleanup.dispose(); await Promise.resolve();
  assert.equal(disposeObjectCalls, 1); assert.equal(rendererDisposeCalls, 1);
  for (const map of Object.values(counts)) assert([...map.values()].every(n => n === 1));
  report.engineCleanup = { sourceLine: ast.getLineAndCharacterOfPosition(disposeMethod.getStart(ast)).line + 1,
    exactDisposeMethodExecuted: true, hookRestoredBeforeObjectDisposal, disposedObjectsCalls: disposeObjectCalls,
    rendererDisposeCalls, geometryResourcesDisposedOnce: counts.geometry.size,
    materialResourcesDisposedOnce: counts.material.size, textureResourcesDisposedOnce: counts.texture.size,
    idempotent: true, limit: '原dispose方法在替代renderer/composer/DOM上执行，真实scene资源和hook恢复已核查；不声明GPU句柄或完整后处理销毁验收。' };
  passed(stage);
  for (const [file, digest] of Object.entries(report.sourceHashes)) assert.equal(sha(file), digest, '独立审核期间核心源码未改变');
  report.ok = true;
  report.conclusion = '默认首帧初始化、真实world每次9wind+9shape/9位置写入、燃烧与乱序、304→v3→v2数组、临时geometry finally、合批后native薄雾/软件skip和清理先恢复hook全部通过。此CPU核查不替代新默认原生画面、动态与GPU验收。';
  report.limitations = ['外部保护root和renderer/DOM采用替代对象，未构造完整WebGL engine。',
    'CPU对象清单与合成shader hook不能冒称实际draw/纹理驻留/GPU program或FPS。',
    '默认集成后的三效果同屏与连续运动由主负责人另验。'];
  if (fs.existsSync('docs/exploration/round19-haze-live-programs.json')) await appendNativeEvidence(report);
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ path: reportPath, ok: report.ok, stages: report.stages,
    resources: report.factoryResourceComparison, smokeTimeline: report.defaultWorldSmoke.timeline,
    engineInstallation: report.engineInstallation, engineCleanup: report.engineCleanup }));
})().catch(error => {
  report.ok = false; report.failure = { stage, name: error.name, message: error.message, stack: error.stack };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.error(JSON.stringify({ path: reportPath, ok: false, failure: report.failure })); process.exitCode = 1;
});
