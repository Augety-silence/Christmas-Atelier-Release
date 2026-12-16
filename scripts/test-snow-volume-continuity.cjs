const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const THREE = require('three');

const compile = s => ts.transpileModule(s, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const materials = fs.readFileSync('src/lib/scene/materials.ts', 'utf8');
const ast = ts.createSourceFile('materials.ts', materials, ts.ScriptTarget.Latest, true);
const random = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'randomSource');
const rng = {}; vm.runInNewContext(compile(random.getText(ast)), { exports: rng });
const api = {}; vm.runInNewContext(compile(fs.readFileSync('src/lib/scene/AtmosphereParticles.ts', 'utf8')),
  { exports: api, Float32Array, require: name => name === 'three' ? THREE : rng });
const particles = new api.AtmosphereParticles(new THREE.Scene(), new THREE.Group(), new THREE.Group());
const layers = [particles.exterior, particles.interior, particles.basement];
const bytes = a => Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength);
const snapshots = layers.map(points => ({ points, geometry: points.geometry, material: points.material,
  position: points.geometry.attributes.position, seed: points.geometry.attributes.seed,
  positionArray: points.geometry.attributes.position.array, seedArray: points.geometry.attributes.seed.array,
  versions: [points.geometry.attributes.position.version, points.geometry.attributes.seed.version],
  hashes: [points.geometry.attributes.position, points.geometry.attributes.seed].map(a => crypto.createHash('sha256').update(bytes(a)).digest('hex')),
  uniform: points.material.uniforms.snowCenter, vector: points.material.uniforms.snowCenter.value }));
const shader = particles.exterior.material.vertexShader;
assert(shader.includes('uniform vec3 snowCenter;'));
assert(!/\b(?:float|int|bool|vec[234])\s+filter\b/.test(shader), '静态保留字检查不代表GPU编译');
const body = shader.match(/if \(snow > 0\.5\) \{([\s\S]*?)\} else/)?.[1];
const fadeBody = shader.match(/if \(snow > 0\.5\) \{\s*float snowEdgeX([\s\S]*?)\n    \}/)?.[0];
assert(body && fadeBody, '执行真实顶点程序中的位置及边界透明度');
const position = new Function('p', 'seed', 't', 'snowCenter', 'mod', 'sin', 'cos', body + 'return p;');
const legacyBody = body.replace(/\s*-\s*snowCenter\.[xz]/g, '').replace(/\s*\+\s*snowCenter\.[xz]/g, '');
const legacy = new Function('p', 'seed', 't', 'mod', 'sin', 'cos', legacyBody + 'return p;');
const fade = new Function('p', 'snowCenter', 'smoothstep', 'min', 'abs',
  'let opacity=1; const snow=1;' + fadeBody.replace(/\bfloat\s+/g, 'let ') + 'return opacity;');
