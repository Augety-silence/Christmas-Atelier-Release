const assert = require('node:assert/strict'), fs = require('node:fs'), crypto = require('node:crypto'), vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const moduleFile = 'src/lib/scene/exterior/ForestSilhouetteCandidate.ts', engineFile = 'src/lib/scene/engine.ts';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const fileHash = file => hash(fs.readFileSync(file));
const attrHash = attribute => hash(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));
const plain = value => JSON.parse(JSON.stringify(value));
const oldModuleSha = 'd425fe788649375b1bcbc589bb419dcaa5a2695508b40d973c197d876a79e150';
const expectedPrefixSha = '156ebacd05802207b539eb4ad6e8734335d308399623e3ee2835e91fc7b4e64d';
const expectedFactorySha = { createStemGeometry: 'bc307e541413e470d891ffcb17f3cf6ccec7aca6965da5d2986b2aacb6ae07c5',
  createForestSilhouetteCandidate: '08a540aa91a1d1fe129c9b5a851ec0c143822b2368b422414ccc4cbe10209ddc' };
const oldFactoryRuntimeAstSha = '1470a8c87ba0f532ff10cc3341b7c2ce5a5cb85841bf2d90c481063f80187df1';
function removeAllocationSafetyText(source) {
  return source.replace(/  const allocated:[\s\S]*?  try \{\n/, '')
    .replace(/\n  rememberAllocation\([^\n]+\);/g, '')
    .replace(/\n  \} catch \(cause\) \{[\s\S]*\n  \}\n\}$/, '\n}')
    .replace('const stemMaterial = sourceMaterial.clone();\n  stemMaterial.color.set', 'const stemMaterial = sourceMaterial.clone(); stemMaterial.color.set')
    .replace('const branchMaterial = crownMaterial.clone();\n  branchMaterial.map', 'const branchMaterial = crownMaterial.clone(); branchMaterial.map')
    .replace('const branchGeometry = new THREE.BufferGeometry();\n  branchGeometry.setAttribute', 'const branchGeometry = new THREE.BufferGeometry(); branchGeometry.setAttribute');
}
function removeStemSafetyText(source) {
  return source.replace('const geometry = new THREE.BufferGeometry();\n  try {\n  geometry.setAttribute',
    'const geometry = new THREE.BufferGeometry(); geometry.setAttribute')
    .replace(/\n  \} catch \(cause\) \{[\s\S]*\n  \}\n\}$/, '\n}');
}
function removeAllocationSafetyAst(factory) {
  const bookkeeping = new Set(['allocated', 'allocationDisposed', 'rememberAllocation']);
  const clean = statements => statements.flatMap(statement => {
    if (ts.isVariableStatement(statement) && statement.declarationList.declarations.some(item => bookkeeping.has(item.name.getText()))) return [];
    if (ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression)
      && ts.isIdentifier(statement.expression.expression) && statement.expression.expression.text === 'rememberAllocation') return [];
    if (ts.isTryStatement(statement)) return clean(statement.tryBlock.statements);
    return [statement];
  });
  const node = ts.factory.updateFunctionDeclaration(factory, factory.modifiers, factory.asteriskToken, factory.name,
    factory.typeParameters, factory.parameters, factory.type, ts.factory.updateBlock(factory.body, clean(factory.body.statements)));
  return ts.createPrinter({ newLine: ts.NewLineKind.LineFeed, removeComments: true }).printNode(ts.EmitHint.Unspecified, node, factory.getSourceFile());
}
function canonicalRuntimeAst(source) {
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  return ts.createPrinter({ newLine: ts.NewLineKind.LineFeed, removeComments: true })
    .printFile(ts.createSourceFile('factory.js', output, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS));
}
function parse(file) { const source = fs.readFileSync(file, 'utf8'); return { source, ast: ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true) }; }
function nodes(root, predicate) { const found = []; const visit = node => { if (predicate(node)) found.push(node); ts.forEachChild(node, visit); }; visit(root); return found; }
function monitorDisposals(THREE, action) {
  const geometry = THREE.BufferGeometry.prototype.dispose, material = THREE.Material.prototype.dispose, texture = THREE.Texture.prototype.dispose;
  const calls = { geometry: [], material: [], texture: [] };
  THREE.BufferGeometry.prototype.dispose = function () { calls.geometry.push(this); return geometry.call(this); };
  THREE.Material.prototype.dispose = function () { calls.material.push(this); return material.call(this); };
  THREE.Texture.prototype.dispose = function () { calls.texture.push(this); return texture.call(this); };
  try { return { result: action(calls), calls }; }
  finally { THREE.BufferGeometry.prototype.dispose = geometry; THREE.Material.prototype.dispose = material; THREE.Texture.prototype.dispose = texture; }
}
function counts(calls) { return Object.fromEntries(Object.entries(calls).map(([key, values]) => [key, values.length])); }
function assertTwoPlusTwo(calls, sources) {
  assert.deepEqual(counts(calls), { geometry: 2, material: 2, texture: 0 });
  for (const values of Object.values(calls)) { assert.equal(new Set(values).size, values.length); for (const resource of values) assert(!sources.has(resource)); }
}
(async () => {
  const moduleSource = parse(moduleFile), engineSource = parse(engineFile);
  const prefix = moduleSource.source.slice(0, moduleSource.source.indexOf('export function installForestSilhouetteCandidate'));
  const createFactory = moduleSource.ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name.text === 'createForestSilhouetteCandidate');
  const createStem = moduleSource.ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name.text === 'createStemGeometry');
  const reconstructedFactory = removeAllocationSafetyText(createFactory.getText(moduleSource.ast));
  const reconstructedStem = removeStemSafetyText(createStem.getText(moduleSource.ast));
  const normalizedPrefix = prefix.replace(createFactory.getText(moduleSource.ast), reconstructedFactory)
    .replace(createStem.getText(moduleSource.ast), reconstructedStem).replaceAll(' as THREE.BufferAttribute', '');
  assert.equal(hash(normalizedPrefix), expectedPrefixSha, '仅移除新安全层及两处类型断言后，已验d425工厂前缀须逐字相同');
  const assertions = nodes(moduleSource.ast, node => ts.isAsExpression(node) && node.type.getText(moduleSource.ast) === 'THREE.BufferAttribute');
  assert.equal(assertions.length, 2); assert.deepEqual(assertions.map(node => node.expression.getText(moduleSource.ast)),
    ['forest.geometry.attributes.position', 'trunks.geometry.attributes.position']);
  const factoryHashes = Object.fromEntries(Object.keys(expectedFactorySha).map(name => [name,
    hash(moduleSource.ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name.text === name).getText(moduleSource.ast))]));
  const normalizedFactoryHashes = Object.fromEntries(Object.keys(expectedFactorySha).map(name => [name,
    hash((name === 'createForestSilhouetteCandidate' ? reconstructedFactory : reconstructedStem).replaceAll(' as THREE.BufferAttribute', ''))]));
  assert.deepEqual(normalizedFactoryHashes, expectedFactorySha);
  const normalRuntimeAst = canonicalRuntimeAst(removeAllocationSafetyAst(createFactory));
  assert.equal(hash(normalRuntimeAst), oldFactoryRuntimeAstSha, '独立AST移除安全登记与try/catch后正常工厂运行表达式必须与已验方案一致');
  const eraseTypes = source => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const runtimePrefix = eraseTypes(prefix.replace(createFactory.getText(moduleSource.ast), reconstructedFactory)
    .replace(createStem.getText(moduleSource.ast), reconstructedStem)), oldRuntimePrefix = eraseTypes(normalizedPrefix);
  assert.equal(runtimePrefix, oldRuntimePrefix, '类型擦除后的工厂AST生成代码必须相同');
  const compilerOptions = { strict: true, skipLibCheck: true, noEmit: true, target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler };
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([moduleFile], compilerOptions));
  assert.equal(diagnostics.length, 0, diagnostics.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
  const { load, THREE } = await createSceneLoader(), api = load(moduleFile);
  const world = load('src/lib/scene/landscape.ts').createLandscape();
  const forest = world.root.getObjectByName('landscape-frosted-firs'), trunks = world.root.getObjectByName('landscape-fir-trunks');
  world.root.updateMatrixWorld(true);
  const boxes = () => plain(load('src/lib/scene/CameraCollision.ts').cameraObstacleBoxes(world.root).map(box => [box.min.toArray(), box.max.toArray()]));
  const originalBoxes = boxes(); assert.equal(originalBoxes.length, 682);
  const before = { geometry: trunks.geometry, material: trunks.material, crownGeometry: forest.geometry, crownMaterial: forest.material,
    crownPositions: attrHash(forest.geometry.attributes.position), crownMatrix: forest.instanceMatrix, trunkMatrix: trunks.instanceMatrix,
    matrices: [attrHash(forest.instanceMatrix), attrHash(trunks.instanceMatrix)], versions: [forest.instanceMatrix.version, trunks.instanceMatrix.version],
    rootChildren: world.root.children.slice(), forestChildren: forest.children.slice(), barkMap: trunks.material.map,
    barkColor: trunks.material.color.getHexString(), crownHook: forest.material.onBeforeCompile, barkHook: trunks.material.onBeforeCompile };
  const sources = new Set([before.geometry, before.material, before.crownGeometry, before.crownMaterial, before.barkMap, forest.material.map]);
  const matricesUnchanged = () => {
    assert.equal(forest.instanceMatrix, before.crownMatrix); assert.equal(trunks.instanceMatrix, before.trunkMatrix);
    assert.deepEqual([attrHash(forest.instanceMatrix), attrHash(trunks.instanceMatrix)], before.matrices);
    assert.deepEqual([forest.instanceMatrix.version, trunks.instanceMatrix.version], before.versions);
    assert.equal(forest.geometry, before.crownGeometry); assert.equal(forest.material, before.crownMaterial);
    assert.equal(attrHash(forest.geometry.attributes.position), before.crownPositions); assert.equal(forest.count, 58); assert.equal(trunks.count, 58);
  };
  const restoredSources = () => { matricesUnchanged(); assert.equal(trunks.geometry, before.geometry); assert.equal(trunks.material, before.material);
    assert.equal(trunks.material.map, before.barkMap); assert.equal(trunks.material.color.getHexString(), before.barkColor);
    assert.deepEqual(forest.children, before.forestChildren); assert.deepEqual(world.root.children, before.rootChildren); assert.deepEqual(boxes(), originalBoxes); };
  const factoryAllocationFailures = [];
  for (const mode of ['stem-material-clone', 'branch-material-clone', 'stem-geometry-constructor', 'stem-geometry-setAttribute',
    'branch-geometry-constructor', 'branch-geometry-setAttribute']) {
    let fired = false, faultActive = true, restoreFault = () => {}, faultApi = api;
    if (mode.endsWith('clone')) {
      const material = mode === 'stem-material-clone' ? trunks.material : forest.material;
      const descriptor = Object.getOwnPropertyDescriptor(material, 'clone'), clone = material.clone;
      material.clone = function (...args) { if (faultActive) { fired = true; throw new Error(`injected ${mode}`); } return clone.apply(this, args); };
      restoreFault = () => { if (descriptor) Object.defineProperty(material, 'clone', descriptor); else delete material.clone; };
    } else if (mode.endsWith('geometry-constructor')) {
      let constructions = 0;
      const failedConstruction = mode === 'stem-geometry-constructor' ? 1 : 2;
      const proxy = new Proxy(THREE, { get(target, key) { if (key !== 'BufferGeometry') return target[key];
        return class extends THREE.BufferGeometry { constructor(...args) { if (faultActive && ++constructions === failedConstruction) {
          fired = true; throw new Error(`injected ${mode}`); } super(...args); } }; } });
      const exported = {};
      vm.runInNewContext(ts.transpileModule(moduleSource.source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText,
        { exports: exported, require: name => name === 'three' ? proxy : load('src/lib/scene/materials.ts') });
      faultApi = exported;
    } else {
      const setAttribute = THREE.BufferGeometry.prototype.setAttribute;
      THREE.BufferGeometry.prototype.setAttribute = function (key, value) {
        const target = mode === 'stem-geometry-setAttribute' ? value.count < 1000 : value.count === 22272;
        if (faultActive && key === 'position' && target) { fired = true; throw new Error(`injected ${mode}`); }
        return setAttribute.call(this, key, value);
      };
      restoreFault = () => { THREE.BufferGeometry.prototype.setAttribute = setAttribute; };
    }
    try {
      const { calls } = monitorDisposals(THREE, () => assert.throws(() => faultApi.installForestSilhouetteCandidate(forest, trunks), /injected/));
      const expected = { 'stem-material-clone': { geometry: 1, material: 0, texture: 0 },
        'branch-material-clone': { geometry: 1, material: 1, texture: 0 },
        'stem-geometry-constructor': { geometry: 0, material: 0, texture: 0 },
        'stem-geometry-setAttribute': { geometry: 1, material: 0, texture: 0 },
        'branch-geometry-constructor': { geometry: 1, material: 2, texture: 0 },
        'branch-geometry-setAttribute': { geometry: 2, material: 2, texture: 0 } }[mode];
      assert(fired); assert.deepEqual(counts(calls), expected);
      for (const values of Object.values(calls)) { assert.equal(new Set(values).size, values.length); for (const resource of values) assert(!sources.has(resource)); }
      restoredSources(); faultActive = false;
      const retry = faultApi.installForestSilhouetteCandidate(forest, trunks); assert.equal(retry.restore().restored, true);
      factoryAllocationFailures.push({ mode, fired, originalSourcesUnchanged: true, allocatedResourcesReleasedExactlyOnce: true,
        guardReleasedForRetry: true, disposal: counts(calls) });
    } finally { restoreFault(); }
  }
  const atomicFailures = [];
  for (const target of ['geometry', 'material', 'forest.add']) for (const phase of ['before-write', 'after-write']) {
    let fired = false, restoreProperty;
    if (target !== 'forest.add') {
      const descriptor = Object.getOwnPropertyDescriptor(trunks, target); let value = trunks[target]; const original = value;
      Object.defineProperty(trunks, target, { configurable: true, enumerable: true, get: () => value, set(next) {
        if (!fired && next !== original) { fired = true; if (phase === 'after-write') value = next; throw new Error(`injected ${target} ${phase}`); }
        value = next;
      } });
      restoreProperty = () => Object.defineProperty(trunks, target, descriptor);
    } else {
      const add = forest.add;
      forest.add = function (...objects) { if (!fired) { fired = true;
        if (phase === 'after-write') add.apply(this, objects); throw new Error(`injected ${target} ${phase}`); }
        return add.apply(this, objects); };
      restoreProperty = () => { forest.add = add; };
    }
    try {
      const { calls } = monitorDisposals(THREE, () => {
        assert.throws(() => api.installForestSilhouetteCandidate(forest, trunks), /injected/);
        // 在恢复属性描述符之前检查，防止测试本身掩盖回滚失败。
        assert.equal(trunks.geometry, before.geometry); assert.equal(trunks.material, before.material);
        assert.deepEqual(forest.children, before.forestChildren);
      });
      assertTwoPlusTwo(calls, sources); restoredSources();
      const retry = api.installForestSilhouetteCandidate(forest, trunks); assert.equal(retry.restore().restored, true);
      atomicFailures.push({ target, phase, fired, originalResourceIdentityRestored: true, guardReleasedForRetry: true, disposal: counts(calls) });
    } finally { restoreProperty(); }
  }
  const add = forest.add; let reentrantGuarded = false;
  forest.add = function (...objects) { assert.throws(() => api.installForestSilhouetteCandidate(forest, trunks), /重复/); reentrantGuarded = true; return add.apply(this, objects); };
  try { const handle = api.installForestSilhouetteCandidate(forest, trunks); assert.equal(handle.restore().restored, true); }
  finally { forest.add = add; }
  restoredSources(); assert(reentrantGuarded);
  const lifecycle = [];
  for (const mode of ['normal', 'third-geometry', 'third-material', 'third-reparent', 'third-branch-resources']) {
    const handle = api.installForestSilhouetteCandidate(forest, trunks); assert.throws(() => api.installForestSilhouetteCandidate(forest, trunks), /重复/);
    matricesUnchanged(); assert.deepEqual(boxes(), originalBoxes);
    assert.equal(handle.stemGeometry.index.count / 3, 128); assert.equal(handle.stats.netAddedTriangles, 7424);
    assert.equal(handle.stats.newTextures, 0); assert.equal(handle.stemMaterial.map, before.barkMap);
    const externalGeometry = new THREE.BufferGeometry(), externalMaterial = new THREE.MeshStandardMaterial(), externalParent = new THREE.Group();
    let pendingReport = null;
    const { result: final, calls } = monitorDisposals(THREE, calls => {
      if (mode === 'third-geometry') trunks.geometry = externalGeometry;
      if (mode === 'third-material') trunks.material = externalMaterial;
      if (mode === 'third-reparent') externalParent.add(handle.branches);
      if (mode === 'third-branch-resources') { handle.branches.geometry = externalGeometry; handle.branches.material = externalMaterial; }
      if (['third-geometry', 'third-material', 'third-reparent'].includes(mode)) {
        assert.throws(() => handle.restore(), error => { assert.equal(error.report.pending, true); return /第三方/.test(error.message); });
        pendingReport = plain(handle.status()); assert.equal(handle.restore({ throwOnConflict: false }).pending, true);
        assert.deepEqual(counts(calls), { geometry: 0, material: 0, texture: 0 });
        if (mode === 'third-geometry') assert.equal(trunks.geometry, externalGeometry);
        if (mode === 'third-material') assert.equal(trunks.material, externalMaterial);
        if (mode === 'third-reparent') assert.equal(handle.branches.parent, externalParent);
        assert.throws(() => api.installForestSilhouetteCandidate(forest, trunks), /重复/);
        if (mode === 'third-geometry') trunks.geometry = before.geometry;
        if (mode === 'third-material') trunks.material = handle.stemMaterial;
        if (mode === 'third-reparent') forest.add(handle.branches);
      }
      const report = handle.restore(); assert.equal(report.restored, true); assert.equal(handle.restore(), report);
      assert.equal(handle.status(), report); return plain(report);
    });
    assertTwoPlusTwo(calls, sources); assert(!calls.geometry.includes(externalGeometry)); assert(!calls.material.includes(externalMaterial));
    if (mode === 'third-branch-resources') { assert.equal(handle.branches.geometry, externalGeometry); assert.equal(handle.branches.material, externalMaterial); }
    restoredSources(); lifecycle.push({ mode, pendingReport, final, externalResourcesDisposedByInstaller: false, disposal: counts(calls) });
    externalGeometry.dispose(); externalMaterial.dispose();
  }
  // 独立读取真实engine AST，提取和执行其实际native if，不使用旧QA alias数组或重写安装路径。
  const klass = engineSource.ast.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'ChristmasScene');
  const constructor = klass.members.find(ts.isConstructorDeclaration), dispose = klass.members.find(node => node.name?.getText(engineSource.ast) === 'dispose');
  const installCalls = nodes(klass, node => ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'installForestSilhouetteCandidate');
  assert.equal(installCalls.length, 1); const installCall = installCalls[0];
  assert(nodes(constructor, node => node === installCall).length === 1);
  const nativeBlock = constructor.body.statements.find(node => ts.isIfStatement(node) && nodes(node, child => child === installCall).length);
  assert(nativeBlock); assert.equal(nativeBlock.expression.getText(engineSource.ast), '!this.softwareRendering');
  const marks = nodes(constructor, node => ts.isCallExpression(node) && node.arguments[0]?.getText(engineSource.ast) === "'static-batches-ready'");
  assert.equal(marks.length, 1); assert(marks[0].pos < installCall.pos);
  const hazeCalls = nodes(nativeBlock, node => ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'installGroundHazeScatteringCandidate');
  assert.equal(hazeCalls.length, 1); assert(installCall.pos < hazeCalls[0].pos);
  const field = klass.members.find(node => ts.isPropertyDeclaration(node) && node.name.getText(engineSource.ast) === 'forestSilhouette');
  assert(field?.type.getText(engineSource.ast).includes('ReturnType<typeof installForestSilhouetteCandidate>'));
  const imported = engineSource.ast.statements.find(node => ts.isImportDeclaration(node)
    && node.moduleSpecifier.text === './exterior/ForestSilhouetteCandidate'); assert(imported);
  assert(!nodes(nativeBlock, node => ts.isPropertyAccessExpression(node) && ['camera', 'settings', 'cameraObstacles'].includes(node.name.text)).length);
  const releases = nodes(dispose, node => ts.isCallExpression(node));
  const hazeRelease = releases.find(node => node.expression.getText(engineSource.ast) === 'this.groundHaze?.dispose');
  const forestRelease = releases.find(node => node.expression.getText(engineSource.ast) === 'this.forestSilhouette?.restore');
  const sceneRelease = releases.find(node => node.expression.getText(engineSource.ast) === 'disposeObject' && node.arguments[0]?.getText(engineSource.ast) === 'this.scene');
  assert(hazeRelease && forestRelease && sceneRelease); assert(hazeRelease.pos < forestRelease.pos && forestRelease.pos < sceneRelease.pos);
  const photographyMethods = klass.members.filter(node => ['beginFilmCapture', 'capture', 'createPresetPreviews'].includes(node.name?.getText(engineSource.ast)));
  assert.equal(photographyMethods.length, 3); for (const method of photographyMethods) assert(!method.getText(engineSource.ast).includes('forestSilhouette'));
  load('src/lib/scene/ImportedGiftAssets.ts').loadTeddyBear = async () => {};
  const productionWorld = load('src/lib/scene/world.ts').createWorld();
  const productionForest = productionWorld.root.getObjectByName('landscape-frosted-firs'), productionTrunks = productionWorld.root.getObjectByName('landscape-fir-trunks');
  const productionSourceGeometry = productionTrunks.geometry, productionSourceMaterial = productionTrunks.material;
  const productionSources = [productionForest.geometry, productionForest.material, productionSourceGeometry, productionSourceMaterial];
  const productionMatrixHash = [attrHash(productionForest.instanceMatrix), attrHash(productionTrunks.instanceMatrix)];
  const batch = load('src/lib/scene/renderBudget.ts').batchStaticGeometry(productionWorld.root);
  assert.equal(productionForest.geometry, productionSources[0]); assert.equal(productionTrunks.geometry, productionSourceGeometry);
  const liveBoxes = () => plain(load('src/lib/scene/CameraCollision.ts').cameraObstacleBoxes(productionWorld.root).map(box => [box.min.toArray(), box.max.toArray()]));
  const beforeProductionBoxes = liveBoxes();
  const actualHaze = load('src/lib/scene/exterior/GroundHazeScatteringCandidate.ts').installGroundHazeScatteringCandidate;
  let nativeCalls = 0, softwareCalls = 0, currentSoftware = false;
  const exported = {}, marksSeen = [];
  const host = { dataset: {} };
  vm.runInNewContext(ts.transpileModule(`export function execute(){${nativeBlock.getText(engineSource.ast)}}`,
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { exports: exported, THREE, host, installForestSilhouetteCandidate(f, t) {
      currentSoftware ? softwareCalls++ : nativeCalls++; assert.equal(f, productionForest); assert.equal(t, productionTrunks);
      return api.installForestSilhouetteCandidate(f, t); }, installGroundHazeScatteringCandidate: actualHaze });
  const camera = new THREE.PerspectiveCamera(43, 1470 / 695, .1, 180); camera.position.set(1.7, 4.6, 15.5);
  const cameraBefore = camera.position.toArray(), cameraProjection = camera.projectionMatrix.clone();
  const access = { world: productionWorld, softwareRendering: false, tree: { root: new THREE.Group() }, memories: { root: new THREE.Group() },
    interior: { root: new THREE.Group() }, basement: { root: new THREE.Group() }, showcase: { root: new THREE.Group() },
    camera, startupTrace: { mark: name => marksSeen.push(name) } };
  exported.execute.call(access); assert.equal(nativeCalls, 1); assert(access.forestSilhouette); assert.equal(host.dataset.forestSilhouette, 'tapered');
  assert.equal(productionForest.count, 58); assert.equal(productionTrunks.count, 58); assert.deepEqual(liveBoxes(), beforeProductionBoxes);
  const nativeHandle = access.forestSilhouette;
  const originalBarkHook = productionSourceMaterial.onBeforeCompile, originalCrownHook = productionForest.material.onBeforeCompile;
  const presets = ['chalet', 'forest', 'sunset', 'aurora', 'alpine', 'moonlight'];
  for (const preset of presets) {
    productionWorld.setWorld(preset); for (const time of [0, 11.4, 80]) productionWorld.seek(time);
    assert.equal(nativeHandle.branches.parent, productionForest);
    assert.deepEqual([attrHash(productionForest.instanceMatrix), attrHash(productionTrunks.instanceMatrix)], productionMatrixHash);
    assert.deepEqual(camera.position.toArray(), cameraBefore); assert(camera.projectionMatrix.equals(cameraProjection));
  }
  const nativeDisposal = monitorDisposals(THREE, () => {
    access.groundHaze.dispose();
    assert.equal(nativeHandle.stemMaterial.onBeforeCompile, originalBarkHook);
    // 工厂复制的是haze安装前原crown hook；haze释放后回到该hook。
    assert.equal(nativeHandle.branches.material.onBeforeCompile, productionForest.material.onBeforeCompile);
    assert.equal(nativeHandle.restore().restored, true); nativeHandle.restore();
  });
  assertTwoPlusTwo(nativeDisposal.calls, new Set(productionSources));
  assert.equal(productionTrunks.geometry, productionSourceGeometry); assert.equal(productionTrunks.material, productionSourceMaterial);
  assert.equal(productionSourceMaterial.onBeforeCompile, originalBarkHook);
  currentSoftware = true; const softwareAccess = { ...access, softwareRendering: true, forestSilhouette: undefined, groundHaze: undefined };
  exported.execute.call(softwareAccess); assert.equal(softwareCalls, 0); assert.equal(softwareAccess.forestSilhouette, undefined);
  const scene = new THREE.Scene(); scene.add(productionWorld.root);
  const sceneDisposal = monitorDisposals(THREE, () => load('src/lib/scene/materials.ts').disposeObject(scene, batch.retired));
  for (const owned of [...nativeDisposal.calls.geometry, ...nativeDisposal.calls.material])
    assert(!sceneDisposal.calls.geometry.includes(owned) && !sceneDisposal.calls.material.includes(owned), '原scene销毁不再次释放已归还的候选');
  assert.equal(sceneDisposal.calls.geometry.filter(value => value === productionSourceGeometry).length, 1);
  assert.equal(sceneDisposal.calls.material.filter(value => value === productionSourceMaterial).length, 1);
  const report = { ok: true, module: moduleFile, moduleSha256: fileHash(moduleFile), oldVisualModuleSha256: oldModuleSha,
    oldFactoryPrefixSha256: expectedPrefixSha, factoryPrefixSha256: hash(prefix), factoryPrefixByteIdentical: false,
    factoryPrefixAfterRemovingSafetyLayerAndTwoApprovedCastsSha256: hash(normalizedPrefix), oldFactoryHashes: expectedFactorySha,
    factoryHashes, normalizedFactoryHashes, normalFactoryRuntimeAstUnchangedAfterRemovingSafetyLayer: true,
    oldNormalFactoryRuntimeAstSha256: oldFactoryRuntimeAstSha, normalFactoryRuntimeAstSha256: hash(normalRuntimeAst),
    safetyLayer: '新增资源登记、dispose观察及try/catch，工厂任一步抛出时逆序释放已返回的候选资源；createStemGeometry内部亦保护尚未返回的geometry。正常建模表达式未改。整体工厂AST因此不同，去掉安全层及类型断言后正常运行AST一致。',
    typeErasedFactoryPrefixSha256: hash(runtimePrefix), oldTypeErasedFactoryPrefixSha256: hash(oldRuntimePrefix),
    moduleStrictTypeCheck: { diagnostics: 0, localTypeAssertions: 2,
      runtimeFreeTypeCompletion: '仅在factory两处Box3参数加as THREE.BufferAttribute，自建Float32BufferAttribute运行值和全部数学/材质表达式保持；没有全局three类型扩展。' },
    factoryAllocationFailures, installerAtomicFailures: atomicFailures, reentrantGuarded, lifecycle, instances: 58, collisionBoxes: 682,
    sourceMatricesBuffersGeometryAndMaterialsPreserved: true, originalSourceResourcesDisposedByInstaller: false,
    actualEngine: { file: engineFile, sha256: fileHash(engineFile), nativeBlockSha256: hash(nativeBlock.getText(engineSource.ast)),
      constructorInstallCalls: installCalls.length, nativeGuard: nativeBlock.expression.getText(engineSource.ast), afterStaticBatchesReady: true,
      beforeGroundHaze: true, nativeInstallCallsObserved: nativeCalls, softwareInstallCallsObserved: softwareCalls,
      actualPostBatchWorldFactoryUsed: true, collisionBoxesBeforeAfterCandidate: beforeProductionBoxes.length, collisionIdentityPreserved: true,
      originalCrownAndTrunkMatricesPreserved: true, worldPresetsExercised: presets, cameraUnchanged: true, photographyMethodsDoNotReinstall: true,
      restoreOrder: ['groundHaze.dispose', 'forestSilhouette.restore', 'disposeObject(scene, retiredGeometry)'],
      hazeHooksRestoredBeforeCandidateDisposal: true, nativeCandidateDisposal: counts(nativeDisposal.calls),
      sourceStemAndMaterialDisposedExactlyOnceByScene: true, candidateNotDisposedAgainByScene: true,
      startupMarks: marksSeen },
    limits: '独立AST提取并执行真实engine的native if；使用实际景观/world工厂、真实58矩阵、合批和haze生命周期，跳过无关异步礼物模型加载。不构建默认，不操作浏览器，不宣称原生GPU图像/FPS。旧B64八图只证明视觉方案，本报告证明新安装路径与工厂同源。' };
  fs.writeFileSync('docs/exploration/forest-default-integration.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ok: report.ok, moduleSha256: report.moduleSha256, normalFactoryRuntimeAstUnchangedAfterRemovingSafetyLayer: true,
    factoryAllocationFailures, atomicFailures: atomicFailures.length, lifecycle: lifecycle.length, actualEngine: report.actualEngine, limits: report.limits }));
})().catch(error => { console.error(error); process.exitCode = 1; });
