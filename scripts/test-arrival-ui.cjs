const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
let slots = [], cursor = 0, effects = [];
const react = {
  useRef(value) { const i = cursor++; return slots[i] ||= {current:value}; },
  useState(value) { const i = cursor++; if (!(i in slots)) slots[i] = value;
    return [slots[i], next => slots[i] = typeof next === 'function' ? next(slots[i]) : next]; },
  useEffect(effect, deps) { const i = cursor++;
    if (!slots[i] || deps.some((value,j) => !Object.is(value, slots[i][j]))) {
      slots[i] = deps; effects.push(effect);
    }
  },
};
const jsx = (type, props) => ({type, props: props || {}});
const api = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/components/StudioArrival.tsx','utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
}).outputText, {exports:api, require(name) {
  if(name==='react')return react;
  if(name==='react/jsx-runtime')return {jsx,jsxs:jsx};
  if(name==='lucide-react')return {Maximize2:'maximize',Minimize2:'minimize'};
  return {};
}});
function find(node, predicate) {
  if (!node) return null;
  if (Array.isArray(node)) {for (const child of node) {const found=find(child,predicate);if(found)return found;}return null;}
  if (typeof node!=='object')return null;
  return predicate(node) ? node : find(node.props?.children,predicate);
}
let started=0, fullscreens=0, focused;
const dom = new Map();
const props={phase:'loading',onStart:()=>started++,onFullscreen:()=>fullscreens++,fullscreen:false};
let tree;
function render() {
  cursor=0;tree=api.StudioArrival(props);
  for (const className of ['studio-arrival','arrival-pages','arrival-fullscreen']) {
    const node=find(tree,n=>n.props?.className===className);
    if(!node)continue;
    let element=dom.get(className);
    if(!element) {element={focus(){focused=element},click(){if(!element.disabled)element.onClick?.()}};dom.set(className,element);}
    element.disabled=node.props.disabled; element.onClick=node.props.onClick;
    node.props.ref.current=element;
  }
  for(const effect of effects.splice(0))effect();
  return tree;
}
const line=()=>find(tree,n=>n.props?.className==='arrival-line cinematic-line').props.children;
const page=()=>find(tree,n=>n.props?.className==='arrival-pages');
const loading=()=>find(tree,n=>n.props?.className==='arrival-spinner');
render();assert.equal(line(),'Hi');assert(loading(),'加载时持续显示进度圆环');
find(tree,n=>n.props?.className==='arrival-fullscreen').props.onClick();
assert.equal(fullscreens,1,'加载期间全屏按钮即可使用，不依赖ready');
let prevented=0;
const key=(target,shiftKey=false)=>tree.props.onKeyDown({key:'Tab',target,shiftKey,preventDefault(){prevented++}});
key(dom.get('studio-arrival'));assert.equal(focused,dom.get('arrival-pages'));
key(focused);assert.equal(focused,dom.get('arrival-fullscreen'));
key(focused);assert.equal(focused,dom.get('arrival-pages'));
key(focused,true);assert.equal(focused,dom.get('arrival-fullscreen'));
page().props.onClick();render();assert.equal(line(),'在2026年的末尾，为你准备了一份礼物');
page().props.onClick();render();assert.equal(line(),'让我们开启这一段回忆吧～');
page().props.onClick();render();assert(page().props.disabled);assert(loading());assert.equal(started,0);
key(dom.get('studio-arrival'));assert.equal(focused,dom.get('arrival-fullscreen'),'等待中Tab仍可进入全屏');
props.phase='invitation';render();render();assert.equal(started,1,'资源准备后最后页请求只开始一次');
props.fullscreen=true;render();assert.equal(find(tree,n=>n.props?.className==='arrival-fullscreen').props['aria-label'],'退出全屏');
props.phase='arriving';render();assert(page().props.disabled);assert(!loading(),'离场时进度环一并消失');
props.phase='open';render();assert.equal(tree,null);props.phase='invitation';render();assert.equal(line(),'Hi','重播恢复第一页');
const css=fs.readFileSync('src/routes/arrival.css','utf8');
assert(!css.includes('[data-page="0"]'),'Hi没有独立大字号');
assert(/\.cinematic-line\{[^}]*font-size:var\(--cinematic-font-size\)/.test(css),'入场与进屋文案共用字号');
assert(/\.arrival-spinner\{[^}]*animation:arrival-loading-spin 1\.15s linear infinite[^}]*will-change:transform/.test(css),'旋转只动画transform并独立合成');
assert(/@keyframes arrival-loading-spin\{from\{transform:rotate\(0deg\)\}to\{transform:rotate\(360deg\)\}\}/.test(css));
assert(css.includes('.arrival-spinner{animation-duration:3s!important}'),'减少动态模式保留缓慢加载反馈');
assert(/\.cabin-entry-message \.cinematic-line\{grid-area:1\/1\}/.test(css),'两句转场文字位于同一中心区域');
assert(/\.cabin-entry-second\{animation:cabin-entry-second 200ms [^}]* 2s both\}/.test(css),'第二句2秒后才显示并始终保留');
assert(css.includes('@keyframes cabin-entry-first{0%,90%{opacity:1}100%{opacity:0}}'),'第一句保持到1.8秒，2秒前退场');
assert(/\.cabin-entry-message\{[^}]*opacity:1;transition:opacity 320ms/.test(css),'等待遮罩默认可见，实际完成后淡出');
assert(css.includes('.cabin-entry-message .cinematic-line[aria-hidden=false]{opacity:1}'),'减少动态模式按语义状态即时切换');

