const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const source = fs.readFileSync('src/components/SceneInteractionHint.tsx', 'utf8');
const compiled = ts.transpileModule(`${source}\nexport { HeldMoveButton, useBadgeVisibility };`, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
let cursor = 0;
let hooks = [];
let effects = [];
let sequence = 0;
const frames = new Map();
function listenerTarget() {
  const listeners = new Map();
  return { listeners,
    addEventListener(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
    removeEventListener(name, fn) { listeners.get(name)?.delete(fn); if (!listeners.get(name)?.size) listeners.delete(name); },
    dispatch(name, event = {}) { listeners.get(name)?.forEach(fn => fn(event)); },
  };
}
const document = { ...listenerTarget(), hidden: false };
const media = { ...listenerTarget(), matches: false };
const window = { ...listenerTarget(), innerWidth: 400, innerHeight: 300, matchMedia: () => media };
class Element {
  constructor(kind) { this.kind = kind; }
  closest(selector) {
    if (selector === '.scene-canvas') return this.kind === 'canvas' ? this : null;
    if (selector === '.exploration-badge') return this.kind === 'badge' ? this : null;
    return this.kind === 'input' ? this : null;
  }
}
const react = {
  useRef(value) { const index = cursor++; return hooks[index] ||= { current: value }; },
  useState(value) { const index = cursor++; if (!(index in hooks)) hooks[index] = value; return [hooks[index], next => { hooks[index] = next; }]; },
  useEffect(fn, deps) {
    const index = cursor++;
    const prior = hooks[index];
    if (!prior || deps.some((dep, i) => dep !== prior.deps[i])) {
      prior?.cleanup?.(); hooks[index] = { deps };
      effects.push(() => { hooks[index].cleanup = fn(); });
    }
  },
};
const exportsObject = {};
vm.runInNewContext(compiled, { exports: exportsObject, window, document, Element,
  requestAnimationFrame(fn) { const id = ++sequence; frames.set(id, fn); return id; },
  cancelAnimationFrame(id) { frames.delete(id); },
  require(name) {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }), Fragment: 'fragment' };
    if (name === 'lucide-react') return Object.fromEntries(['ChevronDown', 'ChevronUp', 'CircleSlash', 'Eye', 'Hand', 'Loader2', 'X'].map(name => [name, name]));
    if (name.endsWith('.css')) return {};
    throw Error(name);
  },
});
function render(component, props) { cursor = 0; const tree = component(props); effects.splice(0).forEach(effect => effect()); return tree; }
function flush() { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(fn => fn()); }
function reset() { hooks.forEach(hook => hook?.cleanup?.()); hooks = []; effects = []; frames.clear(); assert.equal(window.listeners.size, 0); assert.equal(document.listeners.size, 0); }
function find(node, predicate) {
  if (!node || typeof node !== 'object') return undefined;
  if (predicate(node)) return node;
  for (const child of [node.props?.children].flat()) { const match = find(child, predicate); if (match) return match; }
}
function texts(node) {
  if (typeof node === 'string') return node;
  if (!node || typeof node !== 'object') return '';
  return [node.props?.children].flat().map(texts).join('');
}
const movements = [];
const buttonProps = { direction: 'forward', onMove: (direction, value) => movements.push([direction, value]) };
let tree = render(exportsObject.HeldMoveButton, buttonProps);
const event = pointerId => ({ pointerId, button: 0, preventDefault() {}, stopPropagation() {}, currentTarget: { setPointerCapture(id) { assert.equal(id, pointerId); } } });
tree.props.onPointerDown(event(1)); tree.props.onPointerDown(event(2));
assert.deepEqual(movements, [['forward', true]], '第二根手指不接管按住行走');
tree.props.onPointerUp(event(2)); assert.equal(movements.length, 1, '非所属手指松开不停止行走');
tree.props.onPointerUp(event(1)); tree.props.onLostPointerCapture(event(1));
assert.deepEqual(movements, [['forward', true], ['forward', false]], '所属手指松开只释放一次');
tree.props.onPointerDown(event(3)); window.dispatch('blur');
assert.deepEqual(movements.at(-1), ['forward', false], '失焦不留下移动意图');
tree.props.onPointerDown(event(4)); document.hidden = true; document.dispatch('visibilitychange');
assert.deepEqual(movements.at(-1), ['forward', false]); document.hidden = false;
tree.props.onPointerDown(event(5)); const latest = [];
tree = render(exportsObject.HeldMoveButton, { ...buttonProps, onMove: (direction, value) => latest.push([direction, value]) });
assert.equal(latest.length, 0, '父组件重渲染不停止按住');
tree.props.onPointerCancel(event(5)); assert.deepEqual(latest, [['forward', false]]);
tree.props.onPointerDown(event(6)); reset(); assert.deepEqual(latest.at(-1), ['forward', false], '卸载停止行走');

