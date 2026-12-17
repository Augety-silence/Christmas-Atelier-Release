const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const THREE = require('three');
const api = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/CaptureAntialias.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: api, require: () => THREE });

function fixture(options = {}) {
  const calls = [], disposals = [0, 0];
  const gl = { RENDERBUFFER: 36161, SAMPLES: 32937, RGBA16F: 34842, RGBA8: 32856,
    DEPTH_COMPONENT24: 33190, isContextLost: () => !!options.lost,
    getInternalformatParameter(target, format, parameter) {
      assert.equal(target, this.RENDERBUFFER); assert.equal(parameter, this.SAMPLES);
      calls.push(format);
      return new Int32Array(format === this.DEPTH_COMPONENT24
        ? options.depth ?? [8, 4, 2] : options.color ?? [8, 4, 2]);
    } };
  const targets = [0, 1].map(index => {
    const target = new THREE.WebGLRenderTarget(1920, 1080, { type: options.type ?? THREE.HalfFloatType });
    target.samples = options.previous?.[index] ?? 0;
    target.addEventListener('dispose', () => {
      disposals[index]++;
      if (index === options.failIndex && disposals[index] === 1) throw Error('allocation-failed');
    });
    return target;
  });
  return { calls, disposals, gl, targets, renderer: { getContext: () => options.webgl1 ? {} : gl },
    composer: { renderTarget1: targets[0], renderTarget2: targets[1] } };
}
for (const type of [THREE.HalfFloatType, THREE.UnsignedByteType]) {
  const f = fixture({ type }), textures = f.targets.map(t => t.texture);
  const release = api.holdCaptureAntialias(f.renderer, f.composer, false);
  assert.deepEqual(f.targets.map(t => t.samples), [2, 2]);
  assert.equal(f.calls[0], type === THREE.HalfFloatType ? f.gl.RGBA16F : f.gl.RGBA8);
  assert.deepEqual(f.calls, [f.calls[0], f.gl.DEPTH_COMPONENT24]);
  assert.deepEqual(f.disposals, [1, 1]);
  release(); release();
  assert.deepEqual(f.targets.map(t => t.samples), [0, 0]);
  assert.deepEqual(f.disposals, [2, 2]);
  f.targets.forEach((t, i) => assert.equal(t.texture, textures[i], '保留原纹理身份'));
}
for (const options of [{ software: true }, { lost: true }, { webgl1: true },
  { color: [8, 4] }, { depth: [8, 4] }, { color: [] }, { type: THREE.FloatType }]) {
  const f = fixture(options);
  const release = api.holdCaptureAntialias(f.renderer, f.composer, !!options.software);
  release(); release();
  assert.deepEqual(f.targets.map(t => t.samples), [0, 0]);
  assert.deepEqual(f.disposals, [0, 0], '不支持的真实颜色或深度格式保持原目标');
}
const retained = fixture({ previous: [4, 8] });
api.holdCaptureAntialias(retained.renderer, retained.composer, false)();
assert.deepEqual(retained.targets.map(t => t.samples), [4, 8], '归还各目标的原值');
const existing = fixture({ previous: [2, 2] });
api.holdCaptureAntialias(existing.renderer, existing.composer, false)();
assert.deepEqual(existing.disposals, [0, 0], '已有双采样不重新分配');
for (const failIndex of [0, 1]) {
  const f = fixture({ failIndex });
  assert.throws(() => api.holdCaptureAntialias(f.renderer, f.composer, false), /allocation-failed/);
  assert.deepEqual(f.targets.map(t => t.samples), [0, 0], '部分分配失败恢复两个原值');
}
console.log(JSON.stringify({ ok: true, formats: 2, fallbackCases: 7, rollbackCases: 2,
  originalSamplesRestored: true, releaseIdempotent: true, textureIdentityRetained: true }));
