const assert = require('node:assert/strict');
const fs = require('node:fs');
const cp = require('node:child_process');
const vm = require('node:vm');
const ts = require('typescript');
const THREE = require('three');

const traceSource = fs.readFileSync('src/lib/scene/PhotoStartupTrace.ts', 'utf8');
function moduleFrom(source, extras = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, URLSearchParams, AbortController,
    setTimeout, clearTimeout, setInterval, clearInterval, ...extras });
  return exports;
}
const { PhotoStartupTrace } = moduleFrom(traceSource);
const plain = value => JSON.parse(JSON.stringify(value));
function fixture(search = '?sceneDiagnostics=1', readonly = false) {
  let now = 100, reads = 0, writes = 0;
  const view = { location: { search }, performance: { now: () => { reads++; return now; } } };
  Object.defineProperty(view, 'PerformanceObserver', { get() { throw Error('不应创建Observer'); } });
  const host = { ownerDocument: { defaultView: view }, dataset: new Proxy({}, {
    set(target, key, value) {
      if (readonly) throw Error('readonly dataset');
      writes++; target[key] = value; return true;
    },
  }) };
  return { host, view, time: value => { now = value; }, reads: () => reads, writes: () => writes };
}

for (const query of ['', '?sceneDiagnostics=0', '?sceneDiagnostics=true', '?sceneDiagnostics=11']) {
  const f = fixture(query);
  Object.defineProperty(f.view, 'performance', { get() { throw Error('默认不得读取clock'); } });
  assert.equal(PhotoStartupTrace.create(f.host), undefined);
  assert.equal(f.reads(), 0); assert.equal(f.writes(), 0);
}
assert.equal(PhotoStartupTrace.create({ get ownerDocument() { throw Error('document unavailable'); } }), undefined);
{
  const f = fixture('?private=do-not-record&sceneDiagnostics=1'), trace = PhotoStartupTrace.create(f.host);
  assert(trace); assert.equal(PhotoStartupTrace.create(f.host), trace); assert.equal(f.reads(), 1);
  for (const index of [0, 51, -1, 1.1, NaN, Infinity, undefined]) assert.equal(trace.forPhoto(index), undefined);
  const ctx = trace.forPhoto(1); assert.equal(trace.forPhoto(1), ctx);
  for (const [stage, start, end] of [['fetch', 110, 125], ['blob', 126, 150], ['add', 160, 200],
    ['decode', 161, 190], ['canvas', 192, 198], ['accept', 201, 204]]) {
    f.time(start); ctx.begin(stage); f.time(end); ctx.end(stage);
  }
  const record = trace.snapshot().records[0];
  assert.equal(record.status, 'complete'); assert.equal(record.stages.fetch.durationMs, 15);
  assert.equal(record.stages.blob.durationMs, 24); assert.equal(record.stages.accept.durationMs, 3);
  const copy = trace.snapshot(); copy.records[0].stages.fetch.durationMs = 999;
  assert.equal(trace.snapshot().records[0].stages.fetch.durationMs, 15, '快照深复制');
  assert(!f.host.dataset.photoStartupTrace.includes('do-not-record'));
  assert.match(trace.snapshot().source, /不代表GPU/);
  const second = trace.forPhoto(2); f.time(210); second.begin('add'); second.begin('decode');
  f.time(240); second.fail('decode'); f.time(250); second.fail('add');
  const failed = trace.snapshot().records[1];
  assert.equal(failed.failureStage, 'decode'); assert.equal(failed.stages.add.durationMs, 40);
  for (let i = 3; i <= 80; i++) trace.forPhoto(i);
  assert.equal(trace.snapshot().records.length, 50);
  const before = f.writes(); trace.dispose(); assert.equal(f.writes(), before + 1);
  const saved = f.host.dataset.photoStartupTrace; assert(JSON.parse(saved).disposed);
  const count = f.writes(); ctx.begin('fetch'); second.fail('add'); second.cancel(); trace.forPhoto(3);
  trace.dispose(); assert.equal(f.writes(), count); assert.equal(f.host.dataset.photoStartupTrace, saved);
  assert.deepEqual(plain(trace.snapshot()), JSON.parse(saved), '终态保留且晚写0');
  assert.notEqual(PhotoStartupTrace.create(f.host), trace);
}
{
  const f = fixture(), trace = PhotoStartupTrace.create(f.host), ctx = trace.forPhoto(1);
  for (const value of [NaN, Infinity, -1, 99]) { f.time(value); ctx.begin('fetch'); }
  assert.equal(Object.keys(trace.snapshot().records[0].stages).length, 0);
  f.time(110); ctx.begin('fetch'); f.time(105); ctx.end('fetch');
  assert.equal(trace.snapshot().records[0].stages.fetch.endMs, undefined);
  ctx.begin('private-url'); ctx.begin(undefined); ctx.fail('private-url');
  assert(!f.host.dataset.photoStartupTrace.includes('private-url'));
  const bad = fixture(); bad.time(NaN); assert.equal(PhotoStartupTrace.create(bad.host), undefined);
}
for (const mode of ['readonly', 'json-fails', 'clock-fails']) {
  const f = fixture('?sceneDiagnostics=1', mode === 'readonly');
  const api = mode === 'json-fails' ? moduleFrom(traceSource, { JSON: { stringify() { throw Error('JSON unavailable'); } } }) : { PhotoStartupTrace };
  const trace = api.PhotoStartupTrace.create(f.host), ctx = trace.forPhoto(1);
  if (mode === 'clock-fails') f.view.performance.now = () => { throw Error('clock unavailable'); };
  assert.doesNotThrow(() => { ctx.begin('fetch'); ctx.end('fetch'); ctx.fail('fetch'); trace.dispose(); });
}

