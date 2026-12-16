const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { performance } = require('node:perf_hooks');
const exported = {};
vm.runInNewContext(
  ts.transpileModule(
    fs.readFileSync('src/lib/scene/cpuAtmosphere.ts', 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText,
  { exports: exported },
);
const { CpuSnow, atmosphereAt } = exported;
const count = 1600;
const origin = Float32Array.from({ length: count * 3 }, (_, index) =>
  index % 3 === 1 ? (index % 1599) / 100 : (index % 3000) / 100 - 15,
);
const simulation = new CpuSnow(origin);
const sixty = new Float32Array(origin.length);
const thirty = new Float32Array(origin.length);
for (let frame = 0; frame <= 720; frame++)
  simulation.update(sixty, count, frame / 60);
for (let frame = 0; frame <= 360; frame++)
  simulation.update(thirty, count, frame / 30);
assert.deepEqual(sixty, thirty, '30与60FPS的同一时刻轨迹一致');
simulation.update(thirty, count, 36000);
for (let index = 0; index < thirty.length; index++) {
  assert(Number.isFinite(thirty[index]));
  assert(
    index % 3 === 1
      ? thirty[index] >= 0 && thirty[index] < 16
      : Math.abs(thirty[index]) <= 16,
    '持续模拟不漂出雪场边界',
  );
}
simulation.update(thirty, 30, 12);
for (let index = 0; index < 90; index++)
  assert.equal(thirty[index], sixty[index], '改变数量不打乱轨迹');
simulation.update(thirty, count, 12, true);
for (let index = 0; index < origin.length; index++)
  assert(
    Math.abs(thirty[index] - origin[index]) < 1e-5,
    '减少动态效果时回到静止位置',
  );
const fixed = new Float32Array(90);
simulation.update(fixed, 100000, 2);
assert([...fixed].every(Number.isFinite), '写入范围以目标缓冲区为准');
const staticSimulation = new CpuSnow(origin);
const staticPositions = new Float32Array(origin.length);
let staticUploads = 0;
for (let frame = 0; frame <= 600; frame++)
  if (staticSimulation.update(staticPositions, count, frame / 60, true))
    staticUploads++;
assert.equal(staticUploads, 1, '600个静止帧只请求首次缓冲区上传');
assert.equal(
  staticSimulation.update(staticPositions, count, 11),
  true,
  '恢复动态立刻写入当前绝对时间，避免雪花追赶补帧',
);
assert.equal(staticSimulation.update(staticPositions, count, 11), false);
const largerPositions = new Float32Array(origin.length);
assert.equal(staticSimulation.update(largerPositions, 30, 11), true);
assert.equal(staticSimulation.update(largerPositions, count, 11), true);
assert.deepEqual(largerPositions, staticPositions, '换目标及恢复数量不丢失雪花');
assert.equal(staticSimulation.update(largerPositions, 0, 12), false);
assert.equal(staticSimulation.update(largerPositions, NaN, 12), false);
assert.equal(staticSimulation.update(largerPositions, Infinity, 12), true);
assert([...largerPositions].every(Number.isFinite));
for (let time = 0; time <= 100; time += 0.1) {
  const current = atmosphereAt(time);
  const next = atmosphereAt(time + 0.016);
  assert(
    current.fireGlow >= 0.96 && current.fireGlow <= 1.04,
    '火光变化保持轻柔',
  );
  assert(
    Math.abs(current.fireGlow - next.fireGlow) < 0.002,
    '连续火光无逐帧随机闪烁',
  );
  const epsilon = 0.001;
  assert(
    Math.abs(
      (atmosphereAt(time + epsilon).driftX - current.driftX) / epsilon -
        current.windX,
    ) < 0.001,
    '雪的位移与烟的瞬时风速使用同一风场',
  );
}
const started = performance.now();
for (let frame = 0; frame < 600; frame++)
  simulation.update(sixty, count, frame / 60);
console.log(
  `CPU雪场：同时间轨迹、缓冲区边界、连续风火验证通过；600个静止帧重复上传0次，恢复动态/数量/目标可正确写入；本机1600点采样平均${((performance.now() - started) / 600).toFixed(3)}ms（非跨设备帧率）。`,
);
