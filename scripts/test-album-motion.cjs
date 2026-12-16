const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

// 执行组件本身的生命周期回调，覆盖快速翻页和系统动效偏好的切换。
const source = ts.createSourceFile('MemoryViewer.tsx', fs.readFileSync('src/components/MemoryViewer.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const effects = [];
const hookCalls = [];
function visit(node) {
  if (ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect') effects.push(node.arguments[0]);
  if (ts.isCallExpression(node) && ['useEffect', 'useLayoutEffect'].includes(node.expression.getText(source))) hookCalls.push(node);
  ts.forEachChild(node, visit);
}
visit(source);
const mount = effects.find(node => node.getText(source).includes('showModal'));
const turn = effects.find(node => node.getText(source).includes('previous.current.spread'));
assert(mount && turn);
const timers = new Map(), documentListeners = new Map(), motionListeners = new Map();
const media = {
  matches: false,
  addEventListener: (type, listener) => motionListeners.set(type, listener),
  removeEventListener: (type, listener) => { if (motionListeners.get(type) === listener) motionListeners.delete(type); },
};
let timerId = 0, activeTurn = null, visible = true, focused = false;
const spread = number => ({ left: { id: `photo-${number * 2 + 1}` }, right: { id: `photo-${number * 2 + 2}` } });
const context = {
  exports: {}, stage: 'spread', index: 1, spread: spread(1), timelineOpen: false,
  previous: { current: { stage: 'spread', index: 0, spread: spread(0) } },
  transitionTimer: { current: null }, strip: { current: null },
  dialog: { current: { showModal() {} } },
  document: {
    hidden: false, activeElement: { focus: () => { focused = true; } },
    addEventListener: (type, listener) => documentListeners.set(type, listener),
    removeEventListener: (type, listener) => { if (documentListeners.get(type) === listener) documentListeners.delete(type); },
  },
  window: { matchMedia: () => media },
  setTurn: value => { activeTurn = value; }, setVisible: value => { visible = value; },
  setTimeout: callback => { const id = ++timerId; timers.set(id, callback); return id; },
  clearTimeout: id => timers.delete(id),
};
vm.runInNewContext(ts.transpileModule(`export const mount = ${mount.getText(source)}; export const turn = ${turn.getText(source)};`, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, context);
const cleanup = context.exports.mount();
context.exports.turn();
assert.equal(activeTurn.spread.left.id, 'photo-1');
assert.equal(activeTurn.direction, 1);
context.index = 2; context.spread = spread(2); context.exports.turn();
assert.equal(timers.size, 1, '快速翻页只保留最新的结束计时器');
assert.equal(activeTurn.spread.left.id, 'photo-3', '新翻页从上一组完整双页开始');
media.matches = true;
motionListeners.get('change')?.();
assert.equal(activeTurn, null, '系统启用减少动效时立即清理旧翻页层');
assert.equal(timers.size, 0);
context.index = 3; context.spread = spread(3); context.exports.turn();
assert.equal(activeTurn, null, '减少动效状态直接显示新双页');
media.matches = false; motionListeners.get('change')?.();
context.index = 2; context.spread = spread(2); context.exports.turn();
assert.equal(activeTurn.direction, -1, '恢复动效后允许正常反向翻页');
context.document.hidden = true; documentListeners.get('visibilitychange')();
assert.equal(visible, false);
assert.equal(activeTurn, null, '后台期间不遗留动画覆盖层');
assert.equal(timers.size, 0);
context.document.hidden = false; documentListeners.get('visibilitychange')();
context.index = 1; context.spread = spread(1); context.exports.turn();
const finish = timers.get(context.transitionTimer.current); timers.delete(context.transitionTimer.current); finish();
assert.equal(activeTurn, null, '正常翻页完成后清理覆盖层');
assert.equal(context.transitionTimer.current, null, '完成后释放计时器引用');
context.index = 0; context.spread = spread(0); context.exports.turn();
context.stage = 'back'; context.exports.turn();
assert.equal(activeTurn, null, '封底不保留旧双页');
assert.equal(timers.size, 0);
cleanup();
assert.equal(documentListeners.size, 0);
assert.equal(motionListeners.size, 0, '关闭相册移除媒体偏好监听');
assert.equal(focused, true, '关闭相册恢复原焦点');
console.log('相册快速双页切换、减少动效、后台、封底与卸载清理通过。');

// 同一双页返回原图时，目录重新挂载，需要展示该组两张照片。
const location = hookCalls.find(node => node.arguments[0].getText(source).includes('[aria-current="true"]'));
assert(location, '目录有独立定位效果');
vm.runInNewContext(ts.transpileModule(`export const locate = ${location.arguments[0].getText(source)};`, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, context);
const selected = [{ offsetLeft: 2068, offsetWidth: 62 }, { offsetLeft: 2144, offsetWidth: 62 }];
const timeline = {
  scrollLeft: 0, clientWidth: 944,
  querySelector: () => selected[0], querySelectorAll: () => selected,
};
Object.assign(context, {
  stage: 'spread', index: 13, spread: spread(13), timelineOpen: true, enlarged: null,
  previous: { current: { stage: 'spread', index: 13, spread: spread(13) } },
  strip: { current: timeline },
});
context.exports.locate();
assert.equal(timeline.scrollLeft, 1274, '目录展示右页照片及留白，不能只定位左页');
timeline.scrollLeft = 1400; context.exports.locate();
assert.equal(timeline.scrollLeft, 1400, '当前组已可见时保留用户滚动位置');
timeline.scrollLeft = 2300; context.exports.locate();
assert.equal(timeline.scrollLeft, 2056, '向前回到当前组时展示左页及留白');
context.enlarged = {}; timeline.scrollLeft = 0; context.exports.locate();
assert.equal(timeline.scrollLeft, 0, '大图期间不读取旧目录位置');
assert(location.arguments[1].getText(source).includes('enlarged'), '同一双页原图返回触发定位');
context.enlarged = null; context.exports.locate();
assert.equal(timeline.scrollLeft, 1274, '返回同一组恢复目录位置');
context.timelineOpen = false; timeline.scrollLeft = 0; context.exports.locate();
assert.equal(timeline.scrollLeft, 0, '收起目录时不干扰位置');
console.log('目录当前双页整组可见、用户位置保留、原图返回和收起隔离通过。');