const exampleSource = fs.readFileSync('src/lib/scene/examples.ts', 'utf8');
const originalExamples = cp.execFileSync('git', ['show', 'HEAD:src/lib/scene/examples.ts'], { encoding: 'utf8' });
function examples(source, fetch) {
  return moduleFrom(source, {
    require: name => ({ default: name }), fetch,
    File: class { constructor(parts, name, options) { this.name = name; this.type = options.type; this.size = 1; } },
  }).loadExampleMemories;
}
const indexOf = value => Number(value.match(/photo-(\d+)/)[1]);
const flush = async () => { for (let i = 0; i < 240; i++) await Promise.resolve(); };
async function defaultRun(source) {
  const handlers = [], args = [], accepted = [];
  class TaggedPromise extends Promise {
    constructor(executor, tag) { super(executor); this.tag = tag; }
    then(...callbacks) { if (this.tag) handlers.push(this.tag); return super.then(...callbacks); }
  }
  const fetch = url => new TaggedPromise(resolve => resolve({ ok: true,
    blob: () => new TaggedPromise(done => done({}), `blob-${indexOf(url)}`),
  }), `fetch-${indexOf(url)}`);
  const engine = { addPhoto(...values) { args.push(values.length);
    return new TaggedPromise(resolve => resolve({ name: values[0].name }), `add-${indexOf(values[0].name)}`); }, randomizeTreePhotos() {} };
  await examples(source, fetch)(engine, record => accepted.push(record.name), () => true);
  return { handlers, args, accepted };
}

function textureMethod(source) {
  const ast = ts.createSourceFile('memories.ts', source, ts.ScriptTarget.Latest, true);
  const cls = ast.statements.find(s => ts.isClassDeclaration(s) && s.name.text === 'TreeMemories');
  return cls.members.find(m => m.name && m.name.getText(ast) === 'texture').getText(ast);
}
const memorySource = fs.readFileSync('src/lib/scene/memories.ts', 'utf8');
const originalMemory = cp.execFileSync('git', ['show', 'HEAD:src/lib/scene/memories.ts'], { encoding: 'utf8' });
function textureProbe(source, createImageBitmap, drawing) {
  return moduleFrom(`class Probe { ${textureMethod(source)} } exports.Probe=Probe;`, {
    THREE, createImageBitmap,
    document: { createElement: () => ({ width: 1, height: 1, getContext: () => ({ drawImage: drawing }), toDataURL: () => 'data:image/jpeg;base64,fixture' }) },
  }).Probe;
}

