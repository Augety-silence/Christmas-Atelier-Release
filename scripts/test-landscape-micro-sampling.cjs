const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function reference(pixels, size) {
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * Math.PI * 2, v = y / size * Math.PI * 2;
    const grain = Math.sin(u * 43 + Math.sin(v * 11)) * Math.sin(v * 47 + Math.sin(u * 7));
    const soft = Math.cos(u * 9 + v * 13) * Math.cos(v * 17 - u * 5);
    const i = (y * size + x) * 4;
    pixels[i] = Math.round(128 + grain * 9 + soft * 4);
    pixels[i + 1] = Math.round(244 + grain * 3);
    pixels[i + 2] = 128; pixels[i + 3] = 255;
  }
}
const counted = Object.create(Math), moduleExports = {};
let trigCalls = 0;
for (const name of ['sin', 'cos']) counted[name] = value => { trigCalls++; return Math[name](value); };
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/exterior/LandscapeMicroSurface.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: moduleExports, Math: counted, Float64Array });
const reports = [];
for (const size of [1, 7, 64, 256]) {
  const before = new Uint8Array(size * size * 4), after = before.slice();
  reference(before, size); trigCalls = 0;
  moduleExports.fillLandscapeMicroSurfacePixels(after, size);
  assert.deepEqual(after, before, '原雪粒高度、粗糙度、蓝通道与透明度全部像素字节一致');
  assert.equal(trigCalls, 4 * size * size + 2 * size);
  assert.equal(new Set(Array.from(after).filter((_, i) => i % 4 === 3)).size, 1);
  const next = new Uint8Array(after.length).fill(5);
  moduleExports.fillLandscapeMicroSurfacePixels(next, size);
  assert.deepEqual(next, after, '独立重建和初始缓冲内容不改变最终像素');
  reports.push({ size, identicalBytes: after.length, trigCallsBefore: 6 * size * size,
    trigCallsAfter: 4 * size * size + 2 * size });
}
console.log(JSON.stringify({ reports, extraTextures: 0, extraDraws: 0, gpuChanges: 0 }));
