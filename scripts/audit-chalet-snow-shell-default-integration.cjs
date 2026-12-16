const fs = require('node:fs'), crypto = require('node:crypto'), vm = require('node:vm'), ts = require('typescript'), assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const moduleFile = 'src/lib/scene/exterior/ChaletSnowShellCandidate.ts', frozenFile = 'scripts/fixtures/chalet-snow-shell-v2-source.ts';
const engineFile = 'src/lib/scene/engine.ts', reportPath = 'docs/exploration/chalet-snow-shell-default-integration.json';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const sha = file => hash(fs.readFileSync(file));
const attrHash = a => hash(Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength));
const plain = x => JSON.parse(JSON.stringify(x));
const report = { schemaVersion: 1, recordedUtc: new Date().toISOString(), ok: false, stages: [],
  scope: '只读执行当前真实engine原生安装块及清理语句，使用真实forest/snow/haze三个工厂、实际world合批与50个TreeMemories合成照片输入；仅审计模块安全层和集成，不build、刷新或操作浏览器。' };
if (fs.existsSync(reportPath)) {
  const old = JSON.parse(fs.readFileSync(reportPath)); report.priorAttempts = old.priorAttempts ?? [];
  if (old.failure) report.priorAttempts.push({ recordedUtc: old.recordedUtc,
    command: 'node scripts/audit-chalet-snow-shell-default-integration.cjs', failure: old.failure, stages: old.stages });
}
let stage = '已验bac9快照/工厂正常运行及几何SHA';
const pass = () => report.stages.push({ stage, passed: true });
const nodes = (root, predicate) => { const out = []; const walk = n => { if (predicate(n)) out.push(n); ts.forEachChild(n, walk); }; walk(root); return out; };
const parse = file => { const source = fs.readFileSync(file, 'utf8'); return { source, ast: ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true) }; };
const runtime = source => ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed }).printFile(ts.createSourceFile('runtime.js',
  ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS));
