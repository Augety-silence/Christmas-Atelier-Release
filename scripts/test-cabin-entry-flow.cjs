const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const THREE = require('three');

function transitionHarness(initial, reduced = false) {
  let now = 0, nextTimer = 1, cursor = 0, dirty = true, mounted = true;
  let props = initial, tree, effects = [];
  const slots = [], timers = new Map();
  const mediaListeners = new Set();
  const media = {matches: reduced,
    addEventListener(name, listener) {if (name === 'change') mediaListeners.add(listener);},
    removeEventListener(name, listener) {if (name === 'change') mediaListeners.delete(listener);},
  };
  const hooks = {
    useState(initialValue) {
      const i = cursor++;
      if (!slots[i]) slots[i] = {value: typeof initialValue === 'function' ? initialValue() : initialValue};
      return [slots[i].value, value => {
        const next = typeof value === 'function' ? value(slots[i].value) : value;
        if (!Object.is(next, slots[i].value)) { slots[i].value = next; dirty = true; }
      }];
    },
    useEffect(effect, deps) {
      const i = cursor++;
      const old = slots[i];
      if (!old || deps.some((value, j) => !Object.is(value, old.deps[j]))) {
        slots[i] = {deps, cleanup: old?.cleanup};
        effects.push(() => {
          slots[i].cleanup?.();
          slots[i].cleanup = effect();
        });
      }
    },
  };
  const exported = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/components/CabinEntryTransition.tsx', 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX},
  }).outputText, {
    exports: exported,
    require: name => name === 'react' ? hooks : require(name),
    window: {
      matchMedia() {return media;},
      setTimeout(callback, delay) {const id = nextTimer++; timers.set(id, {at: now + delay, callback}); return id;},
      clearTimeout(id) {timers.delete(id);},
    },
  });
  function render() {
    if (!mounted) return;
    let passes = 0;
    do {
      assert(++passes < 20, 'effects must settle without render loops');
      dirty = false; cursor = 0; effects = [];
      tree = exported.CabinEntryTransition(props);
      const current = effects; effects = [];
      for (const effect of current) effect();
    } while (dirty);
  }
  render();
  return {
    get tree() {return tree;},
    get timers() {return timers.size;},
    get mediaListeners() {return mediaListeners.size;},
    reduceMotion(value) {
      media.matches = value;
      for (const listener of [...mediaListeners]) listener({matches: value});
      render();
    },
    update(next) {props = {...props, ...next}; render();},
    animationEnd(name = 'cabin-entry-second') {
      tree.props.children[1].props.onAnimationEnd({animationName: name}); render();
    },
    advance(ms) {
      const until = now + ms;
      while (mounted) {
        const pending = [...timers].sort((a,b) => a[1].at - b[1].at)[0];
        if (!pending || pending[1].at > until) break;
        timers.delete(pending[0]); now = pending[1].at; pending[1].callback(); render();
      }
      now = until;
    },
    unmount() {mounted = false; for (const slot of slots) slot.cleanup?.();},
  };
}

