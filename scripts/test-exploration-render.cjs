const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
const THREE = require('three');
function load(path, dependencies = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText, {exports, Float32Array, Array, Math, Number,
    require: name => dependencies[name] ?? THREE});
  return exports;
}
const {FrameHealth} = load('src/lib/scene/FrameHealth.ts');
const health = new FrameHealth();
for (let i = 0; i < 240; i++) health.sample(i < 228 ? 16.7 : 33.3);
assert.equal(health.snapshot().samples, 240);
const {RenderBudget} = load('src/lib/scene/renderBudget.ts');
const budget = new RenderBudget();
budget.sample(55, 2001); budget.sample(55, 4002);
assert(budget.quality < 1, '持续慢帧才降低分辨率');
const reducedQuality = budget.quality;
for (let i=3; i<=7; i++) budget.sample(16.7, i * 2001);
assert.equal(budget.quality, reducedQuality, '恢复同样受冷却和连续稳定窗口约束');
for (let i=8; i<=25; i++) budget.sample(16.7, i * 2001);
assert.equal(budget.quality, 1, '初始化卡顿后可渐进恢复原清晰度');
assert(Math.abs(health.snapshot().p50 - 16.7) < .001);
assert(Math.abs(health.snapshot().p99 - 33.3) < .001);
assert.equal(health.snapshot().longFrames, 12);
health.sample(1100);
assert.equal(health.snapshot().longFrames, 13, '不能丢弃真实长卡顿');
for (let i = 0; i < 300; i++) health.sample(16.7);
assert.equal(health.snapshot().longFrames, 0, '旧样本被有界环形缓冲淘汰');
health.sample(NaN); health.sample(Infinity); health.sample(-1);
assert.equal(health.snapshot().samples, 240);
const {AtmosphereParticles} = load('src/lib/scene/AtmosphereParticles.ts', {
  './materials': { randomSource: seed => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) }
});
const scene = new THREE.Scene(), upper = new THREE.Group(), lower = new THREE.Group();
const particles = new AtmosphereParticles(scene, upper, lower);
const originals = [particles.exterior, particles.interior, particles.basement].map(p=>({
  array:p.geometry.attributes.position.array.slice(), version:p.geometry.attributes.position.version
}));
particles.update(36000, 0, 50, false, true);
assert.equal(particles.exterior.geometry.drawRange.count, 1600);
assert(particles.exterior.visible && !particles.interior.visible && !particles.basement.visible);
particles.update(36001, 1, 50, true, true);
assert(!particles.exterior.visible && particles.interior.visible && !particles.basement.visible);
assert.equal(particles.interior.material.uniforms.time.value, 36000, '减少动态冻结当下相位，不回到零');
particles.update(36002, 2, 100, false, true);
assert(particles.basement.visible && !particles.interior.visible);
particles.resize(864);
for (const [i,p] of [particles.exterior,particles.interior,particles.basement].entries()) {
  assert.deepEqual(p.geometry.attributes.position.array, originals[i].array, '十小时轨迹不改顶点缓冲');
  assert.equal(p.geometry.attributes.position.version, originals[i].version, '无每帧GPU上传');
  assert.equal(p.material.uniforms.viewportHeight.value, 864);
  assert.equal(p.material.depthWrite, false);
}
particles.update(NaN, 0, NaN, false, false);
assert(!particles.exterior.visible && !particles.interior.visible && !particles.basement.visible);
console.log('有界帧分位/真实长卡顿/稳帧画质恢复、GPU粒子层级/减少动态/十小时固定缓冲/软件回退通过。');
