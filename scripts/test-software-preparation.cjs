const assert = require('node:assert/strict');
const fs = require('node:fs');
const cp = require('node:child_process');
const vm = require('node:vm');
const ts = require('typescript');

const paths = {
  canvas: 'src/components/ChristmasCanvas.tsx', page: 'src/routes/page.tsx',
  engine: 'src/lib/scene/engine.ts', examples: 'src/lib/scene/examples.ts',
  arrival: 'src/hooks/useCabinArrival.ts',
};
const sources = Object.fromEntries(Object.entries(paths).map(([key, path]) => [key, fs.readFileSync(path, 'utf8')]));
assert.equal(sources.arrival, cp.execFileSync('git', ['show', `HEAD:${paths.arrival}`], { encoding: 'utf8' }),
  'Escape与入场hook源码保持原版本');
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const flush = async () => { for (let i = 0; i < 180; i++) await Promise.resolve(); };
const jsx = (type, props) => ({ type, props: props || {} });
function find(node, predicate) {
  if (Array.isArray(node)) { for (const item of node) { const hit = find(item, predicate); if (hit) return hit; } }
  if (!node || typeof node !== 'object') return null;
  return predicate(node) ? node : find(node.props?.children, predicate);
}
function compile(source, environment) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, ...environment });
  return exports;
}
function events() {
  const listeners = new Map();
  return {
    addEventListener(name, fn, capture = false) { const key = `${name}:${Boolean(capture)}`; if (!listeners.has(key)) listeners.set(key, new Set()); listeners.get(key).add(fn); },
    removeEventListener(name, fn, capture = false) { listeners.get(`${name}:${Boolean(capture)}`)?.delete(fn); },
    dispatch(name, event) {
      for (const capture of [true, false]) for (const fn of [...(listeners.get(`${name}:${capture}`) || [])]) {
        if (!event.stopped) fn(event);
      }
    },
    count() { return [...listeners.values()].reduce((n, set) => n + set.size, 0); },
  };
}
function hooksScope() {
  return { slots: [], cursor: 0, effects: [], dirty: true, mounted: true, lateWrites: 0 };
}

const engineAST = ts.createSourceFile(paths.engine, sources.engine, ts.ScriptTarget.Latest, true);
const engineClass = engineAST.statements.find(node => ts.isClassDeclaration(node) && node.name.text === 'ChristmasScene');
const member = name => engineClass.members.find(node => node.name?.getText(engineAST) === name);
const animateBody = member('animate').initializer.body;
const engineProbeSource = `export class Probe {
  ${member('requiresPreparedRendering').getText(engineAST)}
  ${member('deferRendering').getText(engineAST)}
  tick() { ${animateBody.statements.slice(0, 2).map(node => node.getText(engineAST)).join('\n')} this.draws++; }
}`;

