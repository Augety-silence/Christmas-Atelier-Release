const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript');
(async () => {
  const { Vector2 } = await import('three');
  const { UnrealBloomPass } = await import('three/examples/jsm/postprocessing/UnrealBloomPass.js');
  const exports = {}; vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/SceneBloomGaussian.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports });
  const pass = new UnrealBloomPass(new Vector2(1600, 900), .3, .4, 1.4);
  const linear = (values, x) => { x = Math.max(0, Math.min(values.length - 1, x)); const i = Math.floor(x), t = x - i; return values[i] * (1 - t) + values[Math.min(i + 1, values.length - 1)] * t; };
  const raw = (values, center, weights, step = 1) => {
    let value = linear(values, center) * weights[0], sum = weights[0];
    for (let i = 1; i < weights.length; i++) { value += (linear(values, center + i * step) + linear(values, center - i * step)) * weights[i]; sum += 2 * weights[i]; }
    return value / sum;
  };
  const paired = (values, center, weights, step = 1) => {
    let value = linear(values, center) * weights[0], sum = weights[0];
    for (let i = 1; i < weights.length; i += 2) { const weight = weights[i] + weights[i + 1], offset = (i * weights[i] + (i + 1) * weights[i + 1]) / weight;
      value += (linear(values, center + offset * step) + linear(values, center - offset * step)) * weight; sum += 2 * weight; }
    return value / sum;
  };
  const patterns = [Array(47).fill(64), Array.from({ length: 47 }, (_, i) => i === 23 ? 64 : 0), Array.from({ length: 47 }, (_, i) => i % 2 ? 0 : 24), Array.from({ length: 47 }, (_, i) => (Math.sin(i * 17.4) + 1) * 32), Array.from({ length: 47 }, (_, i) => i > 23 ? 1 : 0)];
  let checks = 0, maximumError = 0, downsampleNegative = 0;
  const fetches = [];
  for (const material of pass.separableBlurMaterials) {
    const original = material.fragmentShader, optimized = exports.pairVerticalGaussianSamples(original);
    assert(optimized.includes('if (direction.y > 0.5)') && optimized.includes('pairedGaussianOffsets[i]') && optimized.includes(original.match(/for\( int i = 1[\s\S]*?\n\s*\}/)[0]));
    const weights = material.uniforms.gaussianCoefficients.value;
    assert(weights.length % 2 === 1, '五级奇数核全部完整配对');
    const pairs = exports.verticalGaussianPairs(weights);
    assert.equal(pairs.weights.length, (weights.length - 1) / 2);
    pairs.offsets.forEach((offset, i) => assert(offset > i * 2 + 1 && offset < i * 2 + 2));
    pairs.weights.forEach((weight, i) => assert.equal(weight, Math.fround(weights[i * 2 + 1]) + Math.fround(weights[i * 2 + 2])));
    fetches.push({ radius: weights.length, original: weights.length * 2 - 1, verticalPaired: weights.length });
    for (const pattern of patterns) for (let center = 0; center < pattern.length; center++) {
      maximumError = Math.max(maximumError, Math.abs(raw(pattern, center, weights) - paired(pattern, center, weights))); checks++;
      downsampleNegative = Math.max(downsampleNegative, Math.abs(raw(pattern, center + .5, weights, 2) - paired(pattern, center + .5, weights, 2)));
    }
  }
  assert(maximumError < 1e-10, '含HDR、单像素亮边与边界钳制的等尺寸卷积相等');
  assert(downsampleNegative > .1, '真实2倍缩小时不能错误合并，横向保留原分支');
  pass.dispose();
  console.log(JSON.stringify({ pixelComparisons: checks, maximumError, downsampleNegative, fetches, addedPasses: 0, addedTargets: 0 }));
})().catch(error => { console.error(error); process.exitCode = 1; });
