const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const cp = require('node:child_process');
const crypto = require('node:crypto');

const componentPath = 'src/components/ScenePreparationRetry.tsx';
const source = fs.readFileSync(componentPath, 'utf8');
const jsx = (type, props) => ({ type, props: props || {} });

function fixture(initialActive = false) {
  let now = 0, cursor = 0, dirty = true, mounted = true, nextTimer = 0;
  let props = { active: initialActive, onRetry() { clicks++; } }, tree, clicks = 0, writes = 0, lateWrites = 0;
  const slots = [], pending = new Map(), allTimers = new Map(), effects = [];
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = { value: initial };
      return [slots[i].value, next => {
        if (!mounted) { lateWrites++; return; }
        writes++;
        const value = typeof next === 'function' ? next(slots[i].value) : next;
        if (!Object.is(value, slots[i].value)) { slots[i].value = value; dirty = true; }
      }];
    },
    useEffect(effect, deps) {
      const i = cursor++, old = slots[i];
      if (!old || deps.some((value, j) => !Object.is(value, old.deps[j]))) {
        slots[i] = { deps, cleanup: old?.cleanup };
        effects.push(() => { slots[i].cleanup?.(); slots[i].cleanup = effect(); });
      }
    },
  };
  const exported = {};
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, {
    exports: exported,
    require: name => name === 'react' ? react : name === 'react/jsx-runtime' ? { jsx, jsxs: jsx } : {},
    window: {
      setTimeout(callback, delay) { const id = ++nextTimer, timer = { at: now + delay, callback };
        pending.set(id, timer); allTimers.set(id, timer); return id; },
      clearTimeout(id) { pending.delete(id); },
      addEventListener() { throw Error('不得增加全局监听'); },
      location: { reload() { throw Error('不得自动重载'); } },
    },
  });
  function render(runEffects = true) {
    if (!mounted) return;
    let passes = 0;
    do {
      assert(++passes < 12, '组件effects应稳定'); dirty = false; cursor = 0;
      tree = exported.ScenePreparationRetry(props);
      if (!runEffects) break;
      for (const effect of effects.splice(0)) effect();
    } while (dirty);
  }
  render();
  return {
    get tree() { return tree; }, get pending() { return pending.size; },
    get timerIds() { return [...allTimers.keys()]; }, get writes() { return writes; },
    get lateWrites() { return lateWrites; }, get clicks() { return clicks; },
    update(next, runEffects = true) { props = { ...props, ...next }; render(runEffects); },
    flushEffects() { for (const effect of effects.splice(0)) effect(); render(); },
    advance(ms) {
      if (!mounted) return;
      const until = now + ms;
      let next = [...pending].sort((a, b) => a[1].at - b[1].at)[0];
      while (next && next[1].at <= until) {
        pending.delete(next[0]); now = next[1].at; next[1].callback(); render();
        next = [...pending].sort((a, b) => a[1].at - b[1].at)[0];
      }
      now = until;
    },
    forceCallback(id) { allTimers.get(id).callback(); if (mounted) render(); },
    click() { assert(tree, '应有可点击入口'); tree.props.onClick(); },
    unmount() { mounted = false; for (const slot of slots) slot.cleanup?.(); },
  };
}

// 保留旧Page实际结构与已完成的软件样本证据，避免用新增组件证明旧状态。
const baselineCommit = 'dec98dca522ebd3509e9e11aeccfea39a20ee535';
const baselineFixturePath = 'scripts/fixtures/preparation-loading-before.tsx';
const baselineFixtureSha256 = '2611b4cd12d76c5996ef143414397807ffbc5aae248b03ec6b262e0c09c54af3';
const baselineFixture = fs.readFileSync(baselineFixturePath, 'utf8');
assert.equal(crypto.createHash('sha256').update(baselineFixture).digest('hex'), baselineFixtureSha256,
  '离线夹具逐字保存真实commit的scene-loading节点，不替换旧代码');
