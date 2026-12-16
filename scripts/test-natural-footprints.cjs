const fs = require('node:fs'), crypto = require('node:crypto'), assert = require('node:assert/strict'), ts = require('typescript'), vm = require('node:vm');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const modulePath = 'src/lib/scene/exterior/NaturalFootprints.ts', reportPath = 'docs/exploration/natural-footprints-cpu.json';
const sha = x => crypto.createHash('sha256').update(x).digest('hex');
const attrHash = a => sha(Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength));
const report = { schemaVersion: 1, recordedUtc: new Date().toISOString(), ok: false, stages: [],
  scope: '真实createWorld/合批/原地表及两雪路/haze链；只运行CPU几何、shader源码与恢复审计，原生视觉另验。' };
if (fs.existsSync(reportPath)) { const old = JSON.parse(fs.readFileSync(reportPath)); report.priorAttempts = old.priorAttempts ?? [];
  if (old.failure) report.priorAttempts.push({ recordedUtc: old.recordedUtc, failure: old.failure, stages: old.stages }); }
let stage = '严格类型与真实world';
const pass = () => report.stages.push({ stage, passed: true });
(async () => {
  const options = { strict: true, skipLibCheck: true, noEmit: true, target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler };
  const ds = ts.getPreEmitDiagnostics(ts.createProgram([modulePath], options));
  assert.equal(ds.length, 0, ds.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'));
  const { load, THREE } = await createSceneLoader();
  load('src/lib/scene/ImportedGiftAssets.ts').loadTeddyBear = async () => {};
  const world = load('src/lib/scene/world.ts').createWorld();
  world.root.updateMatrixWorld(true);
  const obstacles = load('src/lib/scene/CameraCollision.ts').cameraObstacleBoxes(world.root);
  const boxHash = sha(JSON.stringify(obstacles.map(b => [b.min.toArray(), b.max.toArray()])));
  const batch = load('src/lib/scene/renderBudget.ts').batchStaticGeometry(world.root);
  world.root.updateMatrixWorld(true);
  const haze = load('src/lib/scene/exterior/GroundHazeScatteringCandidate.ts').installGroundHazeScatteringCandidate(world.root,
    { color: new THREE.Color('#5e7386'), protectedRoots: [world.gifts.root] });
  const api = load(modulePath), group = world.root.getObjectByName('snow-footprints'), prints = group.children;
  assert.equal(prints.length, 36);
  const names = ['landscape-snow-ground', 'exploration-two-bank-walking-trails', 'neighbour-snow-footpath'];
  const surfaces = names.map(n => world.root.getObjectByName(n)); assert(surfaces.every(s => s.isMesh));
  const originalMaterials = surfaces.map(s => s.material);
  const originalPrints = prints.map(p => ({ p, visible: p.visible, geometry: p.geometry, material: p.material,
    matrix: p.matrix.clone(), matrixWorld: p.matrixWorld.clone() }));
  const snapshot = () => { const objects = []; world.root.traverse(o => { objects.push({ o, parent: o.parent,
    matrix: o.matrix.toArray(), matrixWorld: o.matrixWorld.toArray(), geometry: o.geometry,
    arrays: o.geometry ? Object.fromEntries(Object.entries(o.geometry.attributes).map(([k, a]) => [k, attrHash(a)])) : null,
    index: o.geometry?.index ? attrHash(o.geometry.index) : null,
    instances: o.isInstancedMesh ? attrHash(o.instanceMatrix) : null }); }); return objects; };
  const before = snapshot();
  const unchanged = () => {
    const after = snapshot(); assert.equal(after.length, before.length);
    before.forEach((b, i) => { const a = after[i]; assert.equal(a.o, b.o); assert.equal(a.parent, b.parent);
      assert.equal(a.geometry, b.geometry); assert.deepEqual(a.matrix, b.matrix); assert.deepEqual(a.matrixWorld, b.matrixWorld);
      assert.deepEqual(a.arrays, b.arrays); assert.equal(a.index, b.index); assert.equal(a.instances, b.instances); });
    originalPrints.forEach(b => { assert.equal(b.p.geometry, b.geometry); assert.equal(b.p.material, b.material); });
    assert.equal(sha(JSON.stringify(obstacles.map(b => [b.min.toArray(), b.max.toArray()]))), boxHash);
  };
  pass(); stage = '36原矩阵鞋形/真实雪面承托/合批后无新geometry';
  const h = api.installNaturalFootprints(world.root); assert.throws(() => api.installNaturalFootprints(world.root), /重复/);
  assert.equal(h.materials.length, 3); assert(prints.every(p => !p.visible));
  unchanged();
  const raycaster = new THREE.Raycaster(), perPrint = [];
  for (const [i, p] of prints.entries()) {
    const center = new THREE.Vector3().setFromMatrixPosition(p.matrixWorld), c = h.layout.centers[i];
    assert.equal(c.x, center.x); assert.equal(c.y, center.z);
    const samples = [];
    for (const [x, y] of [[0, 0], [0, .05], [0, -.065], [-.03, .035], [.03, .035]]) {
      const point = new THREE.Vector3(x, y, 0).applyMatrix4(p.matrixWorld);
      const coverage = h.layout.sample(point.x, point.z); assert(coverage > .9);
      raycaster.set(new THREE.Vector3(point.x, 10, point.z), new THREE.Vector3(0, -1, 0));
      const hits = raycaster.intersectObjects(surfaces, false); assert(hits.length);
      assert(hits.every(hit => names.includes(hit.object.name)));
      assert(Number.isFinite(hits[0].point.y));
      samples.push({ x: point.x, z: point.z, coverage, visibleSupport: hits[0].object.name, height: hits[0].point.y });
    }
    // 原步距有重叠邻印，不能把落到下一鞋跟的点误标为全路径外部。
    const outside = new THREE.Vector3(.5, .1, 0).applyMatrix4(p.matrixWorld);
    assert.equal(h.layout.sample(outside.x, outside.z), 0);
    perPrint.push({ index: i, centerXZ: [c.x, c.y], inverse: h.layout.inverses[i].toArray(), samples });
  }
  report.layout = { prints: 36, originalMatricesAndXZPreserved: true, perPrint, actualSupportSamples: 180,
    supports: [...new Set(perPrint.flatMap(p => p.samples.map(s => s.visibleSupport)))],
    noOverlayOrFittedFanGeometry: true, actualSupportingGeometryArraysUnchanged: true,
    matchingSurfaceTrianglesByConstruction: '鞋形在原terrain/雪路自己的fragment中求值，深度位置和法线来自原承托三角，无新印面相交或净空问题。',
    physicalDepression: false, bounds: h.layout.bounds.toArray(), maximumFootTestsPerFragment: 3 };
  pass(); stage = '真实三材质shader链/微表面与薄雾保持';
  const shader = material => { const s = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader }; material.onBeforeCompile(s, {}); return s; };
  const shaders = h.materials.map(shader), originalShaders = originalMaterials.map(shader);
  const shaderChecks = [];
  for (const [i, s] of shaders.entries()) {
    assert.equal(s.uniforms.naturalFootCenters.value, h.layout.centers);
    assert.equal(s.uniforms.naturalFootInverse.value, h.layout.inverses);
    assert.equal(s.uniforms.naturalFootEnabled, h.enabled); assert.equal(s.uniforms.naturalFootStrength, h.strength);
    assert(s.fragmentShader.includes('uniform vec2 naturalFootCenters[36]'));
    assert(s.fragmentShader.includes('nearby <= 1')); assert(!s.fragmentShader.includes('fwidth(distance)'));
    assert(s.fragmentShader.indexOf('vec2 worldDx = dFdx(world)') < s.fragmentShader.indexOf('if (naturalFootEnabled'));
    assert(s.fragmentShader.indexOf('vec2 worldDy = dFdy(world)') < s.fragmentShader.indexOf('if (naturalFootEnabled'));
    assert(s.fragmentShader.includes('naturalFootDistance(p + pDx, index) - distance'));
    assert(s.fragmentShader.includes('naturalFootDistance(p + pDy, index) - distance'));
    assert(s.fragmentShader.indexOf('float naturalFootWeight =') < s.fragmentShader.indexOf('#include <lights_physical_fragment>'));
    assert(!s.fragmentShader.includes('diffuseColor.a *=') && !s.fragmentShader.includes('discard;'));
    assert(s.uniforms.groundHazeParams && s.uniforms.groundHazeScatterColor);
    for (const [key, value] of Object.entries(originalShaders[i].uniforms)) {
      const actual = s.uniforms[key].value, expected = value.value;
      if (expected?.equals) assert(expected.equals(actual), '继承uniform值不一致：' + key);
      else assert.deepEqual(actual, expected, '继承uniform值不一致：' + key);
    }
    assert.equal(h.materials[i].map, originalMaterials[i].map); assert.equal(h.materials[i].bumpMap, originalMaterials[i].bumpMap);
    assert.equal(h.materials[i].roughnessMap, originalMaterials[i].roughnessMap);
    assert.equal(h.materials[i].color, originalMaterials[i].color);
    assert.equal(h.materials[i].depthWrite, originalMaterials[i].depthWrite); assert.equal(h.materials[i].transparent, false);
    shaderChecks.push({ name: names[i], shaderSha256: sha(s.vertexShader + '\n' + s.fragmentShader),
      inheritedUniforms: Object.keys(originalShaders[i].uniforms), originalMapsAndColorReferences: true });
  }
  assert(shaders[1].fragmentShader.includes('snowTrailCompaction'));
  assert(shaders[1].fragmentShader.indexOf('diffuseColor.rgb = mix(snowTrailDiffuse') < shaders[1].fragmentShader.indexOf('float naturalFootWeight ='));
  assert(shaders[0].fragmentShader.includes('vLandscapeMicroUv'));
  report.shader = { checks: shaderChecks, naturalShaderCompilations: h.stats().shaderCompilations,
    hardwareLinkNotExecuted: true, inheritedMicroSnowTrailAndHazeUniforms: true,
    tintAfterTrailBlendingBeforeLighting: true, noAlphaOrDepthLayer: true, actualHardwareVisualValidationRequired: true };
  pass(); stage = '真实36布局半步切换/稳定世界差分AA';
  // 执行模块实际CPU距离函数；AA/coverage表达式直接取当前shader，不另写新AA公式。
  const diagnostic = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(modulePath, 'utf8') + '\nexports.distance = bootDistance;',
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { exports: diagnostic, require: name => { assert.equal(name, 'three'); return THREE; } });
  const aaExpression = shaders[0].fragmentShader.match(/float aa = ([^;]*);/)[1];
  const coverageExpression = shaders[0].fragmentShader.match(/coverage = max\(coverage, ([^;]*)\);/)[1];
  const evaluateAa = Function('distanceDx', 'distanceDy', 'max', 'abs', 'return ' + aaExpression);
  const evaluateCoverage = Function('aa', 'distance', 'smoothstep', 'return ' + coverageExpression);
  const smoothstep = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
  const distance = (index, x, z) => { const center = h.layout.centers[index], inverse = h.layout.inverses[index];
    return diagnostic.distance(inverse.x * (x - center.x) + inverse.y * (z - center.y),
      inverse.z * (x - center.x) + inverse.w * (z - center.y), index); };
  const nearest = z => THREE.MathUtils.clamp(Math.floor((h.layout.firstZ - z) / h.layout.stepZ + .5), 0, 35);
  // 5.3mm世界像素步进接近当前path-top视角；它是CPU尺度诊断，不冒称实测GPU导数。
  const pixelStep = .0053, worldDx = [.0053, 0], worldDy = [0, .0053];
  let maximumStableAa = 0, maximumCrossIndexJump = 0, maximumOldAa = 0;
  const stableCoverage = (x, z) => {
    let coverage = 0; const middle = nearest(z);
    for (let i = Math.max(0, middle - 1); i <= Math.min(35, middle + 1); i++) {
      const d = distance(i, x, z), ddx = distance(i, x + worldDx[0], z + worldDx[1]) - d,
        ddy = distance(i, x + worldDy[0], z + worldDy[1]) - d;
      const aa = evaluateAa(ddx, ddy, Math.max, Math.abs); maximumStableAa = Math.max(maximumStableAa, aa);
      coverage = Math.max(coverage, evaluateCoverage(aa, d, smoothstep));
    }
    return coverage;
  };
  const oldCrossIndexCoverage = (x, z, edge) => {
    let coverage = 0;
    for (let nearby = -1; nearby <= 1; nearby++) {
      const beforeIndex = edge + nearby, afterIndex = edge + 1 + nearby;
      if (beforeIndex < 0 || afterIndex > 35) continue;
      const d = distance(beforeIndex, x, z), crossIndex = distance(afterIndex, x, z);
      const jump = Math.abs(crossIndex - d), aa = Math.max(.025, jump * 1.1);
      maximumCrossIndexJump = Math.max(maximumCrossIndexJump, jump); maximumOldAa = Math.max(maximumOldAa, aa);
      coverage = Math.max(coverage, evaluateCoverage(aa, d, smoothstep));
    }
    return coverage;
  };
  const switchTests = []; let falseOutsideSamples = 0, maximumStableBoundaryDelta = 0, maximumOldInteriorError = 0;
  for (let i = 0; i < 35; i++) {
    const z = h.layout.firstZ - (i + .5) * h.layout.stepZ;
    let boundaryDelta = 0, falseSamples = 0;
    for (let x = h.layout.bounds.x; x <= h.layout.bounds.z; x += .025) {
      const above = stableCoverage(x, z + 1e-6), below = stableCoverage(x, z - 1e-6);
      const delta = Math.abs(above - below); boundaryDelta = Math.max(boundaryDelta, delta);
      const old = oldCrossIndexCoverage(x, z, i), correct = stableCoverage(x, z);
      if (correct < .001 && old > .05) falseSamples++;
      if (correct > .99) maximumOldInteriorError = Math.max(maximumOldInteriorError, Math.abs(old - correct));
    }
    assert.equal(nearest(z + 1e-6), i); assert.equal(nearest(z - 1e-6), i + 1);
    assert(boundaryDelta < .002, '稳定差分仍在半步边界出现跳变：' + i);
    maximumStableBoundaryDelta = Math.max(maximumStableBoundaryDelta, boundaryDelta);
    falseOutsideSamples += falseSamples; switchTests.push({ between: [i, i + 1], z, maximumStableCoverageDelta: boundaryDelta,
      oldCrossIndexAaFalseOutsideSamples: falseSamples });
  }
  assert(maximumCrossIndexJump > .8 && maximumOldAa > .8);
  assert(maximumStableAa < .2); assert(falseOutsideSamples > 100); assert(maximumOldInteriorError > .15);
  report.derivativeSwitch = { actual36LayoutUsed: true, halfStepBoundaries: 35, worldPixelStepMetres: pixelStep,
    sameFootIndexForAllFiniteDifferences: true, actualShaderAaExpression: aaExpression,
    actualShaderCoverageExpression: coverageExpression, maximumStableAa, maximumCrossIndexJump, maximumOldAa,
    oldFalseOutsideSamples: falseOutsideSamples, maximumOldInteriorCoverageError: maximumOldInteriorError,
    maximumStableBoundaryCoverageDelta: maximumStableBoundaryDelta, switchTests,
    derivativeTakenBeforeAnyBoundsOrNearestBranch: true, crossIndexFwidthRemoved: true,
    limit: '数值复现旧跨index导数错误并证明当前35边界连续；原生GPU虚线是否消失仍需第二次同镜位捕获。' };
  pass(); stage = 'A/B开关/世界切换圆印无复活/不连续分配';
  const candidateMaterials = h.materials.slice(), textureVersions = originalMaterials.map(m =>
    [m.map?.version, m.bumpMap?.version, m.roughnessMap?.version]);
  h.setEnabled(false); assert.equal(h.enabled.value, 0); assert(prints.every((p, i) => p.visible === originalPrints[i].visible));
  h.setEnabled(true); assert.equal(h.enabled.value, 1); assert(prints.every(p => !p.visible));
  const presets = ['chalet', 'forest', 'sunset', 'aurora', 'alpine', 'moonlight'];
  for (const preset of presets) {
    world.setWorld(preset); world.seek(11.4); assert(group.visible); assert(prints.every(p => !p.visible));
    surfaces.forEach((s, i) => { assert.equal(s.material, candidateMaterials[i]); assert.equal(s.material.color, originalMaterials[i].color); });
  }
  assert.deepEqual(originalMaterials.map(m => [m.map?.version, m.bumpMap?.version, m.roughnessMap?.version]), textureVersions);
  // seek会更新原烟与其它运动物件，因此不冒称全world动态矩阵逐字不变。
  originalPrints.forEach(b => { assert(b.p.matrix.equals(b.matrix) && b.p.matrixWorld.equals(b.matrixWorld)); });
  report.worlds = { presets, original36HiddenAcrossWorlds: true, candidateMaterialsNotReallocated: true,
    originalTextureVersionsPreserved: true, originalSourceColorReferenceTracksWorldChanges: true,
    actualWorldLayoutAndForestMatricesNotModifiedByInstaller: true, dynamicWorldSeekMatricesNotClaimedUnchanged: true };
  pass(); stage = '恢复幂等/自有3material准确一次释放/第三方保留';
  const originalDispose = THREE.Material.prototype.dispose; const disposed = [];
  THREE.Material.prototype.dispose = function() { disposed.push(this); return originalDispose.call(this); };
  try {
    const restored = h.restore(); assert(restored.restored && !restored.pending); assert.equal(h.restore(), restored);
    assert.equal(disposed.length, 3); assert(disposed.every(m => candidateMaterials.includes(m)));
    originalPrints.forEach(b => assert.equal(b.p.visible, b.visible));
    assert(surfaces.every((s, i) => s.material === originalMaterials[i]));
  } finally { THREE.Material.prototype.dispose = originalDispose; }
  const errors = [];
  for (const mode of ['clone-1', 'clone-2', 'clone-3', 'material-before-write', 'material-after-write', 'visibility-after-write']) {
    const originalClone = THREE.Material.prototype.clone; let count = 0, fired = false, descriptor, target, value;
    if (mode.startsWith('clone-')) THREE.Material.prototype.clone = function() {
      if (originalMaterials.includes(this) && ++count === Number(mode.slice(-1))) { fired = true; throw new Error('injected ' + mode); }
      return originalClone.call(this); };
    else { target = mode.startsWith('material') ? surfaces[1] : prints[12]; const key = target === surfaces[1] ? 'material' : 'visible';
      descriptor = Object.getOwnPropertyDescriptor(target, key); value = target[key];
      Object.defineProperty(target, key, { configurable: true, enumerable: true, get: () => value, set(next) {
        if (!fired && next !== descriptor.value) { fired = true; if (mode.endsWith('after-write')) value = next;
          throw new Error('injected ' + mode); } value = next; } }); }
    const failuresDisposed = []; THREE.Material.prototype.dispose = function() { failuresDisposed.push(this); return originalDispose.call(this); };
    try {
      assert.throws(() => api.installNaturalFootprints(world.root), /injected/); assert(fired);
      assert(surfaces.every((s, i) => s.material === originalMaterials[i]));
      assert(prints.every((p, i) => p.visible === originalPrints[i].visible));
      assert.equal(failuresDisposed.length, mode.startsWith('clone-') ? Number(mode.slice(-1)) - 1 : mode.startsWith('material') ? 2 : 3);
      assert(failuresDisposed.every(m => !originalMaterials.includes(m))); assert.equal(new Set(failuresDisposed).size, failuresDisposed.length);
      errors.push({ mode, actuallyFired: true, disposedOwnedMaterials: failuresDisposed.length, originalRestoredBeforeHarnessReset: true });
    } finally { THREE.Material.prototype.clone = originalClone; THREE.Material.prototype.dispose = originalDispose;
      if (descriptor) Object.defineProperty(target, target === surfaces[1] ? 'material' : 'visible', descriptor); }
    const retry = api.installNaturalFootprints(world.root); assert(retry.restore().restored);
  }
  const third = api.installNaturalFootprints(world.root), foreign = originalMaterials[1].clone(), thirdDisposed = [];
  surfaces[1].material = foreign;
  THREE.Material.prototype.dispose = function() { thirdDisposed.push(this); return originalDispose.call(this); };
  try { let result; assert.throws(() => third.restore(), error => { result = error.report; return /第三方/.test(error.message); });
    assert(!result.restored && !result.pending); assert.equal(third.restore(), result); assert.equal(surfaces[1].material, foreign);
    assert.equal(thirdDisposed.length, 3); assert(!thirdDisposed.includes(foreign)); }
  finally { THREE.Material.prototype.dispose = originalDispose; surfaces[1].material = originalMaterials[1]; foreign.dispose(); }
  const pendingRecovery = [];
  for (const mode of ['material-rollback-blocked', 'visibility-rollback-blocked']) {
    const target = mode.startsWith('material') ? surfaces[1] : prints[12];
    const key = target === surfaces[1] ? 'material' : 'visible';
    const descriptor = Object.getOwnPropertyDescriptor(target, key), originalValue = descriptor.value;
    let value = originalValue, fired = false, blocked = true, error;
    Object.defineProperty(target, key, { configurable: true, enumerable: true, get: () => value, set(next) {
      if (!fired && next !== originalValue) { fired = true; value = next; throw new Error('injected pending ' + mode); }
      if (next === originalValue && blocked) throw new Error('injected rollback blocked ' + mode); value = next;
    } });
    const calls = [];
    THREE.Material.prototype.dispose = function() { calls.push(this); return originalDispose.call(this); };
    try {
      assert.throws(() => api.installNaturalFootprints(world.root), e => { error = e; return e.report.pending && typeof e.restore === 'function'; });
      assert(fired); assert.throws(() => api.installNaturalFootprints(world.root), /重复/);
      const firstDisposalCount = calls.length;
      if (key === 'material') { assert.notEqual(target.material, originalValue); assert(!calls.includes(target.material)); }
      else assert.equal(target.visible, false);
      blocked = false; const restored = error.restore(); assert(restored.restored && !restored.pending);
      assert.equal(error.restore(), restored); assert.equal(target[key], originalValue);
      assert.equal(calls.length, key === 'material' ? 2 : 3); assert.equal(new Set(calls).size, calls.length);
      assert(!calls.some(m => originalMaterials.includes(m)));
      assert(surfaces.every((s, i) => s.material === originalMaterials[i]));
      assert(prints.every((p, i) => p.visible === originalPrints[i].visible));
      pendingRecovery.push({ mode, actuallyFired: true, retainedAttachedOwnedResource: key === 'material',
        disposalBeforeUnblocking: firstDisposalCount, finalOwnedMaterialDisposalExactlyOnce: calls.length,
        restorationRetrySucceeded: true, guardRetainedUntilRecovery: true });
    } finally { THREE.Material.prototype.dispose = originalDispose; Object.defineProperty(target, key, descriptor); }
    const retry = api.installNaturalFootprints(world.root); assert(retry.restore().restored);
  }
  report.resources = { normalOwnedMaterialDisposalExactlyOnce: 3, sourceMaterialAndTexturesNotDisposed: true,
    noOwnedGeometryAllocated: true, thirdPartyMaterialRetained: true, allocationAndAssignmentFailures: errors,
    pendingRecovery, guardAllowsRetryAfterFailures: true, restoreIdempotent: true };
  pass();
  haze.dispose(); assert(surfaces.every((s, i) => s.material === originalMaterials[i]));
  report.stats = h.stats(); report.moduleSha256 = sha(fs.readFileSync(modulePath)); report.scriptSha256 = sha(fs.readFileSync(__filename));
  report.ok = true; report.visualViews = [{ id: 'overview', position: [1.7, 4.6, 15.5], target: [1.3, 2.4, -1.2] },
    { id: 'path-near', position: [2.2, 1.55, 8.8], target: [3.5, 0, 4.4] },
    { id: 'path-top', position: [3.5, 4.5, 4], target: [3.5, 0, 4] },
    { id: 'path-contact', position: [4.85, .5, 4.35], target: [4.3, -.08, 3.2] }];
  report.limits = ['无真实鞋坑几何；仅原承托雪面受光压色。', '尚未GPU link、捕获A/B或确认细斜线视觉消失。',
    '未逐照片加载，本installer不接触memories、camera或碰撞缓存；原world/森林/几何身份在安装前后直接校验。',
    '合批后真实3surface存在并测试；若场景拓扑改变找不到目标则明确失败。'];
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ path: reportPath, ok: true, moduleSha256: report.moduleSha256,
    stages: report.stages, stats: report.stats, resources: report.resources, supportSamples: 180 }));
})().catch(error => { report.failure = { stage, name: error.name, message: error.message, stack: error.stack };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n'); console.error(JSON.stringify(report.failure)); process.exitCode = 1; });