function fixture({ software = true, seen = true, canvasSource = sources.canvas, pageSource = sources.page,
  blockedPhoto = 8, failedPhotos = [], diagnostics = false, importPending = false, journalLast = false } = {}) {
  const pageScope = hooksScope(), canvasScope = hooksScope();
  let scope, tree, canvasTree, mounted = true, constructions = 0;
  const engines = [], photoBlock = deferred(), importBlock = deferred();
  const room = deferred(), started = [], addCalls = [], accepted = [];
  const window = { ...events(), location: { reload() {} } };
  const document = { ...events(), fullscreenElement: null, hidden: false, head: { appendChild() {} },
    querySelector() { return null; }, createElement() { return {}; } };
  const storage = new Map(seen ? [['christmas-atelier-arrival-v2', 'seen']] : []);
  const localStorage = { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) };
  const appHost = { ...events(), classList: { contains() { return false; } }, dataset: {} };
  const canvasHost = { ...events(), dataset: {} };
  const hooks = {
    useRef(value) { const i = scope.cursor++; return scope.slots[i] ||= { current: value }; },
    useState(initial) {
      const owner = scope, i = owner.cursor++;
      if (!(i in owner.slots)) owner.slots[i] = { value: typeof initial === 'function' ? initial() : initial };
      return [owner.slots[i].value, next => {
        if (!owner.mounted) { owner.lateWrites++; return; }
        const value = typeof next === 'function' ? next(owner.slots[i].value) : next;
        if (!Object.is(value, owner.slots[i].value)) { owner.slots[i].value = value; owner.dirty = true; }
      }];
    },
    useCallback(fn, deps) {
      const i = scope.cursor++, old = scope.slots[i];
      if (!old || deps.some((v, j) => !Object.is(v, old.deps[j]))) scope.slots[i] = { deps, fn };
      return scope.slots[i].fn;
    },
    useEffect(fn, deps) {
      const owner = scope, i = owner.cursor++, old = owner.slots[i];
      if (!old || deps.some((v, j) => !Object.is(v, old.deps[j]))) {
        owner.slots[i] = { deps, cleanup: old?.cleanup };
        owner.effects.push(() => { owner.slots[i].cleanup?.(); owner.slots[i].cleanup = fn(); });
      }
    },
  };
  const environment = { window, document, localStorage, setTimeout, clearTimeout,
    requestAnimationFrame: () => 1, cancelAnimationFrame() {}, HTMLElement: class {}, HTMLInputElement: class {} };
  const Probe = compile(engineProbeSource, {}).Probe;
  class Engine extends Probe {
    constructor() {
      super(); constructions++; engines.push(this);
      this.softwareRendering = software; this.draws = 0; this.disposed = false; this.renderingDeferred = false;
      this.filmCaptureActive = false; this.needleCount = 1; this.readyPromise = room.promise;
      this.startupDiagnosticsEnabled = diagnostics; this.allow = []; this.marks = []; this.holds = [];
      this.startupTrace = { mark: name => this.marks.push(name) };
    }
    deferRendering(value) { this.allow.push(!value); super.deferRendering(value); }
    holdPresentation(value) { this.holds.push(value); }
    setExplorationEnabled(value) { this.explorationEnabled = value; }
    presentSettings() {}
    recordStartup(name) { this.marks.push(name); }
    async addPhoto(...args) { addCalls.push(args.length); const index = Number(args[0].name.match(/photo-(\d+)/)[1]); accepted.push(index); return { id: String(index), name: args[0].name }; }
    randomizeTreePhotos() { this.randomized = (this.randomized || 0) + 1; }
    dispose() { this.disposed = true; }
    finishArrival() { this.finishedArrival = (this.finishedArrival || 0) + 1; }
    get canReplayArrival() { return true; }
    beginArrival(complete) { this.arrivalComplete = complete; return true; }
  }
  const loadExampleMemories = compile(sources.examples, {
    AbortController, setTimeout, clearTimeout, setInterval, clearInterval,
    require: name => ({ default: name }),
    File: class { constructor(parts, name, options) { this.name = name; this.type = options.type; } },
    fetch: async url => {
      const index = Number(url.match(/photo-(\d+)/)[1]); started.push(index);
      if (index === blockedPhoto) await photoBlock.promise;
      return { ok: !failedPhotos.includes(index), blob: async () => ({}) };
    },
  }).loadExampleMemories;
  const useCabinArrival = compile(sources.arrival, { ...environment, require: name => name === 'react' ? hooks : {} }).useCabinArrival;
  const Canvas = compile(canvasSource, {
    ...environment,
    require: name => {
      if (name === 'react') return hooks;
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
      if (name.includes('SceneStartupTrace')) return { SceneStartupTrace: { create() {} } };
      if (name.includes('PackedGeometryRuntime')) return { preparePackedFurniture: async () => {} };
      if (name === '@/lib/scene/engine') return importPending ? importBlock.promise : { ChristmasScene: Engine };
      throw Error(`Unexpected canvas dependency: ${name}`);
    },
  }).ChristmasCanvas;
  const ambient = { enabled: false, playing: false, setRoom: async () => {}, stop() {} };
  let journalEnabled;
  const journal = { points: [], collected: new Set(), open: false, last: journalLast ? { id: 'fixture-footprint' } : null,
    mark() {}, setOpen(value) { journal.open = value; pageScope.dirty = true; } };
  const Page = compile(pageSource, {
    ...environment,
    require: name => {
      if (name === 'react') return hooks;
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
      if (name === '@/components/ChristmasCanvas') return { ChristmasCanvas: Canvas };
      if (name === '@/lib/scene/examples') return { loadExampleMemories };
      if (name === '@/hooks/useCabinArrival') return { useCabinArrival };
      if (name === '@/hooks/useDiscoveryJournal') return { useDiscoveryJournal: (_scene, _zone, active) => {
        journalEnabled = active; return journal;
      } };
      if (name === '@/hooks/useDiscoveryChime') return { useDiscoveryChime: () => () => {} };
      if (name === '@/hooks/useFullscreenKeyboard') return { useFullscreenKeyboard() {} };
      if (name === '@/hooks/useCabinAmbience') return { useCabinAmbience: () => ambient };
      if (name === '@/hooks/useCampfireSound') return { useCampfireSound: () => ambient };
      if (name === '@/lib/scene/types') return { DEFAULT_SETTINGS: {} };
      if (name === '@/lib/scene/interactionState') return { IDLE_INTERACTION: {} };
      if (name === '@/lib/settings') return { readSettings: () => ({}) };
      if (name === '@/lib/scene/sceneKeyboard') return { canUseSceneShortcuts: () => false };
      return new Proxy({}, { get: (_target, key) => key });
    },
  }).default;
  const node = className => find(tree, n => n.props?.className === className);
  function render() {
    if (!mounted) return;
    let passes = 0;
    do {
      assert(++passes < 30, '渲染effect应稳定');
      pageScope.dirty = canvasScope.dirty = false;
      scope = pageScope; scope.cursor = 0; tree = Page(); tree.props.ref.current = appHost;
      const canvasNode = find(tree, n => n.type === Canvas);
      scope = canvasScope; scope.cursor = 0; canvasTree = Canvas(canvasNode.props); canvasTree.props.ref.current = canvasHost;
      // 与React被动effect顺序一致：本次所有首次effect先执行，动态import继续在微任务中完成。
      for (const effect of pageScope.effects.splice(0)) effect();
      for (const effect of canvasScope.effects.splice(0)) effect();
    } while (pageScope.dirty || canvasScope.dirty);
  }
  render();
  const canvasProps = () => find(tree, n => n.type === Canvas).props;
  return {
    room, photoBlock, importBlock, engines, started, accepted, addCalls, canvasProps, node,
    component: name => find(tree, n => n.type === name),
    render, get engine() { return engines.at(-1); }, get constructions() { return constructions; },
    async settle() { await flush(); render(); await flush(); render(); },
    tick() { this.engine.tick(); },
    escape() {
      const event = { key: 'Escape', target: {}, prevented: false, stopped: false,
        preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; } };
      window.dispatch('keydown', event); render(); return event;
    },
    get sceneRef() { return canvasProps().sceneRef; },
    get lateWrites() { return pageScope.lateWrites + canvasScope.lateWrites; },
    get journalEnabled() { return journalEnabled; },
    get listeners() { return window.count() + canvasHost.count() + document.count(); },
    unmount() {
      mounted = pageScope.mounted = canvasScope.mounted = false;
      for (const owner of [canvasScope, pageScope]) for (const slot of owner.slots) slot?.cleanup?.();
    },
  };
}