// 独立实例槽位执行实际父子组件和effects，DOM只替代focus/click/ref，无模型或浏览器。
function retryArrivalFixture() {
  let activeInstance, dirty = false, mounted = true, now = 0, timerId = 0;
  let currentTree, retryTree, focusedElement, reloads = 0, starts = 0, lateWrites = 0;
  const timers = new Map(), allTimers = new Map(), tasks = [], elements = new Map();
  const parent = { slots: [], cursor: 0 }, child = { slots: [], cursor: 0 };
  let childMounted = false;
  const hooks = {
    useRef(initial) {
      const instance = activeInstance, i = instance.cursor++;
      return instance.slots[i] ||= { current: initial };
    },
    useState(initial) {
      const instance = activeInstance, i = instance.cursor++;
      const state = instance.slots[i] ||= { value: initial };
      return [state.value, next => {
        if (!mounted) { lateWrites++; return; }
        const value = typeof next === 'function' ? next(state.value) : next;
        if (!Object.is(value, state.value)) { state.value = value; dirty = true; }
      }];
    },
    useEffect(effect, deps) {
      const instance = activeInstance, i = instance.cursor++, old = instance.slots[i];
      if (!old || deps.some((value, j) => !Object.is(value, old.deps[j]))) {
        const slot = instance.slots[i] = { deps, cleanup: old?.cleanup };
        tasks.push(() => { slot.cleanup?.(); slot.cleanup = effect(); });
      }
    },
  };
  const environment = { window: {
    setTimeout(callback, delay) {
      const id = ++timerId, timer = { at: now + delay, callback };
      timers.set(id, timer); allTimers.set(id, timer); return id;
    }, clearTimeout(id) { timers.delete(id); },
    location: { reload() { throw Error('组件不得自动reload'); } },
  } };
  function loadComponent(path, retryExports) {
    const exports = {};
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(path, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText, { ...environment, exports, require(name) {
      if (name === 'react') return hooks;
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
      if (name === 'lucide-react') return { Maximize2: 'maximize', Minimize2: 'minimize' };
      if (name === './ScenePreparationRetry') return retryExports;
      throw Error('意外依赖：' + name);
    } });
    return exports;
  }
  const retryExports = loadComponent('src/components/ScenePreparationRetry.tsx');
  const arrivalExports = loadComponent('src/components/StudioArrival.tsx', retryExports);
  const currentProps = { phase: 'loading', onStart() { starts++; }, onFullscreen() {}, onRetry() { reloads++; } };
  function bind(node) {
    const className = node.props.className;
    let element = elements.get(className);
    if (!element) {
      element = { focus() { focusedElement = element; }, click() { if (!element.disabled) element.onClick?.(); } };
      elements.set(className, element);
    }
    Object.assign(element, { disabled: node.props.disabled, onClick: node.props.onClick, ref: node.props.ref });
    if (node.props.ref) node.props.ref.current = element;
  }
  const cleanup = instance => { for (const slot of instance.slots) slot?.cleanup?.(); instance.slots = []; };
  function render(runEffects = true) {
    if (!mounted) return;
    let passes = 0;
    do {
      assert(++passes < 12, '父子effects应稳定'); dirty = false;
      for (const element of elements.values()) if (element.ref) element.ref.current = null;
      activeInstance = parent; parent.cursor = 0; currentTree = arrivalExports.StudioArrival(currentProps);
      const childNode = find(currentTree, node => node.type === retryExports.ScenePreparationRetry);
      if (childNode) {
        activeInstance = child; child.cursor = 0; childMounted = true;
        retryTree = retryExports.ScenePreparationRetry(childNode.props);
      } else {
        if (childMounted) cleanup(child);
        childMounted = false; retryTree = null;
      }
      for (const className of ['studio-arrival', 'arrival-pages', 'arrival-fullscreen']) {
        const node = find(currentTree, node => node.props?.className === className);
        if (node) bind(node);
      }
      if (retryTree) bind(retryTree);
      if (!runEffects) break;
      for (const task of tasks.splice(0)) task();
    } while (dirty);
  }
  render();
  return {
    get retry() { return retryTree; }, get tree() { return currentTree; },
    get focused() { return focusedElement; }, get reloads() { return reloads; },
    get starts() { return starts; }, get pending() { return timers.size; }, get lateWrites() { return lateWrites; },
    get timerIds() { return [...allTimers.keys()]; }, element(name) { return elements.get(name); },
    update(next, runEffects = true) { Object.assign(currentProps, next); render(runEffects); },
    advance(ms) {
      now += ms;
      for (const [id, timer] of [...timers]) if (timer.at <= now) { timers.delete(id); timer.callback(); }
      render();
    },
    tab(target, shiftKey = false) { currentTree.props.onKeyDown({ key: 'Tab', target, shiftKey, preventDefault() {} }); },
    pageClick() { elements.get('arrival-pages').click(); render(); },
    unmount() { mounted = false; cleanup(parent); cleanup(child); },
    forceCallback(id) { allTimers.get(id).callback(); },
  };
}

