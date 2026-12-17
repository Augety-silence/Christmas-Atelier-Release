const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const sourceFile = path.resolve('src/lib/scene/props/SofaPlushSurface.ts');
const discardCall = '      if (cullingEnabled && canDiscardVolume(part, px, py, pz, result, blend)) continue;';

async function countedLoader(reference = false, mutate) {
  const counts = { hypot: 0 };
  const countedMath = Object.create(Math);
  countedMath.hypot = (...args) => { counts.hypot++; return Math.hypot(...args); };
  const loader = await createSceneLoader();
  const originalRun = vm.runInNewContext;
  const originalRead = fs.readFileSync;
  try {
    vm.runInNewContext = (code, sandbox, ...rest) =>
      originalRun(code, { ...sandbox, Math: countedMath }, ...rest);
    if (reference || mutate) fs.readFileSync = function (file, ...rest) {
      const source = originalRead.call(this, file, ...rest);
      if (path.resolve(String(file)) !== sourceFile) return source;
      return mutate ? mutate(source) : source.replace(discardCall, '');
    };
    const field = loader.load(sourceFile);
    const plush = loader.load('src/lib/scene/props/SofaPlushKeepsakes.ts');
    return { ...loader, field, plush, counts };
  } finally {
    vm.runInNewContext = originalRun;
    fs.readFileSync = originalRead;
  }
}

// 独立保留原椭球及 smooth-min 数学公式，不使用候选剪枝或它的下界。
function originalField(THREE, parts, blend) {
  const volumes = parts.map(part => ({ ...part, inverse: new THREE.Matrix4()
    .makeRotationFromQuaternion(new THREE.Quaternion()
      .setFromEuler(new THREE.Euler(...(part.turn || [0, 0, 0]))).invert()).elements }));
  return (x, y, z) => {
    let result = 1;
    for (const part of volumes) {
      const dx = x - part.at[0], dy = y - part.at[1], dz = z - part.at[2], m = part.inverse;
      const px = m[0] * dx + m[4] * dy + m[8] * dz;
      const py = m[1] * dx + m[5] * dy + m[9] * dz;
      const pz = m[2] * dx + m[6] * dy + m[10] * dz;
      const [rx, ry, rz] = part.radius;
      const k0 = Math.hypot(px / rx, py / ry, pz / rz);
      const k1 = Math.hypot(px / (rx * rx), py / (ry * ry), pz / (rz * rz));
      const distance = k1 < 1e-10 ? -Math.min(rx, ry, rz) : k0 * (k0 - 1) / k1;
      const h = Math.max(blend - Math.abs(result - distance), 0) / blend;
      result = Math.min(result, distance) - h * h * h * blend / 6;
    }
    return result;
  };
}
const bytes = array => Buffer.from(array.buffer, array.byteOffset, array.byteLength);
function geometrySnapshot(root) {
  root.updateWorldMatrix(true, true);
  const meshes = [];
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    meshes.push({ name: mesh.name, matrix: [...mesh.matrixWorld.elements],
      attributes: Object.fromEntries(Object.entries(mesh.geometry.attributes)
        .map(([name, attribute]) => [name, Buffer.from(bytes(attribute.array))])),
      index: mesh.geometry.index ? Buffer.from(bytes(mesh.geometry.index.array)) : null,
      drawRange: { ...mesh.geometry.drawRange } });
  });
  return meshes;
}

