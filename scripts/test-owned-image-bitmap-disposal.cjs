const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript');
const THREE = require('three');

// 真正执行资源释放模块；位图替身检查close所有权，真实浏览器另测width归零。
class Bitmap {
  constructor() { this.width = this.height = 512; this.closes = 0; }
  close() { this.closes++; this.width = this.height = 0; }
}
const source = fs.readFileSync('src/lib/scene/materials.ts', 'utf8');
function moduleFrom(text, withBitmaps = true) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(text, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: () => THREE, ImageBitmap: withBitmaps ? Bitmap : undefined });
  return exports;
}
const ast = ts.createSourceFile('materials.ts', source, ts.ScriptTarget.Latest, true);
let closing;
function visit(node) {
  if (ts.isIfStatement(node) && node.expression.getText(ast).startsWith('options.closeImageBitmaps')) closing = node;
  ts.forEachChild(node, visit);
}
visit(ast); assert(closing, '负例仅撤销真实位图关闭分支');
const old = moduleFrom(source.slice(0, closing.getStart(ast)) + source.slice(closing.end));
const current = moduleFrom(source);
function fixture() {
  const root = new THREE.Group(), bitmap = new Bitmap();
  const first = new THREE.Texture(bitmap), second = first.clone();
  const canvas = { width: 16, height: 16, close() { throw Error('不能关闭普通Canvas/图像'); } };
  const canvasTexture = new THREE.Texture(canvas);
  const material = new THREE.MeshStandardMaterial({ map: first, emissiveMap: second, bumpMap: canvasTexture });
  const geometry = new THREE.BoxGeometry();
  root.add(new THREE.Mesh(geometry, material), new THREE.Mesh(geometry, material));
  const disposals = { textures: 0, materials: 0, geometries: 0 };
  for (const texture of [first, second, canvasTexture]) texture.addEventListener('dispose', () => disposals.textures++);
  material.addEventListener('dispose', () => disposals.materials++);
  geometry.addEventListener('dispose', () => disposals.geometries++);
  return { root, bitmap, disposals };
}
const baseline = fixture(); old.disposeObject(baseline.root, [], { closeImageBitmaps: true });
assert.deepEqual(baseline.disposals, { textures: 3, materials: 1, geometries: 1 });
assert.equal(baseline.bitmap.closes, 0, '旧资源释放确实没有关闭解码图像');
const owned = fixture(); current.disposeObject(owned.root, [], { closeImageBitmaps: true });
assert.deepEqual(owned.disposals, { textures: 3, materials: 1, geometries: 1 });
assert.equal(owned.bitmap.closes, 1, '多纹理/网格共享的位图恰好关闭一次');
assert.equal(owned.bitmap.width, 0);
current.disposeObject(owned.root, [], { closeImageBitmaps: true });
assert.equal(owned.bitmap.closes, 1, '多次释放不会重复关闭已释放位图');
const borrowed = fixture(); current.disposeObject(borrowed.root);
assert.equal(borrowed.bitmap.closes, 0, '局部释放保留借用位图');
current.disposeObject(borrowed.root, [], { closeImageBitmaps: true });
assert.equal(borrowed.bitmap.closes, 1, '随后拥有者释放时关闭图像');
const noBitmapAPI = fixture(); moduleFrom(source, false).disposeObject(noBitmapAPI.root, [], { closeImageBitmaps: true });
assert.equal(noBitmapAPI.bitmap.closes, 0, '没有ImageBitmap API时保留原资源释放');
for (const file of ['src/lib/scene/engine.ts', 'src/lib/scene/home/HomeFurnishings.ts', 'src/lib/scene/ImportedGiftAssets.ts'])
  assert(fs.readFileSync(file, 'utf8').includes('{ closeImageBitmaps: true }'), `${file} 明确声明解码图像所有权`);
console.log(JSON.stringify({ old: { bitmapCloses: 0, gpuTexturesDisposed: 3 },
  owned: { bitmapCloses: owned.bitmap.closes, width: owned.bitmap.width, sharedTextures: 2 },
  borrowedPreservedUntilOwnerDisposal: true, canvasUnchanged: true, noBitmapAPISupported: true }, null, 2));