const anchor = props => exportsObject.useBadgeVisibility(props.phase);
const ref = render(anchor, { phase: 'hover' });
const node = { dataset: {}, style: {}, setAttribute(name, value) { this[name] = value; } };
ref.current = node;
const canvas = new Element('canvas');
const pointer = (x, y, target = canvas, pointerType = 'mouse') => ({ clientX: x, clientY: y, target, pointerType });
document.dispatch('pointermove', pointer(90, 60));
assert.equal(node.dataset.visible, 'true', '鼠标进入画布立即显示悬停交互');
for (const [x, y] of [[100, 70], [399, 299], [-12, -20]]) {
  document.dispatch('pointermove', pointer(x, y));
  assert.equal(node.dataset.visible, 'true');
  assert.deepEqual(node.style, {}, '鼠标位置变化不会修改提示位置');
}
assert.equal(frames.size, 0, '固定提示不调度逐帧鼠标定位');
document.dispatch('pointermove', pointer(200, 150, new Element('walk')));
assert.equal(node.dataset.visible, 'false', '移动操作键和画布外元素不产生提示');
document.dispatch('pointermove', pointer(100, 70));
document.dispatch('pointerout', { target: canvas, relatedTarget: new Element('dock'), pointerType: 'mouse' });
assert.equal(node.dataset.visible, 'false', '离开画布隐藏');
document.dispatch('pointerdown', pointer(100, 70, canvas, 'touch'));
document.dispatch('pointerout', { target: canvas, relatedTarget: null, pointerType: 'touch' });
assert.equal(node.dataset.visible, 'true', '触屏抬手保留交互按钮');
document.dispatch('pointerdown', pointer(200, 150, new Element('badge'), 'touch'));
assert.equal(node.dataset.visible, 'true', '触屏点击提示按钮不先隐藏按钮');
render(anchor, { phase: 'ready' });
window.dispatch('blur'); assert.equal(node.dataset.visible, 'false');
document.dispatch('keydown', { key: 'e', target: new Element('input') }); assert.equal(node.dataset.visible, 'false');
document.dispatch('keydown', { key: 'e', target: new Element('canvas') });
assert.equal(node.dataset.visible, 'true', '无鼠标时E可恢复固定提示');
document.hidden = true; document.dispatch('visibilitychange');
assert.equal(node.dataset.visible, 'false', '切到后台隐藏提示');
document.dispatch('pointermove', pointer(100, 70)); assert.equal(node.dataset.visible, 'false');
document.hidden = false;
document.dispatch('pointermove', pointer(100, 70)); assert.equal(node.dataset.visible, 'true');
render(anchor, { phase: 'idle' }); assert.equal(node.dataset.visible, 'false');
reset();
const css = fs.readFileSync('src/routes/exploration.css', 'utf8');
assert(css.includes('position:fixed;left:50%;bottom:') && css.includes('transform:translateX(-50%)'), '提示固定在屏幕底部中央');
assert(css.includes('min-height:44px') && css.includes('pointer-events:none'), '触屏点击区域及桌面画布点击穿透保留');

let activated = 0; let cancelled = 0;
for (const coarse of [false, true]) {
  media.matches = coarse;
  for (const phase of ['idle', 'hover', 'approaching', 'ready', 'blocked']) {
    const props = { state: { phase, name: '我们的相册', actionLabel: '查看相册' },
      onActivate: () => activated++, onCancel: () => cancelled++, onMove() {}, movementEnabled: true };
    render(exportsObject.SceneInteractionHint, props);
    tree = render(exportsObject.SceneInteractionHint, props);
    const badge = find(tree, node => node.props?.className === 'exploration-badge');
    assert(badge); assert.equal(badge.props['data-phase'], phase);
    assert(!texts(tree).includes('我们的相册') && !texts(tree).includes('查看相册'), '没有可见物品名和长功能文案');
    assert.equal(Boolean(find(badge, node => node.type === 'button')), coarse && ['hover', 'ready', 'approaching'].includes(phase), '桌面徽标不拦画布，触屏提供动作');
    const action = find(badge, node => node.type === 'button');
    if (action) action.props.onClick();
    if (phase === 'hover' || phase === 'ready') assert(coarse ? find(badge, node => node.type === 'Hand') : find(badge, node => node.type === 'kbd' && node.props.children === 'E'));
    if (phase === 'approaching' && !coarse) assert(find(badge, node => node.type === 'Loader2'));
    if (phase === 'blocked') assert(find(badge, node => node.type === 'CircleSlash'));
    assert.equal(Boolean(find(tree, node => node.props?.className === 'exploration-walk')), coarse);
    reset();
  }
}
assert.equal(activated, 2); assert.equal(cancelled, 1);
media.matches = false;
const observation = { state: { phase: 'ready', name: '壁炉', actionLabel: '' }, onActivate() {}, onCancel() {}, onMove() {}, movementEnabled: false };
tree = render(exportsObject.SceneInteractionHint, observation);
assert(find(tree, node => node.type === 'Eye'), '纯观察到位使用眼睛图标');
reset();
for (const [actionLabel, expected] of [['拿起查看', '拾取'], ['查看相册', '查看'], ['打开查看', '查看'], ['靠近', '靠近']]) {
  tree = render(exportsObject.SceneInteractionHint, { ...observation, state: { phase: 'hover', name: '藏品', actionLabel } });
  assert.equal(texts(find(tree, node => node.props?.className === 'exploration-badge')), `E${expected}`, '只出现E和两个字动作');
  reset();
}
console.log('固定E+短动作、悬停即时提示、触屏单击激活/取消、后台隐藏、指针归属及卸载清理通过。');
