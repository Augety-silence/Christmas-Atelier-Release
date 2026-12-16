const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync('src/hooks/useCabinAmbience.ts', 'utf8');
const withoutDedup = source.replace(/    if \(player && enabledRef\.current && pending\?\.player === player && pending\.token === epoch\.current\)\n      return pending\.promise;\n/, '');
assert.notEqual(withoutDedup, source, '负例仅移除同轨待决启动复用条件');
class Events {
  listeners = new Map();
  addEventListener(type, listener) { this.listeners.set(type, listener); }
  removeEventListener(type, listener) { assert.equal(this.listeners.get(type), listener); this.listeners.delete(type); }
  dispatch(type, event = {}) { this.listeners.get(type)?.(event); }
}
class Element { closest() { return null; } }
const drain = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
function fixture(negative = false) {
  const window = new Events(), document = new Events(), states = [], effects = [], timers = new Map();
  document.hidden = false;
  let now = 0, serial = 0, fadeStarts = 0, fadeClears = 0;
  const exports = {};
  vm.runInNewContext(ts.transpileModule(negative ? withoutDedup : source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, window, document, HTMLElement: Element, performance: { now: () => now },
    setInterval(callback, interval) { fadeStarts++; timers.set(++serial, { callback, interval, due: now + interval }); return serial; },
    clearInterval(id) { fadeClears++; timers.delete(id); },
    require: () => ({ useRef(value) { return { current: value }; }, useCallback(callback) { return callback; },
      useState(value) { const index = states.length; states.push(value); return [value, next => { states[index] = next; }]; },
      useEffect(effect) { effects.push(effect); } }),
  });
  class Audio {
    paused = true; volume = 1; calls = []; pauses = 0; throwNext = false;
    play() {
      if (this.throwNext) { this.throwNext = false; throw new Error('同步播放失败'); }
      return new Promise((resolve, reject) => this.calls.push({
        resolve: () => { this.paused = false; resolve(); }, reject: () => { this.paused = true; reject(new Error('媒体加载失败')); },
      }));
    }
    pause() { this.pauses++; this.paused = true; }
  }
  const api = exports.useCabinAmbience(), outside = new Audio(), inside = new Audio();
  api.outdoorRef.current = outside; api.indoorRef.current = inside;
  const cleanup = effects[0]();
  const advance = elapsed => {
    const end = now + elapsed;
    for (;;) {
      const next = Math.min(...[...timers.values()].map(timer => timer.due));
      if (next > end) break;
      now = next;
      for (const [id, timer] of [...timers]) if (timers.has(id) && timer.due === next) {
        timer.due += timer.interval; timer.callback();
      }
    }
    now = end;
  };
  const key = () => window.dispatch('keydown', { target: new Element() });
  return { api, outside, inside, states, window, document, timers, cleanup, advance, key,
    stats: () => ({ outsidePlayCalls: outside.calls.length, insidePlayCalls: inside.calls.length, fadeStarts, fadeClears }) };
}