(async () => {
  const baseline = await defaultRun(originalExamples), current = await defaultRun(exampleSource);
  assert.deepEqual(current.args, baseline.args, '默认addPhoto的5参数完全保持');
  assert.deepEqual(current.accepted, baseline.accepted, '全部照片附件顺序完全保持');
  assert.deepEqual(current.handlers.slice().sort(), baseline.handlers.slice().sort(), '每张照片fetch/blob/add仍只各处理一次');
  assert.equal(current.handlers.length, 150); assert(current.args.every(count => count === 5));

  for (const pending of ['fetch', 'decode']) {
    const f = fixture(), trace = PhotoStartupTrace.create(f.host), accepted = [], started = [];
    let release; const blocked = new Promise(resolve => { release = resolve; });
    const load = examples(exampleSource, async url => { const i = indexOf(url); started.push(i);
      if (pending === 'fetch' && i === 8) await blocked;
      return { ok: true, blob: async () => ({}) }; });
    const engine = { async addPhoto(file, _example, _fit, _wall, _url, ctx) {
      if (pending === 'decode' && indexOf(file.name) === 8) { ctx.begin('decode'); await blocked; ctx.end('decode'); }
      return { name: file.name }; }, randomizeTreePhotos() {} };
    const job = load(engine, r => accepted.push(r), () => true, trace); await flush();
    assert.equal(accepted.length, 7);
    assert(started.length > accepted.length && started.length - accepted.length <= 6, '七张消费后，预取窗口最多保留后续六张');
    assert.deepEqual(started, Array.from({ length: started.length }, (_, index) => index + 1));
    assert.deepEqual(plain(trace.snapshot().records[started.length].stages), {}, '窗口之外的照片保持queued，没有提前请求');
    assert.equal(trace.snapshot().records[7].phase, pending);
    assert.equal(trace.snapshot().records[8].phase, 'queued');
    release(); await job; assert.equal(accepted.length, 50); assert.equal(trace.snapshot().summary.complete, 50);
  }
  {
    const f = fixture(), trace = PhotoStartupTrace.create(f.host), accepted = [];
    const load = examples(exampleSource, async url => ({ ok: indexOf(url) !== 3,
      blob: async () => { if (indexOf(url) === 5) throw Error('private URL in error'); return {}; } }));
    await load({ async addPhoto(file, _e, _f, _w, _u, ctx) {
      if (indexOf(file.name) === 7) { ctx.begin('decode'); ctx.fail('decode'); throw Error('private filename'); }
      return { name: file.name }; }, randomizeTreePhotos() {} }, record => {
      if (indexOf(record.name) === 9) throw Error('private accept message'); accepted.push(record);
    }, () => true, trace);
    const snapshot = trace.snapshot(); assert.equal(accepted.length, 46); assert.equal(snapshot.summary.failed, 4);
    assert.deepEqual(plain(snapshot.records.filter(r => r.status === 'failed').map(r => r.failureStage)), ['fetch', 'blob', 'decode', 'accept']);
    assert(!f.host.dataset.photoStartupTrace.includes('private'));
  }
  {
    const f = fixture(), trace = PhotoStartupTrace.create(f.host), accepted = []; let randomized = 0;
    await examples(exampleSource, async () => ({ ok: true, blob: async () => ({}) }))({
      async addPhoto(file) { return { name: file.name }; }, randomizeTreePhotos() { randomized++; },
    }, record => accepted.push(record), () => accepted.length < 7, trace);
    assert.equal(accepted.length, 7); assert.equal(randomized, 0);
    assert.equal(trace.snapshot().records[7].status, 'cancelled'); trace.dispose();
    assert(trace.snapshot().disposed, '取消后终态不会把保留pending误作当前等待');
  }

  {
    const f = fixture(), trace = PhotoStartupTrace.create(f.host), ctx = trace.forPhoto(1);
    let resolve, closed = 0; const bitmap = { width: 2000, height: 1000, close() { closed++; } };
    const decoded = new Promise(done => { resolve = done; });
    const Probe = textureProbe(memorySource, () => decoded, (...args) => {
      assert.deepEqual(args.slice(1), [0, 0, 768, 384]); f.time(183);
    });
    f.time(110); ctx.begin('add'); const job = new Probe().texture({ type: 'image/webp', size: 1 }, 'contain', 'private-static-url', ctx);
    await flush(); assert.equal(trace.snapshot().records[0].phase, 'decode');
    f.time(170); resolve(bitmap); const result = await job; ctx.end('add'); ctx.begin('accept'); ctx.end('accept');
    const record = trace.snapshot().records[0]; assert.equal(record.stages.decode.durationMs, 60);
    assert.equal(record.stages.canvas.durationMs, 13); assert.equal(closed, 1);
    assert.equal(result.aspect, 2); assert.equal(result.texture.image.width, 768);
    assert(!f.host.dataset.photoStartupTrace.includes('private-static-url'));
  }
  for (const failure of ['decode', 'canvas']) {
    const f = fixture(), trace = PhotoStartupTrace.create(f.host), ctx = trace.forPhoto(1), error = Error(failure);
    const Probe = textureProbe(memorySource, () => failure === 'decode' ? Promise.reject(error)
      : Promise.resolve({ width: 10, height: 10, close() {} }), () => { throw error; });
    await assert.rejects(new Probe().texture({ type: 'image/webp', size: 1 }, 'contain', 'static-url', ctx), cause => cause === error);
    assert.equal(trace.snapshot().records[0].failureStage, failure);
  }
  for (const fit of ['contain', 'cover']) {
    async function run(source) {
      const calls = []; let closed = 0;
      const bitmap = { width: 2000, height: 1000, close() { closed++; } };
      const Probe = textureProbe(source, () => Promise.resolve(bitmap), (...args) => calls.push(args.slice(1)));
      const result = await new Probe().texture({ type: 'image/webp', size: 1 }, fit, 'static-url');
      return { calls, closed, aspect: result.aspect, src: result.src,
        image: [result.texture.image.width, result.texture.image.height], anisotropy: result.texture.anisotropy };
    }
    assert.deepEqual(await run(memorySource), await run(originalMemory), '默认真实texture原裁剪/关闭/结果保持');
  }
  console.log(JSON.stringify({ ok: true, defaultPromiseHandlers: 150, defaultAddArguments: 5,
    recordLimit: 50, pendingFetchAndDecodeKeepOrder: true, failuresKeepFirstStage: true,
    cancellationPreserved: true, realTextureDecodeAndCanvasMeasured: true,
    disposedSnapshotPublishedOnce: true, lateWrites: 0, noObserverOrModelsOrNetwork: true }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