const recovery = retryArrivalFixture();
assert.equal(recovery.retry, null); assert.equal(recovery.pending, 1, '首次loading立即挂载实际子组件并开始计时');
recovery.advance(29999); assert.equal(recovery.retry, null);
recovery.advance(1); assert.equal(recovery.retry.type, 'button'); assert.equal(recovery.reloads, 0);
const pageElement = recovery.element('arrival-pages'), retryElement = recovery.element('scene-preparation-retry');
const fullscreenElement = recovery.element('arrival-fullscreen');
recovery.tab(recovery.element('studio-arrival')); assert.equal(recovery.focused, pageElement);
recovery.tab(pageElement); assert.equal(recovery.focused, retryElement, '30秒出现后Tab从page进入retry');
recovery.tab(retryElement); assert.equal(recovery.focused, fullscreenElement);
recovery.tab(fullscreenElement); assert.equal(recovery.focused, pageElement);
recovery.tab(fullscreenElement, true); assert.equal(recovery.focused, retryElement);
recovery.tab(retryElement, true); assert.equal(recovery.focused, pageElement);
retryElement.click(); assert.equal(recovery.reloads, 1, '实际子按钮点击转交父onRetry');
recovery.pageClick(); recovery.pageClick(); recovery.pageClick();
assert(pageElement.disabled); assert(recovery.retry, 'requested仍loading时保留恢复入口');
assert.equal(recovery.pending, 0, 'requested不重置已到期的timer'); assert.equal(recovery.starts, 0);
recovery.tab(recovery.element('studio-arrival')); assert.equal(recovery.focused, retryElement, 'requested等待时跳过禁用page');
recovery.tab(retryElement); assert.equal(recovery.focused, fullscreenElement);
recovery.update({ phase: 'invitation' }, false);
assert.equal(recovery.retry, null, 'ready改变phase的render立即隐藏retry');
recovery.tab(recovery.element('studio-arrival')); assert.equal(recovery.focused, fullscreenElement, 'ready渲染清空隐藏按钮ref');
recovery.update({ phase: 'invitation' }); assert.equal(recovery.starts, 1, '保留requested后资源就绪仅开始一次');
recovery.update({ phase: 'loading' }); assert.equal(recovery.pending, 1); assert.equal(recovery.retry, null);
const lateId = recovery.timerIds.at(-1);
recovery.advance(12000); recovery.unmount(); assert.equal(recovery.pending, 0);
recovery.forceCallback(lateId); assert.equal(recovery.lateWrites, 0, '父卸载清理子计时器并拒绝晚写');
const openRecovery = retryArrivalFixture(); const openId = openRecovery.timerIds[0];
openRecovery.update({ phase: 'open' }); assert.equal(openRecovery.tree, null); assert.equal(openRecovery.pending, 0);
openRecovery.forceCallback(openId); assert.equal(openRecovery.lateWrites, 0); openRecovery.unmount();
assert(/\.studio-arrival \.scene-preparation-retry\{[^}]*top:auto;bottom:120px;z-index:1/.test(css),
  '首次恢复按钮位于入场底部可用区域');
console.log('三页原文、等待自动开始、圆环持续反馈、共享字号、加载期全屏按钮和Tab循环检查通过。');
console.log(JSON.stringify({ ok: true, originalAssertionsRetained: true, actualParentChildComponents: true,
  firstLoadingSchedulesTimer: true, thresholdMs: 30000, tabCycle: ['page', 'retry', 'fullscreen'],
  requestedLoadingRetainsRetry: true, readyHidesAndClearsRefImmediately: true,
  oldNoRetryPathRetained: true, parentUnmountCancelsChildTimer: true, unmountLateWrites: 0,
  phaseOpenCancelsTimer: true, nativeClickDelegatesOnRetry: true,
  scope: '真实父子组件与受控hook/ref/focus/timer；无浏览器或React DOM' }));
