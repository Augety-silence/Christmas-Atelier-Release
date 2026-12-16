const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function setup({ delayed = false, supported = true, rejected = false } = {}) {
  const contexts = [], listeners = new Set();
  const document = {
    hidden: false,
    addEventListener(type, callback) { assert.equal(type, 'visibilitychange'); listeners.add(callback); },
    removeEventListener(type, callback) { assert.equal(type, 'visibilitychange'); listeners.delete(callback); },
  };
  const navigator = { userActivation: { isActive: false } };
  const parameter = () => ({
    events: [],
    setValueAtTime(value, time) { this.events.push({ kind: 'set', value, time }); },
    linearRampToValueAtTime(value, time) { this.events.push({ kind: 'linear', value, time }); },
    exponentialRampToValueAtTime(value, time) { assert(value > 0); this.events.push({ kind: 'exponential', value, time }); },
  });
  class Context {
    state = 'suspended'; currentTime = 2; destination = {}; oscillators = []; gains = []; resumes = 0; closes = 0;
    constructor() { contexts.push(this); }
    createOscillator() {
      const node = { frequency: parameter(), connect(target) { this.target = target; },
        disconnect() { this.disconnected = true; }, start(time) { this.startTime = time; },
        stop(time) { this.stopTime = time; this.stops = (this.stops || 0) + 1; }, onended: null };
      this.oscillators.push(node); return node;
    }
    createGain() {
      const node = { gain: parameter(), connect(target) { this.target = target; }, disconnect() { this.disconnected = true; } };
      this.gains.push(node); return node;
    }
    resume() {
      this.resumes++;
      if (rejected) return Promise.reject(new Error('Audio unavailable'));
      if (delayed) return new Promise(resolve => { this.finishResume = () => { this.state = 'running'; resolve(); }; });
      this.state = 'running'; return Promise.resolve();
    }
    close() { this.closes++; this.state = 'closed'; return Promise.resolve(); }
  }
  const exported = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/audio/DiscoveryChime.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: exported, document, navigator, ...(supported ? { AudioContext: Context } : {}) });
  return { chime: exported.createDiscoveryChime(), contexts, document, navigator, listeners,
    end() { for (const node of contexts[0].oscillators) node.onended?.(); },
    hide() { document.hidden = true; for (const listener of listeners) listener(); } };
}

(async () => {
  const h = setup();
  h.chime.play(); h.chime.play(false); await h.chime.unlock();
  assert.equal(h.contexts.length, 0, 'play or a non-gesture unlock cannot create an AudioContext');
  h.navigator.userActivation.isActive = true;
  await h.chime.unlock();
  const c = h.contexts[0];
  assert.equal(c.oscillators.length, 0, 'gesture unlock is silent');
  h.chime.play(false);
  assert.equal(c.oscillators.length, 0, 'disabled collection is silent');
  h.document.hidden = true; h.chime.play();
  assert.equal(c.oscillators.length, 0, 'a hidden document is silent');
  h.document.hidden = false; h.chime.play();
  assert.equal(c.oscillators.length, 3, 'one discovery plays three notes');
  for (const [i, node] of c.oscillators.entries()) {
    assert.equal(node.type, 'sine');
    assert.equal(node.frequency.events[0].value, [523.25, 659.25, 783.99][i]);
    assert(node.stopTime > node.startTime && node.stopTime - c.currentTime < 0.6, 'each note has a short finite lifetime');
    assert.equal(node.target, c.gains[i]);
    assert.equal(c.gains[i].target, c.destination);
    assert(c.gains[i].gain.events.some(event => event.value === 0.038), 'gentle peak gain');
  }
  h.chime.play(); h.chime.play();
  assert.equal(c.oscillators.length, 3, 'rapid discoveries never layer additional chimes');
  h.end();
  assert(c.oscillators.every(node => node.disconnected && node.onended === null));
  assert(c.gains.every(node => node.disconnected));
  await h.chime.unlock(); h.chime.play();
  assert.equal(h.contexts.length, 1, 'later collections reuse one AudioContext');
  assert.equal(c.resumes, 1);
  assert.equal(c.oscillators.length, 6, 'the next chime can play after the earlier one ends');
  h.hide();
  assert(c.oscillators.slice(3).every(node => node.stops === 2 && node.disconnected), 'hiding the tab stops active notes');
  h.document.hidden = false; h.chime.play(); h.chime.play(false);
  assert(c.oscillators.slice(6).every(node => node.disconnected), 'a disabled call also silences an active chime');
  h.chime.play(); h.chime.dispose(); h.chime.dispose(); await h.chime.unlock(); h.chime.play();
  assert.equal(c.closes, 1, 'dispose closes the context exactly once');
  assert.equal(h.contexts.length, 1, 'disposed instances cannot recreate audio');
  assert(c.oscillators.every(node => node.disconnected && node.onended === null));
  assert(c.gains.every(node => node.disconnected));
  assert.equal(h.listeners.size, 0, 'dispose removes the visibility listener');

  const pending = setup({ delayed: true }); pending.navigator.userActivation.isActive = true;
  const first = pending.chime.unlock(), second = pending.chime.unlock();
  assert.equal(first, second, 'simultaneous unlock calls share the pending resume');
  pending.chime.play();
  assert.equal(pending.contexts[0].oscillators.length, 0, 'play does not queue audio before gesture resume succeeds');
  pending.chime.dispose(); pending.contexts[0].finishResume(); await first;
  pending.chime.play();
  assert.equal(pending.contexts[0].oscillators.length, 0, 'late resume cannot play after unmount');
  assert.equal(pending.contexts[0].closes, 1);

  const failure = setup({ rejected: true }); failure.navigator.userActivation.isActive = true;
  await failure.chime.unlock(); failure.chime.play(); failure.chime.dispose();
  assert.equal(failure.contexts[0].oscillators.length, 0, 'resume failure remains silent without rejecting');
  const unsupported = setup({ supported: false }); unsupported.navigator.userActivation.isActive = true;
  await unsupported.chime.unlock(); unsupported.chime.play(); unsupported.chime.dispose();
  assert.equal(unsupported.contexts.length, 0, 'browsers without WebAudio remain usable');
  console.log('发现提示音：手势解锁、静音/后台抑制、三音有限生命周期、连续收集不叠音、Context复用和卸载释放通过。');
})().catch(error => { console.error(error); process.exitCode = 1; });
