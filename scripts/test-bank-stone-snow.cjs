const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createBankStoneSnow } = load('src/lib/scene/exterior/BankStoneSnow.ts');
  const makeShader = () => ({ vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} });
  let cacheRevision = 'first', hookReceiver;
  const fixture = new THREE.MeshStandardMaterial({ color: '#aab8b7', roughness: .98 });
  fixture.onBeforeCompile = function (shader) { hookReceiver = this; shader.vertexShader = '// source-world-micro\n' + shader.vertexShader; };
  fixture.customProgramCacheKey = function () { assert.equal(this, fixture); return 'source:' + cacheRevision; };
  const sourceHook = fixture.onBeforeCompile, sourceKey = fixture.customProgramCacheKey, sourceVersion = fixture.version;
  const snowColor = new THREE.Color('#dce7e9'), cached = createBankStoneSnow(fixture, snowColor);
  assert.notEqual(cached, fixture); assert.equal(createBankStoneSnow(fixture, snowColor), cached);
  assert.equal(createBankStoneSnow(cached, snowColor), cached, '当前工厂幂等，不重复克隆或叠加hook');
  const firstShader = makeShader(); cached.onBeforeCompile(firstShader, {});
  assert.equal(hookReceiver, cached, '显式保留源hook并绑定新材质');
  assert.equal(cached.customProgramCacheKey(), 'source:first:bank-stone-snow-v1');
  cacheRevision = 'second'; assert.equal(cached.customProgramCacheKey(), 'source:second:bank-stone-snow-v1', '原动态key每次真实调用');
  assert.equal(fixture.onBeforeCompile, sourceHook); assert.equal(fixture.customProgramCacheKey, sourceKey);
  assert.equal(fixture.version, sourceVersion); assert.equal(fixture.color.getHexString(), 'aab8b7');
  assert.equal(firstShader.uniforms.bankStoneSnowColor.value, snowColor, '共享实际雪色，预设改变颜色无需重建材质');
  const world = load('src/lib/scene/landscape.ts').createLandscape(); world.root.updateMatrixWorld(true);
  const addition = world.exploration.root, source = world.root.getObjectByName('landscape-snow-side-stones').material;
  const stones = addition.getObjectByName('exploration-grounded-riverbank-stones'), material = stones.material;
  assert.equal(stones.count, 32); assert.notEqual(material, source);
  assert.equal(material.name, 'exploration-bank-stone-residual-snow');
  assert.equal(source.color.getHexString(), 'aab8b7'); assert.equal(source.roughness, .98); assert.equal(source.bumpScale, .003);
  assert(!source.customProgramCacheKey().includes('bank-stone-snow'), '原18石材程序保持');
  for (const key of ['map', 'bumpMap', 'roughnessMap']) assert.equal(material[key], source[key], '仅共享原贴图，无新增纹理');
  for (const key of ['roughness', 'metalness', 'bumpScale', 'transparent', 'opacity', 'depthWrite', 'fog']) assert.equal(material[key], source[key]);
  assert(!material.transparent && material.opacity === 1 && material.depthWrite && material.emissive.getHex() === 0);
  const hash = attribute => Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength);
  const expectedGeometry = {
    'exploration-frozen-meandering-creek': '52b09925915a5a8b60f18ec5224856217b64284ebfb3284ead7074083ffc5344',
    'exploration-continuous-sculpted-snowbanks': '5f869efd29c418538925298e9d38647897d92b1d27a4cf2625ed3dd307559184',
    'exploration-low-arch-stone-bridge-deck': 'a75a60aec1b740e4c8813915ac524ff064c0b74e0337d1f56e1dd26ae5b7757e',
    'exploration-rounded-stone-bridge-parapets': 'e2cc68021130b91f6089df63dc7afe89f45961296eb8131b9aa04a7e6d0b1d95',
    'exploration-snow-capped-bridge-parapets': '5619d7160133b994bc15772e1386fcd4a9082db5cc823be4229fc45b1b4eee0f',
    'exploration-two-bank-walking-trails': '58a9fdfb94de0c334c991856f897f5e34525afc162365f67dbff1012b66efbf0',
    'exploration-bridge-parapet-colliders': '168ae76f91dcc2bcdd93e2aa92401dba1a50790b8453b2dccc0e9f27990a06c1',
    'exploration-grounded-riverbank-stones': 'd4e2cc840b900d67834b224651d0289af510f65805d48a22c03b1a92c73fc938',
  };
  for (const [name, expected] of Object.entries(expectedGeometry)) {
    const mesh = addition.getObjectByName(name), digest = crypto.createHash('sha256');
    for (const a of [mesh.geometry.attributes.position, mesh.geometry.attributes.normal, mesh.geometry.attributes.uv,
      mesh.geometry.index, mesh.instanceMatrix]) if (a) digest.update(hash(a));
    assert.equal(digest.digest('hex'), expected, '全部原几何/UV/法线/实例字节保持');
  }
  assert.equal(crypto.createHash('sha256').update(JSON.stringify(world.walkObstacles)).digest('hex'),
    'ee217ffddbf5b43cfb647ae5bd59f4e4755995539a06d521dc275291dabb28fe');
  const { cameraObstacleBoxes } = load('src/lib/scene/CameraCollision.ts');
  assert.equal(cameraObstacleBoxes(addition).length, 96, '真实桥墙与岸石碰撞保持');
  let meshes = 0, triangles = 0, lights = 0; const materials = new Set(), textures = new Set();
  addition.traverse(mesh => {
    if (mesh.isLight) lights++;
    if (!mesh.isMesh || !mesh.material.visible) return;
    meshes++; materials.add(mesh.material);
    triangles += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3 * (mesh.isInstancedMesh ? mesh.count : 1);
    for (const value of Object.values(mesh.material)) if (value?.isTexture) textures.add(value);
  });
  assert.equal(meshes, 7); assert.equal(triangles, 21968); assert.equal(materials.size, 5); assert.equal(lights, 0);
  const originalTextures = new Set();
  for (const m of [source, world.snowMaterial]) for (const value of Object.values(m)) if (value?.isTexture) originalTextures.add(value);
  for (const texture of textures) assert(originalTextures.has(texture));
  const shader = makeShader(); material.onBeforeCompile(shader, {});
  const plain = makeShader(); source.onBeforeCompile(plain, {});
  assert(shader.vertexShader.includes('vLandscapeMicroUv') && shader.fragmentShader.includes('vLandscapeMicroUv'), '保留真实世界微表面hook');
  assert(shader.vertexShader.includes('instanceMatrix * bankSnowWorld') && shader.vertexShader.includes('modelMatrix * bankSnowWorld'));
  assert(shader.fragmentShader.includes('inverseTransformDirection(nonPerturbedNormal, viewMatrix)'), '沿用实例/非均匀缩放后的法线');
  assert.equal((shader.fragmentShader.match(/float bankSnowCoverage/g) || []).length, 1);
  assert(shader.fragmentShader.indexOf('diffuseColor.rgb = mix') < shader.fragmentShader.indexOf('#include <lights_physical_fragment>'));
  assert(shader.fragmentShader.indexOf('roughnessFactor = mix') > shader.fragmentShader.indexOf('#include <roughnessmap_fragment>'));
  assert(!/\buniform\s+float\s+time\b/.test(shader.fragmentShader));
  assert(!shader.fragmentShader.includes('diffuseColor.a =') && !shader.vertexShader.includes('transformed += bank'));
  assert.throws(() => assert(plain.fragmentShader.includes('float bankSnowCoverage')), '原石无残雪负例被拒绝');
  assert.equal(shader.uniforms.bankStoneSnowColor.value, world.snowMaterial.color);
  const body = shader.fragmentShader.match(/float bankSnowUp[\s\S]*?\* 0\.68;/)?.[0]; assert(body);
  const coverage = new Function('bankSnowWorldNormal', 'vBankSnowWorld', 'max', 'sin', 'smoothstep',
    body.replace(/\bfloat\s+/g, 'let ') + 'return bankSnowCoverage;');
  const weight = (normal, point) => coverage(normal, point, Math.max, Math.sin, (a, b, v) => THREE.MathUtils.smoothstep(v, a, b));
  const positions = stones.geometry.attributes.position, normals = stones.geometry.attributes.normal;
  const matrix = new THREE.Matrix4(), camera = new THREE.PerspectiveCamera();
  camera.position.set(-12.989482346480955, 2.3640817322362557, 19.66485230594082);
  camera.lookAt(-12.273181289518343, .6475098609924317, 4.204102491029518); camera.updateMatrixWorld(true);
  const viewInverseRotation = new THREE.Matrix3().setFromMatrix4(camera.matrixWorldInverse).transpose();
  const modelViewNormal = new THREE.Matrix3().getNormalMatrix(new THREE.Matrix4().multiplyMatrices(camera.matrixWorldInverse, stones.matrixWorld));
  let samples = 0, maxCoverage = 0, localNormalNegativeDifferences = 0, coatedInstances = 0;
  for (let i = 0; i < stones.count; i++) {
    stones.getMatrixAt(i, matrix); const instance3 = new THREE.Matrix3().setFromMatrix4(matrix);
    const exactNormal = new THREE.Matrix3().getNormalMatrix(matrix.clone().premultiply(stones.matrixWorld));
    const e = matrix.elements, squaredScale = new THREE.Vector3(e[0] ** 2 + e[1] ** 2 + e[2] ** 2,
      e[4] ** 2 + e[5] ** 2 + e[6] ** 2, e[8] ** 2 + e[9] ** 2 + e[10] ** 2);
    let instanceMaximum = 0;
    for (let vertex = 0; vertex < positions.count; vertex++) {
      const normal = new THREE.Vector3().fromBufferAttribute(normals, vertex);
      const real = normal.clone().applyMatrix3(exactNormal).normalize();
      const standard = normal.clone().divide(squaredScale).applyMatrix3(instance3).applyMatrix3(modelViewNormal)
        .normalize().applyMatrix3(viewInverseRotation).normalize();
      assert(standard.distanceTo(real) < 1e-6, '实际ShaderChunk实例法线与逆转置世界法线一致');
      const point = new THREE.Vector3().fromBufferAttribute(positions, vertex).applyMatrix4(matrix).applyMatrix4(stones.matrixWorld);
      const value = weight(real, point); assert(value >= 0 && value <= .680000000001);
      if (real.y <= .4) assert.equal(value, 0, '真实侧面/下侧不覆盖残雪');
      if (Math.abs(value - weight(normal, point)) > .05) localNormalNegativeDifferences++;
      instanceMaximum = Math.max(instanceMaximum, value); maxCoverage = Math.max(maxCoverage, value); samples++;
    }
    if (instanceMaximum > .15) coatedInstances++;
  }
  assert(localNormalNegativeDifferences > 100, '误用局部朝上法线的负例对随机旋转/非均匀缩放产生可测偏差');
  assert(coatedInstances >= 16 && maxCoverage > .5, '残雪候选在真实实例上有可测但有界的覆盖，非空shader');
  console.log(JSON.stringify({ ok: true, bankInstances: 32, unchangedGeometryAndInstanceHashes: true,
    unchangedCollisionBoxes: 96, independentMaterialAdded: 1, visibleMeshes: meshes, visibleTriangles: triangles,
    visibleMaterials: materials.size, addedTextures: 0, addedLights: 0, addedTransparentLayers: 0,
    dynamicSourceKey: true, inheritedSourceHook: true, factoryIdempotent: true, original18StoneMaterialPreserved: true,
    worldNormalSamples: samples, localNormalNegativeDifferences, coatedInstances, maxCoverage,
    physicalThicknessClaim: false, gpuCompileVisualAndForegroundPerformance: '待父负责人真实浏览器A/B确认' }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
