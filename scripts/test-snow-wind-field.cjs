const assert = require('node:assert/strict'), fs = require('node:fs'), crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const hash = array => crypto.createHash('sha256').update(Buffer.from(array.buffer, array.byteOffset, array.byteLength)).digest('hex');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const { AtmosphereParticles } = load('src/lib/scene/AtmosphereParticles.ts');
  const { atmosphereAt } = load('src/lib/scene/cpuAtmosphere.ts');
  const { createSnowWindVertexShader, snowWindAt } = load('src/lib/scene/exterior/SnowWindField.ts');
  const particles = new AtmosphereParticles(new THREE.Scene(), new THREE.Group(), new THREE.Group());
  const layers = [particles.exterior, particles.interior, particles.basement];
  const snapshots = layers.map(layer => ({ geometry: layer.geometry, material: layer.material,
    vertex: layer.material.vertexShader, fragment: layer.material.fragmentShader,
    position: layer.geometry.attributes.position, seed: layer.geometry.attributes.seed,
    hashes: [layer.geometry.attributes.position.array, layer.geometry.attributes.seed.array].map(hash),
    versions: [layer.geometry.attributes.position.version, layer.geometry.attributes.seed.version],
    uniforms: layer.material.uniforms, center: layer.material.uniforms.snowCenter.value }));
  const productionShader = snapshots[0].vertex;
  const replacementPairs = [
    ['t * 0.18 + (0.16 / 0.23) * (1.0 - cos(t * 0.23))', 't * 0.18 + sin(t * 0.23) * 0.65'],
    ['(0.06 / 0.19) * (1.0 - cos(t * 0.19))', 'sin(t * 0.19) * 0.30'],
  ];
  let original = productionShader;
  for (const [integrated, legacy] of replacementPairs) {
    assert.equal(productionShader.split(integrated).length - 1, 1, '默认shader两处闭式必须各出现一次');
    original = original.replace(integrated, legacy);
  }
  const candidate = createSnowWindVertexShader(original);
  assert.equal(candidate.shader, productionShader, 'legacy fixture只恢复两处旧漂移，其余现源码逐字保留');
  assert.equal(candidate.replacements, 2); assert.equal(candidate.addedVertices, 0); assert.equal(candidate.addedTextures, 0);
  assert.throws(() => createSnowWindVertexShader(candidate.shader), /各出现一次/);
  assert.throws(() => createSnowWindVertexShader(original + '\nt * 0.18 + sin(t * 0.23) * 0.65'), /各出现一次/);
  const snowBody = shader => shader.match(/if \(snow > 0\.5\) \{([\s\S]*?)\} else/)?.[1];
  const dustBody = shader => shader.match(/\} else \{([\s\S]*?)\n    \}/)?.[1];
  const fadeBody = shader => shader.match(/if \(snow > 0\.5\) \{\s*float snowEdgeX([\s\S]*?)\n    \}/)?.[0];
  assert.equal(dustBody(candidate.shader), dustBody(original));
  assert.equal(fadeBody(candidate.shader), fadeBody(original));
  assert.equal(snowBody(candidate.shader).match(/p\.y =[^;]+;/)[0], snowBody(original).match(/p\.y =[^;]+;/)[0]);
  assert(candidate.shader.includes('sin(t * 0.7 + seed.x * 6.28) * 0.12'));
  const compile = shader => new Function('p', 'seed', 't', 'snowCenter', 'mod', 'sin', 'cos', snowBody(shader) + 'return p;');
  const current = compile(original), shared = compile(candidate.shader);
  const fade = new Function('p', 'snowCenter', 'smoothstep', 'min', 'abs',
    'let opacity=1; const snow=1;' + fadeBody(candidate.shader).replace(/\bfloat\s+/g, 'let ') + 'return opacity;');
  const wrap = (x, extent) => x - extent * Math.floor(x / extent);
  const unwrapped = x => x;
  const attrs = layers[0].geometry.attributes;
  const origin = i => ({ x: attrs.position.getX(i), y: attrs.position.getY(i), z: attrs.position.getZ(i) });
  const seed = i => ({ x: attrs.seed.getX(i), y: attrs.seed.getY(i), z: attrs.seed.getZ(i), w: attrs.seed.getW(i) });
  const at = (i, t, center = { x: 0, z: 0 }, mod = wrap, formula = shared) => formula(origin(i), seed(i), t, center, mod, Math.sin, Math.cos);
  const weight = (p, center) => fade(p, center, THREE.MathUtils.smoothstep, Math.min, Math.abs);
  const rawMacro = t => {
    const p = shared({ x: 0, y: 8, z: 0 }, { x: 0, y: 0, z: 0, w: 0 }, t, { x: 0, z: 0 }, unwrapped, Math.sin, Math.cos);
    return { x: p.x - Math.sin(t * .7) * .12, z: p.z };
  };
  let maxMacroError = 0, maxDerivativeError = 0, maxFlutterDerivativeError = 0;
  const derivativeTimes = [0, .001, .1, 3, 8, 16, 30, 180, 3600, 36000];
  for (const t of derivativeTimes) {
    const wind = atmosphereAt(t), macro = rawMacro(t), api = snowWindAt(t);
    for (const key of ['windX', 'windZ', 'driftX', 'driftZ']) assert.equal(api[key], wind[key]);
    maxMacroError = Math.max(maxMacroError, Math.abs(macro.x - wind.driftX), Math.abs(macro.z - wind.driftZ));
    const h = t === 0 ? .00001 : .001, a = rawMacro(t === 0 ? t : t - h), b = rawMacro(t + h), denominator = t === 0 ? h : 2 * h;
    const error = Math.max(Math.abs((b.x - a.x) / denominator - wind.windX), Math.abs((b.z - a.z) / denominator - wind.windZ));
    maxDerivativeError = Math.max(maxDerivativeError, error); assert(error < 2e-7);
    if (t > 0) for (let i = 0; i < 16; i++) {
      const pa = at(i, t - h, undefined, unwrapped), pb = at(i, t + h, undefined, unwrapped);
      const expected = wind.windX + .084 * Math.cos(t * .7 + seed(i).x * 6.28);
      const e = Math.abs((pb.x - pa.x) / (2 * h) - expected);
      maxFlutterDerivativeError = Math.max(maxFlutterDerivativeError, e); assert(e < 3e-8);
    }
  }
  assert(maxMacroError < 2e-12);
  for (const t of [-10, NaN, Infinity]) for (const key of ['windX', 'windZ', 'driftX', 'driftZ']) assert.equal(snowWindAt(t)[key], atmosphereAt(0)[key]);
  const centers = [{ x: 0, z: 0 }, { x: -7.3, z: 11.9 }];
  let trajectorySamples = 0, commonWorldSamples = 0;
  for (const t of [0, 3, 8, 16, 180, 36000]) for (let i = 0; i < 3200; i++) {
    const before = at(i, t, centers[0], wrap, current), after = at(i, t);
    if (t === 0) assert.deepEqual(after, before, '0秒位置保持，包括原seed颤动');
    assert.equal(after.y, before.y, '下降速度/16米竖向覆盖保持');
    for (const center of centers) {
      const p = at(i, t, center);
      assert(p.x >= center.x - 16 && p.x < center.x + 16 && p.z >= center.z - 16 && p.z < center.z + 16 && p.y >= 0 && p.y < 16);
      assert([p.x, p.y, p.z].every(Number.isFinite)); trajectorySamples++;
    }
    const a = at(i, t, centers[0]), b = at(i, t, centers[1]);
    for (const axis of ['x', 'z']) assert(Math.abs((b[axis] - a[axis]) / 32 - Math.round((b[axis] - a[axis]) / 32)) < 1e-10);
    if (a.x > -16 && a.x < 8.7 && a.z > -4.1 && a.z < 16) {
      assert(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-10); commonWorldSamples++;
    }
  }
  assert(commonWorldSamples > 7000);
  let verticalRecycleCases = 0, horizontalRecycleCases = 0, recenterCases = 0;
  for (const hz of [30, 60, 120]) for (let i = 0; i < 3200; i++) {
    const speed = .32 + seed(i).y * .82;
    let time = origin(i).y / speed; if (time < 1 / (2 * hz)) time += 16 / speed;
    const a = at(i, time - 1 / (2 * hz)), b = at(i, time + 1 / (2 * hz));
    assert.equal(weight(a, centers[0]), 0); assert.equal(weight(b, centers[0]), 0); verticalRecycleCases++;
  }
  let minimumUnfadedJump = Infinity;
  for (const t of [3, 8, 16]) for (const axis of ['x', 'z']) for (let i = 0; i < 64; i++) {
    const raw = at(i, t, centers[0], unwrapped), center = { x: 0, z: 0, [axis]: raw[axis] - 16 };
    const a = at(i, t - .0001, center), b = at(i, t + .0001, center);
    assert(Math.abs(a[axis] - b[axis]) > 31.999);
    assert.equal(weight(a, center), 0); assert.equal(weight(b, center), 0);
    minimumUnfadedJump = Math.min(minimumUnfadedJump, Math.abs(a[axis] - b[axis]) * (.42 + seed(i).z * .30)); horizontalRecycleCases++;
    const ca = { ...center, [axis]: center[axis] - .001 }, cb = { ...center, [axis]: center[axis] + .001 };
    const pa = at(i, t, ca), pb = at(i, t, cb);
    assert(Math.abs(pa[axis] - pb[axis]) > 31.999); assert.equal(weight(pa, ca), 0); assert.equal(weight(pb, cb), 0); recenterCases++;
  }
  assert(minimumUnfadedJump > 13, '没有原边缘包络会出现可见的大幅回收跳变');
  for (const center of centers) for (const axis of ['x', 'y', 'z']) for (const sign of [-1, 1]) {
    const p = { x: center.x, y: 8, z: center.z }; p[axis] = axis === 'y' ? sign < 0 ? 0 : 16 : center[axis] + sign * 16;
    assert.equal(weight(p, center), 0);
  }
  particles.update(100, 0, 100, false, true, centers[1]); particles.update(105, 0, 100, true, true, centers[1]);
  const phase = particles.visualTime, fixedFrame = Array.from({ length: 3200 }, (_, i) => at(i, phase, centers[1]));
  const frames = new Map();
  layers[0].material.vertexShader = candidate.shader;
  try {
    for (const t of [0, 16, 3, 8, 16, 3, 0, 36000, 8]) {
      particles.seek(t, 0, 35, true, centers[0]);
      const frame = Array.from({ length: 3200 }, (_, i) => at(i, t));
      if (frames.has(t)) assert.deepEqual(frame, frames.get(t)); else frames.set(t, frame);
      assert.equal(particles.visualTime, phase);
    }
  } finally {
    layers[0].material.vertexShader = productionShader; particles.seek(phase, 0, 100, true, centers[1]);
  }
  assert.deepEqual(Array.from({ length: 3200 }, (_, i) => at(i, phase, centers[1])), fixedFrame);
  assert.equal(particles.visualTime, 100); particles.update(106, 0, 100, false, true, centers[1]); assert.equal(particles.visualTime, 101);
  snapshots.forEach((snapshot, i) => {
    const layer = layers[i]; assert.equal(layer.geometry, snapshot.geometry); assert.equal(layer.material, snapshot.material);
    assert.equal(layer.material.vertexShader, snapshot.vertex); assert.equal(layer.material.fragmentShader, snapshot.fragment);
    assert.equal(layer.material.uniforms, snapshot.uniforms); assert.equal(layer.material.uniforms.snowCenter.value, snapshot.center);
    assert.equal(layer.geometry.attributes.position, snapshot.position); assert.equal(layer.geometry.attributes.seed, snapshot.seed);
    assert.deepEqual([layer.geometry.attributes.position.array, layer.geometry.attributes.seed.array].map(hash), snapshot.hashes);
    assert.deepEqual([layer.geometry.attributes.position.version, layer.geometry.attributes.seed.version], snapshot.versions);
  });
  const table = [0, 3, 8, 16].map(time => ({ time, shared: JSON.parse(JSON.stringify(snowWindAt(time))),
    originalMacroDrift: { x: .18 * time + .65 * Math.sin(.23 * time), z: .30 * Math.sin(.19 * time) },
    originalMacroVelocity: { x: .18 + .65 * .23 * Math.cos(.23 * time), z: .30 * .19 * Math.cos(.19 * time) } }));
  const report = { ok: true, module: 'src/lib/scene/exterior/SnowWindField.ts', productionIntegrated: true,
    productionShaderSha256: crypto.createHash('sha256').update(productionShader).digest('hex'),
    legacyFixtureScope: '从当前实际shader只恢复两处旧宏观漂移；其余源码逐字保留，候选生成结果必须等于当前默认shader。',
    moduleSha256: crypto.createHash('sha256').update(fs.readFileSync('src/lib/scene/exterior/SnowWindField.ts')).digest('hex'),
    replacements: 2, addedVertices: 0, addedTextures: 0, maxMacroError, maxDerivativeError, maxFlutterDerivativeError,
    trajectorySamples, commonWorldSamples, verticalRecycleCases, horizontalRecycleCases, recenterCases, minimumUnfadedJump,
    initialFramePreserved: true, fallSpeedAndCoveragePreserved: true, dustBranchAndFadeUnchanged: true,
    absoluteOutOfOrderSeek: true, livePhaseFreezeAndResume: true, fixedBuffersVersionsMaterialsAndUniforms: true,
    table, limits: '从实际GLSL分支执行双精度JS公式，证明宏观闭式与CPU风场一致；不是GPU编译或帧率证据，也不宣称CPU/GPU每颗雪花或烟团同轨迹。' };
  fs.writeFileSync('docs/exploration/snow-wind-field-candidate.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