const mod = (x, n) => x - n * Math.floor(x / n);
const smoothstep = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
const a = particles.exterior.geometry.attributes;
const origin = i => ({ x: a.position.getX(i), y: a.position.getY(i), z: a.position.getZ(i) });
const seed = i => ({ x: a.seed.getX(i), y: a.seed.getY(i), z: a.seed.getZ(i), w: a.seed.getW(i) });
const at = (i, time, center = { x: 0, z: 0 }) => position(origin(i), seed(i), time, center, mod, Math.sin, Math.cos);
const weight = (p, center) => fade(p, center, smoothstep, Math.min, Math.abs);
const distance = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
for (const time of [0, 10, 120, 36000]) for (let i = 0; i < 3200; i++) {
  assert.deepEqual(at(i, time), legacy(origin(i), seed(i), time, mod, Math.sin, Math.cos), 'center0保持当前实际GLSL轨迹，legacy只移除center项');
}
const firstCenter = { x: 0, z: 0 }, secondCenter = { x: 5, z: -3 }; let commonPoints = 0;
for (let i = 0; i < 3200; i++) {
  const p = at(i, 10, firstCenter), q = at(i, 10, secondCenter);
  if (p.x > -10.25 && p.x < 15.25 && p.z > -15.25 && p.z < 12.25) {
    commonPoints++; assert(distance(p, q) < 1e-10, '共同内域保持世界位置，不整体随center移动');
  }
  assert(Math.abs((q.x - p.x) / 32 - Math.round((q.x - p.x) / 32)) < 1e-10);
  assert(Math.abs((q.z - p.z) / 32 - Math.round((q.z - p.z) / 32)) < 1e-10);
}
assert(commonPoints > 1500);
assert.throws(() => assert(distance(at(0, 10), { ...at(0, 10), x: at(0, 10).x + 5 }) < 1e-10), '整体拖动世界场的负例被拒绝');
let maximumWeightedRecycle = 0, oldMinimumWeightedRecycle = Infinity;
for (const center of [firstCenter, { x: 7.3, z: -11.9 }]) for (const hz of [30, 60, 120]) for (let i = 0; i < 3200; i++) {
  const speed = .32 + seed(i).y * .82;
  let wrap = origin(i).y / speed; if (wrap < 1 / (2 * hz)) wrap += 16 / speed;
  const before = at(i, wrap - 1 / (2 * hz), center), after = at(i, wrap + 1 / (2 * hz), center);
  const d = distance(before, after), w = d * Math.max(weight(before, center), weight(after, center));
  maximumWeightedRecycle = Math.max(maximumWeightedRecycle, w);
  oldMinimumWeightedRecycle = Math.min(oldMinimumWeightedRecycle, d * (.42 + seed(i).z * .30));
  assert.equal(w, 0, '每个真实种子在普通30/60/120Hz竖向回收帧均已透明');
}
assert.throws(() => assert(oldMinimumWeightedRecycle < .001), '原无边界fade回收负例被同一标准拒绝');
let recenterCases = 0;
for (const axis of ['x', 'z']) for (const sign of [-1, 1]) for (const epsilon of [.001, .01, .025]) for (let i = 0; i < 32; i++) {
  const p = at(i, 5), critical = p[axis] - sign * 16;
  const c1 = { x: 0, z: 0, [axis]: critical + sign * epsilon };
  const c2 = { x: 0, z: 0, [axis]: critical - sign * epsilon };
  const before = at(i, 5, c1), after = at(i, 5, c2);
  assert(Math.abs(Math.abs(after[axis] - before[axis]) - 32) < 1e-9);
  assert.equal(weight(before, c1), 0); assert.equal(weight(after, c2), 0, '中心重收两侧透明'); recenterCases++;
}
for (const center of [firstCenter, secondCenter]) for (const axis of ['x', 'y', 'z']) for (const sign of [-1, 1]) {
  const p = { x: center.x, y: 8, z: center.z };
  p[axis] = axis === 'y' ? sign < 0 ? 0 : 16 : center[axis] + sign * 16;
  assert.equal(weight(p, center), 0, '六个空间边界均为0');
}
let boundedCenterCases = 0, maximumBoundedCenterStep = 0, minimumOldBoundedRecycle = Infinity;
for (const axis of ['x', 'z']) for (const sign of [-1, 1]) for (const diagonal of [false, true]) {
  const velocity = { x: 0, z: 0 };
  velocity[axis] = sign * (diagonal ? 4 / Math.sqrt(2) : 4);
  if (diagonal) velocity[axis === 'x' ? 'z' : 'x'] = sign * 4 / Math.sqrt(2);
  for (const dt of [1 / 30, 1 / 60, 1 / 120, .04]) for (let i = 0; i < 3200; i++) {
    const time = 5, p = at(i, time), critical = { x: 0, z: 0, [axis]: p[axis] - sign * 16 };
    const beforeCenter = { x: critical.x - velocity.x * dt / 2, z: critical.z - velocity.z * dt / 2 };
    const afterCenter = { x: critical.x + velocity.x * dt / 2, z: critical.z + velocity.z * dt / 2 };
    const before = at(i, time - dt / 2, beforeCenter), after = at(i, time + dt / 2, afterCenter);
    const step = Math.hypot(afterCenter.x - beforeCenter.x, afterCenter.z - beforeCenter.z);
    assert(step <= .160000000001, '受限中心每帧最多4m/s × .04s');
    maximumBoundedCenterStep = Math.max(maximumBoundedCenterStep, step);
    assert(Math.abs(after[axis] - before[axis]) > 31.7, '真实时间轨迹与受限中心运动确实跨界');
    assert(16 - Math.abs(before[axis] - beforeCenter[axis]) < .2);
    assert(16 - Math.abs(after[axis] - afterCenter[axis]) < .2);
    assert.equal(weight(before, beforeCenter), 0); assert.equal(weight(after, afterCenter), 0);
    const oldWeighted = distance(before, after) * (.42 + seed(i).z * .30);
    minimumOldBoundedRecycle = Math.min(minimumOldBoundedRecycle, oldWeighted);
    boundedCenterCases++;
  }
}
assert.throws(() => assert(minimumOldBoundedRecycle < .001), '同一受限中心轨迹的无空间淡化负例被拒绝');
const spatialWeightSamples = [];
for (const center of [firstCenter, { x: 7.3, z: -11.9 }]) for (const time of [0, 10, 30, 60, 36000]) {
  for (const amount of [25, 50, 100]) {
    const active = 3200 * amount / 100; let total = 0, zeroWeightCount = 0;
    for (let i = 0; i < active; i++) {
      const value = weight(at(i, time, center), center); total += value; if (value === 0) zeroWeightCount++;
    }
    const meanSpatialWeight = total / active;
    assert(meanSpatialWeight >= .85, '固定种子的空间包络平均权重下降不超过15%，不代表画面密度');
    spatialWeightSamples.push({ center, time, amount, active, meanSpatialWeight, zeroWeightCount });
  }
}
// 中心移动的连续极限可验证；大幅离散转头/摄影cut不宣称两个端点都透明。
particles.update(100, 0, 100, false, true, secondCenter);
const livePhase = particles.visualTime, uniform = layers[0].material.uniforms.snowCenter;
assert.equal(uniform.value.y, 0); assert(layers.every(layer => layer.material.uniforms.snowCenter.value === uniform.value));
particles.seek(100, 0, 100, true, { x: NaN, z: 4 }); assert.equal(particles.center.x, 5); assert.equal(particles.center.z, 4);
particles.seek(100, 0, 100, true, { x: 2, z: Infinity }); assert.equal(particles.center.x, 2); assert.equal(particles.center.z, 4);
particles.seek(100, 0, 100, true, secondCenter); const centerSnapshot = particles.center; centerSnapshot.x = 999;
assert.equal(particles.center.x, 5, '中心快照不暴露内部可变uniform');
particles.update(105, 0, 100, true, true, secondCenter); assert.equal(particles.visualTime, livePhase);
const liveCenter = particles.center, livePositions = Array.from({ length: 3200 }, (_, i) => at(i, livePhase, liveCenter));
particles.seek(7, 0, 100, true, { x: 12, z: -4 }); const sought = Array.from({ length: 3200 }, (_, i) => at(i, 7, particles.center));
particles.seek(110, 0, 100, true, { x: -8, z: 6 }); particles.seek(7, 0, 100, true, { x: 12, z: -4 });
assert.deepEqual(Array.from({ length: 3200 }, (_, i) => at(i, 7, particles.center)), sought);
assert.equal(particles.visualTime, livePhase, '乱序摄影seek/center不污染live相位');
particles.update(105, 0, 100, true, true, liveCenter);
assert.deepEqual(Array.from({ length: 3200 }, (_, i) => at(i, particles.exterior.material.uniforms.time.value, particles.center)), livePositions,
  '恢复原center与冻结phase后世界位置立即还原');