function testNarrative() {
  let completed = 0;
  const fast = transitionHarness({rendered:true, travelling:false, onComplete:() => completed++});
  const visible = harness => Array.from(harness.tree.props.children).filter(child => !child.props['aria-hidden'])
    .map(child => child.props.children);
  assert.deepEqual(visible(fast), ['或许有一天，我们会住在雪原的木屋']);
  fast.advance(1999);
  assert.deepEqual(visible(fast), ['或许有一天，我们会住在雪原的木屋']);
  fast.advance(1);
  assert.deepEqual(visible(fast), ['那时我希望，柴火的噼啪伴我们入眠']);
  assert.equal(fast.tree.props['data-leaving'],false, 'ready room must not erase the second sentence immediately');
  fast.advance(10000);
  assert.equal(fast.tree.props['data-leaving'],false, 'elapsed timers cannot close a sentence before its actual visual animation');
  fast.animationEnd('unrelated');
  fast.advance(2000); assert.equal(fast.tree.props['data-leaving'],false);
  fast.animationEnd();
  fast.advance(1999);
  assert.equal(fast.tree.props['data-leaving'],false, 'second sentence has two seconds to read even with cached assets');
  fast.advance(1);
  assert.equal(fast.tree.props['data-leaving'],true);
  fast.advance(319); assert.equal(completed,0);
  fast.advance(1); assert.equal(completed,1);
  fast.advance(10000); assert.equal(completed,1, 'completion fires only once');
  fast.unmount();
  let waitingCompleted = 0;
  const slow = transitionHarness({rendered:false, travelling:true, onComplete:() => waitingCompleted++});
  slow.advance(2200); slow.animationEnd();
  slow.advance(12000);
  assert.deepEqual(visible(slow), ['那时我希望，柴火的噼啪伴我们入眠']);
  assert.equal(slow.tree.props['data-leaving'],false);
  assert.equal(waitingCompleted,0, 'long loading keeps the second sentence visible');
  slow.update({rendered:true}); slow.advance(1000);
  assert.equal(waitingCompleted,0, 'render alone must not release a moving camera');
  slow.update({travelling:false});
  assert.equal(slow.tree.props['data-leaving'],true);
  slow.advance(320); assert.equal(waitingCompleted,1);
  slow.unmount();
  const aborted = transitionHarness({rendered:false, travelling:true, onComplete() {throw Error('unmounted completion');}});
  aborted.unmount(); assert.equal(aborted.timers,0, 'early unmount cancels text timer');
  const fading = transitionHarness({rendered:true, travelling:false, onComplete() {throw Error('unmounted completion');}});
  fading.advance(2200); fading.animationEnd(); fading.advance(2000); assert.equal(fading.timers,1);
  fading.unmount(); assert.equal(fading.timers,0, 'fade unmount cancels completion timer');
  let reducedDone = 0;
  const quiet = transitionHarness({rendered:true, travelling:false, onComplete() {reducedDone++;}}, true);
  quiet.advance(3999); assert.equal(quiet.tree.props['data-leaving'],false);
  quiet.advance(1); assert.equal(quiet.tree.props['data-leaving'],true);
  quiet.advance(320); assert.equal(reducedDone,1, 'disabled animations do not strand the curtain');
  quiet.unmount();
  assert.equal(quiet.mediaListeners,0, 'reduced-motion subscription is removed on unmount');
  let switchedDone = 0;
  const switched = transitionHarness({rendered:true,travelling:false,onComplete(){switchedDone++;}});
  switched.advance(2500);
  assert.equal(switched.tree.props['data-leaving'],false);
  switched.reduceMotion(true);
  switched.advance(1999);
  assert.equal(switched.tree.props['data-leaving'],false,
    'enabling reduced motion during animation still grants two seconds of visible reading');
  switched.advance(1);
  assert.equal(switched.tree.props['data-leaving'],true);
  switched.advance(320);
  assert.equal(switchedDone,1,'animation cancellation from reduced-motion change does not strand the curtain');
  switched.unmount();
  assert.equal(switched.mediaListeners,0);
  assert.equal(switched.timers,0);
  let resumedDone = 0;
  const resumed = transitionHarness({rendered:true,travelling:false,onComplete(){resumedDone++;}},true);
  resumed.advance(2500);
  resumed.reduceMotion(false);
  resumed.advance(10000);
  assert.equal(resumed.tree.props['data-leaving'],false,
    'returning to normal animation cancels the earlier reduced-motion reading timer');
  resumed.animationEnd();
  resumed.advance(1999);
  assert.equal(resumed.tree.props['data-leaving'],false);
  resumed.advance(1);
  resumed.advance(320);
  assert.equal(resumedDone,1);
  resumed.unmount();
  assert.equal(resumed.mediaListeners,0);
  assert.equal(resumed.timers,0);
}

