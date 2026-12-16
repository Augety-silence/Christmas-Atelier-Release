const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

// 执行真实 hook 的异步配置和 effect 生命周期；不宣称浏览器网络故障验收。
function compile(source, globals) {
  const exported = {};
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: exported, ...globals });
  return exported;
}
const discoveries = compile(fs.readFileSync('src/lib/keepsakes/discovery.ts', 'utf8'), {});
const hookSource = fs.readFileSync('src/hooks/useDiscoveryJournal.ts', 'utf8')
  .replaceAll('import.meta.env.BASE_URL', "'/christmas/'");
const KEY = 'christmas-discovery-journal-v1';
const custom = { id: 'our-extra', title: '我们的彩蛋', icon: 'star', zone: 'interior',
  position: [0, 1.7, 2], radius: 1, enabled: true, content: '用户补充的内容' };
const disabled = { ...custom, id: 'retired-extra', enabled: false };
const ids = journal => [...journal.collected].sort();
function mount(storage, { zone = 'interior', active = false, onComplete } = {}) {
  const slots = [], effects = [], pendingEffects = [], requests = [], writes = [], timers = new Map();
  let cursor = 0, dirty = true, mounted = true, view, nextTimer = 1, now = 0;
  const listeners = new Set();
  const document = { hidden: false, addEventListener: (_name, callback) => listeners.add(callback),
    removeEventListener: (_name, callback) => listeners.delete(callback) };
  const options = { zone, active, onComplete };
  const scene = { current: { discoveryPose: { zone, position: { x: 0, y: 1.7, z: 2 } },
    isDiscoveryVisible: () => true } };
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!slots[i]) slots[i] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[i].value, next => {
        if (!mounted) return;
        const value = typeof next === 'function' ? next(slots[i].value) : next;
        if (!Object.is(value, slots[i].value)) { slots[i].value = value; dirty = true; }
      }];
    },
    useRef(initial) { const i = cursor++; return slots[i] || (slots[i] = { current: initial }); },
    useCallback(callback, deps) {
      const i = cursor++;
      if (!slots[i] || !same(slots[i].deps, deps)) slots[i] = { deps, value: callback };
      return slots[i].value;
    },
    useEffect(callback, deps) {
      const i = cursor++;
      if (!effects[i] || !same(effects[i].deps, deps)) {
        pendingEffects.push({ i, callback });
        effects[i] = { deps, cleanup: effects[i]?.cleanup };
      }
    },
  };
  const localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => { writes.push({ key, value }); storage.set(key, value); },
  };
  const { useDiscoveryJournal } = compile(hookSource, {
    AbortController, localStorage, Set, Math, Number, document, performance: { now: () => now },
    fetch: (url, options) => new Promise((resolve, reject) => { requests.push({ url, options, resolve, reject }); }),
    setTimeout: callback => { const id = nextTimer++; timers.set(id, { callback, repeat: false }); return id; },
    clearTimeout: id => timers.delete(id),
    setInterval: callback => { const id = nextTimer++; timers.set(id, { callback, repeat: true }); return id; },
    clearInterval: id => timers.delete(id),
    require: name => name === 'react' ? react : discoveries,
  });
  function flush() {
    let renders = 0;
    while (dirty && mounted) {
      assert(++renders < 30, 'hook effect 不得造成重复渲染环');
      dirty = false; cursor = 0;
      view = useDiscoveryJournal(scene, options.zone, options.active, options.onComplete);
      for (const { i, callback } of pendingEffects.splice(0)) {
        effects[i].cleanup?.(); effects[i].cleanup = callback();
      }
    }
    return view;
  }
  flush();
  return {
    requests, writes, scene,
    hide(value) { document.hidden = value; for (const callback of listeners) callback(); },
    get view() { return flush(); },
    async settle() { for (let i = 0; i < 8; i++) await Promise.resolve(); return flush(); },
    resolve(value, ok = true) { requests[0].resolve({ ok, json: async () => value }); },
    reject() { requests[0].reject(new Error('configuration request failed')); },
    rerender(changes = {}) { Object.assign(options, changes); dirty = true; return flush(); },
    poll(ms = 300) { now += ms; for (const timer of [...timers.values()]) if (timer.repeat) timer.callback(); return flush(); },
    expireMoment() { const entry = [...timers].find(([, timer]) => !timer.repeat);
      if (entry) { timers.delete(entry[0]); entry[1].callback(); } return flush(); },
    get timers() { return timers.size; },
    unmount() { mounted = false; for (const effect of effects) effect?.cleanup?.(); },
  };
}
(async () => {
  const cases = [];
  for (const mode of ['network-failure', 'http-failure', 'invalid-configuration', 'empty-configuration']) {
    const storage = new Map([[KEY, JSON.stringify(['our-extra', 'retired-extra'])]]);
    const h = mount(storage);
    if (mode === 'network-failure') h.reject();
    else h.resolve(mode === 'invalid-configuration' ? [{ id: 'invalid' }] : [], mode !== 'http-failure');
    await h.settle();
    assert.deepEqual(ids(h.view), ['our-extra', 'retired-extra']);
    assert.equal(h.writes.length, 0, `${mode} 不能清除曾经成功保存的自定义点`);
    assert.deepEqual(JSON.parse(storage.get(KEY)), ['our-extra', 'retired-extra']);
    h.unmount(); cases.push(mode);
  }
  const storage = new Map([[KEY, JSON.stringify(['our-extra', 'retired-extra', 'deleted-extra'])]]);
  const h = mount(storage, { active: true });
  h.resolve([custom, disabled]); await h.settle();
  assert.deepEqual(ids(h.view), ['our-extra'], '成功配置保留已启用，清理已删除与已禁用');
  assert.deepEqual(JSON.parse(storage.get(KEY)), ['our-extra']);
  h.view.setOpen(true); h.rerender(); h.view.setOpen(false); h.rerender();
  assert.equal(h.requests.length, 1, '开关面板和重渲染不重复获取配置');
  assert.equal(h.requests[0].url, '/christmas/discoveries.json');
  h.unmount(); cases.push('valid-configuration-and-single-fetch');

  const refreshed = mount(storage); refreshed.resolve([custom, disabled]); await refreshed.settle();
  assert.deepEqual(ids(refreshed.view), ['our-extra'], '新挂载读取本地已保存足迹');
  assert.equal(refreshed.writes.length, 0, '刷新无无意义重复持久化');
  refreshed.unmount(); cases.push('refresh-preserves-custom');

  const lateStorage = new Map([[KEY, JSON.stringify(['our-extra', 'retired-extra'])]]);
  const aborted = mount(lateStorage); aborted.unmount(); aborted.resolve([disabled]); await aborted.settle();
  assert(aborted.requests[0].options.signal.aborted, '卸载会终止请求');
  assert.equal(aborted.writes.length, 0, '延迟响应在卸载后不能写保存记录');
  assert.deepEqual(JSON.parse(lateStorage.get(KEY)), ['our-extra', 'retired-extra']);
  cases.push('aborted-response-does-not-write');

  const freshStorage = new Map();
  const stamp = mount(freshStorage, { active: true }); stamp.resolve([custom]); await stamp.settle();
  stamp.poll(); assert.equal(stamp.view.collected.size, 0, '短暂走过不立即触发');
  stamp.scene.current.discoveryPose.position.x = 3;
  stamp.poll(); stamp.poll();
  assert.equal(stamp.view.collected.size, 0, '走出范围后观察时间清零');
  stamp.scene.current.discoveryPose.position.x = 0;
  stamp.scene.current.isDiscoveryVisible = () => false;
  stamp.poll(); stamp.poll(); stamp.poll();
  assert.equal(stamp.view.collected.size, 0, '隔墙不自动解锁');
  stamp.scene.current.isDiscoveryVisible = () => true;
  stamp.poll(); stamp.poll(); stamp.hide(true); stamp.poll(5000);
  assert.equal(stamp.view.collected.size, 0, '后台等待不累计观察时间');
  stamp.hide(false); stamp.poll(); stamp.poll();
  assert.equal(stamp.view.collected.size, 0, '回到页面重新计时');
  stamp.view.setOpen(true); stamp.rerender(); stamp.poll(5000);
  assert.equal(stamp.view.collected.size, 0, '查看面板期间不自动解锁');
  stamp.view.setOpen(false); stamp.rerender(); stamp.poll(); stamp.poll();
  assert.deepEqual(ids(stamp.view), ['our-extra']);
  stamp.poll(); assert.equal(stamp.writes.length, 1, '已解锁点不重复保存');
  assert.deepEqual(JSON.parse(freshStorage.get(KEY)), ['our-extra']);
  stamp.unmount(); assert.equal(stamp.timers, 0); cases.push('natural-proximity-visibility-and-active-time');
  const floor = mount(new Map(), { active: true }); floor.resolve([custom]); await floor.settle();
  floor.scene.current.discoveryPose.zone = 'basement'; floor.poll(); floor.poll(); floor.poll();
  assert.equal(floor.view.collected.size, 0, '实际楼层不符不能解锁');
  floor.scene.current.discoveryPose.zone = 'interior'; floor.rerender({ active: false }); floor.poll(5000);
  assert.equal(floor.view.collected.size, 0, '转场或详情期间不解锁');
  floor.rerender({ active: true }); floor.poll(); floor.poll();
  assert.deepEqual(ids(floor.view), ['our-extra']); floor.unmount(); cases.push('natural-floor-and-transition-guards');
  const events = mount(new Map(), { zone: 'exterior' });
  events.resolve([{ ...custom, id: 'album-extra', position: undefined, event: 'album' }]); await events.settle();
  events.view.mark('album'); events.rerender();
  assert.equal(events.view.collected.size, 0, '室外打开相册不能解锁室内事件点');
  events.scene.current.discoveryPose.zone = 'interior';
  events.view.mark('album'); events.rerender();
  assert.deepEqual(ids(events.view), ['album-extra'], '事件按实际scene区域判定');
  events.unmount(); cases.push('event-uses-actual-scene-zone');
  const sounded = [];
  const queued = mount(new Map(), { zone: 'interior', onComplete: point => sounded.push(point.id) });
  queued.resolve([{ ...custom, id: 'first', position: undefined, event: 'album' },
    { ...custom, id: 'second', position: undefined, event: 'album' }]); await queued.settle();
  queued.view.mark('album'); queued.view.mark('album'); queued.rerender();
  assert.deepEqual(ids(queued.view), ['first', 'second'], '同批快速重复触发立即去重');
  assert.equal(queued.view.last.id, 'first'); assert.deepEqual(sounded, ['first']);
  queued.rerender(); assert.deepEqual(sounded, ['first'], '重渲染不重放提示音');
  queued.expireMoment(); assert.equal(queued.view.last.id, 'second');
  assert.deepEqual(sounded, ['first', 'second'], '第二条通知出现时才响自己的提示音');
  queued.expireMoment(); assert.equal(queued.view.last, null);
  queued.view.mark('album'); queued.rerender(); assert.deepEqual(sounded, ['first', 'second']);
  queued.unmount(); assert.equal(queued.timers, 0, '卸载清理通知队列');
  cases.push('deduplicated-queue-and-event-only-chime');
  const canvas = ts.createSourceFile('ChristmasCanvas.tsx', fs.readFileSync('src/components/ChristmasCanvas.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let floorStart;
  const visit = node => {
    if (ts.isVariableDeclaration(node) && node.name.getText(canvas) === 'floorStart') floorStart = node;
    ts.forEachChild(node, visit);
  };
  visit(canvas); assert(floorStart);
  const travel = [];
  const handler = compile(`export const floorStart = ${floorStart.initializer.getText(canvas)}`, {
    callbacks: { current: { onTravel: (active, label) => travel.push([active, label]) } },
  });
  handler.floorStart({ detail: true }); handler.floorStart({ detail: false });
  assert.deepEqual(travel, [[true, 'Welcome to Zootopia'], [true, '回到暖厅']]);
  cases.push('actual-basement-transition-greeting');
  console.log(JSON.stringify({ result: '真实useDiscoveryJournal hook生命周期回归通过', cases, browserNetworkFailureTest: false }));
})().catch(error => { console.error(error); process.exitCode = 1; });