particles.update(105 + 1 / 60, 0, 50, false, true); assert(Math.abs(particles.visualTime - (100 + 1 / 60)) < 1e-9);
assert.equal(particles.center.x, 5); assert.equal(particles.center.z, -3, '未传center保留当前中心');
assert.equal(particles.exterior.geometry.drawRange.count, 1600);
particles.update(NaN, 0, 50, false, true, { x: 3, z: NaN }); assert.equal(particles.center.x, 3); assert.equal(particles.center.z, -3);
particles.seek(10, 1, 100, true, { x: 12, z: 12 }); assert(!particles.exterior.visible && particles.interior.visible);
particles.seek(10, 0, 100, false); assert(layers.every(layer => !layer.visible), '软件路径GPU粒子保持隐藏');
for (const s of snapshots) {
  assert.equal(s.points.geometry, s.geometry); assert.equal(s.points.material, s.material);
  assert.equal(s.position.array, s.positionArray); assert.equal(s.seed.array, s.seedArray);
  assert.equal(s.position.version, s.versions[0]); assert.equal(s.seed.version, s.versions[1]);
  assert.equal(s.points.material.uniforms.snowCenter, s.uniform); assert.equal(s.uniform.value, s.vector);
  assert.deepEqual([s.position, s.seed].map(a => crypto.createHash('sha256').update(bytes(a)).digest('hex')), s.hashes);
}
console.log(JSON.stringify({ ok: true, snowParticles: 3200, totalParticles: 3448, commonPoints,
  maximumWeightedRecycle, oldMinimumWeightedRecycle, recenterCases, boundedCenterCases,
  maximumBoundedCenterStep, minimumOldBoundedRecycle, spatialWeightSamples, sixFacesTransparent: true,
  sharedStableCenterUniform: true, fixedBuffersAndVersions: true, seekCenterRestore: true,
  reducedFreezeResume: true, addedVertices: 0, addedTextures: 0,
  gpuCompilationAndVisualAcceptance: '待父负责人真实浏览器确认，JS不代表GPU编译' }, null, 2));