function blocked(f, label) {
  assert.equal(f.engine.renderingDeferred, true, `${label}: 必须保持停绘`);
  const before = f.engine.draws; f.tick(); assert.equal(f.engine.draws, before, `${label}: 真实animate入口阻止绘制`);
  assert.equal(f.canvasProps().interactive, false, `${label}: 输入不可开放`);
  assert.equal(f.canvasProps().explorationEnabled, false, `${label}: 探索不可开放`);
  assert.equal(f.node('scene-stage').props.inert, true);
  assert.equal(f.node('studio-interface').props.inert, true);
}

async function scenario(options) {
  const f = fixture(options); await f.settle();
  assert.equal(f.constructions, 1);
  assert(f.started.length > f.accepted.length && f.started.length - f.accepted.length <= 6,
    '停绘期间已请求但未消费的图片最多六张，后续仍按附件顺序加载');
  assert.deepEqual(f.accepted, [1, 2, 3, 4, 5, 6, 7]);
  if (!options.seen) {
    blocked(f, '首次loading');
    const event = f.escape(); assert(event.prevented && event.stopped, 'Escape继续消费并退出入场');
    assert.equal(f.engine.finishedArrival, 1); assert.equal(f.node('scene-loading').props.role, 'status');
  } else assert(f.node('scene-loading'), '复访使用原场景spinner');
  blocked(f, '照片与房间资产pending');
  assert(f.engine.allow.every(value => value === false), '构造后的同步gate与首次props effect不得抢先释放');
  f.room.resolve(); await f.settle(); blocked(f, '只有房间资产ready');
  f.photoBlock.resolve(); await f.settle();
  assert.equal(f.accepted.length, 50); assert(f.addCalls.every(count => count === 5));
  assert.equal(f.engine.randomized, 1); assert.equal(f.engine.renderingDeferred, false);
  assert.equal(f.canvasProps().interactive, true); assert.equal(f.canvasProps().explorationEnabled, true);
  assert.equal(f.node('scene-stage').props.inert, false); assert.equal(f.node('studio-interface').props.inert, false);
  assert.equal(f.node('scene-loading'), null); assert(f.engine.marks.includes('prepared'));
  f.tick(); assert.equal(f.engine.draws, 1, 'prepared后即刻恢复绘制许可'); f.unmount();
  return { firstVisit: !options.seen, complete: f.accepted.length, prematureRenderPermissions: 0 };
}

