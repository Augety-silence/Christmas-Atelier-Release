const fs = require('node:fs'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const sha = path => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
const hash = array => crypto.createHash('sha256').update(Buffer.from(array.buffer, array.byteOffset, array.byteLength)).digest('hex');
// Node的真实GLTF数据加载器需要浏览器ProgressEvent；仅补齐测试进程事件对象。
globalThis.ProgressEvent ??= class ProgressEvent extends Event {
  constructor(type, init = {}) { super(type); Object.assign(this, init); }
};

// 独立自适应Simpson积分；只由密度函数采样，不使用候选闭式。
function quadrature(f, a, b, tolerance = 1e-11, depth = 20) {
  const middle = (a + b) / 2, fa = f(a), fm = f(middle), fb = f(b);
  const whole = (b - a) * (fa + 4 * fm + fb) / 6;
  function split(a, b, fa, fm, fb, whole, tolerance, remaining) {
    const m = (a + b) / 2, lm = (a + m) / 2, rm = (m + b) / 2, fl = f(lm), fr = f(rm);
    const left = (m - a) * (fa + 4 * fl + fm) / 6, right = (b - m) * (fm + 4 * fr + fb) / 6;
    if (!remaining || Math.abs(left + right - whole) <= 15 * tolerance) return left + right + (left + right - whole) / 15;
    return split(a, m, fa, fl, fm, left, tolerance / 2, remaining - 1) + split(m, b, fm, fr, fb, right, tolerance / 2, remaining - 1);
  }
  return split(a, b, fa, fm, fb, whole, tolerance, depth);
}
function independentIntegral(a, b, height) {
  const density = u => Math.exp(-Math.max(0, a.y + (b.y - a.y) * u) / height);
  const distance = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const crossing = -a.y / (b.y - a.y);
  return distance * (crossing > 0 && crossing < 1 ? quadrature(density, 0, crossing) + quadrature(density, crossing, 1) : quadrature(density, 0, 1));
}
function functionBody(text, name) {
  const start = text.indexOf('float ' + name + '('); assert(start >= 0);
  const brace = text.indexOf('{', start); let level = 1, end = brace + 1;
  while (level) { const c = text[end++]; if (c === '{') level++; if (c === '}') level--; }
  return text.slice(brace + 1, end - 1).replace(/\bfloat\b/g, 'let');
}
(async () => {
  const sources = ['src/lib/scene/exterior/GroundHazeCandidate.ts', 'src/lib/scene/world.ts', 'src/lib/scene/landscape.ts', 'src/lib/scene/tree.ts'];
  const before = Object.fromEntries(sources.map(p => [p, sha(p)]));
  const { load, THREE } = await createSceneLoader();
  const { groundHazeHeightIntegral, groundHazeOpacity, patchGroundHazeShader, installGroundHazeCandidate, DEFAULT_GROUND_HAZE } = load(sources[0]);
  const stock = () => ({ vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} });
  const patch = patchGroundHazeShader(stock()); assert.equal(patch.patched, true);
  assert(patch.vertexShader.includes('batchingMatrix * groundHazeWorld'));
  assert(patch.vertexShader.includes('instanceMatrix * groundHazeWorld'));
  assert(patch.fragmentShader.includes('#include <fog_fragment>'));
  assert.equal((patch.fragmentShader.match(/uniform vec3 fogColor/g) || []).length, 0, '共享原include中的fogColor');
  assert(!/texture2D|textureCube/.test(functionBody(patch.fragmentShader, 'groundHazeIntegral')));
  const phi = new Function('q', 'exp', functionBody(patch.fragmentShader, 'groundHazePhi'));
  const glslIntegral = new Function('distance', 'y0', 'y1', 'height', 'min', 'max', 'exp', 'groundHazePhi', functionBody(patch.fragmentShader, 'groundHazeIntegral'));
  let maxQuadratureError = 0, maxGlslJsError = 0, integralSamples = 0;
  const height = DEFAULT_GROUND_HAZE.height, fixedCases = [];
  for (const [y0, y1] of [[0, 0], [1, 1], [1, 1 + 1e-12], [0, 1e-12], [-1, -1], [-1, 0], [0, 5], [-3, 5], [5, -3], [-1e-12, 1e-12], [4.6, 0], [1.8, 0], [30, 1], [0, 300]]) {
    fixedCases.push([{ x: 0, y: y0, z: 0 }, { x: 30, y: y1, z: 12 }]);
  }
  let seed = 7919; const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  const cases = [...fixedCases];
  for (let i = 0; i < 240; i++) cases.push([{ x: (random() - .5) * 80, y: random() * 14 - 4, z: 0 }, { x: (random() - .5) * 80, y: random() * 14 - 4, z: random() * 80 }]);
  for (const [a, b] of cases) {
    const expected = independentIntegral(a, b, height), actual = groundHazeHeightIntegral(a, b, height);
    const distance = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const gpuFormulaInJs = glslIntegral(distance, a.y, b.y, height, Math.min, Math.max, Math.exp, q => phi(q, Math.exp));
    maxQuadratureError = Math.max(maxQuadratureError, Math.abs(actual - expected));
    maxGlslJsError = Math.max(maxGlslJsError, Math.abs(gpuFormulaInJs - actual));
    assert(Math.abs(actual - expected) < 2e-8); assert(Math.abs(gpuFormulaInJs - actual) < 2e-10);
    assert(Math.abs(groundHazeHeightIntegral(b, a, height) - actual) < 1e-10);
    assert(actual >= 0 && actual <= distance + 1e-10); integralSamples++;
  }
  const eye = { x: 0, y: 4.6, z: 0 }, eyeLow = { x: 0, y: 1.8, z: 0 };
  const nearTable = [0, 4, 8, 12, 20, 28, 40, 60, 120].map(distance => ({ horizontalDistance: distance,
    actualRayDistanceEyeHigh: Math.hypot(distance, eye.y), actualRayDistanceEyeLow: Math.hypot(distance, eyeLow.y),
    eyeHighOpacity: groundHazeOpacity(eye, { x: distance, y: 0, z: 0 }), eyeLowOpacity: groundHazeOpacity(eyeLow, { x: distance, y: 0, z: 0 }) }));
  assert.equal(groundHazeOpacity(eye, eye), 0);
  assert.equal(groundHazeOpacity({ x: 0, y: 0, z: 0 }, { x: 8, y: 0, z: 0 }), 0);
  assert.equal(groundHazeOpacity(eye, { x: 40, y: 0, z: 0 }, { density: 0 }), 0);
  for (const p of [{ x: NaN, y: 1, z: 0 }, { x: Infinity, y: 0, z: 0 }, { x: 0, y: -Infinity, z: 0 }, { x: 2e6, y: 0, z: 0 }]) {
    assert.equal(groundHazeHeightIntegral(p, eye), 0); assert.equal(groundHazeOpacity(p, eye), 0);
  }
  for (const bad of [{ density: NaN }, { density: -.01 }, { density: .03 }, { height: 0 }, { height: Infinity }, { nearEnd: 8 }, { maxOpacity: .4 }]) {
    assert.throws(() => groundHazeOpacity(eye, eyeLow, bad)); assert.throws(() => installGroundHazeCandidate(new THREE.Group(), { parameters: bad }));
  }
  let negatives = 0;
  for (const token of ['fog_pars_vertex', 'fog_vertex', 'project_vertex', 'fog_pars_fragment', 'fog_fragment']) {
    const field = token.endsWith('vertex') ? 'vertexShader' : 'fragmentShader';
    for (const mode of ['remove', 'duplicate']) {
      const source = stock(), include = '#include <' + token + '>';
      source[field] = mode === 'remove' ? source[field].replace(include, '') : source[field] + '\n' + include;
      assert.equal(patchGroundHazeShader(source).patched, false); negatives++;
    }
    const original = THREE.ShaderChunk[token];
    try { THREE.ShaderChunk[token] = original + '\n// unknown'; assert.equal(patchGroundHazeShader(stock()).patched, false); negatives++; }
    finally { THREE.ShaderChunk[token] = original; }
  }
  for (const code of ['#define USE_FOG 1', '#define cameraPosition other', 'gl_Position += vec4(1.0);', 'transformed += vec3(1.0);', 'varying vec3 vGroundHazeWorldPosition;']) {
    const source = stock(); source.vertexShader += '\n' + code; assert.equal(patchGroundHazeShader(source).patched, false); negatives++;
  }
  assert.equal(patchGroundHazeShader(patch).patched, false); negatives++;
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff' }), mesh = new THREE.Mesh(new THREE.BoxGeometry(), material), root = new THREE.Group(); root.add(mesh);
  const originalHook = material.onBeforeCompile, originalKey = material.customProgramCacheKey, hookDescriptor = Object.getOwnPropertyDescriptor(material, 'onBeforeCompile');
  const arrayHash = hash(mesh.geometry.attributes.position.array), map = material.map;
  const first = installGroundHazeCandidate(root), candidateHook = material.onBeforeCompile;
  const candidateKey = material.customProgramCacheKey(); assert.notEqual(candidateKey, originalKey.call({ onBeforeCompile: originalHook }));
  const shader = stock(); material.onBeforeCompile(shader, {}); assert.equal(first.stats().patchedCompilations, 1);
  assert.equal(shader.uniforms.groundHazeEnabled.value, 1);
  const second = installGroundHazeCandidate(root); assert.equal(material.onBeforeCompile, candidateHook);
  assert.throws(() => installGroundHazeCandidate(root, { parameters: { density: .01 } }), /不同/);
  first.dispose(); assert.equal(material.onBeforeCompile, candidateHook); assert.equal(shader.uniforms.groundHazeEnabled.value, 1);
  second.dispose(); second.dispose(); assert.equal(material.onBeforeCompile, originalHook); assert.equal(material.customProgramCacheKey, originalKey);
  assert.equal(shader.uniforms.groundHazeEnabled.value, 0); assert.deepEqual(Object.getOwnPropertyDescriptor(material, 'onBeforeCompile'), hookDescriptor);
  assert.equal(hash(mesh.geometry.attributes.position.array), arrayHash); assert.equal(material.map, map);
  const reinstall = installGroundHazeCandidate(root), reinstallShader = stock();
  assert.notEqual(material.customProgramCacheKey(), candidateKey, '重装不能复用已失效uniform的旧program key');
  material.onBeforeCompile(reinstallShader, {}); assert.notEqual(reinstallShader.uniforms.groundHazeEnabled, shader.uniforms.groundHazeEnabled);
  assert.equal(reinstallShader.uniforms.groundHazeEnabled.value, 1); reinstall.dispose();
  const differing = installGroundHazeCandidate(root, { parameters: { density: .01 } });
  assert.notEqual(material.customProgramCacheKey(), candidateKey); differing.dispose();
  const failingHook = function() { throw new Error('injected-compile-failure'); };
  material.onBeforeCompile = failingHook; const failure = installGroundHazeCandidate(root);
  assert.throws(() => { try { material.onBeforeCompile(stock(), {}); } finally { failure.dispose(); } }, /injected/);
  assert.equal(material.onBeforeCompile, failingHook); material.onBeforeCompile = originalHook;
  const renderFailure = installGroundHazeCandidate(root), renderFailureShader = stock(); material.onBeforeCompile(renderFailureShader, {});
  assert.throws(() => { try { throw new Error('injected-render-failure'); } finally { renderFailure.dispose(); } }, /injected/);
  assert.equal(material.onBeforeCompile, originalHook); assert.equal(renderFailureShader.uniforms.groundHazeEnabled.value, 0);
  const baseHook = function(shader) { shader.fragmentShader = '// previous-hook\n' + shader.fragmentShader; };
  material.onBeforeCompile = baseHook; material.customProgramCacheKey = () => 'previous-cache-key';
  const chained = installGroundHazeCandidate(root), chainedShader = stock(); material.onBeforeCompile(chainedShader, {});
  assert(chainedShader.fragmentShader.startsWith('// previous-hook')); assert(material.customProgramCacheKey().startsWith('previous-cache-key:'));
  const externalHook = function() {}, externalKey = () => 'external-cache-key';
  material.onBeforeCompile = externalHook; material.customProgramCacheKey = externalKey;
  assert.throws(() => installGroundHazeCandidate(root), /外部/); chained.dispose();
  assert.equal(material.onBeforeCompile, externalHook); assert.equal(material.customProgramCacheKey, externalKey); assert.equal(chainedShader.uniforms.groundHazeEnabled.value, 0);
  material.onBeforeCompile = function(shader) { shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', '// unknown fog'); };
  const unknown = installGroundHazeCandidate(root), unknownShader = stock(); material.onBeforeCompile(unknownShader, {});
  assert.equal(unknown.stats().patchedCompilations, 0); assert.equal(unknown.stats().skippedCompilations, 1); assert.equal(unknownShader.uniforms.groundHazeParams, undefined); unknown.dispose();
  material.onBeforeCompile = originalHook; material.customProgramCacheKey = originalKey;
  const protectedRoot = new THREE.Group(); protectedRoot.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
  const protectedInstall = installGroundHazeCandidate(root, { protectedRoots: [protectedRoot] }); assert.equal(protectedInstall.stats().eligibleMaterials, 0); protectedInstall.dispose();
  const exclusionsRoot = new THREE.Group();
  for (const [name, mat] of [['warm-window', new THREE.MeshStandardMaterial()], ['', new THREE.MeshPhysicalMaterial()], ['', new THREE.MeshStandardMaterial({ transparent: true })],
    ['', new THREE.MeshStandardMaterial({ emissive: '#ffe2a1' })], ['', new THREE.MeshStandardMaterial({ fog: false })]]) {
    const object = new THREE.Mesh(new THREE.BoxGeometry(), mat); object.name = name; exclusionsRoot.add(object);
  }
  const policy = installGroundHazeCandidate(exclusionsRoot); assert.equal(policy.stats().eligibleMaterials, 0); policy.dispose();
  const { createWorld } = load('src/lib/scene/world.ts'), world = createWorld();
  await world.gifts.readyPromise;
  const { createTree } = load('src/lib/scene/tree.ts'), tree = createTree(true), memories = new THREE.Group();
  const identity = []; world.root.traverse(object => { if (object.isMesh) identity.push({ object, geometry: object.geometry, material: object.material }); });
  const factory = installGroundHazeCandidate(world.root, { protectedRoots: [tree.root, memories] });
  const factoryStatsBeforeCompilation = factory.stats();
  const allMaterials = new Set(); world.root.traverse(object => { const mats = object.material ? Array.isArray(object.material) ? object.material : [object.material] : []; mats.forEach(m => allMaterials.add(m)); });
  const factoryCompileErrors = [];
  const factoryHookCalls = [];
  for (const m of allMaterials) if (m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) {
    const before = factory.stats();
    try { m.onBeforeCompile(stock(), {}); } catch (error) { factoryCompileErrors.push({ material: m.name, error: String(error) }); }
    const after = factory.stats(), patched = after.patchedCompilations - before.patchedCompilations, skipped = after.skippedCompilations - before.skippedCompilations;
    if (patched + skipped) factoryHookCalls.push({ material: m.name, materialUuid: m.uuid, neighbourApproachSyntheticSample: !!m.userData.neighbourApproachSnow, patched, skipped });
  }
  const factoryStats = factory.stats(); assert(factoryStats.eligibleMaterials > 0); assert(factoryStats.patchedCompilations > 0);
  assert.equal(factoryHookCalls.length, factoryStats.eligibleMaterials);
  assert.equal(factoryHookCalls.filter(item => item.patched > 1).length, 1);
  assert(factoryHookCalls.find(item => item.patched > 1).neighbourApproachSyntheticSample);
  assert.equal(factoryCompileErrors.length, 0); assert.equal(factoryStats.addedDraws, 0); assert.equal(factoryStats.addedGeometry, 0); assert.equal(factoryStats.addedTextures, 0);
  factory.dispose(); assert(identity.every(item => item.object.geometry === item.geometry && item.object.material === item.material));
  assert.deepEqual(Object.fromEntries(sources.map(p => [p, sha(p)])), before);
  const report = { ok: true, module: sources[0], moduleSha256: before[sources[0]], parameters: DEFAULT_GROUND_HAZE,
    integralSamples, fixedCases: fixedCases.length, maxQuadratureError, maxGlslJsError, nearTable, negativeShaderCases: negatives,
    hooksNestedCacheExternalAndSharedProtectionPassed: true, reinstallUsesFreshUniformProgramKey: true, compileAndRenderFailureFinallyRestore: true,
    shaderEnabledUniformNeutralizedOnDispose: true, noSourceOrGeometryMaterialTextureMutation: true,
    policyExclusions: policy.stats(), factoryStatsBeforeCompilation, factoryStats, factoryCompileErrors, factoryHookCalls,
    hookCountersMeaning: '48个直接材质hook中45个成功、3个山体跳过；近邻路头的mainCoreColor另一次合成主路hook，因此patched计数为46，不能当46个GPU编译program。',
    factoryGiftAssetStatus: world.gifts.items[0].content.userData.assetError ?? 'ready',
    shaderEvidence: { vertexShaderSha256: crypto.createHash('sha256').update(patch.vertexShader).digest('hex'), fragmentShaderSha256: crypto.createHash('sha256').update(patch.fragmentShader).digest('hex'),
      originalFogIncludesPreserved: true, batchingAndInstancingWorldTransforms: true },
    limits: ['真实factory加上模拟onBeforeCompile检查；不是WebGL编译、实际画面或性能验收。', '独立积分与抽取GLSL公式在JS双精度执行，不声称GPU浮点逐位相同。',
      '数学限实际透视相机→表面线段，密度为exp(-max(y,0)/height)，近景淡入与透明度上限为独立艺术权重。', '未知/替换fog的hook保守跳过；同材质任何保护owner会使全材质排除。'] };
  fs.writeFileSync('docs/exploration/ground-haze-candidate.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ok: true, integralSamples, maxQuadratureError, maxGlslJsError, negatives, factoryStats }));
})().catch(error => { console.error(error); process.exitCode = 1; });