(async () => {
  const measurements = [];
  for (const negative of [true, false]) {
    const f = fixture(negative);
    assert.deepEqual(f.states, [false, true], '保留默认启用与尚未播放状态');
    assert.equal(f.outside.calls.length + f.inside.calls.length + f.timers.size, 0, '挂载不主动启动媒体');
    for (let i = 0; i < 20; i++) f.key();
    assert.equal(f.outside.calls.length, negative ? 20 : 1);
    assert.equal(f.stats().fadeStarts, negative ? 20 : 1);
    if (!negative) {
      const first = f.api.start(), second = f.api.start();
      assert.equal(first, second, '相同播放器与epoch返回同一个待决Promise');
      f.advance(600); assert(Math.abs(f.outside.volume - 0.13) < 1e-12, '原1.2秒smoothstep淡入曲线保持');
    }
    measurements.push({ mode: negative ? 'no-dedup-negative' : 'current', keydowns: 20, ...f.stats() });
    f.outside.calls.forEach(call => call.resolve()); await drain();
    assert.equal(f.states[0], true); f.advance(1200);
    assert(Math.abs(f.outside.volume - 0.26) < 1e-12 && f.inside.volume === 0);
    f.cleanup(); assert.equal(f.timers.size, 0);
  }
  {
    const f = fixture();
    for (let i = 0; i < 20; i++) f.api.prepare();
    assert.deepEqual(f.stats(), { outsidePlayCalls: 1, insidePlayCalls: 1, fadeStarts: 1, fadeClears: 0 },
      '20次准备只启动活跃轨一次并静默解锁另一轨一次');
    assert.equal(f.inside.volume, 0);
    f.inside.calls[0].resolve(); await drain(); assert(f.inside.paused);
    f.outside.calls[0].resolve(); await drain(); assert.equal(f.states[0], true);
    measurements.push({ mode: 'prepare-20', ...f.stats() }); f.cleanup();
  }
  {
    const f = fixture(), old = f.api.start();
    const next = f.api.setRoom(true);
    assert.equal(f.outside.calls.length, 1); assert.equal(f.inside.calls.length, 1);
    f.outside.calls[0].resolve(); await old;
    assert(f.outside.paused && f.states[0] === false, '旧房间结果不发布新房间播放状态');
    f.inside.calls[0].resolve(); await next; assert.equal(f.states[0], true);
    f.advance(1200); assert.equal(f.inside.volume, 0.22); assert.equal(f.outside.volume, 0); f.cleanup();
  }
  {
    const f = fixture(); f.api.prepare();
    const next = f.api.setRoom(true), before = f.inside.pauses;
    f.inside.calls[0].resolve(); await drain();
    assert.equal(f.inside.pauses, before, '旧静默解锁结果不暂停同player的新活跃启动');
    f.inside.calls[1].resolve(); await next; assert.equal(f.states[0], true);
    f.outside.calls[0].resolve(); await drain(); assert(f.outside.paused); f.cleanup();
  }
  {
    const f = fixture(), first = f.api.start();
    const indoor = f.api.setRoom(true), newest = f.api.setRoom(false);
    const before = f.outside.pauses;
    f.outside.calls[0].resolve(); await first;
    assert.equal(f.outside.pauses, before, '来回切房的旧同轨结果不暂停新的有效启动');
    assert.equal(f.states[0], false);
    f.inside.calls[0].resolve(); await indoor; assert(f.inside.paused);
    f.outside.calls[1].resolve(); await newest; assert.equal(f.states[0], true); f.cleanup();
  }
  {
    const f = fixture(), old = f.api.start(); f.api.stop();
    const newer = f.api.start(), before = f.outside.pauses;
    assert.notEqual(old, newer, '静音使旧待决epoch失效，重新打开可发起有效启动');
    f.outside.calls[0].resolve(); await old;
    assert.equal(f.outside.pauses, before); assert.equal(f.states[0], false);
    f.outside.calls[1].resolve(); await newer; assert.equal(f.states[0], true); f.cleanup();
  }
  {
    const f = fixture(); f.api.prepare(); f.api.stop();
    for (let i = 0; i < 20; i++) { f.api.prepare(); f.key(); }
    assert.equal(f.outside.calls.length, 1); assert.equal(f.inside.calls.length, 1);
    f.outside.calls[0].resolve(); f.inside.calls[0].resolve(); await drain();
    assert.equal(f.states[0], false); assert.equal(f.states[1], false);
    assert(f.outside.paused && f.inside.paused, '静音后晚到的两轨结果不会恢复播放'); f.cleanup();
  }
  {
    const f = fixture(); for (let i = 0; i < 20; i++) f.key();
    const failed = f.api.start(); f.outside.calls[0].reject();
    await assert.rejects(failed, /媒体加载失败/);
    assert.equal(f.states[0], false);
    f.key(); assert.equal(f.outside.calls.length, 2, '拒绝后下一次真实手势可以重试');
    const retry = f.api.start(); f.outside.calls[1].resolve(); await retry;
    assert.equal(f.states[0], true); f.cleanup();
  }
  {
    const f = fixture(); f.outside.throwNext = true;
    await assert.rejects(f.api.start(), /同步播放失败/);
    const retry = f.api.start(); f.outside.calls[0].resolve(); await retry; assert.equal(f.states[0], true); f.cleanup();
  }
  {
    const f = fixture(); f.api.prepare(); f.cleanup();
    const flags = [...f.states], before = f.stats();
    f.outside.calls[0].resolve(); f.inside.calls[0].resolve(); await drain();
    assert(f.outside.paused && f.inside.paused);
    assert.deepEqual(f.states, flags, '卸载后旧结果不写React状态');
    assert.equal(f.timers.size, 0);
    assert.equal(f.window.listeners.size + f.document.listeners.size, 0);
    f.api.prepare(); await f.api.start(); assert.deepEqual(f.stats(), before);
  }
  const media = fs.readFileSync('src/components/StudioMedia.tsx', 'utf8');
  assert.equal((media.match(/preload="none"/g) ?? []).length, 2, '保持两轨已有预加载设置');
  console.log(JSON.stringify({ ok: true, measurements, samePromise: true, bothTracksUnlocked: true,
    roomAndMuteRace: true, staleResultCannotPauseNewSamePlayer: true, rejectRetry: true, disposedTimersAndListeners: true,
    scope: '真实useCabinAmbience与轻量React/Audio/时钟替身；记录play调用与淡入计时器，不代表HTTP下载或真实浏览器播放策略。' }));
})().catch(error => { console.error(error); process.exitCode = 1; });