function extractLoading(contents, name) {
  const ast = ts.createSourceFile(name, contents, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const nodes = [];
  function visit(node) {
    if (ts.isJsxElement(node) && node.openingElement.attributes.properties.some(attribute =>
      attribute.name?.getText(ast) === 'className' && attribute.initializer?.text === 'scene-loading')) nodes.push(node);
    ts.forEachChild(node, visit);
  }
  visit(ast); assert.equal(nodes.length, 1, '真实旧Page/离线夹具恰有一个场景spinner');
  return nodes[0].getText(ast);
}
// 离线源码包可重建Git工作区，但不一定包含原历史对象；先确认精确对象存在。
const gitProbe = cp.spawnSync('git', ['cat-file', '-e', `${baselineCommit}:src/routes/page.tsx`], { encoding: 'utf8' });
const gitAvailable = !gitProbe.error && gitProbe.status === 0;
if (gitAvailable) {
  const oldPage = cp.execFileSync('git', ['show', `${baselineCommit}:src/routes/page.tsx`], { encoding: 'utf8' });
  assert.equal(extractLoading(oldPage, 'old-page.tsx') + '\n', baselineFixture,
    'Git可用时离线夹具必须等于该commit实际AST节点');
}
const loadingText = extractLoading(baselineFixture, baselineFixturePath);
assert(loadingText.includes('<Loader2') && !loadingText.includes('<button') && !loadingText.includes('Retry'),
  '旧等待UI只有spinner，没有恢复入口');
const softwareEvidence = JSON.parse(fs.readFileSync('docs/exploration/startup-software-photo-prepared.json', 'utf8'));
const photosMark = softwareEvidence.marks.find(mark => mark.name.endsWith(':photos-ready'));
assert.equal(photosMark.t, 289209.5, '复用真实旧软件样本，不重新计时或外推新gate');

const hardware = fixture(false);
assert.equal(hardware.tree, null); assert.equal(hardware.pending, 0);
hardware.advance(120000); assert.equal(hardware.tree, null); assert.equal(hardware.clicks, 0); hardware.unmount();

const waiting = fixture(true);
assert.equal(waiting.tree, null); assert.equal(waiting.pending, 1);
waiting.advance(29999); assert.equal(waiting.tree, null, '29.999秒仍无按钮');
const buttonRef = { current: null };
waiting.update({ buttonRef });
for (let i = 0; i < 5; i++) waiting.update({ active: true });
waiting.advance(1);
assert.equal(waiting.tree.type, 'button'); assert.equal(waiting.tree.props.type, 'button');
assert.equal(waiting.tree.props.className, 'scene-preparation-retry');
assert.equal(waiting.tree.props.ref, buttonRef, '真实按钮转交入场父组件的可选ref');
assert.equal(waiting.tree.props.children.trim(), '重新加载'); assert.equal(waiting.clicks, 0, '30秒不得自动重载');
waiting.click(); assert.equal(waiting.clicks, 1, '一次click恰好调用一次');
let latestClicks = 0;
waiting.update({ onRetry() { latestClicks++; } }); waiting.click();
assert.equal(latestClicks, 1, '使用最新回调，不重启timer'); assert.equal(waiting.pending, 0);
waiting.update({ active: false }, false);
assert.equal(waiting.tree, null, 'ready转变的render立即隐藏，不等待cleanup');
waiting.flushEffects(); assert.equal(waiting.pending, 0);
waiting.update({ active: true }); assert.equal(waiting.tree, null, '再次pending重新等完整30秒');
waiting.advance(29999); assert.equal(waiting.tree, null); waiting.advance(1); assert(waiting.tree); waiting.unmount();

const fast = fixture(true); const cancelledId = fast.timerIds[0];
fast.advance(12000); fast.update({ active: false }); assert.equal(fast.pending, 0); assert.equal(fast.tree, null);
const beforeCancelled = fast.writes; fast.forceCallback(cancelledId);
assert.equal(fast.writes, beforeCancelled, '已清理timer即使晚交付也不写状态');
fast.update({ active: true }); fast.advance(29999); assert.equal(fast.tree, null); fast.advance(1); assert(fast.tree); fast.unmount();

for (const elapsed of [0, 29999]) {
  const aborted = fixture(true), id = aborted.timerIds[0]; aborted.advance(elapsed); aborted.unmount();
  assert.equal(aborted.pending, 0, '卸载取消timer');
  const before = aborted.writes; aborted.forceCallback(id);
  assert.equal(aborted.writes, before); assert.equal(aborted.lateWrites, 0, '卸载晚回调无状态写入');
}

// 抽取当前 Page 的两个实际恢复入口与条件，不用猜测回调或加载祖先结构。
const pageSource = fs.readFileSync('src/routes/page.tsx', 'utf8');
const pageAst = ts.createSourceFile('page.tsx', pageSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const entries = [];
function visitCurrent(node) {
  if (ts.isJsxSelfClosingElement(node) && ['ScenePreparationRetry', 'StudioArrival'].includes(node.tagName.getText(pageAst))) entries.push(node);
  ts.forEachChild(node, visitCurrent);
}
visitCurrent(pageAst); assert.equal(entries.length, 2, '首次入场与Escape后的Page各有一个恢复入口');
let realReloads = 0;
for (const node of entries) {
  const retry = node.attributes.properties.find(attribute => attribute.name?.getText(pageAst) === 'onRetry');
  const realCallback = vm.runInNewContext(`(${retry.initializer.expression.getText(pageAst)})`, {
    window: { location: { reload() { realReloads++; } } },
  });
  const before = realReloads; assert.equal(realReloads, before, '创建实际Page回调不自动重载');
  realCallback(); assert.equal(realReloads, before + 1, '实际Page回调仅显式操作调用reload');
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (!ts.isJsxElement(parent)) continue;
    assert(!parent.openingElement.attributes.properties.some(attribute => attribute.name?.getText(pageAst) === 'inert'),
      '实际恢复入口没有inert祖先');
  }
}
const pageEntry = entries.find(node => node.tagName.getText(pageAst) === 'ScenePreparationRetry');
let loadingCondition = pageEntry.parent;
while (loadingCondition && !ts.isBinaryExpression(loadingCondition)) loadingCondition = loadingCondition.parent;
assert(loadingCondition && loadingCondition.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken);
const evaluateLoading = state => vm.runInNewContext(loadingCondition.left.getText(pageAst), state);
assert.equal(evaluateLoading({ ready: true, preparationPending: true, failure: null, arrival: { active: false } }), true,
  'Escape只结束arrival时软件pending仍挂载Page恢复组件');
assert.equal(evaluateLoading({ ready: true, preparationPending: true, failure: null, arrival: { active: true } }), false,
  '首次arrival由其内部恢复入口承担');
assert.equal(evaluateLoading({ ready: true, preparationPending: false, failure: null, arrival: { active: false } }), false,
  'prepared时Page加载入口立即消失');
const atelierCss = fs.readFileSync('src/routes/atelier.css', 'utf8');
assert(/\.scene-loading\{[^}]*pointer-events:none/.test(atelierCss));
assert(/\.scene-preparation-retry\{[^}]*pointer-events:auto/.test(atelierCss), '子按钮恢复鼠标响应');
assert(/\.scene-preparation-retry:focus-visible\{[^}]*outline:/.test(atelierCss), '键盘入口有可见焦点');
console.log(JSON.stringify({ ok: true, baselineSpinnerOnly: true, oldSoftwarePhotosReadyMs: photosMark.t,
  thresholdMs: 30000, absentAt29999: true, visibleAt30000: true, inactiveSchedulesNoTimer: true,
  repeatActiveKeepsDeadline: true, repeatPendingRestartsDelay: true, readyHidesImmediately: true,
  cleanupCancelsTimer: true, unmountLateWrites: 0, clickCallsOnce: true, noAutomaticReload: true,
  noGateChangesGlobalListenersModelsOrBrowser: true, optionalButtonRefForwarded: true,
  actualPageReloadCallbacksVerified: 2, actualPageRetryInertAncestors: 0,
  escapePendingKeepsPageRecovery: true, noSharedDeadlineClaim: true,
  baselineFixturePath, baselineFixtureSha256, baselineGitValidated: gitAvailable,
  scope: '真实组件与Page回调/条件，受控hook/timer与CSS；非React DOM或浏览器hit-test' }, null, 2));
