const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createBankStoneSnow } = load('src/lib/scene/exterior/BankStoneSnow.ts');
  const landscape = fs.readFileSync('src/lib/scene/landscape.ts', 'utf8');
  const snippet = landscape.slice(landscape.indexOf('function matchLandscapeMicroScale'),
    landscape.indexOf('/** 山脊处于更远'));
  const hooks = {};
  vm.runInNewContext(ts.transpileModule(snippet + '\nexports.apply = matchLandscapeMicroScale;',
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: hooks, THREE });
  const texture = new THREE.Texture(), snow = new THREE.MeshStandardMaterial({ color: '#dce7e9' });
  const source = new THREE.MeshStandardMaterial({ name: 'landscape-matte-stones', color: '#aab8b7',
    bumpMap: texture, roughnessMap: texture, bumpScale: .003, roughness: .98 });
  hooks.apply(source);
  const before = { color: source.color.toArray(), hook: source.onBeforeCompile,
    key: source.customProgramCacheKey(), version: source.version, name: source.name };
  const candidate = createBankStoneSnow(source, snow.color);
  assert.notEqual(candidate, source);
  assert.equal(createBankStoneSnow(source, snow.color), candidate);
  assert.equal(createBankStoneSnow(candidate, snow.color), candidate);
  assert.equal(candidate.bumpMap, texture); assert.equal(candidate.roughnessMap, texture);
  assert.equal(candidate.bumpScale, source.bumpScale); assert.equal(candidate.roughness, source.roughness);
  assert.notEqual(candidate.color, source.color);
  assert.deepEqual(before, { color: source.color.toArray(), hook: source.onBeforeCompile,
    key: source.customProgramCacheKey(), version: source.version, name: source.name });
  const shader = () => ({ uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader });
  const compiled = shader(); candidate.onBeforeCompile(compiled, {});
  assert(compiled.vertexShader.includes('vLandscapeMicroUv'));
  assert(compiled.fragmentShader.includes('vLandscapeMicroUv'));
  assert(compiled.fragmentShader.includes('inverseTransformDirection(nonPerturbedNormal, viewMatrix)'));
  assert(compiled.fragmentShader.indexOf('float roughnessFactor') < compiled.fragmentShader.indexOf('roughnessFactor = mix'));
  assert.equal(compiled.uniforms.bankStoneSnowColor.value, snow.color);
  snow.color.set('#edf1ee');
  assert.equal(compiled.uniforms.bankStoneSnowColor.value.getHexString(), 'edf1ee');
  const plain = shader(); source.onBeforeCompile(plain, {});
  assert(!plain.vertexShader.includes('vBankSnowWorld'));
  assert(!plain.fragmentShader.includes('bankStoneSnowColor'));

  // 实际岸石构造器的小世界；不加载完整 landscape、室内或毛绒。
  const world = load('src/lib/scene/exterior/ExplorationWorld.ts').createExplorationWorld(() => 0, snow, source);
  const stones = world.root.getObjectByName('exploration-grounded-riverbank-stones');
  assert.equal(stones.count, 32); assert.equal(stones.material, candidate);
  const normals = stones.geometry.attributes.normal;
  const model = new THREE.Matrix4().compose(new THREE.Vector3(2, -1, 3),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(.21, .47, -.12)), new THREE.Vector3(1.2, .83, 1.1));
  const view = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-.37, .52, .16)).invert();
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(new THREE.Matrix4().multiplyMatrices(view, model));
  const inverseViewRotation = new THREE.Matrix3().setFromMatrix4(view).transpose();
  const instance = new THREE.Matrix4(), im = new THREE.Matrix3();
  let checkedNormals = 0, maxNormalError = 0, nonUniformInstances = 0;
  for (let i = 0; i < stones.count; i++) {
    stones.getMatrixAt(i, instance); im.setFromMatrix4(instance);
    const e = im.elements, squared = [0, 1, 2].map(column =>
      e[column * 3] ** 2 + e[column * 3 + 1] ** 2 + e[column * 3 + 2] ** 2);
    if (Math.max(...squared) - Math.min(...squared) > 1e-8) nonUniformInstances++;
    const expectedMatrix = new THREE.Matrix3().getNormalMatrix(new THREE.Matrix4().multiplyMatrices(model, instance));
    for (let v = 0; v < normals.count; v += 31) {
      const original = new THREE.Vector3().fromBufferAttribute(normals, v);
      const actual = original.clone().divide(new THREE.Vector3(...squared))
        .applyMatrix3(im).applyMatrix3(normalMatrix).normalize().applyMatrix3(inverseViewRotation).normalize();
      const expected = original.clone().applyNormalMatrix(expectedMatrix);
      maxNormalError = Math.max(maxNormalError, actual.distanceTo(expected)); checkedNormals++;
    }
  }
  // Float32实例矩阵量化后列向量不再严格正交，允许百万分之一方向误差。
  assert.equal(nonUniformInstances, 32); assert(maxNormalError < 1e-6, `实际法线方向误差 ${maxNormalError}`);
  const events = { source: 0, candidate: 0, texture: 0, geometry: 0, instance: 0 };
  source.addEventListener('dispose', () => events.source++);
  candidate.addEventListener('dispose', () => events.candidate++);
  texture.addEventListener('dispose', () => events.texture++);
  stones.geometry.addEventListener('dispose', () => events.geometry++);
  stones.addEventListener('dispose', () => events.instance++);
  const root = new THREE.Group(); root.add(stones);
  root.add(new THREE.Mesh(stones.geometry, source));
  load('src/lib/scene/materials.ts').disposeObject(root);
  assert.deepEqual(events, { source: 1, candidate: 1, texture: 1, geometry: 1, instance: 1 });

  // 当前缓存契约的边界：同一源材质对应不同世界雪色会沿用首次引用。
  const secondColor = new THREE.Color('#ff0000');
  const cachedForSecond = createBankStoneSnow(source, secondColor), secondShader = shader();
  cachedForSecond.onBeforeCompile(secondShader, {});
  assert.equal(secondShader.uniforms.bankStoneSnowColor.value, snow.color);
  assert.notEqual(secondShader.uniforms.bankStoneSnowColor.value, secondColor);
  console.log(JSON.stringify({ ok: true, sourceIsolated: true, previousMicroSurfaceHookPreserved: true,
    sameSourceAndSameColorIdempotent: true, themeColorReferenceFollowsSet: true,
    actualBankInstances: stones.count, nonUniformInstances, checkedNormals, maxNormalError,
    sharedResourcesDisposedExactlyOnce: events, additionalColorForSameSourceRetainsFirstReference: true,
    fullLandscapeLoaded: false, browserOrFpsMeasured: false,
    sourceSha256: crypto.createHash('sha256').update(fs.readFileSync('src/lib/scene/exterior/BankStoneSnow.ts')).digest('hex') }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
