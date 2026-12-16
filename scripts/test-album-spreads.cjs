const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const compiled = ts.transpileModule(fs.readFileSync('src/lib/scene/albumSpreads.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const api = {};
vm.runInNewContext(compiled, { exports: api, Date });
const record = (number, extra = {}) => ({ id: `photo-${number}`, name: '', src: `${number}.jpg`, example: false, ...extra });
const records = Array.from({ length: 36 }, (_, i) => record(i + 1));
const spreads = api.albumSpreads(records);
const photoIds = list => Array.from(list).flatMap(spread => [spread.left, spread.right].filter(Boolean).map(photo => photo.id));
assert.equal(spreads.length, 18, '36 张照片固定 18 组');
assert.deepEqual(photoIds(spreads), records.map(photo => photo.id), '每张照片顺序不变、无漏无重');
assert.deepEqual(Array.from(spreads, api.albumSpreadRange), Array.from({ length: 18 }, (_, i) => `${i * 2 + 1}–${i * 2 + 2}`));
for (let index = 0; index < spreads.length; index++) {
  const spread = spreads[index];
  assert.equal(api.albumSpreadIndex(spreads, spread.left.id), index);
  assert.equal(api.albumSpreadIndex(spreads, spread.right.id), index, '右页缩略图固定进入同一组');
  assert.equal(api.albumSpreadTarget(spreads, index, 1), spreads[index + 1] ?? null);
  assert.equal(api.albumSpreadTarget(spreads, index, -1), spreads[index - 1] ?? null);
}
const visited = [];
let cursor = spreads[0];
while (cursor) {
  visited.push(cursor);
  cursor = api.albumSpreadTarget(spreads, spreads.indexOf(cursor), 1);
}
assert.deepEqual(photoIds(visited), records.map(photo => photo.id), '按钮、键盘和播放共用的导航完整遍历 36 张');
const reversed = [];
cursor = spreads[17];
while (cursor) {
  reversed.unshift(cursor);
  cursor = api.albumSpreadTarget(spreads, spreads.indexOf(cursor), -1);
}
assert.deepEqual(photoIds(reversed), records.map(photo => photo.id), '反向逐组遍历仍保留原配对，不移动旧右页');
assert.equal(api.albumSpreadTarget(spreads, 0, -1), null, '首组不后退');
assert.equal(api.albumSpreadTarget(spreads, 17, 1), null, '末组不补印或越界');
assert.equal(api.albumSpreadRange(spreads[9]), '19–20', '第19、20张不显示为38或制造72页');
const odd = api.albumSpreads(records.slice(0, 35));
assert.equal(odd.length, 18);
assert.equal(odd[17].right, null, '奇数最后一组右页为空');
assert.equal(api.albumSpreadRange(odd[17]), '35');
assert.deepEqual(photoIds(odd), records.slice(0, 35).map(photo => photo.id));
const stories = [record(1), record(2, { story: '真实记录' }), record(3), record(4), record(5, { takenAt: '2025-12-25' }), record(6), record(7, { story: '   ', takenAt: 'invalid' })];
const storySpreads = api.albumSpreads(stories);
assert.equal(storySpreads.length, 5);
assert.equal(storySpreads[0].right, null, '不会将下一张有故事的照片吞入普通右页');
assert.equal(storySpreads[1].left, stories[1]);
assert.equal(storySpreads[1].hasStory, true);
assert.equal(storySpreads[1].right, null);
assert.equal(storySpreads[3].left, stories[4]);
assert.equal(storySpreads[3].hasStory, true, '真实日期可独占文字右页');
assert.equal(storySpreads[4].right, stories[6], '空文字和无效日期不会虚构故事页');
assert.deepEqual(photoIds(storySpreads), stories.map(photo => photo.id));
assert.equal(api.albumSpreads([]).length, 0);
assert.equal(api.albumSpreads([record(1)])[0].right, null);
assert.equal(api.albumSpreadIndex(spreads, 'absent'), -1);
const expanded = Array.from({ length: 50 }, (_, i) => record(i + 1));
const expandedSpreads = api.albumSpreads(expanded);
assert.equal(expandedSpreads.length, 25, '三批50张照片固定25组');
assert.deepEqual(photoIds(expandedSpreads), expanded.map(photo => photo.id));
let position = { kind: 'front' };
const positions = [];
while (position) {
  positions.push(position);
  position = api.albumPositionTarget(position, expandedSpreads.length, 1);
}
assert.equal(positions.length, 27, '方形封面与封底独占停留位置，不计入50张照片');
assert.deepEqual(Array.from(positions, p => p.kind), ['front', ...Array(25).fill('spread'), 'back']);
assert.deepEqual(Array.from(positions.filter(p => p.kind === 'spread'), p => p.index), Array.from({ length: 25 }, (_, i) => i));
assert.deepEqual(photoIds(positions.filter(p => p.kind === 'spread').map(p => expandedSpreads[p.index])), expanded.map(photo => photo.id), '从封面到封底完整遍历，照片不重印');
const backToFront = [];
position = { kind: 'back' };
while (position) {
  backToFront.unshift(position);
  position = api.albumPositionTarget(position, expandedSpreads.length, -1);
}
assert.deepEqual(Array.from(backToFront, p => JSON.stringify(p)), Array.from(positions, p => JSON.stringify(p)), '封底上一页回最后组，反向逐组到封面');
assert.equal(api.albumPositionTarget({ kind: 'front' }, 25, -1), null);
assert.equal(api.albumPositionTarget({ kind: 'back' }, 25, 1), null);
assert.equal(api.albumPositionTarget({ kind: 'front' }, 25, 1, 19).index, 19, '从墙或缩略图选中照片后，封面打开到所属整组');
assert.equal(api.albumPositionTarget({ kind: 'front' }, 25, 1, 100).index, 24, '封面打开索引限定于实际照片');
assert.equal(api.albumPositionTarget({ kind: 'front' }, 0, 1).kind, 'back');
assert.equal(api.albumPositionTarget({ kind: 'back' }, 0, -1).kind, 'front');
// 运行组件实际的焦点回收回调：封面卸载和下一页禁用后，左右键仍留在对话框。
const viewer = ts.createSourceFile('MemoryViewer.tsx', fs.readFileSync('src/components/MemoryViewer.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let focusCallback;
function findFocus(node) {
  if (ts.isCallExpression(node) && node.expression.getText(viewer) === 'useLayoutEffect' &&
    node.arguments[0].getText(viewer).includes('modal.contains(focused)')) focusCallback = node.arguments[0];
  ts.forEachChild(node, findFocus);
}
findFocus(viewer);
assert(focusCallback, '相册保留阶段切换后的焦点回收');
class FocusElement {}
let focused = new FocusElement();
class FocusButton extends FocusElement {
  constructor(disabled = false) { super(); this.disabled = disabled; }
  focus(options) { assert.equal(options.preventScroll, true); focused = this; }
}
const coverButton = new FocusButton(), previousButton = new FocusButton(), nextButton = new FocusButton(), momentButton = new FocusButton();
const buttons = new Set([coverButton, previousButton, nextButton, momentButton]);
const modal = { open: true, contains: element => buttons.has(element), querySelector: selector => selector.includes('book-cover-page') ? coverButton : selector.includes('上一页') ? previousButton : nextButton };
const focusAPI = {};
const context = { exports: focusAPI, stage: 'front', dialog: { current: modal }, document: { get activeElement() { return focused; } }, HTMLElement: FocusElement, HTMLButtonElement: FocusButton };
vm.runInNewContext(ts.transpileModule(`export const focusEffect = ${focusCallback.getText(viewer)};`, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, context);
for (const [stage, active, expected] of [
  ['front', new FocusElement(), coverButton],
  ['spread', new FocusElement(), nextButton],
  ['back', nextButton, previousButton],
  ['front', previousButton, coverButton],
  ['spread', momentButton, momentButton],
  ['back', previousButton, previousButton],
]) {
  previousButton.disabled = stage === 'front';
  nextButton.disabled = stage === 'back';
  context.stage = stage; focused = active; focusAPI.focusEffect();
  assert.equal(focused, expected, `${stage} 阶段回收失效焦点、保持有效缩略图和控制焦点`);
}
modal.open = false; focused = new FocusElement(); const outside = focused;
focusAPI.focusEffect(); assert.equal(focused, outside, '尚未打开的dialog不抢焦点');
console.log('只读相册：36张兼容、50张/25组、封面到封底双向导航、选中组打开、首尾、奇数末页、真实故事与封面/封底焦点回收检查通过。');
