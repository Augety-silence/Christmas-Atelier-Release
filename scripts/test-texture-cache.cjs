const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const assert = require('node:assert/strict');
const THREE = require('three');
let strokes = 0;
const context = {
  fillRect() {
    strokes++;
  },
  beginPath() {},
  moveTo() {},
  lineTo() {},
  createImageData(width, height) {
    return { data: new Uint8ClampedArray(width * height * 4) };
  },
  putImageData() {
    strokes++;
  },
  bezierCurveTo() {},
  ellipse() {},
  stroke() {
    strokes++;
  },
};
const document = { createElement: () => ({ getContext: () => context }) };
const exportsObject = {};
const albedoModule = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/WoodAlbedo.ts','utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, { exports: albedoModule });
const code = ts.transpileModule(
  fs.readFileSync('src/lib/scene/materials.ts', 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS } },
).outputText;
vm.runInNewContext(code, {
  exports: exportsObject,
  require: name => name === './WoodAlbedo' ? albedoModule : THREE,
  document,
});
const first = exportsObject.surfaceTexture('bark');
const generated = strokes;
assert(generated > 22000);
const second = exportsObject.surfaceTexture('bark');
assert.equal(strokes, generated, '重复素材不重复生成纹理像素');
assert.notEqual(first, second);
assert.equal(first.source, second.source, '复用canvas素材源');
first.repeat.set(24, 24);
assert.equal(second.repeat.x, 2, '独立repeat设置不污染别的模型');
first.dispose();
assert.equal(
  second.source.data,
  first.source.data,
  '释放一个纹理不破坏其他素材源',
);
exportsObject.surfaceTexture('snow');
assert(strokes > generated, '不同材质仍有独立素材');
const lightWood = exportsObject.surfaceTexture('wood', 37);
const woodGenerated = strokes;
const sameWood = exportsObject.surfaceTexture('wood', 37);
assert.equal(strokes, woodGenerated, '浅木纹仅在CPU生成一次，逐帧不重画');
assert.equal(lightWood.source, sameWood.source);
assert.notEqual(lightWood.source, first.source, '室内浅木纹不使用树皮像素');
assert(woodGenerated - generated < 26000, '浅木生成保留有限素材预算');
console.log('纹理源缓存、独立repeat和资源释放验证通过');
