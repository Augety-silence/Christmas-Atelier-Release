const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript'), assert = require('node:assert/strict');
const parse = file => ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const reader = parse('src/components/MemoryPhotoReader.tsx'), viewer = parse('src/components/MemoryViewer.tsx');
function find(root, predicate) { let found; function visit(n) { if (predicate(n)) found = n; ts.forEachChild(n, visit); } visit(root); return found; }
function evaluate(source, context) { vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, context); }
const keyboard = find(reader, n => ts.isJsxAttribute(n) && n.name.text === 'onKeyDown').initializer.expression;
const navigation = { exports: {}, previous: 0, next: 0, zoom: 1, pans: 0 };
navigation.image = { current: { handleKeyDown(event) {
  if (navigation.zoom > 1 && event.key.startsWith('Arrow')) {
    event.preventDefault(); navigation.pans++;
  }
} } };
navigation.onPrevious = () => navigation.previous++;
navigation.onNext = () => navigation.next++;
evaluate(`export const keyboard = ${keyboard.getText(reader)};`, navigation);
const key = (name, extra = {}) => ({ key: name, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...extra });
navigation.exports.keyboard(key('ArrowRight')); navigation.exports.keyboard(key('ArrowLeft'));
assert.equal(navigation.next, 1); assert.equal(navigation.previous, 1);
for (const extra of [{ defaultPrevented: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
  navigation.exports.keyboard(key('ArrowRight', extra));
}
assert.equal(navigation.next, 1, '图片已消费的方向键只平移，不再切换照片；组合键保持原用途');
navigation.zoom = 1.4;
navigation.exports.keyboard(key('ArrowRight')); navigation.exports.keyboard(key('ArrowLeft'));
assert.equal(navigation.next, 1, '焦点留在放大按钮或返回按钮时，缩放后的方向键也不切换照片');
assert.equal(navigation.previous, 1);
assert.equal(navigation.pans, 2, '缩放后的方向键交由图片处理');
navigation.zoom = 1;
navigation.exports.keyboard(key('Escape')); assert.equal(navigation.previous, 1);
navigation.onNext = undefined; navigation.exports.keyboard(key('ArrowRight'));
assert.equal(navigation.next, 1, '最后一张没有后续照片时不越界');
const swipe = find(reader, n => ts.isJsxAttribute(n) && n.name.text === 'onSwipe').initializer.expression;
evaluate(`export const swipe = ${swipe.getText(reader)};`, navigation);
navigation.onNext = () => navigation.next++;
navigation.exports.swipe(1); navigation.exports.swipe(-1);
assert.equal(navigation.next, 2); assert.equal(navigation.previous, 2, '真实横滑方向映射前后照片');
navigation.onNext = undefined; navigation.exports.swipe(1);
assert.equal(navigation.next, 2, '最后一张横滑不越界');
const albumAPI = { exports: {} };
evaluate(fs.readFileSync('src/lib/scene/albumSpreads.ts', 'utf8'), albumAPI);
const photos = Array.from({ length: 50 }, (_, i) => ({ id: `memory-${i + 1}` }));
const selected = [], state = { exports: {}, enlarged: photos[27], spreads: albumAPI.exports.albumSpreads(photos),
  albumSpreadIndex: albumAPI.exports.albumSpreadIndex, onSelect: id => selected.push(id), setEnlarged: value => { state.enlarged = value; } };
const returnToAlbum = find(viewer, n => ts.isVariableDeclaration(n) && n.name.getText(viewer) === 'returnToAlbum').initializer;
evaluate(`export const returnToAlbum = ${returnToAlbum.getText(viewer)};`, state);
state.exports.returnToAlbum(); assert.deepEqual(selected, ['memory-27']); assert.equal(state.enlarged, null);
state.enlarged = photos[28]; state.exports.returnToAlbum(); assert.deepEqual(selected, ['memory-27', 'memory-29']);
state.enlarged = photos[49]; state.exports.returnToAlbum(); assert.equal(selected.at(-1), 'memory-49');
state.enlarged = { id: 'missing' }; state.exports.returnToAlbum(); assert.equal(selected.length, 3);
assert.equal(state.enlarged, null, '缺失照片仍能返回相册，不修改原选择');
const cancel = find(viewer, n => ts.isJsxAttribute(n) && n.name.text === 'onCancel').initializer.expression;
let closes = 0; state.onClose = () => closes++; state.returnToAlbum = state.exports.returnToAlbum;
evaluate(`export const cancel = ${cancel.getText(viewer)};`, state);
state.enlarged = photos[27]; const event = { prevented: false, preventDefault() { this.prevented = true; } };
state.exports.cancel(event); assert(event.prevented); assert.equal(closes, 0); assert.equal(state.enlarged, null);
state.exports.cancel(event); assert.equal(closes, 1, 'Esc先返回照片所属双页，再关闭相册');
console.log('真实原图组件方向键隔离、组合键/首尾边界、右页与跨组返回及两层Esc通过；缩放拖动由真实ImageDetail专项覆盖。');
