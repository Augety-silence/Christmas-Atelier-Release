const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const source = ts.createSourceFile('page.tsx', fs.readFileSync('src/routes/page.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let handler;
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(source) === 'key' && ts.isArrowFunction(node.initializer)) handler = node.initializer.getText(source);
  ts.forEachChild(node, visit);
}
visit(source);
assert(handler, '读取产品实际快捷键处理函数');
let inspecting = false;
let modal = false;
let resets = 0;
let scattered = false;
let panels = 0;
const exportsObject = {};
class HTMLElement { closest() { return false; } }
class HTMLInputElement extends HTMLElement {}
const shortcuts = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/sceneKeyboard.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, { exports: shortcuts, Element: HTMLElement });
const root = { dataset: { arrival: 'open' }, querySelector: () => null,
  classList: { contains: () => inspecting } };
vm.runInNewContext(ts.transpileModule(`export const key = ${handler}`, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
  exports: exportsObject, HTMLElement, HTMLInputElement,
  canUseSceneShortcuts: shortcuts.canUseSceneShortcuts,
  app: { current: root },
  document: { querySelector: () => modal ? {} : null },
  sceneRef: { current: { resetView: () => resets++ } },
  setPanel: () => panels++, setImmersive() {},
  setSettings: update => { scattered = update({ scattered }).scattered; },
});
const event = (key, code = key) => ({ key, code, target: new HTMLElement(), preventDefault() {} });
exportsObject.key(event(' ', 'Space'));
assert(scattered, '普通场景空格保留树饰散开');
inspecting = true;
exportsObject.key(event(' ', 'Space'));
assert(scattered, '详情空格留给帽盖，不改变背景树');
exportsObject.key(event('r'));
assert.equal(resets, 0, '详情中不重置底层相机');
exportsObject.key(event('Escape'));
assert.equal(panels, 0, '详情关闭留给三维详情控制器');
inspecting = false;
modal = true;
exportsObject.key(event(' ', 'Space'));
assert(scattered, '只读相册快捷键不改变背景');
modal = false;
exportsObject.key(event('r'));
assert.equal(resets, 1, '回到场景后恢复重置快捷键');
exportsObject.key({ ...event(' ', 'Space'), target: new HTMLInputElement() });
assert(scattered, '输入控件不触发场景快捷键');
exportsObject.key(event(' ', 'Space'));
assert(!scattered, '详情关闭后空格恢复正常');
exportsObject.key({ ...event(' ', 'Space'), defaultPrevented: true });
assert(!scattered, '入场已经消费的空格不能再改变背景');
root.dataset.arrival = 'invitation';
exportsObject.key(event('r')); exportsObject.key(event(' ', 'Space'));
assert.equal(resets, 1); assert(!scattered, '入场期间不执行场景快捷键');
root.dataset.arrival = 'open';
exportsObject.key(event('Escape'));
assert.equal(panels, 1, '普通面板Escape不受场景准入阻断');
for (const pending of ['true', undefined, 'true']) {
  if (pending === undefined) delete root.dataset.preparationPending;
  else root.dataset.preparationPending = pending;
  const before = { resets, scattered, panels };
  // 复用最初注册的实际Page handler，证明准入读取实时dataset而非旧闭包状态。
  exportsObject.key(event('r')); exportsObject.key(event(' ', 'Space'));
  if (pending === 'true') {
    assert.equal(resets, before.resets, '软件pending时真实Page R不得重置相机');
    assert.equal(scattered, before.scattered, '软件pending时真实Page Space不得改变树饰');
  } else {
    assert.equal(resets, before.resets + 1, 'prepared后真实R立即恢复');
    assert.equal(scattered, !before.scattered, 'prepared后真实Space立即恢复');
  }
  exportsObject.key(event('Escape'));
  assert.equal(panels, before.panels + 1, '准备门控保留原面板Escape关闭路径');
}
delete root.dataset.preparationPending;
const hardwareBefore = { resets, scattered };
exportsObject.key(event('r')); exportsObject.key(event(' ', 'Space'));
assert.equal(resets, hardwareBefore.resets + 1, '硬件默认无pending属性继续响应R');
assert.equal(scattered, !hardwareBefore.scattered, '硬件默认无pending属性继续响应Space');
let pendingAttribute;
function findPendingAttribute(node) {
  if (ts.isJsxAttribute(node) && node.name.getText(source) === 'data-preparation-pending')
    pendingAttribute = node.initializer?.getText(source);
  ts.forEachChild(node, findPendingAttribute);
}
findPendingAttribute(source);
assert.equal(pendingAttribute, "{preparationPending ? 'true' : undefined}", '真实Page将当前准备状态公开给空deps键盘handler');
console.log('详情/相册/输入、真实Page pending→ready→再次pending、Escape与硬件默认快捷键检查通过。');