async function discoveryBoundary() {
  const closed = (f, label) => {
    assert.equal(f.journalEnabled, false, `${label}: journal hook应停止`);
    assert.equal(f.component('DiscoveryMoment'), null, `${label}: 外置探索入口应隐藏`);
    assert.equal(f.component('DiscoveryToast'), null, `${label}: 外置足迹toast应隐藏`);
  };
  const f = fixture({ software: true, seen: true, journalLast: true }); await f.settle();
  closed(f, '软件双Promise pending'); blocked(f, '探索边界pending');
  f.room.resolve(); await f.settle(); closed(f, '仅房间ready');
  f.photoBlock.resolve(); await f.settle();
  assert.equal(f.journalEnabled, true, 'prepared后journal hook恢复');
  assert(f.component('DiscoveryMoment'), 'prepared后探索入口恢复');
  assert(f.component('DiscoveryToast'), 'prepared后原足迹toast恢复');
  f.component('DiscoveryMoment').props.onOpen(); f.render();
  assert(f.component('DiscoveryJournal'), 'prepared后的真实入口回调正常打开手册'); f.unmount();
  const hardware = fixture({ software: false, seen: true, journalLast: true }); await hardware.settle();
  assert.equal(hardware.journalEnabled, true, 'hardware复访保持原足迹启用');
  assert(hardware.component('DiscoveryMoment')); assert(hardware.component('DiscoveryToast'));
  hardware.room.resolve(); hardware.photoBlock.resolve(); await hardware.settle(); hardware.unmount();
  const oldPage = sources.page
    .replace('Boolean(ready && !preparationPending && !failure', 'Boolean(ready && !failure')
    .replace('      {ready && !preparationPending && !failure', '      {ready && !failure')
    .replace('      {journal.last && ready && !preparationPending && !failure', '      {journal.last && ready && !failure');
  assert.equal(sources.page.split('!preparationPending').length - oldPage.split('!preparationPending').length, 3,
    '旧外置边界仅移除三个真实表达式gate');
  const old = fixture({ software: true, seen: true, journalLast: true, pageSource: oldPage }); await old.settle();
  assert.throws(() => assert.equal(old.journalEnabled, false), assert.AssertionError);
  assert.throws(() => assert.equal(old.component('DiscoveryMoment'), null), assert.AssertionError);
  assert.throws(() => assert.equal(old.component('DiscoveryToast'), null), assert.AssertionError);
  old.room.resolve(); old.photoBlock.resolve(); await old.settle(); old.unmount();
  return { pendingHookAndExternalEntriesClosed: true, preparedRestoresEntriesAndClick: true,
    hardwareRevisitUnchanged: true, oldBoundaryNegativeControlsRejected: 3 };
}

