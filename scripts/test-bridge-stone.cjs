const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const vm = require('node:vm');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const world = load('src/lib/scene/landscape.ts').createLandscape(), addition = world.exploration;
  const source = world.root.getObjectByName('landscape-snow-side-stones').material;
  const deck = addition.root.getObjectByName('exploration-low-arch-stone-bridge-deck');
  const walls = addition.root.getObjectByName('exploration-rounded-stone-bridge-parapets');
  assert.notEqual(deck.material, source, '真实桥体使用独立米制石砌材质，原岸石不受污染');
  assert.equal(deck.material, walls.material, '桥面与护墙共享一个材质与程序');
  const material = deck.material;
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
    const mesh = addition.root.getObjectByName(name), hash = crypto.createHash('sha256');
    for (const a of [mesh.geometry.attributes.position, mesh.geometry.attributes.normal, mesh.geometry.attributes.uv,
      mesh.geometry.index, mesh.instanceMatrix]) if (a) hash.update(Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength));
    assert.equal(hash.digest('hex'), expected, `${name}位置／法线／UV／索引／实例矩阵原字节保持`);
  }
  assert.equal(crypto.createHash('sha256').update(JSON.stringify(world.walkObstacles)).digest('hex'),
    'ee217ffddbf5b43cfb647ae5bd59f4e4755995539a06d521dc275291dabb28fe', '原96项桥碰撞体积逐字节保持');
  const bankStone = addition.root.getObjectByName('exploration-grounded-riverbank-stones').material;
  assert.notEqual(bankStone, source, '岸石残雪使用独立材质，原18块石材保持');
  assert.equal(bankStone.name, 'exploration-bank-stone-residual-snow');
  assert.equal(bankStone.bumpMap, source.bumpMap);
  assert.equal(bankStone.roughnessMap, source.roughnessMap);
  assert.equal(addition.root.getObjectByName('exploration-snow-capped-bridge-parapets').material, world.snowMaterial);
  assert.equal(addition.root.getObjectByName('exploration-two-bank-walking-trails').material.name, 'exploration-compacted-snow-trail');
  assert.equal(addition.root.getObjectByName('exploration-frozen-meandering-creek').material.name, 'exploration-opaque-blue-ice');
  assert.equal(material.bumpMap, source.bumpMap); assert.equal(material.roughnessMap, source.roughnessMap);
  assert.equal(material.bumpMap.colorSpace, THREE.NoColorSpace, '原石微表面保持线性高度／粗糙度采样');
  assert.deepEqual(material.color.toArray(), source.color.toArray(), '桥体保留原冷灰底色，线性着色不引入黑底');
  assert.equal(source.color.getHexString(THREE.SRGBColorSpace), 'aab8b7');
  assert.equal(source.roughness, .98); assert.equal(source.bumpScale, .003);
  assert.equal(material.roughness, source.roughness); assert.equal(material.transparent, false);
  assert.equal(material.opacity, 1); assert.equal(material.depthWrite, true); assert.equal(material.fog, true);
  assert.equal(material.emissive.getHex(), 0, '石缝不增加发光边');
  const visibleMeshes = [], materials = new Set(), textures = new Set(); let triangles = 0, lights = 0;
  addition.root.traverse(mesh => {
    if (mesh.isLight) lights++;
    if (!mesh.isMesh || !mesh.material.visible) return;
    visibleMeshes.push(mesh); materials.add(mesh.material);
    triangles += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3 * (mesh.isInstancedMesh ? mesh.count : 1);
    for (const value of Object.values(mesh.material)) if (value?.isTexture) textures.add(value);
  });
  assert.equal(visibleMeshes.length, 7); assert.equal(triangles, 21968); assert.equal(materials.size, 5); assert.equal(lights, 0);
  const originalTextures = new Set();
  for (const m of [source, world.snowMaterial]) for (const v of Object.values(m)) if (v?.isTexture) originalTextures.add(v);
  for (const texture of textures) assert(originalTextures.has(texture), '新增桥石材质全部复用原贴图');
  const versions = [...textures].map(t => [t, t.version]);
  const makeShader = () => ({ vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} });
  const originalShader = makeShader(); source.onBeforeCompile(originalShader, {});
  const sourceCallback = source.onBeforeCompile, sourceKey = source.customProgramCacheKey();
  function verifyShader(shader) {
    assert(shader.vertexShader.includes('vBridgeStonePoint') && shader.vertexShader.includes('vBridgeStoneNormal'),
      '实际顶点程序传递米制桥坐标与表面方向');
    assert(shader.fragmentShader.includes('bridgeStoneBlocks') && shader.fragmentShader.includes('bridgeStoneHash'),
      '实际片元程序含石砌接缝与块间变化');
    assert(shader.vertexShader.includes('vLandscapeMicroUv') && shader.fragmentShader.includes('vLandscapeMicroUv'),
      '继续调用原石材微表面程序');
    assert(shader.fragmentShader.includes('diffuseColor.rgb *=') && shader.fragmentShader.includes('bridgeStoneHeight'),
      '石缝只调制线性漫反射与毫米级法线凹陷');
    assert(shader.fragmentShader.indexOf('diffuseColor.rgb *=') < shader.fragmentShader.indexOf('#include <tonemapping_fragment>'),
      '在Three.js色调映射和色空间输出前调制线性底色');
    assert(shader.fragmentShader.includes('perturbNormalArb') && shader.fragmentShader.includes('dFdx( bridgeStoneHeight )'),
      '保留原bump并叠加接缝真实屏幕导数');
    assert(!shader.fragmentShader.includes('emissiveRadiance +='), '不向自发光通道添加边缘');
  }
  const shader = makeShader(); material.onBeforeCompile(shader, {}); verifyShader(shader);
  assert.throws(() => verifyShader(originalShader), /实际顶点程序/, '原共享石材的平面着色负例被拒绝');
  const sourceAfter = makeShader(); source.onBeforeCompile(sourceAfter, {});
  assert.equal(source.onBeforeCompile, sourceCallback); assert.equal(source.customProgramCacheKey(), sourceKey);
  assert.equal(sourceAfter.vertexShader, originalShader.vertexShader); assert.equal(sourceAfter.fragmentShader, originalShader.fragmentShader,
    '编译桥材质不污染原岸石程序');
  assert(material.customProgramCacheKey().includes(':bridge-metric-masonry-v1'));
  assert.notEqual(material.customProgramCacheKey(), sourceKey, '桥体拥有独立且有版本的shader缓存键');
  assert(shader.uniforms.bridgeStoneOrigin.value.distanceTo(addition.bridge.center) < 1e-9);
  assert(Math.abs(shader.uniforms.bridgeStoneAlong.value.length() - 1) < 1e-9);
  assert(Math.abs(shader.uniforms.bridgeStoneAcross.value.length() - 1) < 1e-9);
  assert(Math.abs(shader.uniforms.bridgeStoneAlong.value.dot(shader.uniforms.bridgeStoneAcross.value)) < 1e-9);
  // 执行实际注入的GLSL函数；CPU只把fwidth设为0.3毫米采样带宽，不替代GPU视觉验收。
  const procedural = shader.fragmentShader.match(/float bridgeStoneHash[\s\S]*?\n\}\s*vec2 bridgeStoneBlocks[\s\S]*?\n\}/)?.[0];
  assert(procedural, '从实际材质程序提取石块函数');
  const executable = procedural.replace(/\b(?:float|vec2)\s+(bridgeStone\w+)\s*\(/g, 'function $1(')
    .replace(/\b(?:float|vec2)\s+(point|pitch|jointWidth|cell)\b/g, '$1')
    .replace(/\b(?:float|vec2)\s+([a-zA-Z_]\w*)\s*=/g, 'let $1 =');
  const context = { floor: Math.floor, sin: Math.sin, min: Math.min, max: Math.max, abs: Math.abs,
    fract: x => x - Math.floor(x), mod: (x, y) => x - y * Math.floor(x / y),
    vec2: (x, y) => ({ x, y }), dot: (a, b) => a.x * b.x + a.y * b.y, fwidth: () => .0003,
    smoothstep: (a, b, x) => THREE.MathUtils.smoothstep(x, a, b) };
  vm.runInNewContext(executable, context);
  const blocks = context.bridgeStoneBlocks, wallPitch = { x: .52, y: .24 }, deckPitch = { x: .64, y: .48 };
  function patternStats(pitch, jointWidth) {
    let samples = 0, seams = 0, minShade = Infinity, maxShade = -Infinity;
    for (let x = -2.4; x < 2.4; x += .019) for (let y = -.15; y < 1.15; y += .017) {
      const result = blocks({ x, y }, pitch, jointWidth); samples++;
      assert(result.x >= 0 && result.x <= 1 && result.y >= 0 && result.y <= 1, '石缝遮蔽和块色差有界');
      if (result.x > .25) seams++;
      else { minShade = Math.min(minShade, result.y); maxShade = Math.max(maxShade, result.y); }
    }
    assert(seams / samples > .02 && seams / samples < .14, '石缝只占小范围，不把整片桥体变成脏黑网格');
    assert(maxShade - minShade > .6, '不同石块有稳定变化，不是单一周期条纹');
    return { samples, seamFraction: seams / samples, blockVariationRange: maxShade - minShade };
  }
  const wallStats = patternStats(wallPitch, .011), deckStats = patternStats(deckPitch, .009);
  const jointCenters = row => {
    const centers = []; let first;
    for (let x = -2.4; x <= 2.4; x += .001) {
      const seam = blocks({ x, y: (row + .5) * wallPitch.y }, wallPitch, .011).x > .8;
      if (seam && first === undefined) first = x;
      if (!seam && first !== undefined) { if (x - first > .003) centers.push((first + x) / 2); first = undefined; }
    }
    return centers;
  };
  const rows = [0, 1, 2].map(jointCenters); assert(rows.every(row => row.length >= 7 && row.length <= 12), '五米跨度读出合理石块尺度');
  for (let i = 1; i < rows.length; i++) assert(rows[i].filter(x => rows[i - 1].some(y => Math.abs(x - y) < .02)).length < rows[i].length * .5,
    '相邻砌层纵缝交错，不形成贯通竖条');
  assert.deepEqual(blocks({ x: .31, y: .34 }, wallPitch, .011), blocks({ x: .31, y: .34 }, wallPitch, .011), '图案静态且可复现');
  const shadeExpression = shader.fragmentShader.match(/float bridgeStoneShade = (.*?);/)?.[1];
  assert(shadeExpression, '读取实际石块低幅明度公式');
  const shade = new Function('bridgeStonePattern', 'mix', `return ${shadeExpression};`);
  const mix = (a, b, t) => a * (1 - t) + b * t;
  for (const seam of [0, .5, 1]) for (const tone of [0, .5, 1]) {
    const value = shade({ x: seam, y: tone }, mix);
    assert(value >= .83 && value <= 1.015, '线性明度范围克制，保留亮冷灰且无发光描边');
  }
  assert(shade({ x: 0, y: 1 }, mix) - shade({ x: 0, y: 0 }, mix) < .06, '块间明度差低于6%');
  for (const [texture, version] of versions) assert.equal(texture.version, version, '编译与采样不重复上传原贴图');
  console.log(JSON.stringify({ ok: true, geometryFingerprintsPreserved: 8, walkObstaclesPreserved: 96,
    meshes: visibleMeshes.length, triangles, materials: materials.size, bridgeAddedMaterials: 1, bankStoneAddedMaterials: 1, addedTextures: 0, addedLights: lights,
    wallStats, deckStats, staggeredJointCounts: rows.map(row => row.length), independentShaderKey: true,
    sourceShaderUnchanged: true, oldSharedStoneNegative: true, gpuVisualAcceptance: '待父代理同镜位验收' }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
