const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

(async () => {
  const modules = new Map();
  for (const name of ['three/examples/jsm/postprocessing/ShaderPass.js'])
    modules.set(name, await import(name));
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      fs.readFileSync('src/lib/scene/SceneDefocus.ts', 'utf8'),
      { compilerOptions: { module: ts.ModuleKind.CommonJS } },
    ).outputText,
    {
      exports,
      require: name => modules.get(name),
    },
  );
  const defocus = new exports.SceneDefocus();
  assert(!defocus.horizontal.enabled && !defocus.vertical.enabled);
  defocus.resize(1920, 1080);
  for (const [pass, axis, pixels] of [
    [defocus.horizontal, 'h', 1920],
    [defocus.vertical, 'v', 1080],
  ]) {
    assert(Math.abs(pass.uniforms[axis].value * pixels - 1) < 1e-8,
      '以实际颜色缓冲的一个像素连续采样');
    const fetches = [...pass.material.fragmentShader.matchAll(
      /vUv \+ direction \* (-?\d+\.\d+) \) \* (0\.\d+);/g,
    )].map(match => ({ offset: Number(match[1]), weight: Number(match[2]) }));
    assert.equal(fetches.length, axis === 'h' ? 25 : 13,
      '水平隔离全部异常输入，垂直等尺寸有限输入合并相邻读取');
    // 依据真实着色器采样常量展开线性过滤，继续核对原25像素响应。
    const kernel = new Map();
    for (const sample of fetches) {
      const low = Math.floor(sample.offset), part = sample.offset - low;
      kernel.set(low, (kernel.get(low) || 0) + sample.weight * (1 - part));
      if (part) kernel.set(low + 1, (kernel.get(low + 1) || 0) + sample.weight * part);
    }
    const samples = [...kernel].sort((a, b) => a[0] - b[0]).map(([offset, weight]) => ({ offset, weight }));
    const weights = samples.map(sample => sample.weight);
    assert.equal(weights.length, 25, '两轴均使用连续25采样');
    assert.deepEqual(samples.map(sample => sample.offset), Array.from({ length: 25 }, (_, i) => i - 12));
    assert(
      Math.abs(weights.reduce((sum, weight) => sum + weight, 0) - 1) < 1e-12,
      '亮度保持，背景不会因模糊变黑',
    );
    const expected = Array.from({ length: 25 }, (_, i) => Math.exp(-((i - 12) ** 2) / 128));
    const sum = expected.reduce((a, b) => a + b, 0);
    weights.forEach((weight, i) => assert(Math.abs(weight - expected[i] / sum) < 1e-12,
      '配对仍保持原sigma8高斯权重，不能通过改变柔化宽度减少读取'));
    assert(
      !pass.material.fragmentShader.includes('toneMapping'),
      '在最终色调映射前处理线性场景',
    );
    // 用真实shader常量卷积单像素亮线，验证其像素响应而非仅镜像代码结构。
    // 旧的每3px九采样会在±12px内留下0像素空洞，产生三倍条带。
    const response = x => samples.reduce((sum, sample) =>
      sum + (x + sample.offset === 0 ? sample.weight : 0), 0);
    for (let x = -12; x <= 12; x++) assert(response(x) > 0,
      `一像素亮线的柔化覆盖不得有采样空洞：${x}`);
    for (let x = 1; x <= 12; x++) {
      assert(response(x) < response(x - 1), '亮线两侧连续衰减，不能出现重复亮条');
      assert(Math.abs(response(x) - response(-x)) < 1e-12, '柔化对称');
    }
    assert.equal(response(13), 0, '范围仍限制在原±12px');
    const oldOffsets = Array.from({ length: 9 }, (_, i) => (i - 4) * 3);
    assert(!oldOffsets.includes(1), '旧稀疏采样会漏掉与亮线相邻的像素');
    const shader = pass.material.fragmentShader;
    assert.equal((shader.match(/sum \+= safeTexel\(/g) || []).length, fetches.length,
      '每次实际读取仍有非有限保护；水平25输入先建立有限的垂直源');
    for (const channel of ['r', 'g', 'b', 'a'])
      assert(shader.includes(`if (!(texel.${channel} >= 0.0)) texel.${channel} = 0.0;`));
    assert(shader.includes('return min( texel, vec4( 64.0 ) );'));
    const sanitize = value => Math.min(value >= 0 ? value : 0, 64);
    for (const value of [NaN, Infinity, -Infinity, -1, 0, .2, 1.4, 24, 1e10])
      assert(Number.isFinite(sanitize(value)));
    assert.equal(sanitize(24), 24, '正常HDR暖光不压到0–1');
    // 用真实25tap权重在二维图像执行两轴卷积，单个NaN会污染625个像素。
    // 输入隔离须使NaN/Inf均保持局部、有限，正常恒定HDR仍亮度守恒。
    const width = 48;
    const convolution = (input, horizontal, guard) => {
      const output = new Float64Array(width * width);
      for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) {
        let sum = 0;
        for (const sample of samples) {
          const sx = horizontal ? Math.min(width - 1, Math.max(0, x + sample.offset)) : x;
          const sy = horizontal ? y : Math.min(width - 1, Math.max(0, y + sample.offset));
          const value = input[sy * width + sx];
          sum += (guard ? sanitize(value) : value) * sample.weight;
        }
        output[y * width + x] = sum;
      }
      return output;
    };
    const image = new Float64Array(width * width).fill(24);
    const uniform = convolution(convolution(image, true, true), false, true);
    assert(uniform.every(value => Math.abs(value - 24) < 1e-10), '正常HDR二维卷积亮度守恒');
    for (const abnormal of [NaN, Infinity, -Infinity]) {
      const damaged = new Float64Array(image); damaged[24 * width + 24] = abnormal;
      const output = convolution(convolution(damaged, true, true), false, true);
      assert(output.every(value => Number.isFinite(value) && value >= 0 && value <= 64),
        '单个非有限源像素不会扩散成黑色点阵');
      assert(Math.abs(output[0] - 24) < 1e-10, '异常像素不影响范围外HDR');
    }
    const damaged = new Float64Array(image); damaged[24 * width + 24] = NaN;
    const unsafe = convolution(convolution(damaged, true, false), false, false);
    assert.equal(unsafe.filter(value => !Number.isFinite(value)).length, 625,
      '未隔离的一个NaN确实会在两轴传播，回归检查覆盖此故障');
  }
  defocus.resize(0, 0);
  assert.equal(defocus.horizontal.uniforms.h.value, 1);
  assert.equal(defocus.vertical.uniforms.v.value, 1);
  defocus.setActive(true);
  assert(defocus.horizontal.enabled && defocus.vertical.enabled);
  defocus.setActive(false);
  let disposed = 0;
  for (const pass of [defocus.horizontal, defocus.vertical])
    pass.material.addEventListener('dispose', () => disposed++);
  defocus.dispose();
  assert.equal(disposed, 2, '两pass材质均释放，没有新增缓冲');
  console.log('背景连续Gaussian、亮线无重复条带、NaN/Inf输入防扩散、HDR亮度守恒、真实像素尺度、开关和释放通过。');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