(async () => {
  if (process.argv.includes('--discovery-boundary')) {
    console.log(JSON.stringify({ ok: true, discoveryBoundary: await discoveryBoundary(), fullSuiteRerun: false }, null, 2));
    return;
  }
  const cases = [];
  cases.push(await scenario({ software: true, seen: true }));
  cases.push(await scenario({ software: true, seen: false }));
  {
    const f = fixture({ software: true, seen: false }); await f.settle();
    f.component('StudioArrival').props.onStart(); f.render();
    assert.equal(f.engine.arrivalComplete, undefined, '首次资源未ready不可开始入场');
    blocked(f, '首次未跳过入场');
    f.room.resolve(); f.photoBlock.resolve(); await f.settle();
    assert.equal(f.component('StudioArrival').props.phase, 'invitation');
    assert.equal(f.engine.renderingDeferred, false, 'prepared开放绘制且保持原入场邀请');
    assert.equal(f.canvasProps().interactive, false, '原入场幕仍控制交互');
    f.component('StudioArrival').props.onStart(); f.render();
    assert.equal(f.component('StudioArrival').props.phase, 'arriving');
    f.engine.arrivalComplete(); f.render();
    assert.equal(f.canvasProps().interactive, true); assert.equal(f.node('scene-stage').props.inert, false);
    f.unmount();
  }
  {
    const f = fixture({ software: false, seen: true }); await f.settle();
    assert.equal(f.engine.requiresPreparedRendering, false); assert.equal(f.engine.renderingDeferred, false);
    assert.equal(f.canvasProps().interactive, true); assert.equal(f.node('scene-loading'), null);
    f.tick(); assert.equal(f.engine.draws, 1, 'hardware复访沿用即时绘制');
    f.room.resolve(); f.photoBlock.resolve(); await f.settle(); f.unmount();
  }
  {
    const f = fixture({ software: true, seen: true, blockedPhoto: 0 }); await f.settle();
    assert.equal(f.accepted.length, 50); blocked(f, '照片ready但房间pending');
    f.room.resolve(); await f.settle(); assert.equal(f.engine.renderingDeferred, false); f.unmount();
  }
  {
    const f = fixture({ software: true, seen: true, blockedPhoto: 0, failedPhotos: [3, 9] }); await f.settle();
    assert.deepEqual(f.accepted, Array.from({ length: 50 }, (_, i) => i + 1).filter(i => i !== 3 && i !== 9));
    blocked(f, '单张失败但房间pending'); f.room.resolve(); await f.settle();
    assert.equal(f.engine.renderingDeferred, false); assert.equal(f.engine.randomized, 1); f.unmount();
  }
  {
    const f = fixture({ software: true, seen: true }); await f.settle();
    f.room.reject(Error('assets failed')); await f.settle(); blocked(f, '房间ready失败');
    assert(f.node('scene-failure')); assert.equal(f.node('scene-loading'), null);
    f.photoBlock.resolve(); await f.settle(); blocked(f, '失败后照片完成');
    assert(!f.engine.marks.includes('prepared')); f.unmount();
  }
  for (const replace of [false, true]) for (const rejectReady of [false, true]) {
    const f = fixture({ software: true, seen: true, diagnostics: true }); await f.settle();
    const engine = f.engine, before = engine.marks.length;
    if (replace) f.sceneRef.current = { replacement: true };
    else f.unmount();
    if (rejectReady) f.room.reject(Error('late failure')); else f.room.resolve();
    f.photoBlock.resolve(); await f.settle();
    assert.equal(engine.marks.length, before, '旧实例异步回调不得发布prepared/photos-ready');
    assert.equal(f.accepted.length, 7); assert.equal(f.lateWrites, 0); assert.equal(engine.randomized, undefined);
    if (replace) { f.sceneRef.current = engine; f.unmount(); }
    assert.equal(f.listeners, 0, '卸载清理所有真实初始化和入场监听');
  }
  {
    const f = fixture({ importPending: true }); f.unmount();
    f.importBlock.resolve({ ChristmasScene: class { constructor() { throw Error('不得构造'); } } });
    await f.settle(); assert.equal(f.constructions, 0); assert.equal(f.lateWrites, 0);
  }
  const legacyCanvas = sources.canvas.replace('deferred.current || Boolean(engine.requiresPreparedRendering)', 'deferred.current');
  assert.notEqual(legacyCanvas, sources.canvas, '旧构造gate变异必须匹配真实代码');
  const f = fixture({ canvasSource: legacyCanvas }); await f.settle();
  assert(f.engine.allow.includes(true), '旧arrival-only构造gate出现真实提前绘制许可');
  assert.throws(() => assert(f.engine.allow.every(value => !value)), assert.AssertionError);
  f.room.resolve(); f.photoBlock.resolve(); await f.settle(); f.unmount();
  const legacyPage = sources.page.replace("deferRendering={arrival.phase === 'loading' || preparationPending}", "deferRendering={arrival.phase === 'loading'}");
  assert.notEqual(legacyPage, sources.page, '旧JSX gate变异必须匹配真实代码');
  const old = fixture({ pageSource: legacyPage }); await old.settle();
  blocked(old, '旧arrival-only JSX仍被构造gate挡住');
  old.room.resolve(); old.photoBlock.resolve(); await old.settle();
  assert.throws(() => assert.equal(old.engine.renderingDeferred, false, 'prepared必须开放绘制'), /prepared必须开放绘制/);
  old.unmount();
  const discovery = await discoveryBoundary();
  console.log(JSON.stringify({ ok: true, softwareCases: cases, hardwareRevisitImmediate: true,
    bothPromiseOrders: true, failedPhotosKeepOrder: true, roomFailureStaysBlocked: true,
    unmountAndReplacementLateWrites: 0, firstPropsEffectDoesNotRelease: true,
    preparedRestoresInputSpinnerAndInert: true, escapeKeepsOriginalFlow: true,
    negativeControls: ['arrival-only constructor permission', 'arrival-only JSX rendering gate'],
    discoveryBoundary: discovery,
    fullModelsBrowserNetworkOrPhotoTraceBenchmarks: false }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
