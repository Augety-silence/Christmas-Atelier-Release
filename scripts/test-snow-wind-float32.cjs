const assert = require('node:assert/strict'), fs = require('node:fs'), crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load } = await createSceneLoader();
  const { atmosphereAt } = load('src/lib/scene/cpuAtmosphere.ts');
  const sourcePath = 'src/lib/scene/AtmosphereParticles.ts', source = fs.readFileSync(sourcePath, 'utf8');
  assert(source.includes('t * 0.18 + (0.16 / 0.23) * (1.0 - cos(t * 0.23))'));
  assert(source.includes('(0.06 / 0.19) * (1.0 - cos(t * 0.19))'));
  const f = Math.fround, add = (a, b) => f(f(a) + f(b)), sub = (a, b) => f(f(a) - f(b));
  const mul = (a, b) => f(f(a) * f(b)), div = (a, b) => f(f(a) / f(b));
  const sample = time => {
    const t = f(time), phaseX = mul(t, .23), phaseZ = mul(t, .19);
    return { time: t, phaseX, phaseZ,
      x: add(mul(t, .18), mul(div(.16, .23), sub(1, f(Math.cos(phaseX))))),
      z: mul(div(.06, .19), sub(1, f(Math.cos(phaseZ)))) };
  };
  const bits = new Uint32Array(1), floats = new Float32Array(bits.buffer);
  const nextFloat = value => { floats[0] = value; bits[0]++; return floats[0]; };
  const timeUlp = nextFloat(36000) - 36000;
  assert.equal(timeUlp, .00390625);
  let maxTimeInputError = 0, maxXVsDouble = 0, maxZVsDouble = 0, samples = 0;
  const frameGroups = [];
  for (const hz of [30, 60, 120]) {
    const frames = [];
    for (let i = 0; i <= hz; i++) {
      const time = 36000 + i / hz, value = sample(time), double = atmosphereAt(time);
      assert(Object.values(value).every(Number.isFinite));
      assert(value.x >= .18 * value.time - .005 && value.x <= .18 * value.time + 2 * .16 / .23 + .005);
      assert(value.z >= 0 && value.z <= 2 * .06 / .19 + .000001);
      maxTimeInputError = Math.max(maxTimeInputError, Math.abs(value.time - time));
      maxXVsDouble = Math.max(maxXVsDouble, Math.abs(value.x - double.driftX));
      maxZVsDouble = Math.max(maxZVsDouble, Math.abs(value.z - double.driftZ));
      frames.push(value); samples++;
    }
    const steps = (key, a) => a.slice(1).map((value, i) => value[key] - a[i][key]);
    const timeSteps = steps('time', frames), xSteps = steps('x', frames), zSteps = steps('z', frames);
    assert(timeSteps.every(step => step > 0));
    frameGroups.push({ hz, n: frames.length, minTimeStep: Math.min(...timeSteps), maxTimeStep: Math.max(...timeSteps),
      minXStep: Math.min(...xSteps), maxXStep: Math.max(...xSteps), minZStep: Math.min(...zSteps), maxZStep: Math.max(...zSteps) });
  }
  assert(maxTimeInputError <= timeUlp / 2 + 1e-10);
  assert(maxXVsDouble < .005 && maxZVsDouble < .0005);
  const at36000 = sample(36000), xUlp = nextFloat(at36000.x) - at36000.x;
  assert(xUlp <= .00048828125);
  const report = { ok: true, source: sourcePath, sourceSha256: crypto.createHash('sha256').update(source).digest('hex'),
    longRunSeconds: 36000, samples, at36000, timeUlpSeconds: timeUlp, driftXUlpMeters: xUlp,
    maxTimeInputErrorSeconds: maxTimeInputError, maxXVsDoubleMeters: maxXVsDouble, maxZVsDoubleMeters: maxZVsDouble, frameGroups,
    scope: '按Float32逐算术操作和JS cos输出取整模拟shader宏观闭式，36000秒附近输入有限且量化在显式范围内。',
    limits: 'JS cos不是设备GLSL cos；这是Float32算术模型，双精度差值不是实测GPU误差或真实渲染器精度保证。原Cg的8图验证只适用于当时构建，不能回溯作为新build验收。' };
  fs.writeFileSync('docs/exploration/snow-wind-float32.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