(async () => {
  const candidate = await countedLoader();
  const cases = [
    { parts: [{ radius: [.08, .06, .12], at: [0, 0, 0] },
      { radius: [.025, .04, .03], at: [.12, .02, .1], turn: [.37, -.21, .48] }], blend: .014 },
    { parts: [{ radius: [.002, .2, .004], at: [0, 0, 0], turn: [.9, .4, -.3] },
      { radius: [.1, .05, .03], at: [.015, 0, 0] }], blend: .018 },
  ];
  let compared = 0;
  for (const { parts, blend } of cases) {
    const field = candidate.field.createPlushField(parts, blend);
    const expected = originalField(candidate.THREE, parts, blend);
    const points = [[0, 0, 0], ...parts.map(part => part.at), [1, 1, 1], [-1, -1, -1]];
    for (let i = 0; i < 2500; i++) points.push([
      Math.sin(i * 1.37) * .4, Math.cos(i * .79) * .3, Math.sin(i * 2.41) * .5,
    ]);
    const before = candidate.counts.hypot;
    for (const point of points) {
      assert(Object.is(field.value(...point), expected(...point)), '原公式Float64值精确一致');
      compared++;
    }
    assert(candidate.counts.hypot - before < points.length * parts.length * 2,
      '外部计数必须证明确实减少hypot，禁止仅加恒真条件');
  }

  for (const radii of [[1e12, 1e12, 1e12], [1e12, 1e11, 1e9]]) {
    const parts = [{ radius: radii, at: [0, 0, 0] }];
    const expected = originalField(candidate.THREE, parts, .014);
    const point = [2e12, 0, 0];
    assert(expected(...point) < 0, '巨型外点仍触发旧k1<1e-10负半径分支');
    assert(Object.is(candidate.field.createPlushField(parts, .014).value(...point), expected(...point)),
      '巨型及细长混合半径保留原负半径分支，不能套用外点几何下界');
  }

  const mutableParts = [{ radius: [1, 1, 1], at: [0, 0, 0] }];
  const mutableField = candidate.field.createPlushField(mutableParts, .014);
  const mutableReference = originalField(candidate.THREE, mutableParts, .014);
  mutableParts[0].radius.fill(.1);
  assert(Object.is(mutableField.value(.3, 0, 0), mutableReference(.3, 0, 0)),
    '创建后缩小共享半径须回退原公式，不能复用过期下界');
  mutableParts[0].radius.splice(0, 3, 1e12, 1e12, 1e12);
  assert(Object.is(mutableField.value(2e12, 0, 0), mutableReference(2e12, 0, 0)),
    '创建后改为巨型半径也保持旧k1分支');
  mutableParts[0].radius.fill(1);
  assert(Object.is(mutableField.value(.3, 0, 0), mutableReference(.3, 0, 0)),
    '恢复初始半径时结果仍与原公式一致');

  // 第二体积位于平滑带内，不能仅按硬并集阈值跳过。
  const blend = .014;
  const nearParts = [{ radius: [1, 1, 1], at: [-1, 0, 0] },
    { radius: [1, 1, 1], at: [-(1 + blend / 2), 0, 0] }];
  const referenceNear = originalField(candidate.THREE, nearParts, blend);
  assert(referenceNear(0, 0, 0) < 0, '原公式拒绝只看硬并集的错误剪枝负例');
  assert.notEqual(referenceNear(0, 0, 0), 0, '错误硬并集会返回0，真实oracle必须拒绝');
  const nearField = candidate.field.createPlushField(nearParts, blend);
  const wrongThreshold = await countedLoader(false, source => {
    const from = 'const limit = result + blend;';
    assert.equal(source.split(from).length - 1, 1, '只破坏真实候选的平滑带阈值');
    return source.replace(from, 'const limit = result;');
  });
  const wrongValue = wrongThreshold.field.createPlushField(nearParts, blend).value(0, 0, 0);
  assert.throws(() => assert(Object.is(wrongValue, referenceNear(0, 0, 0))),
    /AssertionError/, '独立原公式拒绝真实源码错误阈值负例');
  for (const delta of [-1e-13, -1e-15, 0, 1e-15, 1e-13]) {
    assert(Object.is(nearField.value(delta, 0, 0), referenceNear(delta, 0, 0)));
    const thresholdParts = [{ radius: [1, 1, 1], at: [-1, 0, 0] },
      { radius: [1, 1, 1], at: [-(1 + blend + delta), 0, 0] }];
    assert(Object.is(candidate.field.createPlushField(thresholdParts, blend).value(0, 0, 0),
      originalField(candidate.THREE, thresholdParts, blend)(0, 0, 0)), '剪枝阈值两侧保持原值');
  }

  const edgeCases = [
    { radius: [1e-200, 1e-200, 1e-200], at: [-1e-199, -1e-199, -1e-199] },
    { radius: [1e200, 1e200, 1e200], at: [0, 0, 0] },
    { radius: [0, .1, .1], at: [0, 0, 0] },
    { radius: [-.1, .1, .1], at: [0, 0, 0] },
    { radius: [Infinity, .1, .1], at: [0, 0, 0] },
    { radius: [NaN, .1, .1], at: [0, 0, 0] },
    { radius: [1e-150, 1, 1e-150], at: [0, 0, 0], turn: [.3, .2, .1] },
    { radius: [1e-140, 1, 1e-140], at: [0, 0, 0], turn: [.3, .2, .1] },
    { radius: [1e9, 1e9, 1e9], at: [0, 0, 0] },
  ];
  for (const part of edgeCases) for (const blend of [.014, 1e-220, 0, -.01, Infinity, NaN]) {
    const parts = [{ radius: [1, 1, 1], at: [-1, 0, 0] }, part];
    const field = candidate.field.createPlushField(parts, blend);
    const expected = originalField(candidate.THREE, parts, blend);
    for (const point of [[0, 0, 0], [1, 2, 3], [1e300, 1e300, 1e300], [Infinity, 0, 0], [NaN, 0, 0]])
      assert(Object.is(field.value(...point), expected(...point)), '非法/极端范围保持原行为，含NaN和负零');
  }
  const tinyParts = [{ radius: [1, 1, 1], at: [-1, 0, 0] }, edgeCases[0]];
  const tinyExpected = originalField(candidate.THREE, tinyParts, 1e-220)(0, 0, 0);
  assert(tinyExpected < 0 && tinyExpected !== 0,
    '原radius²下溢时distance为0，粗暴外部剪枝返回0的负例必须被拒绝');
  assert(Object.is(candidate.field.createPlushField(tinyParts, 1e-220).value(0, 0, 0), tinyExpected));

  const reference = await countedLoader(true);
  const results = [];
  for (const [kind, method] of [['pig', 'createSofaPigPlush'], ['dog', 'createSofaDogPlush']]) {
    const runs = [];
    for (const [mode, harness] of [['reference', reference], ['candidate', candidate]]) {
      const originalSurface = harness.field.createPlushSurface;
      let sampled;
      harness.field.createPlushSurface = (field, resolution = 76) => {
        // 此夹具隔离原椭球剪枝，仍逐点检查完整网格；有界表面采样由独立几何等价夹具验证。
        field.surfaceSamplingBounds = () => null;
        const values = new Float32Array(resolution ** 3);
        const raw = new Float64Array(resolution ** 3);
        let count = 0;
        const value = field.value;
        const before = harness.counts.hypot;
        field.value = (...args) => { const result = value(...args); raw[count] = result; values[count++] = -result; return result; };
        const started = performance.now();
        try { return originalSurface(field, resolution); }
        finally {
          sampled = { values, raw, count, hypot: harness.counts.hypot - before,
            surfaceMs: performance.now() - started };
          field.value = value;
        }
      };
      const started = performance.now();
      let model;
      try { model = harness.plush[method](); }
      finally { harness.field.createPlushSurface = originalSurface; }
      runs.push({ mode, model, snapshot: geometrySnapshot(model), ...sampled,
        totalMs: performance.now() - started });
    }
    const [baseline, optimized] = runs;
    assert.equal(baseline.count, 76 ** 3);
    assert.equal(optimized.count, baseline.count);
    assert(bytes(baseline.raw).equals(bytes(optimized.raw)), `${kind}完整Float64采样值字节一致`);
    assert(bytes(baseline.values).equals(bytes(optimized.values)), `${kind}完整Float32 MarchingCubes场字节一致`);
    assert.deepEqual(optimized.snapshot, baseline.snapshot,
      `${kind}最终全部position/normal/color/UV/index、drawRange、装配变换字节一致`);
    assert(optimized.hypot < baseline.hypot);
    const shell = baseline.model.children.find(mesh => mesh.name.endsWith('cloth-shell'));
    const shellGeometry = {
      name: shell.name,
      attributes: Object.fromEntries(['position', 'normal', 'uv'].map(name => {
        const array = shell.geometry.attributes[name].array;
        return [name, { type: array.constructor.name, length: array.length,
          sha256: createHash('sha256').update(bytes(array)).digest('hex') }];
      })),
      index: { type: shell.geometry.index.array.constructor.name, length: shell.geometry.index.array.length,
        sha256: createHash('sha256').update(bytes(shell.geometry.index.array)).digest('hex') },
    };
    results.push({ kind, fieldCalls: baseline.count, baselineHypot: baseline.hypot,
      candidateHypot: optimized.hypot, skippedVolumes: (baseline.hypot - optimized.hypot) / 2,
      baselineSurfaceMs: +baseline.surfaceMs.toFixed(3), candidateSurfaceMs: +optimized.surfaceMs.toFixed(3),
      baselineTotalMs: +baseline.totalMs.toFixed(3), candidateTotalMs: +optimized.totalMs.toFixed(3),
      meshesCompared: baseline.snapshot.length, shellGeometry });
  }
  assert.equal(fs.readFileSync(sourceFile, 'utf8').split(discardCall).length - 1, 1,
    '参考只撤销唯一剪枝调用，其余真实源码保持');
  console.log(JSON.stringify({ ok: true, environment: 'Node/Linux + 替代Canvas；外部hypot/场采样计数有开销；单次冷模型原版/候选对照，不代表Mac提速',
    exactBoundaryPoints: compared, results }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