function testRenderReadiness() {
  const parsed = ts.createSourceFile('engine.ts',fs.readFileSync('src/lib/scene/engine.ts','utf8'),ts.ScriptTarget.Latest,true);
  const scene = parsed.statements.find(n => ts.isClassDeclaration(n) && n.name.text === 'ChristmasScene');
  const member = scene.members.find(n => n.name?.getText(parsed) === 'renderScene');
  const exported = {};
  const matrices = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/VisibleSceneMatrices.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: matrices, require });
  vm.runInNewContext(ts.transpileModule(`export class Probe { ${member.getText(parsed)} }`, {
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  }).outputText, {exports:exported,renderWithVisibleMatrices:matrices.renderWithVisibleMatrices,
    CustomEvent:class {constructor(type){this.type=type;}}});
  const probe = new exported.Probe(), order = [], events = [];
  Object.assign(probe, {
    defocus:{setActive(){order.push('defocus');}}, showcase:{active:false},
    composer:{render(){order.push('draw');}}, warmup:{start(){order.push('warmup');}},
    host:{dispatchEvent(event){order.push('event');events.push(event.type);}},
    pendingRoomRender:true, roomAssetsReady:false, inside:true, journey:{busy:false},
    scene: new THREE.Scene(),
  });
  probe.renderScene(); assert.equal(events.length,0);
  probe.roomAssetsReady = true; probe.journey.busy = true;
  probe.renderScene(); assert.equal(events.length,0);
  probe.journey.busy = false; probe.inside = false;
  probe.renderScene(); assert.equal(events.length,0);
  probe.inside = true; order.length = 0;
  probe.renderScene();
  assert.deepEqual(order,['defocus','draw','event','warmup'],'room event follows completed actual draw');
  assert.deepEqual(events,['room-rendered']);
  probe.renderScene(); assert.equal(events.length,1, 'each entry emits readiness once');
  probe.pendingRoomRender = true;
  probe.composer.render = () => {throw Error('draw failed');};
  assert.throws(() => probe.renderScene(), /draw failed/);
  assert.equal(events.length,1); assert.equal(probe.pendingRoomRender,true);
}

async function testFullscreen() {
  const parsed = ts.createSourceFile('page.tsx',fs.readFileSync('src/routes/page.tsx','utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  function variable(name) {
    let found;
    function visit(node) {
      if (ts.isVariableDeclaration(node) && node.name.getText(parsed) === name) found = node;
      ts.forEachChild(node,visit);
    }
    visit(parsed); assert(found, `${name} present`); return found;
  }
  let requests = 0, exits = 0, notices = [], flag = false;
  const document = {fullscreenElement:null,exitFullscreen(){exits++;return Promise.resolve();}};
  const app = {current:{requestFullscreen(){requests++;return Promise.resolve();}}};
  const exported = {};
  vm.runInNewContext(ts.transpileModule(`export const toggle = ${variable('toggleImmersive').initializer.getText(parsed)};
export const change = ${variable('fullscreen').initializer.getText(parsed)};`, {
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  }).outputText, {exports:exported,document,app,setPanel(){},notify(message){notices.push(message);},setImmersive(value){flag=value;}});
  const requested = exported.toggle();
  assert.equal(requests,1, 'requestFullscreen happens synchronously in the click gesture');
  await requested; assert.equal(flag,false,'UI does not claim fullscreen before browser event');
  document.fullscreenElement = app.current; exported.change(); assert.equal(flag,true);
  await exported.toggle(); assert.equal(exits,1);
  document.fullscreenElement = null; exported.change(); assert.equal(flag,false);
  app.current.requestFullscreen = () => Promise.reject(Error('denied'));
  await exported.toggle(); assert.equal(flag,false); assert.equal(notices.length,1);
  delete app.current.requestFullscreen;
  await exported.toggle(); assert.equal(notices.length,2);
}

(async () => {
  testNarrative(); testRenderReadiness(); await testFullscreen();
  console.log('入屋两句2秒切换、长加载等待、实际绘制就绪、计时清理与全屏手势/状态检查通过。');
})().catch(error => {console.error(error);process.exitCode=1;});
