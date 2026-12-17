const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript'), assert = require('node:assert/strict');
const THREE = require('three');
function load(file, dependency = () => THREE) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: dependency, window: { devicePixelRatio: 2 }, document: { hidden: true } });
  return exports;
}
const budget = load('src/lib/scene/renderBudget.ts');
const antialias = load('src/lib/scene/CaptureAntialias.ts');
const { ChristmasScene } = load('src/lib/scene/engine.ts', name => name === './renderBudget' ? budget :
  name === './CaptureAntialias' ? antialias : THREE);
assert.equal(typeof budget.stillFrameSize, 'function', '保存画面有独立高清尺寸预算');
for (const [width, height] of [[1920, 1563], [1440, 900], [390, 844], [3840, 2160], [1, 10000], [10000, 1], [NaN, 0]]) {
  const size = budget.stillFrameSize(width, height);
  assert(Number.isInteger(size.width) && Number.isInteger(size.height));
  assert(size.width > 0 && size.height > 0);
  assert(size.width * size.height <= 2400000 && Math.max(size.width, size.height) <= 2560);
  if (width >= 390 && height >= 844) assert(size.width * size.height > 1000000, '常见屏幕保存足够像素');
}
function fixture(failure) {
  const state = { ratio: 1, composerRatio: 1, width: 1920, height: 1563, rendered: [], callbacks: [], holds: 0, releases: 0 };
  const canvas = { width: 1920, height: 1563, style: {}, toBlob(callback, type) {
    if (failure === 'encode') throw Error('encode-failure');
    state.callbacks.push(() => callback(failure === 'empty' ? null : { type, size: this.width * this.height }));
  } };
  const renderer = {
    domElement: canvas,
    setPixelRatio(ratio) { state.ratio = ratio; canvas.width = Math.floor(state.width * ratio); canvas.height = Math.floor(state.height * ratio); },
    setSize(width, height, updateStyle = true) {
      state.width = width; state.height = height;
      canvas.width = Math.floor(width * state.ratio); canvas.height = Math.floor(height * state.ratio);
      if (updateStyle) { canvas.style.width = `${width}px`; canvas.style.height = `${height}px`; }
      if (failure === 'resize' && width !== 1920) throw Error('resize-failure');
    },
  };
  const composer = { readBuffer: { width: 1920, height: 1563 }, setPixelRatio(ratio) { state.composerRatio = ratio; },
    setSize(width, height) { this.readBuffer.width = Math.floor(width * state.composerRatio); this.readBuffer.height = Math.floor(height * state.composerRatio); } };
  const scene = Object.assign(Object.create(ChristmasScene.prototype), {
    disposed: false, filmCaptureActive: false, journey: { busy: false }, floorJourney: { busy: false },
    host: { clientWidth: 1920, clientHeight: 1563, dataset: {} },
    camera: new THREE.PerspectiveCamera(43), controls: { enabled: true, target: new THREE.Vector3(-2.89, .61, -1.31) },
    renderer, composer, budget: { quality: .72 }, softwareRendering: true,
    showcase: { resize() {} }, defocus: { resize(width, height) { state.defocus = [width, height]; } },
    atmosphere: { resize(height) { state.atmosphere = height; } },
    treeSphereLod: { holdHighDetail() { state.holds++; return () => state.releases++; } },
    renderScene(detail) {
      if (failure === 'render') throw Error('render-failure');
      state.rendered.push({ width: canvas.width, height: canvas.height, detail, aspect: scene.camera.aspect,
        style: { ...canvas.style }, ratio: state.ratio, composerRatio: state.composerRatio, defocus: [...state.defocus], atmosphere: state.atmosphere });
    },
  });
  scene.camera.position.set(-1.45, 1.35, -2.05);
  scene.resize();
  const snapshot = () => ({ canvas: [canvas.width, canvas.height], style: { ...canvas.style }, ratio: state.ratio,
    composerRatio: state.composerRatio, aspect: scene.camera.aspect, camera: scene.camera.position.toArray(),
    target: scene.controls.target.toArray(), enabled: scene.controls.enabled, defocus: state.defocus, atmosphere: state.atmosphere, quality: scene.budget.quality });
  return { scene, state, snapshot };
}
(async () => {
  const good = fixture(), before = good.snapshot();
  const pending = good.scene.capture();
  assert.deepEqual(good.snapshot(), before, '等待异步PNG编码前已恢复原画布、相机和实时预算');
  const high = good.state.rendered[0];
  assert(high.width * high.height > 2000000, '实际capture单次绘制高清像素');
  assert.equal(high.ratio, 1); assert.equal(high.composerRatio, 1); assert(high.detail);
  assert.deepEqual(high.style, before.style, '高清保存不改变页面画布CSS尺寸');
  assert.deepEqual(high.defocus, [high.width, high.height]); assert.equal(high.atmosphere, high.height);
  assert(Math.abs(high.aspect - 1920 / 1563) < .001, '高清画面保持当前相机比例');
  good.state.callbacks.shift()(); await pending;
  assert.equal(good.state.holds, 1); assert.equal(good.state.releases, 1);
  for (const failure of ['resize', 'render', 'encode', 'empty']) {
    const bad = fixture(failure), previous = bad.snapshot();
    const task = bad.scene.capture();
    assert.deepEqual(bad.snapshot(), previous, `${failure}失败也同步恢复当前画布和控制`);
    bad.state.callbacks.shift()?.();
    await assert.rejects(task, failure === 'empty' ? /画面导出失败/ : new RegExp(`${failure}-failure`));
    assert.equal(bad.state.holds, 1); assert.equal(bad.state.releases, 1);
  }
  for (const blocker of ['disposed', 'journey', 'filmCaptureActive']) {
    const bad = fixture(), previous = bad.snapshot();
    if (blocker === 'journey') bad.scene.journey.busy = true; else bad.scene[blocker] = true;
    await assert.rejects(bad.scene.capture());
    assert.deepEqual(bad.snapshot(), previous); assert.equal(bad.state.holds, 0);
  }
  console.log(JSON.stringify({ ok: true, oldCanvas: before.canvas, savedCanvas: [high.width, high.height],
    synchronousRestore: true, originalCameraAndBudget: true, backgroundWithoutRAF: true, failureModes: 4 }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
