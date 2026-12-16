const assert = require('assert/strict'), fs = require('fs'), crypto = require('crypto'), ts = require('typescript'), vm = require('vm');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
(async () => {
  const sourceFile = 'src/lib/scene/SoftwareDirectLightGate.ts', sourceBefore = hash(fs.readFileSync(sourceFile));
  const { load, THREE } = await createSceneLoader(), { patchSoftwarePointLights, installSoftwareDirectLightGate } = load(sourceFile);
  const chunk = THREE.ShaderChunk.lights_fragment_begin, patched = patchSoftwarePointLights(chunk);
  assert(patched.patched);
  assert.equal(patched.source.replace('\t\tif ( directLight.visible ) {\n', '').replace('\n\t\t}\n\t}\n\t#pragma unroll_loop_end', '\n\t}\n\t#pragma unroll_loop_end'), chunk);
  for (const bad of [chunk.replace('getPointLightInfo( pointLight', 'unknownPointInfo( pointLight'), chunk + chunk,
    chunk.replace('RE_Direct( directLight', 'customDirect( directLight'), 'unknown']) assert(!patchSoftwarePointLights(bad).patched);
  // 独立有限数值oracle：完整GGX+Lambert+clearcoat贡献，门控只由最终零颜色决定。
  const norm = a => { const d = Math.hypot(...a); return a.map(x => x / d); }, dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
  function oracle(distance, cutoff, color, roughness, clearcoat) {
    const direction = norm([.3, distance, .4]), view = norm([.2, .9, .1]), normal = [0, 1, 0], half = norm(direction.map((x, i) => x + view[i]));
    const attenuation = 1 / Math.max(distance ** 2, .01) * Math.max(0, Math.min(1, 1 - (distance / cutoff) ** 4)) ** 2;
    const light = color.map(x => x * attenuation), nl = Math.max(0, dot(normal, direction)), nv = Math.max(1e-8, dot(normal, view)), nh = Math.max(0, dot(normal, half));
    const a2 = roughness ** 4, d = a2 / (Math.PI * (nh * nh * (a2 - 1) + 1) ** 2);
    const visibility = .5 / Math.max(1e-8, nl * Math.sqrt(nv * nv * (1 - a2) + a2) + nv * Math.sqrt(nl * nl * (1 - a2) + a2));
    const fresnel = .04 + .96 * (1 - Math.max(0, dot(view, half))) ** 5;
    return { light, result: light.map(x => nl * x * (.6 / Math.PI + fresnel * d * visibility * (1 + clearcoat))) };
  }
  let numericCases = 0, zeroContributions = 0;
  for (const cutoff of [2.8, 3.8, 4.5, 5, 12]) for (const roughness of [.12, .22, .88, .98])
    for (const clearcoat of [0, 1]) for (const factor of [.01, .5, .99, 1 - 1e-12, 1, 1 + 1e-12, 2, 20]) {
      const old = oracle(cutoff * factor, cutoff, [.2, .6, .1], roughness, clearcoat);
      assert(old.result.every(Number.isFinite)); const visible = old.light.some(x => x !== 0);
      const gated = visible ? old.result : [0, 0, 0]; assert.deepEqual(gated, old.result); numericCases++; if (!visible) zeroContributions++;
    }
  const tiny = oracle(5 * (1 - 1e-12), 5, [.2, .6, .1], .22, 1);
  assert(tiny.light.some(x => x !== 0) && tiny.light.every(x => x < 1e-12)); assert(tiny.result.some(x => x > 0), 'epsilon裁光负例确实会丢失非零贡献');
  const tree = load('src/lib/scene/tree.ts').createTree(false), root = new THREE.Group(); root.add(tree.root);
  const memoryFile = fs.readFileSync('src/lib/scene/memories.ts', 'utf8'), ast = ts.createSourceFile('memories.ts', memoryFile, ts.ScriptTarget.Latest, true);
  let photoMaterialExpression;
  function visit(node) { if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'image' && ts.isNewExpression(node.initializer))
    photoMaterialExpression = node.initializer.arguments[1].getText(ast); ts.forEachChild(node, visit); } visit(ast);
  assert(photoMaterialExpression);
  for (let i = 0; i < 50; i++) { const material = vm.runInNewContext('(' + photoMaterialExpression + ')', { THREE, texture: new THREE.Texture() });
    root.add(new THREE.Mesh(new THREE.PlaneGeometry(.57, .71), material)); }
  const materials = new Set(), lights = [];
  root.traverse(object => { if (object.material) materials.add(object.material); if (object.isLight) lights.push(object); });
  const photoMaps = [...materials].filter(material => material.emissiveMap).map(material => [material, material.map, material.emissiveMap]);
  const parameters = material => [material.color?.toArray(), material.roughness, material.metalness, material.clearcoat, material.side, material.transparent, material.opacity];
  const beforeParams = [...materials].map(parameters), lightParams = lights.map(light => [light, light.intensity, light.color.toArray(), light.distance]);
  const handle = installSoftwareDirectLightGate(root), second = installSoftwareDirectLightGate(root);
  for (const material of materials) if (material.isMeshStandardMaterial) {
    const shader = { fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: { dynamic: { value: 1 } } }, uniform = shader.uniforms.dynamic;
    material.onBeforeCompile(shader, null); assert(shader.fragmentShader.includes('if ( directLight.visible )')); assert.equal(shader.uniforms.dynamic, uniform);
  }
  handle.dispose(); assert(second.stats().patchedCompilations > 0); second.dispose(); second.dispose();
  assert.deepEqual([...materials].map(parameters), beforeParams);
  photoMaps.forEach(([material, map, emissiveMap]) => { assert.equal(material.map, map); assert.equal(material.emissiveMap, emissiveMap); });
  lightParams.forEach(([light, intensity, color, distance]) => { assert.equal(light.intensity, intensity); assert.deepEqual(light.color.toArray(), color); assert.equal(light.distance, distance); });
  const material = new THREE.MeshStandardMaterial(), shared = { value: 7 }, prior = function(shader) { shader.uniforms.prior = shared; shader.fragmentShader = '// previous\n' + shader.fragmentShader; };
  material.onBeforeCompile = prior; material.userData.variant = 'A'; const priorKey = function() { return 'prior-' + this.userData.variant; }; material.customProgramCacheKey = priorKey;
  const keyBefore = material.customProgramCacheKey(), chained = installSoftwareDirectLightGate([material]), keyA = material.customProgramCacheKey();
  material.userData.variant = 'B'; const keyB = material.customProgramCacheKey(); assert(keyA !== keyB && keyA !== keyBefore);
  const shader = { fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} }; material.onBeforeCompile(shader, null);
  assert.equal(shader.uniforms.prior, shared); assert(shader.fragmentShader.startsWith('// previous')); shared.value = 8; assert.equal(shader.uniforms.prior.value, 8);
  for (const custom of ['#define RE_Direct custom\n', '#undef RE_Direct\n', '#define getPointLightInfo other\n',
    '#define BRDF_GGX_Clearcoat other\n', 'void RE_Direct_Physical() {}\n', 'float BRDF_GGX() { return 1.0; }\n']) {
    const unknown = { fragmentShader: custom + THREE.ShaderLib.standard.fragmentShader, uniforms: {} };
    material.onBeforeCompile(unknown, null); assert(!unknown.fragmentShader.includes('if ( directLight.visible )'));
  }
  const expanded = { fragmentShader: THREE.ShaderLib.standard.fragmentShader.replace('#include <lights_fragment_begin>', chunk), uniforms: {} };
  material.onBeforeCompile(expanded, null); assert(expanded.fragmentShader.includes('if ( directLight.visible )'));
  for (const name of ['lights_fragment_begin', 'lights_pars_begin', 'lights_physical_pars_fragment']) {
    const original = THREE.ShaderChunk[name];
    try { THREE.ShaderChunk[name] = original + '\n#define RE_Direct custom';
      const unknown = { fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} };
      material.onBeforeCompile(unknown, null); assert(!unknown.fragmentShader.includes('if ( directLight.visible )'));
    } finally { THREE.ShaderChunk[name] = original; }
  }
  const savedGate = material.onBeforeCompile, outside = function(shader, renderer) { savedGate.call(this, shader, renderer); shader.fragmentShader += '\n// later-hook'; };
  material.onBeforeCompile = outside; chained.dispose(); assert.equal(material.onBeforeCompile, outside); assert.equal(material.customProgramCacheKey, priorKey);
  const disabled = { fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} }; outside.call(material, disabled, null);
  assert(disabled.fragmentShader.endsWith('// later-hook') && !disabled.fragmentShader.includes('if ( directLight.visible )'));
  const plain = new THREE.MeshStandardMaterial(), originalHook = plain.onBeforeCompile, originalKey = plain.customProgramCacheKey, key0 = plain.customProgramCacheKey();
  const disposable = installSoftwareDirectLightGate([plain]); assert.notEqual(plain.customProgramCacheKey(), key0); disposable.dispose();
  assert.equal(plain.onBeforeCompile, originalHook); assert.equal(plain.customProgramCacheKey, originalKey); assert.equal(plain.customProgramCacheKey(), key0);
  const sourceAfter = hash(fs.readFileSync(sourceFile)); assert.equal(sourceAfter, sourceBefore);
  const report = { ok: true, sourceFile, sourceBefore, sourceAfter, sameSource: true, numericCases, zeroContributions,
    independentFiniteGgxLambertClearcoatOracle: true, epsilonCounterexampleNonzeroContribution: tiny.result,
    originalPointShadowAndDirectOnlyChanged: true, unknownStructuresSkip: true, customDirectMacroAndFunctionsSkip: true,
    fullCanonicalCriticalChunksVerifiedAfterPriorHook: true, modifiedGlobalChunksSkip: true, canonicalExpandedPointChunkSupported: true,
    priorHooksAndKeysChained: true, repeatedInstallReferenceCounted: true, laterHooksPreservedOnRemoval: true,
    restoredOriginalHookKeyReferences: true, dynamicUniformReferencesPreserved: true, dynamicProgramVariantKeysPreserved: true,
    materialFixtures: { realTree: true, fiftyPhotoMaterialsFromRealConstructorAst: true, actualPhotosDecoded: false,
      materialCount: materials.size, supportedCount: handle.stats().materials, realTreePointLightsUnchanged: lights.length },
    pointLightIntensityDistanceColorAndAllPhotoMapsPreserved: true,
    scope: 'r170标准有限物理BRDF；既有visible精确门控point shadow和RE_Direct，未修改point衰减、灯、相片材料、indirect/spot/directional。',
    limitations: ['未执行GPU或浏览器A/B，不能声称rAF改善。', '灯心normalize(0)、自定义BRDF副作用及NaN不在有限数值等价结论内。',
      '50张材料fixture取自真实照片构造器，但没有解码用户50张图片，也没有模拟B0完整可见场景。'],
    command: 'node scripts/test-software-direct-light-gate.cjs', scriptSha256: hash(fs.readFileSync(__filename)) };
  fs.writeFileSync('docs/exploration/software-direct-light-gate-qa.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
})().catch(error => { console.error(error); process.exitCode = 1; });
