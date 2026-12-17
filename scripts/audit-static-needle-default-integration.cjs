const fs = require('node:fs'), vm = require('node:vm'), crypto = require('node:crypto');
const assert = require('node:assert/strict'), ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const output = 'docs/exploration/static-needle-default-integration-independent.json';
const engineFile = 'src/lib/scene/engine.ts';
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const hashArray = array => crypto.createHash('sha256').update(Buffer.from(array.buffer, array.byteOffset, array.byteLength)).digest('hex');
const plain = value => JSON.parse(JSON.stringify(value));
const js = source => ts.transpileModule(source, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const report = { schemaVersion: 1, recordedUtc: new Date().toISOString(), ok: false, stages: [],
  scope: '从当前engine AST执行原安装if、完整renderScene、beginFilmCapture及dispose；真实createTree/StaticNeedleBatchCandidate/TreeSphereLod/SceneWarmup，替代renderer/composer/DOM与房间控制，不声明GPU视觉或FPS。' };
if (fs.existsSync(output)) {
  const prior = JSON.parse(fs.readFileSync(output));
  report.preparation = prior.preparation;
  if (prior.priorAttempts) report.priorAttempts = prior.priorAttempts;
  if (prior.failure) report.priorAttempts = [...(report.priorAttempts ?? []), { recordedUtc: prior.recordedUtc, failure: prior.failure }];
}
let stage = '当前默认AST与版本';
const passed = name => report.stages.push({ stage: name, passed: true });
const noop = () => {};

(async () => {
  const files = [engineFile, 'src/lib/scene/tree.ts', 'src/lib/scene/StaticNeedleBatchCandidate.ts',
    'src/lib/scene/TreeSphereLod.ts', 'src/lib/scene/SceneWarmup.ts', 'src/lib/scene/SceneFilmCapture.ts', 'src/lib/scene/materials.ts'];
  report.sourceHashes = Object.fromEntries(files.map(file => [file, sha(file)]));
  const text = fs.readFileSync(engineFile, 'utf8'), ast = ts.createSourceFile(engineFile, text, ts.ScriptTarget.ES2022, true);
  let install, dispose, render, film, warmup, animation;
  const visit = node => {
    if (ts.isIfStatement(node) && node.thenStatement.getText(ast).includes('installStaticNeedleBatchCandidate(')) install = node;
    if (ts.isMethodDeclaration(node)) {
      const name = node.name?.getText(ast);
      if (name === 'dispose' && node.body?.getText(ast).includes('disposeObject(this.scene')) dispose = node;
      if (name === 'renderScene') render = node;
      if (name === 'beginFilmCapture') film = node;
    }
    if (ts.isNewExpression(node) && node.expression.getText(ast) === 'SceneWarmup') warmup = node;
    if (ts.isArrowFunction(node) && node.body.getText(ast).includes('const targetOpacity = scattered ? 0.15 : 1')) animation = node;
    ts.forEachChild(node, visit);
  }; visit(ast);
  assert(install, '生产尚未挂接software静态针叶；本专项应等待主负责人通知后运行');
  assert(dispose && render && film && warmup && animation);
  assert.equal(install.expression.getText(ast), 'this.softwareRendering');
  const installation = install.getText(ast);
  const property = installation.match(/this\.(\w+)\s*=\s*installStaticNeedleBatchCandidate\(/)?.[1];
  assert(property, '原安装if须把handle保存到engine字段');
  const line = node => ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1;
  assert(install.getStart(ast) > text.indexOf("mark('static-batches-ready')"));
  assert(install.getStart(ast) < warmup.getStart(ast));
  assert(dispose.getText(ast).indexOf(`this.${property}?.dispose()`) >= 0);
  assert(dispose.getText(ast).indexOf(`this.${property}?.dispose()`) < dispose.getText(ast).indexOf('disposeObject(this.scene'));
  const warmupOptions = warmup.arguments[2];
  const canRun = warmupOptions.properties.find(p => p.name?.getText(ast) === 'canRun')?.initializer;
  const rooms = warmupOptions.properties.find(p => p.name?.getText(ast) === 'rooms')?.initializer;
  assert(canRun && rooms && rooms.getText(ast).includes('this.interior.root') && rooms.getText(ast).includes('this.basement.root'));
  assert(!rooms.getText(ast).includes('this.tree.root'));
  const body = animation.body.statements;
  const firstFade = body.findIndex(s => s.getText(ast).startsWith('const targetOpacity'));
  const afterFade = body.findIndex((s, i) => i > firstFade && s.getText(ast).startsWith('this.ornamentInstances.update'));
  assert(firstFade >= 0 && afterFade > firstFade);
  const fadeBlock = body.slice(firstFade, afterFade).map(s => s.getText(ast)).join('\n');
  report.ast = { handleProperty: property, installLine: line(install), renderLine: line(render), filmLine: line(film),
    disposeLine: line(dispose), installationSource: installation, fadeSource: fadeBlock,
    warmupCanRunSource: canRun.getText(ast), warmupRoomsSource: rooms.getText(ast),
    afterStaticBatchesBeforeWarmup: true, cleanupBeforeSceneResourceDisposal: true,
    methodsExecutedFromOriginalAst: ['renderScene', 'beginFilmCapture', 'dispose'] };
  passed(stage);

  stage = '真实tree与native0/software1/首帧';
  const { load, THREE } = await createSceneLoader();
  const createTree = load('src/lib/scene/tree.ts').createTree;
  const api = load('src/lib/scene/StaticNeedleBatchCandidate.ts');
  const materialsApi = load('src/lib/scene/materials.ts');
  const { TreeSphereLod } = load('src/lib/scene/TreeSphereLod.ts');
  const { SceneWarmup } = load('src/lib/scene/SceneWarmup.ts');
  const tree = createTree(false), scene = new THREE.Scene(); scene.add(tree.root);
  const sources = [tree.needles, tree.frosted], children = [...tree.root.children];
  assert.deepEqual(sources.map(source => source.count), [39900, 4433]);
  const originals = sources.map(source => ({ geometry: source.geometry, material: source.material,
    matrix: source.instanceMatrix, matrixHash: hashArray(source.instanceMatrix.array), matrixVersion: source.instanceMatrix.version,
    color: source.instanceColor, colorHash: source.instanceColor ? hashArray(source.instanceColor.array) : null,
    colorVersion: source.instanceColor?.version, visible: source.visible }));
  let installCalls = 0, previousHookCalls = 0, classifiedFrames = [], releaseDetailCalls = 0;
  scene.onBeforeRender = function() { assert.equal(this, scene); previousHookCalls++; };
  const previousHook = scene.onBeforeRender;
  const runInstall = (context, injectEntryFailure = false) => vm.runInNewContext(js(`(function(){${installation}}).call(receiver)`),
    { receiver: context, host: context.host, installStaticNeedleBatchCandidate(...args) {
      installCalls++; if (injectEntryFailure) throw new Error('independent-injected-install-entry');
      return api.installStaticNeedleBatchCandidate(...args); } });
  const makeHost = () => ({ dataset: {} });
  const native = { softwareRendering: false, tree, scene, host: makeHost() };
  runInstall(native); assert.equal(installCalls, 0); assert.equal(native[property], undefined);
  assert.equal(scene.onBeforeRender, previousHook); assert(sources.every(source => source.visible));
  assert.equal(native.host.dataset.staticNeedles, undefined);
  const fallbackCases = [];
  for (const failure of ['install-entry', 'scene-hook-readonly']) {
    const marks = [], fallback = { softwareRendering: true, tree, scene, host: makeHost(),
      startupTrace: { mark(name) { marks.push(name); } } };
    const descriptor = Object.getOwnPropertyDescriptor(scene, 'onBeforeRender');
    let originalResourceDisposals = 0;
    const fallbackGeometryDisposals = new Set(), fallbackMaterialDisposals = new Set();
    const geometryDispose = THREE.BufferGeometry.prototype.dispose, materialDispose = THREE.Material.prototype.dispose;
    THREE.BufferGeometry.prototype.dispose = function() { fallbackGeometryDisposals.add(this); return geometryDispose.call(this); };
    THREE.Material.prototype.dispose = function() { fallbackMaterialDisposals.add(this); return materialDispose.call(this); };
    const record = () => originalResourceDisposals++;
    for (const source of sources) { source.geometry.addEventListener('dispose', record); source.material.addEventListener('dispose', record); }
    if (failure === 'scene-hook-readonly') Object.defineProperty(scene, 'onBeforeRender', { ...descriptor, writable: false });
    try { runInstall(fallback, failure === 'install-entry'); }
    finally {
      THREE.BufferGeometry.prototype.dispose = geometryDispose; THREE.Material.prototype.dispose = materialDispose;
      if (failure === 'scene-hook-readonly') Object.defineProperty(scene, 'onBeforeRender', descriptor);
      for (const source of sources) { source.geometry.removeEventListener('dispose', record); source.material.removeEventListener('dispose', record); }
    }
    assert.equal(fallback[property], undefined); assert.equal(fallback.host.dataset.staticNeedles, 'instanced-fallback');
    assert.deepEqual(marks, ['static-needles-fallback']); assert.equal(scene.onBeforeRender, previousHook);
    assert.deepEqual(tree.root.children, children); assert(sources.every((source, i) => source.visible === originals[i].visible));
    assert.equal(originalResourceDisposals, 0);
    assert.equal(fallbackGeometryDisposals.size, failure === 'install-entry' ? 0 : 2);
    assert.equal(fallbackMaterialDisposals.size, failure === 'install-entry' ? 0 : 1);
    fallbackCases.push({ failure, exceptionCaughtByOriginalEngineIf: true, fallbackDataset: fallback.host.dataset.staticNeedles,
      fallbackMarks: marks, originalInstancesAndVisibilityRestored: true, originalResourcesNotDisposed: true,
      temporaryGeometriesDisposed: fallbackGeometryDisposals.size, temporaryClonedMaterialsDisposed: fallbackMaterialDisposals.size });
  }
  const readyMarks = [], ctx = { softwareRendering: true, tree, scene, host: makeHost(),
    startupTrace: { mark(name) { readyMarks.push(name); }, has: () => true, dispose: noop } };
  const callsBeforeSuccess = installCalls;
  runInstall(ctx); assert.equal(installCalls - callsBeforeSuccess, 1);
  assert.equal(ctx.host.dataset.staticNeedles, 'baked'); assert.deepEqual(readyMarks, ['static-needles-ready']);
  const candidate = ctx[property]; assert(candidate && candidate.stats().syncCount === 1);
  assert.equal(candidate.batches.length, 2); assert(sources.every(source => !source.visible));
  assert.notEqual(candidate.batches[0].material, sources[0].material);
  assert.equal(candidate.batches[1].material, sources[1].material);
  const installedBuffers = candidate.batches.map(mesh => Object.fromEntries([
    ...Object.entries(mesh.geometry.attributes), ['index', mesh.geometry.index]].map(([name, attribute]) =>
    [name, { array: attribute.array, hash: hashArray(attribute.array), version: attribute.version }])));
  report.installation = { nativeCalls: 0, softwareCalls: 1, initialSyncCount: 1, sources: sources.map(source => source.count),
    stats: plain(candidate.stats()), firstFrameInitialized: true, mainMaterialCloned: true, frostMaterialShared: true,
    successDataset: ctx.host.dataset.staticNeedles, successMarks: readyMarks, fallbackCases };
  passed(stage);

  stage = '全部44333针/177332三角保持';
  const geometryCases = [];
  for (const [batchIndex, source] of sources.entries()) {
    const batch = candidate.batches[batchIndex], geometry = batch.geometry;
    const refs = [...new Set(source.geometry.index.array)], srcPos = source.geometry.attributes.position;
    const srcNormal = source.geometry.attributes.normal, matrix = new THREE.Matrix4(), point = new THREE.Vector3(), normal = new THREE.Vector3();
    let maxPositionError = 0, maxNormalError = 0;
    assert.equal(geometry.index.count, source.count * 12);
    for (let instance = 0; instance < source.count; instance++) {
      source.getMatrixAt(instance, matrix); const e = matrix.elements;
      const xx = e[0] ** 2 + e[1] ** 2 + e[2] ** 2, yy = e[4] ** 2 + e[5] ** 2 + e[6] ** 2, zz = e[8] ** 2 + e[9] ** 2 + e[10] ** 2;
      for (let corner = 0; corner < 12; corner++) {
        const sourceVertex = source.geometry.index.getX(corner), outputVertex = geometry.index.getX(instance * 12 + corner);
        assert.equal(outputVertex, instance * refs.length + refs.indexOf(sourceVertex));
        point.fromBufferAttribute(srcPos, sourceVertex).applyMatrix4(matrix);
        normal.fromBufferAttribute(srcNormal, sourceVertex);
        normal.set(normal.x / xx, normal.y / yy, normal.z / zz);
        const transformed = [e[0] * normal.x + e[4] * normal.y + e[8] * normal.z,
          e[1] * normal.x + e[5] * normal.y + e[9] * normal.z, e[2] * normal.x + e[6] * normal.y + e[10] * normal.z];
        for (let component = 0; component < 3; component++) {
          maxPositionError = Math.max(maxPositionError, Math.abs(geometry.attributes.position.array[outputVertex * 3 + component] - point.getComponent(component)));
          maxNormalError = Math.max(maxNormalError, Math.abs(geometry.attributes.normal.array[outputVertex * 3 + component] - transformed[component]));
        }
      }
    }
    assert(maxPositionError < 4e-7 && maxNormalError < 2e-6);
    geometryCases.push({ sourceInstances: source.count, checkedTriangles: source.count * 4, maxPositionError, maxNormalError,
      completeOriginalIndexOrderAndWinding: true, geometryHashes: Object.fromEntries(Object.entries(installedBuffers[batchIndex]).map(([name, value]) => [name, value.hash])) });
  }
  report.geometry = { cases: geometryCases, checkedInstances: 44333, checkedTriangles: 177332,
    interpretation: '全实例/全12索引位置与r170法线公式独立CPU核对；不是GPU/FMA误差或视觉验收。' };
  passed(stage);

  stage = '原renderScene与fade/透明分类前同步/实际SceneWarmup';
  const module = {};
  class FilmProbe { constructor(access, width, height) { this.access = access; this.width = width; this.height = height; }
    close() { if (!this.closed) { this.closed = true; this.access.restore(); } } }
  let sceneDisposals = 0, rendererDisposals = 0, sourceRestoredBeforeCleanup = false;
  vm.runInNewContext(js(`class EngineMethods { ${[render, film, dispose].map(node => node.getText(ast)).join('\n')} } exports.EngineMethods=EngineMethods;`),
    { exports: module, SceneFilmCapture: FilmProbe,
      holdCaptureAntialias: load('src/lib/scene/CaptureAntialias.ts').holdCaptureAntialias,
      document: { querySelector: () => null, removeEventListener: noop },
      window: { removeEventListener: noop }, disposeObject(root, retired) {
        assert.equal(scene.onBeforeRender, previousHook); assert(sources.every((source, i) => source.visible === originals[i].visible));
        assert(candidate.batches.every(mesh => mesh.parent === null)); sourceRestoredBeforeCleanup = true;
        sceneDisposals++; materialsApi.disposeObject(root, retired);
      }, disposeSceneCompositor: noop });
  Object.setPrototypeOf(ctx, module.EngineMethods.prototype);
  const scheduler = [];
  const roomRoot = new THREE.Group(), basementRoot = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(43, 1470 / 695, .1, 1000); camera.position.set(1.7, 4.6, 15.5);
  const disposable = { dispose: noop, clear: noop, update: noop, busy: false };
  const realLod = new TreeSphereLod(tree);
  const hold = realLod.holdHighDetail.bind(realLod);
  realLod.holdHighDetail = () => { const release = hold(); return () => { releaseDetailCalls++; release(); }; };
  const beforeClassify = () => {
    scene.onBeforeRender.call(scene, {}, scene, camera, null);
    candidate.batches.forEach((batch, i) => {
      assert.equal(batch.material.opacity, sources[i].material.opacity);
      assert.equal(batch.material.transparent, sources[i].material.transparent);
      assert.equal(batch.material.depthWrite, sources[i].material.depthWrite);
    });
    classifiedFrames.push(candidate.batches.map(batch => ({ opacity: batch.material.opacity, transparent: batch.material.transparent })));
  };
  Object.assign(ctx, { camera, treeSphereLod: realLod, settings: { scattered: false, snow: 0 }, scattering: false,
    filmCaptureActive: false, disposed: false, renderingDeferred: false, roomAssetsReady: true, inside: false, underground: false,
    elapsed: 11.4, controls: { ...disposable, target: new THREE.Vector3(1.3, 2.4, -1.2), enabled: true, autoRotate: true },
    host: { style: { pointerEvents: 'auto' }, dispatchEvent: noop }, presentation: { ...disposable, changing: false, arriving: false, blocked: false },
    journey: disposable, floorJourney: disposable, currentFocus: disposable, reducedMotion: { matches: false },
    pendingGift: '', pendingRoomRender: false, manualExploration: false, explorationEnabled: true,
    renderer: { getContext: () => ({}), domElement: { height: 695, removeEventListener: noop, remove: noop }, info: { reset: noop },
      setAnimationLoop: noop, dispose() { rendererDisposals++; } },
    composer: { render: beforeClassify }, defocus: { setActive: noop, resize: noop },
    showcase: { ...disposable, active: false }, observer: { disconnect: noop }, exhibitFocus: disposable, basementFocus: disposable,
    clearPointerGesture: noop, walking: disposable, roomLook: disposable, environment: disposable, retiredGeometry: new Set(),
    memories: disposable, atmosphereCenter: new THREE.Vector3(), atmosphereCenterReady: true,
    atmosphere: { visualTime: 11.4, seek: noop, update: noop, resize: noop }, sky: { material: { uniforms: { time: { value: 11.4 } } } },
    snow: new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)), new THREE.PointsMaterial()),
    snowSimulation: { update: () => false },
    setExplorationEnabled(value) { this.explorationEnabled = value; }, switchRoom(value) { this.inside = value; },
    switchFloor(value) { this.underground = value; }, resize: noop, updateAtmosphereCenter() { return this.atmosphereCenter; } });
  const door = () => ({ openness: .3, setOpen(value) { this.openness = value; }, update: noop });
  ctx.world = { seek: noop, chalet: { door: door() } };
  ctx.interior = { root: roomRoot, update: noop, door: door() }; ctx.basement = { root: basementRoot, update: noop };
  const originalCanRun = vm.runInNewContext(`(function(){return (${canRun.getText(ast)});}).call(receiver)`,
    { receiver: ctx, document: { hidden: false, querySelector: () => null } });
  assert.equal(originalCanRun(), false);
  ctx.warmup = new SceneWarmup({ initTexture: noop, compileAsync: () => Promise.resolve(scene), getRenderTarget: () => null, setRenderTarget: noop },
    camera, { rooms: [{ id: 'interior', root: roomRoot }, { id: 'basement', root: basementRoot }],
      targetScene: () => new THREE.Scene(), canRun: originalCanRun, schedule(task) { scheduler.push(task); return noop; } });
  ctx.renderScene(); assert.equal(classifiedFrames.length, 1); assert.equal(previousHookCalls, 1);
  assert.equal(scheduler.length, 1); scheduler.shift()(); assert.equal(ctx.warmup.status.blocked, true);
  const fade = animationDt => vm.runInNewContext(js(`(function(){${fadeBlock}}).call(receiver)`),
    { receiver: ctx, scattered: ctx.settings.scattered, animationDt });
  const fadeCases = [];
  for (const [scattered, frames] of [[true, 12], [false, 40]]) {
    ctx.settings.scattered = scattered;
    for (let frame = 0; frame < frames; frame++) { fade(.05); ctx.renderScene(); }
    fadeCases.push({ scattered, frames, opacity: sources[0].material.opacity, transparent: sources[0].material.transparent });
  }
  assert(fadeCases[0].transparent && !fadeCases[1].transparent);
  assert(fadeCases[0].opacity < .995 && fadeCases[1].opacity >= .995);
  report.renderAndFade = { fullOriginalRenderSceneExecuted: true, originalFadeBlockExecuted: true,
    classifiedFrames: classifiedFrames.length, previousSceneHookCalls: previousHookCalls, fadeCases,
    allClonedMaterialsSynchronizedBeforeSimulatedRenderList: true, actualSceneWarmupSoftwareBlocked: true,
    warmupScope: '原canRun箭头求值并驱动实际SceneWarmup scheduled step；房间仅室内/地下室，未做GL编译。' };
  passed(stage);

  stage = '完整beginFilmCapture保存/实际闭包apply-render-restore';
  const previous = { camera: camera.position.toArray(), target: ctx.controls.target.toArray(), elapsed: ctx.elapsed,
    enabled: ctx.controls.enabled, autoRotate: ctx.controls.autoRotate, deferred: ctx.renderingDeferred,
    pointer: ctx.host.style.pointerEvents, snow: hashArray(ctx.snow.geometry.attributes.position.array),
    batchGeometry: candidate.batches.map(batch => batch.geometry), opacity: sources.map(source => source.material.opacity) };
  const filmHandle = ctx.beginFilmCapture(1470, 695);
  assert.equal(ctx.filmCaptureActive, true); assert.equal(ctx.renderingDeferred, true);
  for (const time of [0, 3, 16, 3]) {
    filmHandle.access.apply({ zone: 'exterior', position: [3, 5, 14], target: [0, 2, 0], fov: 43, inspect: '', doorOpen: false, shotProgress: .3 }, time);
    filmHandle.access.render();
    assert(sources.every(source => !source.visible));
    candidate.batches.forEach((batch, i) => assert.equal(batch.geometry, previous.batchGeometry[i]));
    assert.deepEqual(sources.map(source => source.material.opacity), previous.opacity);
  }
  filmHandle.close(); filmHandle.close();
  assert.equal(releaseDetailCalls, 1);
  assert.deepEqual(camera.position.toArray(), previous.camera); assert.deepEqual(ctx.controls.target.toArray(), previous.target);
  assert.equal(ctx.elapsed, previous.elapsed); assert.equal(ctx.filmCaptureActive, false);
  assert.equal(ctx.renderingDeferred, previous.deferred); assert.equal(ctx.controls.enabled, previous.enabled);
  assert.equal(ctx.controls.autoRotate, previous.autoRotate); assert.equal(ctx.host.style.pointerEvents, previous.pointer);
  assert.equal(hashArray(ctx.snow.geometry.attributes.position.array), previous.snow);
  assert(sources.every(source => !source.visible)); assert.equal(ctx.filmCapture, null);
  report.film = { originalFullMethodAndClosuresExecuted: true, exteriorTimes: [0, 3, 16, 3],
    staticNeedleGeometryAndSourceHiddenPreserved: true, opacityPreserved: true, cameraTimeControlsSnowRestored: true,
    treeSphereHighDetailReleasedOnce: true,
    limit: 'SceneFilmCapture构造器仅保存原access回调，替代视频画布；房间切换/时间控制替代，未验证像素、照片素材或编码器。' };
  passed(stage);

  stage = '原完整dispose/候选先撤销/唯一资源释放';
  candidate.batches.forEach((batch, i) => {
    for (const [name, attribute] of [...Object.entries(batch.geometry.attributes), ['index', batch.geometry.index]]) {
      const saved = installedBuffers[i][name]; assert.equal(attribute.array, saved.array);
      assert.equal(hashArray(attribute.array), saved.hash); assert.equal(attribute.version, saved.version);
    }
  });
  sources.forEach((source, i) => {
    const saved = originals[i]; assert.equal(source.geometry, saved.geometry); assert.equal(source.material, saved.material);
    assert.equal(source.instanceMatrix, saved.matrix); assert.equal(hashArray(source.instanceMatrix.array), saved.matrixHash);
    assert.equal(source.instanceMatrix.version, saved.matrixVersion); assert.equal(source.instanceColor, saved.color);
    if (source.instanceColor) { assert.equal(hashArray(source.instanceColor.array), saved.colorHash); assert.equal(source.instanceColor.version, saved.colorVersion); }
  });
  const resources = { geometry: new Set(), material: new Set(), texture: new Set() };
  scene.traverse(object => { if (object.geometry) resources.geometry.add(object.geometry);
    for (const material of !object.material ? [] : Array.isArray(object.material) ? object.material : [object.material]) {
      resources.material.add(material); for (const value of Object.values(material)) if (value?.isTexture) resources.texture.add(value);
    } });
  const counts = Object.fromEntries(Object.entries(resources).map(([kind, set]) => [kind, new Map([...set].map(resource => [resource, 0]))]));
  for (const map of Object.values(counts)) for (const resource of map.keys()) resource.addEventListener('dispose', () => map.set(resource, map.get(resource) + 1));
  ctx.dispose(); await Promise.resolve(); await Promise.resolve();
  assert.equal(sceneDisposals, 1); assert.equal(rendererDisposals, 1); assert(sourceRestoredBeforeCleanup);
  for (const map of Object.values(counts)) assert([...map.values()].every(value => value === 1));
  assert.deepEqual(tree.root.children, children); assert.equal(candidate.stats().disposed, true);
  const disposal = plain(candidate.dispose()); assert.equal(disposal.restored, true);
  assert.equal(disposal.disposedGeometries, 2); assert.equal(disposal.disposedMaterials, 1);
  ctx.dispose(); await Promise.resolve();
  assert.equal(sceneDisposals, 1); assert.equal(rendererDisposals, 1);
  for (const map of Object.values(counts)) assert([...map.values()].every(value => value === 1));
  report.cleanup = { fullOriginalDisposeExecuted: true, candidateRestoredBeforeSceneDisposal: true,
    originalSceneHookRestored: true, originalVisibleRestored: true, originalChildOrderRestored: true,
    resourcesDisposedOnce: Object.fromEntries(Object.entries(counts).map(([kind, map]) => [kind, map.size])),
    candidateDisposal: disposal, sceneDisposals, rendererDisposals, engineDisposeIdempotent: true,
    limit: '原dispose在替代renderer/DOM/composer上执行，scene真实资源去重；不声明GPU句柄或完整后处理释放。' };
  passed(stage);
  for (const [file, digest] of Object.entries(report.sourceHashes)) assert.equal(sha(file), digest);
  report.ok = true; report.status = 'passed'; report.productionMounted = true;
  report.finalAuditExecuted = true;
  if (report.preparation) report.preparation.interpretation = '保留接入前的只读准备记录；当前productionMounted/finalAuditExecuted/status字段反映已接入后的最终核查。';
  report.conclusion = 'software1/native0、首帧同步、全部44333针与177332三角、原fade/透明分类前同步、摄影闭包保持与还原、原dispose先撤销及唯一资源释放通过。';
  fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ path: output, ok: report.ok, stages: report.stages, installation: report.installation,
    geometry: report.geometry.cases.map(({ geometryHashes, ...item }) => item), cleanup: report.cleanup }));
})().catch(error => {
  report.failure = { stage, name: error.name, message: error.message, stack: error.stack };
  fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  console.error(JSON.stringify({ path: output, ok: false, failure: report.failure })); process.exitCode = 1;
});
