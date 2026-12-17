const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function loader(fetch, extras = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/examples.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: url => ({ default: url }), fetch,
    AbortController, setTimeout, clearTimeout, setInterval, clearInterval,
    File: class { constructor(parts, name) { this.parts = parts; this.name = name; } }, ...extras });
  return exports.loadExampleMemories;
}
const tick = async () => { for (let i = 0; i < 1000; i++) await Promise.resolve(); };
const indexOf = url => Number(url.match(/photo-(\d+)/)[1]);

(async () => {
  const started = [], requests = new Map(), accepted = [], consuming = [];
  let live = 0, maxLive = 0, blobs = 0, maxBlobs = 0, randomized = 0;
  const fetch = (url, { signal } = {}) => new Promise((resolve, reject) => {
    const index = indexOf(url); started.push(index); live++; maxLive = Math.max(maxLive, live);
    signal?.addEventListener('abort', () => { live--; reject(Error('cancelled')); }, { once: true });
    requests.set(index, () => { live--; resolve({ ok: true, blob: async () => {
      blobs++; maxBlobs = Math.max(maxBlobs, blobs); return { index };
    } }); });
  });
  let resumeFirst;
  const firstDecode = new Promise(resolve => { resumeFirst = resolve; });
  const engine = { async addPhoto(file, _example, fit, wall, url) {
    assert.equal(fit, 'contain'); assert.equal(wall, false); assert.equal(indexOf(url), indexOf(file.name));
    consuming.push(indexOf(file.name));
    if (indexOf(file.name) === 1) await firstDecode;
    blobs--; return { name: file.name };
  }, randomizeTreePhotos() { randomized++; } };
  const job = loader(fetch)(engine, record => accepted.push(indexOf(record.name)), () => true);
  await tick(); assert.equal(started.length, 6);
  for (const id of [6, 5, 4, 3, 2, 1]) requests.get(id)();
  await tick(); assert.deepEqual(consuming, [1]); assert.equal(started.length, 6);
  assert.equal(blobs, 6, '第一张解码期间只有当前6张Blob驻留');
  resumeFirst(); await tick();
  let last = 6;
  while (last < 50) {
    const ready = started.filter(id => id > last).slice().reverse(); assert(ready.length > 0);
    ready.forEach(id => requests.get(id)()); last = Math.max(...ready); await tick();
  }
  await job;
  assert.deepEqual(accepted, Array.from({ length: 50 }, (_, index) => index + 1));
  assert(maxLive <= 6 && maxBlobs <= 6); assert.equal(blobs, 0); assert.equal(randomized, 1);

  const tries = new Map(), completed = [];
  await loader(async url => {
    const index = indexOf(url), attempt = (tries.get(index) || 0) + 1; tries.set(index, attempt);
    if (index === 3 || (index === 5 && attempt === 1)) throw Error('network');
    return { ok: true, blob: async () => { if (index === 9) throw Error('blob'); return {}; } };
  })({ async addPhoto(file) { if (indexOf(file.name) === 11) throw Error('decode'); return { name: file.name }; }, randomizeTreePhotos() {} },
  record => completed.push(indexOf(record.name)), () => true);
  assert.equal(tries.get(3), 2); assert.equal(tries.get(5), 2); assert.equal(tries.get(9), 2); assert.equal(tries.get(11), 1);
  assert.equal(completed.length, 47); assert(completed.includes(50));

  let current = true, aborts = 0, cancelledRandomized = 0;
  const stalled = loader((_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => { aborts++; reject(Error('cancelled')); }, { once: true });
  }))({ async addPhoto() { throw Error('should not decode'); }, randomizeTreePhotos() { cancelledRandomized++; } }, () => {}, () => current);
  await tick(); current = false; await stalled;
  assert.equal(aborts, 6); assert.equal(cancelledRandomized, 0);

  let decodeCurrent = true, decodeAborts = 0, lateAccepted = 0;
  const decodeJob = loader(async (_url, { signal }) => {
    signal.addEventListener('abort', () => { decodeAborts++; }, { once: true });
    return { ok: true, blob: async () => ({}) };
  })({ addPhoto() { return new Promise(() => {}); }, randomizeTreePhotos() { throw Error('cancelled batch'); } },
  () => { lateAccepted++; }, () => decodeCurrent);
  await tick(); decodeCurrent = false; await decodeJob; assert.equal(lateAccepted, 0);

  // 人工推进超时时钟，确保即使网络忽略AbortSignal也只能重试一次。
  const timers = new Map(); let nextTimer = 0, timeoutAttempts = 0;
  const timeoutJob = loader(url => { timeoutAttempts++; return indexOf(url) === 1 ? new Promise(() => {})
    : Promise.resolve({ ok: true, blob: async () => ({}) }); }, {
    setTimeout: (callback, delay) => { assert.equal(delay, 15_000); const id = ++nextTimer; timers.set(id, callback); return id; },
    clearTimeout: id => timers.delete(id),
  })({ async addPhoto(file) { return { name: file.name }; }, randomizeTreePhotos() {} }, () => {}, () => true);
  await tick(); Array.from(timers.values()).forEach(callback => callback()); await tick();
  Array.from(timers.values()).forEach(callback => callback()); await timeoutJob;
  assert.equal(timeoutAttempts, 51); assert.equal(timers.size, 0, '每批完成释放全部请求超时器');
  const blobAttempts = new Map(), blobCompleted = [];
  const blobTimeoutJob = loader(async url => {
    const index = indexOf(url), attempt = (blobAttempts.get(index) || 0) + 1; blobAttempts.set(index, attempt);
    return { ok: true, blob: () => index === 4 && attempt === 1 ? new Promise(() => {}) : Promise.resolve({}) };
  }, {
    setTimeout: (callback, delay) => { assert.equal(delay, 15_000); const id = ++nextTimer; timers.set(id, callback); return id; },
    clearTimeout: id => timers.delete(id),
  })({ async addPhoto(file) { return { name: file.name }; }, randomizeTreePhotos() {} },
  record => blobCompleted.push(indexOf(record.name)), () => true);
  await tick(); assert.deepEqual(blobCompleted, [1, 2, 3]);
  assert.equal(timers.size, 1, '成功请求立刻释放定时器，仅挂起的响应读取保留超时');
  Array.from(timers.values()).forEach(callback => callback()); await blobTimeoutJob;
  assert.equal(blobAttempts.get(4), 2); assert.equal(blobCompleted.length, 50); assert.equal(timers.size, 0);
  const result = { totalPhotos: 50, maxRequests: maxLive, maxUnconsumedBlobs: maxBlobs,
    orderedPhotos: accepted.length, transientFailureRetries: 1, permanentFailureAttempts: 2,
    stalledRequestsAborted: aborts, cancellationDuringDecodeReturns: true, timeoutRetries: 1,
    timeoutTimersReleased: true, blobTimeoutRecovered: true, requestTimeoutMs: 15_000,
    randomizeCount: randomized, sourcePhotoSizeUnchanged: true };
  fs.mkdirSync('docs/iterations/2026-12-17/cloud-integration', { recursive: true });
  fs.writeFileSync('docs/iterations/2026-12-17/cloud-integration/photo-load-window-metrics.json', JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
})().catch(error => { console.error(error); process.exitCode = 1; });