function withoutAllocationTry(fn) {
  const clean = statements => statements.flatMap(s => ts.isTryStatement(s) ? clean(s.tryBlock.statements) : [s]);
  return ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed }).printNode(ts.EmitHint.Unspecified,
    ts.factory.updateFunctionDeclaration(fn, fn.modifiers, fn.asteriskToken, fn.name, fn.typeParameters, fn.parameters, fn.type,
      ts.factory.updateBlock(fn.body, clean(fn.body.statements))), fn.getSourceFile());
}
function monitor(THREE, action) {
  const originals = { geometry: THREE.BufferGeometry.prototype.dispose, material: THREE.Material.prototype.dispose, texture: THREE.Texture.prototype.dispose };
  const calls = { geometry: [], material: [], texture: [] };
  for (const [key, proto] of [['geometry', THREE.BufferGeometry.prototype], ['material', THREE.Material.prototype], ['texture', THREE.Texture.prototype]])
    proto.dispose = function () { calls[key].push(this); return originals[key].call(this); };
  try { return { result: action(calls), calls }; }
  finally { THREE.BufferGeometry.prototype.dispose = originals.geometry; THREE.Material.prototype.dispose = originals.material; THREE.Texture.prototype.dispose = originals.texture; }
}
const counts = calls => Object.fromEntries(Object.entries(calls).map(([k, v]) => [k, v.length]));
const oneOwnedGeometry = (calls, source) => {
  assert.deepEqual(counts(calls), { geometry: 1, material: 0, texture: 0 }); assert.notEqual(calls.geometry[0], source);
};
(async () => {
  const current = parse(moduleFile), frozen = parse(frozenFile), engine = parse(engineFile);
  assert.equal(sha(frozenFile), 'bac9fb42c8bf7d3fa0120b817c8166e0ffdd818a6c34fda50c525411c7bb0ef2');
  const factory = ast => ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'createChaletSnowShellCandidate');
  const cf = factory(current.ast), ff = factory(frozen.ast);
  const prefix = current.source.slice(0, cf.end), frozenPrefix = frozen.source.slice(0, ff.end);
  assert.equal(prefix, frozenPrefix, '新安装安全层之外，正常数学/材质/拓扑工厂前缀必须逐字一致');
  assert.equal(cf.getText(current.ast), ff.getText(frozen.ast));
  const normalRuntime = runtime(withoutAllocationTry(cf)), frozenRuntime = runtime(withoutAllocationTry(ff));
  assert.equal(normalRuntime, frozenRuntime);
  const options = { strict: true, skipLibCheck: true, noEmit: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler };
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([moduleFile], options));
  assert.equal(diagnostics.length, 0, diagnostics.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'));
  const { load, THREE } = await createSceneLoader(), api = load(moduleFile), frozenApi = load(frozenFile);
  const root = load('src/lib/scene/chalet.ts').createChalet().root; root.updateMatrixWorld(true);
  const roof = root.getObjectByName('chalet-roof-snow'), source = roof.geometry, material = roof.material;
  const sourceArrays = () => Object.fromEntries(Object.entries(source.attributes).map(([k, v]) => [k, attrHash(v)]));
  const originalArrays = sourceArrays(), flags = [roof.castShadow, roof.receiveShadow], matrix = roof.matrix.clone(), matrixWorld = roof.matrixWorld.clone();
  const a = api.createChaletSnowShellCandidate(source), b = frozenApi.createChaletSnowShellCandidate(source);
  const geometryHash = g => ({ position: attrHash(g.attributes.position), normal: attrHash(g.attributes.normal), index: attrHash(g.index) });
  const expected = JSON.parse(fs.readFileSync('docs/exploration/chalet-snow-shell-v2-cpu.json')).geometryAudit;
  assert.deepEqual(geometryHash(a.geometry), geometryHash(b.geometry));
  assert.deepEqual(geometryHash(a.geometry), { position: expected.positionSha256, normal: expected.normalSha256, index: expected.indexSha256 });
  report.normalFactory = { oldVisualModuleSha256: sha(frozenFile), currentModuleSha256: sha(moduleFile), factoryPrefixByteIdentical: true,
    factoryPrefixSha256: hash(prefix), factoryDeclarationSha256: hash(cf.getText(current.ast)), typeErasedFactoryPrefixSha256: hash(runtime(prefix)),
    allocationTryErasedNormalRuntimeSha256: hash(normalRuntime), oldAllocationTryErasedNormalRuntimeSha256: hash(frozenRuntime),
    geometryHashes: geometryHash(a.geometry), sameGeometryAsBac9AndCpu: true, strictTypeDiagnostics: 0,
    safetyScope: '只改变安装/恢复安全层；工厂前缀与已验bac9逐字相同，移除原工厂异常捕获后的正常运行AST及实际数组均相同。' };
  a.geometry.dispose(); b.geometry.dispose(); pass();
  const sourcesUnchanged = () => {
    assert.deepEqual(sourceArrays(), originalArrays); assert.equal(roof.material, material); assert.deepEqual([roof.castShadow, roof.receiveShadow], flags);
    assert(roof.matrix.equals(matrix) && roof.matrixWorld.equals(matrixWorld));
  };
  stage = '分配异常/自有geometry准确一次释放/守卫可重试';
  const allocationFailures = [];
  for (const mode of ['geometry-constructor', 'position-buffer-constructor', 'setAttribute', 'setIndex', 'computeVertexNormals', 'computeBoundingBox', 'computeBoundingSphere']) {
    let active = true, fired = false, faultApi = api, restoreFault = () => {};
    if (mode.endsWith('constructor')) {
      const targetName = mode === 'geometry-constructor' ? 'BufferGeometry' : 'Float32BufferAttribute';
      const proxy = new Proxy(THREE, { get(target, key) {
        if (key !== targetName) return target[key];
        const Base = target[key]; return class extends Base { constructor(...args) {
          if (active) { fired = true; throw new Error('injected ' + mode); } super(...args);
        } };
      } });
      const exported = {}; vm.runInNewContext(ts.transpileModule(current.source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
        { exports: exported, require: name => { assert.equal(name, 'three'); return proxy; } }); faultApi = exported;
    } else {
      const original = THREE.BufferGeometry.prototype[mode];
      THREE.BufferGeometry.prototype[mode] = function (...args) {
        if (active && this.name === 'chalet-continuous-closed-snow-shell-candidate') { fired = true; throw new Error('injected ' + mode); }
        return original.apply(this, args);
      };
      restoreFault = () => { THREE.BufferGeometry.prototype[mode] = original; };
    }
    try {
      const { calls } = monitor(THREE, () => assert.throws(() => faultApi.installChaletSnowShellCandidate(roof), /injected/));
      assert(fired); assert.deepEqual(counts(calls), { geometry: mode === 'geometry-constructor' ? 0 : 1, material: 0, texture: 0 });
      assert(!calls.geometry.includes(source)); assert.equal(roof.geometry, source); sourcesUnchanged();
      active = false; const retry = faultApi.installChaletSnowShellCandidate(roof); assert.equal(retry.restore().restored, true);
      allocationFailures.push({ mode, fired, disposal: counts(calls), originalUnchanged: true, guardAllowsRetry: true });
    } finally { restoreFault(); }
  }
  report.allocationFailures = allocationFailures; pass();
  stage = '赋值原子性/重入/归还失败可重试/第三方保留/幂等';
  const atomicFailures = [];
  for (const phase of ['before-write', 'after-write']) {
    const descriptor = Object.getOwnPropertyDescriptor(roof, 'geometry'); let value = source, fired = false;
    Object.defineProperty(roof, 'geometry', { configurable: true, enumerable: true, get: () => value, set(next) {
      if (!fired && next !== source) { fired = true; if (phase === 'after-write') value = next; throw new Error('injected assignment ' + phase); } value = next;
    } });
    try {
      const { calls } = monitor(THREE, () => { assert.throws(() => api.installChaletSnowShellCandidate(roof), /injected/); assert.equal(roof.geometry, source); });
      assert(fired); oneOwnedGeometry(calls, source); sourcesUnchanged();
      const retry = api.installChaletSnowShellCandidate(roof); assert.equal(retry.restore().restored, true);
      atomicFailures.push({ phase, originalRestoredBeforeHarnessReset: true, disposal: counts(calls), guardAllowsRetry: true });
    } finally { Object.defineProperty(roof, 'geometry', descriptor); }
  }
  let reentrantGuarded = false; const setAttribute = THREE.BufferGeometry.prototype.setAttribute;
  THREE.BufferGeometry.prototype.setAttribute = function (...args) {
    if (this.name === 'chalet-continuous-closed-snow-shell-candidate' && !reentrantGuarded) {
      assert.throws(() => api.installChaletSnowShellCandidate(roof), /重复/); reentrantGuarded = true;
    }
    return setAttribute.apply(this, args);
  };
  try { const h = api.installChaletSnowShellCandidate(roof); assert.equal(h.restore().restored, true); }
  finally { THREE.BufferGeometry.prototype.setAttribute = setAttribute; }
  assert(reentrantGuarded);
  const descriptor = Object.getOwnPropertyDescriptor(roof, 'geometry'); let value = source, rollbackBlocked = true, assignmentFired = false, pending;
  Object.defineProperty(roof, 'geometry', { configurable: true, enumerable: true, get: () => value, set(next) {
    if (next !== source && !assignmentFired) { assignmentFired = true; value = next; throw new Error('injected assignment with rollback blocked'); }
    if (next === source && rollbackBlocked) throw new Error('injected original setter blocked'); value = next;
  } });
  try {
    const { calls } = monitor(THREE, calls => {
      assert.throws(() => api.installChaletSnowShellCandidate(roof), error => { pending = error; return error.report.pending && typeof error.restore === 'function'; });
      assert(value.userData.chaletSnowShellCandidate); assert.deepEqual(counts(calls), { geometry: 0, material: 0, texture: 0 });
      assert.throws(() => api.installChaletSnowShellCandidate(roof), /重复/);
      rollbackBlocked = false; assert.equal(pending.restore().restored, true); assert.equal(roof.geometry, source); pending.restore();
    }); oneOwnedGeometry(calls, source);
  } finally { Object.defineProperty(roof, 'geometry', descriptor); }
  const lifecycle = [];
  for (const mode of ['normal', 'third-geometry', 'third-material', 'third-flags', 'dispose-error']) {
    const h = api.installChaletSnowShellCandidate(roof); assert.throws(() => api.installChaletSnowShellCandidate(roof), /重复/);
    const externalGeometry = source.clone(), externalMaterial = material.clone(); let result;
    const { calls } = monitor(THREE, () => {
      if (mode === 'third-geometry') roof.geometry = externalGeometry;
      if (mode === 'third-material') roof.material = externalMaterial;
      if (mode === 'third-flags') { roof.castShadow = !flags[0]; roof.receiveShadow = !flags[1]; }
      if (mode === 'dispose-error') h.geometry.addEventListener('dispose', () => { throw new Error('injected dispose observer'); });
      if (mode === 'third-geometry' || mode === 'dispose-error') assert.throws(() => h.restore(), error => { result = error.report; return /第三方|释放/.test(error.message); });
      else result = h.restore();
      assert.equal(h.restore(), result); assert.equal(h.status(), result);
      if (mode === 'third-geometry') assert.equal(roof.geometry, externalGeometry); else assert.equal(roof.geometry, source);
      if (mode === 'third-material') assert.equal(roof.material, externalMaterial);
      if (mode === 'third-flags') assert.deepEqual([roof.castShadow, roof.receiveShadow], flags.map(v => !v));
    });
    oneOwnedGeometry(calls, source); assert(!calls.geometry.includes(externalGeometry)); assert(!calls.material.includes(externalMaterial));
    lifecycle.push({ mode, result: plain(result), disposal: counts(calls), thirdPartyResourcesNotDisposed: true });
    roof.geometry = source; roof.material = material; [roof.castShadow, roof.receiveShadow] = flags;
    externalGeometry.dispose(); externalMaterial.dispose(); sourcesUnchanged();
  }
  report.installer = { atomicFailures, reentrantGuarded, pendingRollbackRetry: true, lifecycle }; pass();

  stage = '当前engine真实AST/完整三工厂注入/原生1软件0';
  const klass = engine.ast.statements.find(n => ts.isClassDeclaration(n) && n.name?.text === 'ChristmasScene');
  const ctor = klass.members.find(ts.isConstructorDeclaration), dispose = klass.members.find(n => n.name?.getText(engine.ast) === 'dispose');
  const installNames = ['installForestSilhouetteCandidate', 'installChaletSnowShellCandidate', 'installGroundHazeScatteringCandidate'];
  const calls = installNames.map(name => nodes(klass, n => ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name));
  assert(calls.every(c => c.length === 1)); assert(calls.every(c => nodes(ctor, n => n === c[0]).length === 1));
  const native = ctor.body.statements.find(n => ts.isIfStatement(n) && nodes(n, child => child === calls[1][0]).length);
  assert(native && native.expression.getText(engine.ast) === '!this.softwareRendering');
  assert(calls[0][0].pos < calls[1][0].pos && calls[1][0].pos < calls[2][0].pos);
  const batchMark = nodes(ctor, n => ts.isCallExpression(n) && n.arguments[0]?.getText(engine.ast) === "'static-batches-ready'")[0];
  assert(batchMark.pos < native.pos); assert(!nodes(native, n => ts.isPropertyAccessExpression(n) && ['camera', 'settings', 'cameraObstacles'].includes(n.name.text)).length);
  const field = klass.members.find(n => ts.isPropertyDeclaration(n) && n.name?.getText(engine.ast) === 'snowShell');
  assert(field.type.getText(engine.ast).includes('ReturnType<typeof installChaletSnowShellCandidate>'));
  const photography = klass.members.filter(n => ['beginFilmCapture', 'capture', 'createPresetPreviews'].includes(n.name?.getText(engine.ast)));
  assert.equal(photography.length, 3); for (const n of photography) assert(!n.getText(engine.ast).includes('snowShell'));
  load('src/lib/scene/ImportedGiftAssets.ts').loadTeddyBear = async () => {};
  const world = load('src/lib/scene/world.ts').createWorld(); world.root.updateMatrixWorld(true);
  world.chalet.door.leaf.userData.cameraObstacle = false; world.gifts.items.forEach(i => { i.root.userData.cameraObstacle = false; });
  const collision = load('src/lib/scene/CameraCollision.ts').cameraObstacleBoxes;
  const cachedBoxes = collision(world.root), cachedBoxHash = hash(JSON.stringify(cachedBoxes.map(b => [b.min.toArray(), b.max.toArray()])));
  const batch = load('src/lib/scene/renderBudget.ts').batchStaticGeometry(world.root); world.root.updateMatrixWorld(true);
  const liveRoof = world.root.getObjectByName('chalet-roof-snow'), liveSource = liveRoof.geometry, liveMaterial = liveRoof.material;
  assert.equal((liveSource.index?.count ?? liveSource.attributes.position.count) / 3, 8882);
  const liveSourceArrays = () => ({ attributes: Object.fromEntries(Object.entries(liveSource.attributes).map(([k, v]) => [k, attrHash(v)])),
    index: liveSource.index ? attrHash(liveSource.index) : null });
  const liveOriginalArrays = liveSourceArrays();
  const liveMatrix = liveRoof.matrix.clone(), liveMatrixWorld = liveRoof.matrixWorld.clone(), rootChildren = world.root.children.slice();
  const memory = new (load('src/lib/scene/memories.ts').TreeMemories)([{ end: new THREE.Vector3(2, 4, .6), angle: .2 }]);
  memory.texture = async file => { const id = Number(file.name.split('-').pop()); const data = new Uint8Array(16).fill(id); return {
    texture: new THREE.DataTexture(data, 2, 2), aspect: 1, src: 'audit-photo-' + id }; };
  for (let i = 1; i <= 50; i++) await memory.add({ name: '审计照片-' + i });
  const memorySnapshot = () => ({ records: plain(memory.photos()), objects: memory.root.children.map(o => ({ o, visible: o.visible, matrix: o.matrix.clone(),
    materials: nodesObject(o).map(m => ({ m, geometry: m.geometry, material: m.material, map: m.material.map,
      pixelSha: m.material.map?.image?.data ? hash(m.material.map.image.data) : null })) })) });
  function nodesObject(root) { const out = []; root.traverse(o => { if (o.isMesh) out.push(o); }); return out; }
  const memoryBefore = memorySnapshot(); assert.equal(memoryBefore.records.length, 50);
  const photosUnchanged = () => { assert.deepEqual(plain(memory.photos()), memoryBefore.records); assert.equal(memory.root.children.length, 50);
    for (let i = 0; i < 50; i++) { const b = memoryBefore.objects[i], o = memory.root.children[i]; assert.equal(o, b.o); assert.equal(o.visible, b.visible); assert(o.matrix.equals(b.matrix));
      for (const q of b.materials) { assert.equal(q.m.geometry, q.geometry); assert.equal(q.m.material, q.material); assert.equal(q.m.material.map, q.map);
        if (q.pixelSha) assert.equal(hash(q.map.image.data), q.pixelSha); } } };
  const actualForest = load('src/lib/scene/exterior/ForestSilhouetteCandidate.ts').installForestSilhouetteCandidate;
  const actualHaze = load('src/lib/scene/exterior/GroundHazeScatteringCandidate.ts').installGroundHazeScatteringCandidate;
  const originalWorldHooks = new Map();
  world.root.traverse(o => { const values = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of values) originalWorldHooks.set(m, { hook: m.onBeforeCompile, key: m.customProgramCacheKey }); });
  const hooksRestored = () => { for (const [m, before] of originalWorldHooks) {
    assert.equal(m.onBeforeCompile, before.hook); assert.equal(m.customProgramCacheKey, before.key); } };
  const originalSnowHook = liveMaterial.onBeforeCompile, originalSnowCacheKey = liveMaterial.customProgramCacheKey;
  const host = { dataset: {} }, installedCalls = { native: { forest: 0, snow: 0, haze: 0 }, software: { forest: 0, snow: 0, haze: 0 },
    fallback: { forest: 0, snow: 0, haze: 0 } };
  let software = false, fallback = false; const installed = {}, marks = [];
  const callMode = () => software ? 'software' : fallback ? 'fallback' : 'native';
  vm.runInNewContext(ts.transpileModule(`export function execute(){${native.getText(engine.ast)}}`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText,
    { exports: installed, THREE, host,
      installForestSilhouetteCandidate(...args) { installedCalls[callMode()].forest++; return actualForest(...args); },
      installChaletSnowShellCandidate(...args) { installedCalls[callMode()].snow++; return api.installChaletSnowShellCandidate(...args); },
      installGroundHazeScatteringCandidate(...args) { installedCalls[callMode()].haze++; return actualHaze(...args); } });
  const camera = new THREE.PerspectiveCamera(43, 1470 / 695, .1, 180); camera.position.set(1.7, 4.6, 15.5);
  const cameraPosition = camera.position.clone(), projection = camera.projectionMatrix.clone();
  const access = { world, softwareRendering: false, tree: { root: new THREE.Group() }, memories: memory,
    interior: { root: new THREE.Group() }, basement: { root: new THREE.Group() }, showcase: { root: new THREE.Group() },
    camera, cameraObstacles: [cachedBoxes, [], []], startupTrace: { mark: s => marks.push(s) } };
  const nativeFallback = [];
  fallback = true;
  for (const phase of ['before-write', 'after-write']) {
    const descriptor = Object.getOwnPropertyDescriptor(liveRoof, 'geometry'); let value = liveSource, fired = false;
    Object.defineProperty(liveRoof, 'geometry', { configurable: true, enumerable: true, get: () => value, set(next) {
      if (!fired && next !== liveSource) { fired = true; if (phase === 'after-write') value = next;
        throw new Error('injected full-native assignment ' + phase); } value = next;
    } });
    const failedAccess = { ...access, forestSilhouette: undefined, snowShell: undefined, groundHaze: undefined };
    try {
      const failureRun = monitor(THREE, () => {
        installed.execute.call(failedAccess); assert(fired);
        assert(failedAccess.forestSilhouette && failedAccess.groundHaze); assert.equal(failedAccess.snowShell, undefined);
        assert.equal(host.dataset.forestSilhouette, 'tapered'); assert.equal(host.dataset.snowShell, 'original-fallback');
        assert.equal(liveRoof.geometry, liveSource); assert.equal(liveRoof.material, liveMaterial); photosUnchanged();
      });
      oneOwnedGeometry(failureRun.calls, liveSource);
      failedAccess.groundHaze.dispose(); hooksRestored(); assert.equal(failedAccess.forestSilhouette.restore().restored, true);
      photosUnchanged(); assert.equal(liveRoof.geometry, liveSource); assert.equal(liveRoof.material, liveMaterial);
      nativeFallback.push({ phase, injectedFailureActuallyFired: true, forestAndHazeHandlesActuallyInstalled: true,
        snowHandleAbsent: true, dataset: 'original-fallback', disposalBeforeCleanup: counts(failureRun.calls),
        originalRoofRestoredBeforeHarnessReset: true, hazeHooksRestoredByReference: true });
    } finally { Object.defineProperty(liveRoof, 'geometry', descriptor); }
  }
  fallback = false;
  installed.execute.call(access);
  assert.deepEqual(installedCalls.native, { forest: 1, snow: 1, haze: 1 }); assert(access.forestSilhouette && access.snowShell && access.groundHaze);
  assert.equal(host.dataset.forestSilhouette, 'tapered'); assert.equal(host.dataset.snowShell, 'thin-shell-v2');
  assert.equal(liveRoof.geometry, access.snowShell.geometry); assert.equal(liveRoof.material, liveMaterial);
  assert.deepEqual(geometryHash(liveRoof.geometry), report.normalFactory.geometryHashes);
  assert(liveRoof.matrix.equals(liveMatrix) && liveRoof.matrixWorld.equals(liveMatrixWorld));
  assert.deepEqual(world.root.children, rootChildren); assert.deepEqual(liveSourceArrays(), liveOriginalArrays); photosUnchanged();
  const forest = world.root.getObjectByName('landscape-frosted-firs'), trunks = world.root.getObjectByName('landscape-fir-trunks');
  const forestMatrices = [attrHash(forest.instanceMatrix), attrHash(trunks.instanceMatrix)];
  const presets = ['chalet', 'forest', 'sunset', 'aurora', 'alpine', 'moonlight'];
  for (const preset of presets) { world.setWorld(preset); for (const time of [0, 11.4, 80]) world.seek(time);
    assert.equal(liveRoof.geometry, access.snowShell.geometry); assert.equal(liveRoof.material, liveMaterial);
    assert(liveRoof.matrix.equals(liveMatrix) && liveRoof.matrixWorld.equals(liveMatrixWorld));
    assert.deepEqual([attrHash(forest.instanceMatrix), attrHash(trunks.instanceMatrix)], forestMatrices);
    assert.deepEqual(liveSourceArrays(), liveOriginalArrays); photosUnchanged();
    assert(camera.position.equals(cameraPosition) && camera.projectionMatrix.equals(projection));
    assert.equal(access.cameraObstacles[0], cachedBoxes); assert.equal(hash(JSON.stringify(cachedBoxes.map(b => [b.min.toArray(), b.max.toArray()]))), cachedBoxHash);
  }
  software = true; const softwareAccess = { ...access, softwareRendering: true, forestSilhouette: undefined, snowShell: undefined, groundHaze: undefined };
  installed.execute.call(softwareAccess); assert.deepEqual(installedCalls.software, { forest: 0, snow: 0, haze: 0 });
  assert(!softwareAccess.forestSilhouette && !softwareAccess.snowShell && !softwareAccess.groundHaze); photosUnchanged();
  report.actualEngine = { path: engineFile, sha256: sha(engineFile), nativeBlockSha256: hash(native.getText(engine.ast)),
    allThreeFactoriesInjectedAndActuallyInstalled: true, installedCalls, nativeFallback, dataset: plain(host.dataset), constructorCalls: calls.map(c => c.length),
    afterStaticBatching: true, installOrder: ['forest', 'snowShell', 'groundHaze'], protectedPhotos: 50, actualTreeMemoriesUsed: true,
    photoDecodingReplacedBySyntheticDataTextures: true, presets, seeksPerPreset: [0, 11.4, 80], cameraMatricesPreserved: true,
    roofMeshMaterialMatricesPreserved: true, originalSnowArraysPreserved: true, originalSnowArrayHashes: liveOriginalArrays,
    cachedCollisionCount: cachedBoxes.length, cachedCollisionArrayAndBoxesPreserved: true,
    collisionLimit: '真实engine在合批/安装前建立碰撞缓存，原生安装块不读写它。重新从改变后的雪壳计算roof bbox可随宏观形态变化；没有把该重算结果冒称逐字相同。',
    photographyMethodsDoNotReinstall: true, marks };
  pass();

  stage = '真实AST清理顺序/薄雾hook恢复/scene不重复释放';
  const finallyBlock = nodes(dispose, n => ts.isTryStatement(n) && n.finallyBlock)[0].finallyBlock;
  const hazeStatement = finallyBlock.statements.find(n => n.getText(engine.ast).startsWith('this.groundHaze?.dispose'));
  const snowStatement = finallyBlock.statements.find(n => ts.isTryStatement(n) && n.getText(engine.ast).includes('this.snowShell?.restore'));
  const forestStatement = finallyBlock.statements.find(n => ts.isTryStatement(n) && n.getText(engine.ast).includes('this.forestSilhouette?.restore'));
  const disposedAssignment = finallyBlock.statements.find(n => n.getText(engine.ast) === 'this.disposed = true;');
  const sceneCall = nodes(dispose, n => ts.isCallExpression(n) && n.expression.getText(engine.ast) === 'disposeObject' && n.arguments[0]?.getText(engine.ast) === 'this.scene')[0];
  assert(hazeStatement && snowStatement && forestStatement && sceneCall && disposedAssignment);
  assert(hazeStatement.pos < snowStatement.pos && snowStatement.pos < forestStatement.pos && forestStatement.pos < sceneCall.pos);
  const order = [], realSnow = access.snowShell, realForest = access.forestSilhouette, realHaze = access.groundHaze;
  const hazeDispose = realHaze.dispose, snowRestore = realSnow.restore, forestRestore = realForest.restore;
  realHaze.dispose = () => { order.push('haze'); const result = hazeDispose(); hooksRestored();
    assert.equal(liveMaterial.onBeforeCompile, originalSnowHook); assert.equal(liveMaterial.customProgramCacheKey, originalSnowCacheKey); return result; };
  realSnow.restore = (...args) => { order.push('snow'); return snowRestore(...args); };
  realForest.restore = (...args) => { order.push('forest'); return forestRestore(...args); };
  const scene = new THREE.Scene(); scene.add(world.root, memory.root, access.tree.root); access.scene = scene; access.retiredGeometry = batch.retired;
  const cleanup = {};
  vm.runInNewContext(ts.transpileModule(`export function release(){${dispose.body.statements[0].getText(engine.ast)}
    ${hazeStatement.getText(engine.ast)} ${snowStatement.getText(engine.ast)} ${forestStatement.getText(engine.ast)}
    ${disposedAssignment.getText(engine.ast)} ${sceneCall.getText(engine.ast)};}`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText,
    { exports: cleanup, disposeObject(...args) { order.push('scene'); return load('src/lib/scene/materials.ts').disposeObject(...args); } });
  const owned = [realSnow.geometry, realForest.stemGeometry, realForest.branches.geometry, realForest.stemMaterial, realForest.branches.material];
  const released = monitor(THREE, () => { cleanup.release.call(access); cleanup.release.call(access); });
  assert.deepEqual(order, ['haze', 'snow', 'forest', 'scene']);
  for (const resource of owned) { const list = resource.isMaterial ? released.calls.material : released.calls.geometry; assert.equal(list.filter(r => r === resource).length, 1); }
  assert.equal(released.calls.geometry.filter(g => g === liveSource).length, 1); assert.equal(released.calls.material.filter(m => m === liveMaterial).length, 1);
  assert.equal(liveRoof.geometry, liveSource); assert.equal(liveRoof.material, liveMaterial);
  assert.deepEqual(liveSourceArrays(), liveOriginalArrays);
  hooksRestored(); assert.equal(liveMaterial.onBeforeCompile, originalSnowHook); assert.equal(liveMaterial.customProgramCacheKey, originalSnowCacheKey);
  report.cleanup = { actualAstStatementOrder: order, actualDisposeGuardReused: true, restoreBeforeSceneDisposal: true,
    originalWorldMaterialHooksAndCacheKeysRestoredByReferenceBeforeSnowAndForest: true,
    originalSnowHookAndCacheKeySavedBeforeNativeInstallation: true, materialHookCount: originalWorldHooks.size,
    snowOwnedGeometryDisposedExactlyOnce: true, forestOwnedResourcesDisposedExactlyOnce: true,
    originalSnowGeometryAndMaterialDisposedExactlyOnceByScene: true, sourceArraysRestored: true,
    fullDomRendererAndDeferredWarmupNotExecuted: true, limitation: '提取真实清理语句/guard并在真实scene资源上执行；scene释放从异步warmup完成后同步代执行，未审计renderer/DOM/GPU句柄。' };
  pass();
  assert.equal(sha(engineFile), report.actualEngine.sha256, '审计期间engine不可变化');
  report.currentModuleSha256 = sha(moduleFile); report.scriptSha256 = sha(__filename); report.ok = true;
  report.limits = ['不build、刷新或使用浏览器，CJc正在运行的页面未受本审计触发。',
    '50个真实TreeMemories条目使用合成DataTexture替代文件解码；验证保护根及资源身份，不声称读取或重新渲染用户照片。',
    '真实engine原生块完整注入三工厂并断言三handle成功，避免未知全局被try fallback掩盖。',
    'CPU安装/资源生命周期与静态CJc视觉证据分别绑定；安全层模块SHA改变，正常工厂及几何数组与bac9完全同源。',
    '资源dispose调用准确一次不等于GPU句柄测量或FPS；新默认原生画面/运动由主负责人另验。'];
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ path: reportPath, ok: true, stages: report.stages, moduleSha256: report.currentModuleSha256,
    normalFactory: report.normalFactory, allocationFailures, atomicFailures: atomicFailures.length, lifecycle: lifecycle.length,
    actualEngine: report.actualEngine, cleanup: report.cleanup }));
})().catch(error => { report.failure = { stage, name: error.name, message: error.message, stack: error.stack };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n'); console.error(JSON.stringify({ path: reportPath, ok: false, failure: report.failure })); process.exitCode = 1; });
