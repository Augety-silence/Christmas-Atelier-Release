const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

// 与上一版本逐像素公式独立比较，另统计实际生产模块的三角函数调用。
function reference(pixels, size, rand) {
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * Math.PI * 2, v = y / size * Math.PI * 2;
    const pores = Math.sin(u * 67 + Math.sin(v * 3) * .7) * (.65 + .25 * Math.cos(v * 11));
    const fiber = Math.sin(u * 31 + Math.sin(v * 2) * .4), noise = rand() - .5;
    const i = (y * size + x) * 4;
    pixels[i] = Math.round(128 + pores * 12 + fiber * 4 + noise * 5);
    pixels[i + 1] = Math.round(235 + fiber * 3 + noise * 3);
    pixels[i + 2] = 128; pixels[i + 3] = 255;
  }
}
function random() {
  let value = 947, calls = 0;
  const next = () => {
    calls++; value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
  next.calls = () => calls; return next;
}
const counted = Object.create(Math), exportsModule = {};
let sin = 0, cos = 0;
counted.sin = value => { sin++; return Math.sin(value); };
counted.cos = value => { cos++; return Math.cos(value); };
const source = ts.transpileModule(fs.readFileSync('src/lib/scene/WoodMicroSurface.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
vm.runInNewContext(source, { exports: exportsModule, Math: counted });
assert.equal(typeof exportsModule.fillWoodMicroSurfacePixels, 'function');
const reports = [];
for (const size of [1, 7, 64, 256]) {
  const before = new Uint8ClampedArray(size * size * 4), after = before.slice();
  const priorRandom = random(), nextRandom = random(); sin = cos = 0;
  reference(before, size, priorRandom);
  exportsModule.fillWoodMicroSurfacePixels(after, size, nextRandom);
  assert.deepEqual(after, before, '颜色、导管高度、蜡膜粗糙度和透明度逐字节一致');
  assert.equal(priorRandom.calls(), size * size); assert.equal(nextRandom.calls(), size * size);
  assert.equal(sin, 2 * size * size + 2 * size); assert.equal(cos, size);
  reports.push({ size, identicalBytes: after.length, trigCallsBefore: 5 * size * size, trigCallsAfter: sin + cos });
}
console.log(JSON.stringify({ reports, gpuChanges: 0, textureChanges: 0 }));
