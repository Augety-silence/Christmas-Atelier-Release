const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

async function runMode(nativeCandidate) {
  const { load, THREE } = await createSceneLoader();
  const engineSource = fs.readFileSync('src/lib/scene/engine.ts', 'utf8');
  assert(!/NativeLightSphereLod|nativeLightSphereLod/.test(engineSource), '生产engine不保留原生候选死分支');
  const candidateSource = nativeCandidate
    ? load('scripts/fixtures/native-light-candidate-engine.ts').restoreNativeLightSphereLodIntegration(engineSource)
    : engineSource;
  const document = {
    querySelector: () => null,
    createElement: () => ({ width: 0, height: 0,
      getContext: () => ({ drawImage() {}, fillRect() {} }),
      toBlob: callback => callback(new Blob(['film-frame'])),
    }),
  };
  const film = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/SceneFilmCapture.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: film, document, require: () => load('src/lib/scene/CinematicTour.ts') });
  const api = {};
  vm.runInNewContext(ts.transpileModule(candidateSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: api, document, THREE,
    require: name => name === './SceneFilmCapture' ? film : name === './CaptureAntialias'
      ? load('src/lib/scene/CaptureAntialias.ts') : name === './renderBudget'
        ? load('src/lib/scene/renderBudget.ts') : THREE,
    window: { addEventListener() {}, removeEventListener() {} },
  });
  const tree = load('src/lib/scene/tree.ts').createTree(false);
  const { NativeLightSphereLod } = load('src/lib/scene/NativeLightSphereLod.ts');
  const lod = nativeCandidate ? new NativeLightSphereLod(tree.bulbs) : undefined;
  const high = tree.bulbs.geometry;
  const camera = new THREE.PerspectiveCamera(65, 1470 / 695, .1, 2000);
  camera.position.set(0, 3, 34);camera.lookAt(0, 3, 0);camera.updateMatrixWorld(true);
  const controls = { target: new THREE.Vector3(0, 3, 0), enabled: true, autoRotate: false };
  const noop = () => {};
  const door = () => ({ openness: .2, setOpen(value) { this.openness = value; }, update: noop });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1), new THREE.ShaderMaterial({ uniforms: { time: { value: 11.4 } } }));
  const snow = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial());
  snow.geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(30), 3));
  snow.geometry.setDrawRange(0, 10);
  const scene = Object.create(api.ChristmasScene.prototype);
  let failRender = false, failBlob = false, failResize = false, failSeek = false, submitted = 0;
  Object.assign(scene, {
    ...(nativeCandidate ? { nativeLightSphereLod: lod } : {}), tree, camera, controls, sky, snow,
    disposed: false, filmCaptureActive: false, roomAssetsReady: true,
    presentation: { changing: false, arriving: false }, journey: { busy: false }, floorJourney: { busy: false },
    exhibitFocus: { busy: false }, basementFocus: { busy: false },
    showcase: { active: false, close: noop, update: noop, resize: noop }, pendingGift: '',
    inside: false, underground: false, settings: { scattered: false, snow: 35 }, scattering: false,
    reducedMotion: { matches: false }, softwareRendering: false,
    host: { clientWidth: 1470, clientHeight: 695, style: { pointerEvents: '' } }, elapsed: 11.4, manualExploration: true,
    atmosphereCenter: new THREE.Vector3(), atmosphereCenterTarget: new THREE.Vector3(), atmosphereCenterReady: true,
    renderingDeferred: true, explorationEnabled: true, pendingRoomRender: false,
    atmosphere: { visualTime: 11.4, seek: noop, update: noop, resize: noop }, snowSimulation: { update: () => false },
    memories: { update: noop }, interior: { root: new THREE.Group(), door: door(), update: noop },
    basement: { root: new THREE.Group(), update: noop },
    world: { chalet: { door: door() }, seek() { if (failSeek) throw new Error('seek-failure'); } },
    renderer: { getContext: () => ({}), domElement: { height: 695, toBlob(callback) { callback(failBlob ? null : new Blob(['saved-frame'])); } },
      setPixelRatio: noop, setSize: noop, info: { reset: noop } },
    composer: { setPixelRatio: noop, setSize: noop, render() {
      submitted++;assert.equal(tree.bulbs.geometry, high, '真实保存/运镜提交原灯球');
      if (failRender) throw new Error('render-failure');
    } },
    defocus: { setActive: noop, resize() { if (failResize) throw new Error('resize-failure'); } },
    warmup: { start: noop },
    setExplorationEnabled(value) { this.explorationEnabled = value; },
    switchRoom(value) { this.inside = value;this.underground = false; },
    switchFloor(value) { this.underground = value; },
    resize() { this.camera.aspect = 1470 / 695;this.camera.updateProjectionMatrix(); },
  });
  const low = () => { camera.position.set(0, 3, 34);camera.lookAt(controls.target);camera.updateMatrixWorld(true);
    if (lod) { lod.update(camera, 695);assert.equal(lod.level, '8x6'); }
    else assert.equal(tree.bulbs.geometry, high); };
  const retained = () => {
    if (lod) { assert.equal(lod.level, '8x6');assert.notEqual(tree.bulbs.geometry, high);assert.equal(lod.stats.holds, 0); }
    else assert.equal(tree.bulbs.geometry, high);
  };
  const results = [];
  low();await scene.capture();retained();results.push('capture-success');
  failBlob = true;await assert.rejects(scene.capture(), /画面导出失败/);retained();failBlob = false;results.push('capture-blob-failure');
  failRender = true;await assert.rejects(scene.capture(), /render-failure/);retained();failRender = false;results.push('capture-render-failure');
  scene.journey.busy = true;await assert.rejects(scene.capture(), /移动完成/);retained();scene.journey.busy = false;results.push('capture-busy-rejection');
  const initialPosition = camera.position.clone();
  const normal = scene.beginFilmCapture(640, 360);assert.equal(tree.bulbs.geometry, high);
  normal.drawFrame(0);normal.close();normal.close();retained();
  assert(camera.position.equals(initialPosition));assert(!scene.filmCaptureActive);assert.equal(scene.renderingDeferred, true);results.push('film-success-close');
  low();failResize = true;assert.throws(() => scene.beginFilmCapture(640, 360), /resize-failure/);
  retained();assert(!scene.filmCaptureActive);failResize = false;results.push('film-resize-failure');
  low();const rejectedFrame = scene.beginFilmCapture(640, 360);failRender = true;
  assert.throws(() => rejectedFrame.drawFrame(0), /render-failure/);retained();assert(!scene.filmCaptureActive);
  failRender = false;rejectedFrame.close();results.push('film-render-failure');
  low();const rejectedSeek = scene.beginFilmCapture(640, 360);failSeek = true;
  assert.throws(() => rejectedSeek.drawFrame(0), /seek-failure/);retained();assert(!scene.filmCaptureActive);
  failSeek = false;rejectedSeek.close();results.push('film-seek-failure-finally');
  lod?.dispose();assert.equal(tree.bulbs.geometry, high);
  const report = { ok: true, cases: results, actualRenderSubmits: submitted,
    nativeCandidate, engineSha256: crypto.createHash('sha256').update(engineSource).digest('hex'),
    testedSourceSha256: crypto.createHash('sha256').update(candidateSource).digest('hex'),
    source: nativeCandidate
      ? '仅源夹具恢复历史NativeLightSphereLod接入，真实capture/renderScene/beginFilmCapture/SceneFilmCapture；Canvas/renderer替身'
      : '当前真实engine原生默认完整灯球的capture/renderScene/beginFilmCapture/SceneFilmCapture；Canvas/renderer替身' };
  return report;
}

(async () => {
  const currentNativeDefault = await runMode(false);
  const historicalCandidateFixture = await runMode(true);
  const report = { ok: true, currentNativeDefault, historicalCandidateFixture,
    candidateFixture: 'scripts/fixtures/native-light-candidate-engine.ts',
    productionNativeLodEnabled: false, limitation: '历史候选只在测试源码中恢复；无GPU性能结论' };
  const history = 'docs/exploration/native-light-integration-before-default-rollback.json';
  const output = 'docs/exploration/native-light-integration-qa.json';
  if (!fs.existsSync(history) && fs.existsSync(output)) fs.copyFileSync(output, history);
  fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error);process.exitCode = 1; });
