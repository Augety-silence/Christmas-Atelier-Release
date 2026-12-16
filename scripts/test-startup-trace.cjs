const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const exported = {};
vm.runInNewContext(
  ts.transpileModule(fs.readFileSync('src/lib/scene/SceneStartupTrace.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
  { exports: exported, URLSearchParams },
);
const { SceneStartupTrace } = exported;

function fixture(search = '?sceneDiagnostics=1', observerMode = 'supported') {
  let time = 100;
  let writes = 0;
  const listeners = new Set();
  const observers = [];
  const timing = new Map();
  const performance = {
    now: () => time,
    mark(name, options) { timing.set(name, options.startTime); },
    clearMarks(name) { timing.delete(name); },
  };
  class Observer {
    static supportedEntryTypes = observerMode === 'unsupported' ? ['resource'] : ['longtask'];
    constructor(callback) {
      if (observerMode === 'throws') throw new Error('observer unavailable');
      this.callback = callback;
      this.disconnected = false;
      observers.push(this);
    }
    observe(options) { this.options = options; }
    disconnect() { this.disconnected = true; }
    deliver(entries) { this.callback({ getEntries: () => entries }); }
  }
  const view = { location: { search }, performance };
  if (observerMode !== 'absent') view.PerformanceObserver = Observer;
  const document = {
    hidden: false,
    defaultView: view,
    addEventListener(name, callback) { assert.equal(name, 'visibilitychange'); listeners.add(callback); },
    removeEventListener(name, callback) { assert.equal(name, 'visibilitychange'); listeners.delete(callback); },
  };
  const host = { ownerDocument: document, dataset: new Proxy({}, {
    set(target, key, value) { writes++; target[key] = value; return true; },
  }) };
  return {
    host, view, document, observers, timing, listeners,
    setTime(value) { time = value; },
    writes: () => writes,
    visibility(hidden) { document.hidden = hidden; for (const listener of listeners) listener(); },
  };
}
const plain = value => JSON.parse(JSON.stringify(value));
const longTask = (startTime, duration = 60) => ({
  entryType: 'longtask', startTime, duration,
  get name() { throw new Error('不得读取任务名称'); },
  get attribution() { throw new Error('不得读取资源或用户来源'); },
});

for (const query of ['', '?sceneDiagnostics=0', '?sceneDiagnostics=true', '?sceneDiagnostics=11']) {
  const f = fixture(query);
  Object.defineProperty(f.view, 'performance', { get() { throw new Error('关闭时不得启动时钟'); } });
  assert.equal(SceneStartupTrace.create(f.host), undefined);
  assert.equal(SceneStartupTrace.forHost(f.host), undefined);
  assert.equal(f.listeners.size, 0);
  assert.equal(f.observers.length, 0);
  assert.equal(f.writes(), 0, '默认关闭不写dataset');
}
assert.equal(SceneStartupTrace.create({ ownerDocument: { defaultView: null } }), undefined);

{
  const f = fixture('?unrelated=private&sceneDiagnostics=1');
  const trace = SceneStartupTrace.create(f.host);
  assert(trace);
  assert.equal(SceneStartupTrace.create(f.host), trace, '同一host复用，避免重复监听');
  assert.equal(SceneStartupTrace.forHost(f.host), trace);
  assert.equal(f.listeners.size, 1);
  assert.equal(f.observers.length, 1);
  assert.equal(f.observers[0].options.type, 'longtask', '只观察longtask');
  f.setTime(120); trace.mark('module-loaded');
  const writes = f.writes();
  f.setTime(140); trace.mark('module-loaded');
  assert.equal(f.writes(), writes, '重复里程碑无重复序列化');
  assert(trace.has('module-loaded'));
  assert(!trace.has('missing'));
  assert.deepEqual(plain(trace.snapshot().milestones), [{ name: 'module-loaded', timeMs: 20, hidden: false }]);
  assert.match(trace.snapshot().source, /CPU/);
  const copy = trace.snapshot();
  copy.milestones[0].timeMs = 999;
  copy.longTasks.push({ timeMs: 0, durationMs: 0, hidden: true });
  copy.visibility[0].hidden = true;
  assert.equal(trace.snapshot().milestones[0].timeMs, 20, '快照深复制');
  assert.equal(trace.snapshot().longTasks.length, 0);
  assert.equal(trace.snapshot().visibility[0].hidden, false);
  assert(!f.host.dataset.startupTrace.includes('private'), '不保存URL或额外查询参数');
  const original = plain(JSON.parse(f.host.dataset.startupTrace));
  assert.deepEqual(original, plain(trace.snapshot()));
  f.setTime(150); f.visibility(true); trace.mark('assets-ready');
  f.observers[0].deliver([longTask(130, 70)]);
  assert.deepEqual(plain(trace.snapshot().longTasks), [{ timeMs: 30, durationMs: 70, hidden: true }]);
  assert.equal(trace.snapshot().milestones[1].hidden, true);
  assert.equal(trace.snapshot().visibility.at(-1).timeMs, 50);
  f.timing.set('other-feature-mark', 90);
  const owned = [...f.timing.keys()].filter(name => name !== 'other-feature-mark');
  assert.equal(owned.length, 2);
  const saved = f.host.dataset.startupTrace;
  const savedWrites = f.writes();
  trace.dispose(); trace.dispose();
  assert.equal(f.listeners.size, 0);
  assert.equal(f.observers[0].disconnected, true);
  assert.equal(SceneStartupTrace.forHost(f.host), undefined);
  assert.deepEqual([...f.timing.keys()], ['other-feature-mark'], '只清理自己的UserTiming');
  trace.mark('late'); f.observers[0].deliver([longTask(180)]); f.visibility(false);
  assert.equal(f.host.dataset.startupTrace, saved, 'dispose保留最后可读证据且拒绝晚回调');
  assert.equal(f.writes(), savedWrites, 'dispose和晚回调无重复dataset写入');
  const next = SceneStartupTrace.create(f.host);
  assert.notEqual(next, trace);
  f.setTime(160); next.mark('next-instance');
  trace.dispose();
  assert.equal(SceneStartupTrace.forHost(f.host), next, '旧实例不删除新实例');
  assert.equal(next.snapshot().milestones.length, 1);
  next.dispose();
}

{
  const a = fixture(); const b = fixture();
  const first = SceneStartupTrace.create(a.host); const second = SceneStartupTrace.create(b.host);
  first.mark('ready'); second.mark('ready');
  const nameA = [...a.timing.keys()][0]; const nameB = [...b.timing.keys()][0];
  assert.notEqual(nameA, nameB, '跨host的UserTiming前缀唯一');
  first.dispose();
  assert.equal(b.timing.has(nameB), true);
  second.dispose();
}

{
  const f = fixture(); const trace = SceneStartupTrace.create(f.host);
  for (const value of [NaN, Infinity, -Infinity, 99]) {
    f.setTime(value); trace.mark('finite-retry'); f.visibility(true);
  }
  assert.equal(trace.has('finite-retry'), false, '非法时钟不占用里程碑名');
  assert.equal(trace.snapshot().visibility.length, 1);
  f.setTime(101); trace.mark('finite-retry');
  trace.mark('x'.repeat(65)); trace.mark('contains private content');
  f.observers[0].deliver([
    longTask(NaN), longTask(Infinity), longTask(99), longTask(110, NaN),
    longTask(110, Infinity), longTask(110, -1), { entryType: 'resource', startTime: 110, duration: 60 },
  ]);
  assert.equal(trace.snapshot().milestones.length, 1);
  assert.equal(trace.snapshot().longTasks.length, 0, '非法、过往及非longtask条目不污染数据');
  assert(!f.host.dataset.startupTrace.includes('null'), 'JSON中没有非有限数字转成的null');
  trace.dispose();
  const invalid = fixture(); invalid.setTime(NaN);
  assert.equal(SceneStartupTrace.create(invalid.host), undefined);
  assert.equal(invalid.listeners.size, 0);
  assert.equal(invalid.observers.length, 0);
  assert.equal(invalid.writes(), 0);
}

{
  const f = fixture(); const trace = SceneStartupTrace.create(f.host);
  for (let i = 0; i < 80; i++) { f.setTime(100 + i); trace.mark(`phase-${i}`); }
  f.observers[0].deliver(Array.from({ length: 180 }, (_, i) => longTask(110 + i)));
  for (let i = 0; i < 100; i++) { f.setTime(200 + i); f.visibility(i % 2 === 0); }
  const snapshot = trace.snapshot();
  assert.equal(snapshot.milestones.length, 48);
  assert.equal(snapshot.longTasks.length, 128);
  assert.equal(snapshot.visibility.length, 64);
  assert.equal(trace.has('phase-79'), false);
  const savedWrites = f.writes();
  trace.mark('over-limit'); f.observers[0].deliver([longTask(500)]); f.visibility(true);
  assert.equal(f.writes(), savedWrites, '达到上限后不再增长或写dataset');
  trace.dispose();
}

for (const mode of ['unsupported', 'absent', 'throws']) {
  const f = fixture('?sceneDiagnostics=1', mode);
  const trace = SceneStartupTrace.create(f.host);
  assert(trace, 'Observer不可用不阻断启动');
  trace.mark('ready');
  assert.equal(trace.snapshot().milestones.length, 1);
  trace.dispose();
  assert.equal(f.listeners.size, 0);
}
console.log('startup trace passed：默认零开销、隔离UserTiming、有效时钟、有界数据、卸载与晚回调');
