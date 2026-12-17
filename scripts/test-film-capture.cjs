const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const THREE = require('three');

const operations = [];
let blobCallback;
const document = {
  querySelector: () => null,
  hidden: false, addEventListener() {}, removeEventListener() {},
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({ drawImage: () => operations.push('copy'), fillRect: () => operations.push('fade') }),
    toBlob: callback => { blobCallback = callback; },
  }),
};
function load(file, requireModule = () => ({})) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: requireModule, document,
    window: { addEventListener() {}, removeEventListener() {} } });
  return exports;
}
const tour = load('src/lib/scene/CinematicTour.ts');
const film = load('src/lib/scene/SceneFilmCapture.ts', () => tour);
const budget = load('src/lib/scene/renderBudget.ts', () => THREE);
const antialias = load('src/lib/scene/CaptureAntialias.ts', () => THREE);
const { ChristmasScene } = load('src/lib/scene/engine.ts', name =>
  name === './SceneFilmCapture' ? film : name === './renderBudget' ? budget :
    name === './CaptureAntialias' ? antialias : THREE);
const { RoomLookControls } = load('src/lib/scene/RoomLookControls.ts', () => THREE);

function sceneFixture() {
  const scene = Object.create(ChristmasScene.prototype);
  const targets = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }));
  const gl = { RENDERBUFFER: 36161, SAMPLES: 32937, RGBA16F: 34842, DEPTH_COMPONENT24: 33190,
    isContextLost: () => false, getInternalformatParameter: () => new Int32Array([8, 4, 2]) };
  Object.assign(scene, {
    roomAssetsReady: true, disposed: false, filmCaptureActive: false,
    previewTouches: new Map(), previewPinch: 0, activePointer: -1, pointerGestureVersion: 0,
    presentation: { changing: false, arriving: false },
    journey: { busy: false }, floorJourney: { busy: false },
    exhibitFocus: { busy: false }, basementFocus: { busy: false },
    showcase: { active: false }, inside: true, underground: true,
    camera: new THREE.PerspectiveCamera(68, 1.4),
    controls: { target: new THREE.Vector3(1, 2, 3), enabled: true, autoRotate: false },
    host: { clientWidth: 1920, clientHeight: 1080, style: { pointerEvents: '' } }, elapsed: 12,
    renderingDeferred: false, explorationEnabled: true, pendingRoomRender: false,
    manualExploration: true,
    atmosphereCenter: new THREE.Vector3(3.4, 0, -7.1),
    atmosphereCenterTarget: new THREE.Vector3(), atmosphereCenterReady: true,
    reducedMotion: { matches: false }, softwareRendering: false, settings: { snow: 50 },
    atmosphere: { visualTime: 12, update(time, level, _amount, _reduced, _hardware, center) {
      scene.lastAtmosphere = { time, level, center: center.toArray() }; },
      seek(time, level, _amount, _hardware, center) {
        scene.lastAtmosphereSeek = { time, level, center: center.toArray() }; }, resize() {} },
    snow: new THREE.Points(new THREE.BufferGeometry().setAttribute('position',
      new THREE.BufferAttribute(new Float32Array(3), 3)), new THREE.PointsMaterial()),
    snowSimulation: { update() { return false; } },
    renderer: { getContext: () => gl, setPixelRatio: value => operations.push(['ratio', value]),
      setSize: (width, height) => operations.push(['size', width, height]), info: { reset() {} },
      domElement: { toBlob: callback => callback(new Blob(['saved-frame'])),
        addEventListener() {}, removeEventListener() {}, hasPointerCapture: () => false } },
    composer: { renderTarget1: targets[0], renderTarget2: targets[1],
      setPixelRatio: value => operations.push(['composerRatio', value]), setSize() {} },
    defocus: { resize: (width, height) => operations.push(['defocus', width, height]) },
    cancelInteraction() {},
    world: { seek() {}, chalet: { door: { openness: 0.3, setOpen(value) { this.openness = value; }, update() {} } } },
    interior: { update() {}, door: { openness: 0.7, setOpen(value) { this.openness = value; }, update() {} } },
    basement: { update() {} }, sky: { material: { uniforms: { time: { value: 12 } } } },
    memories: { update() {} }, tree: { star: { rotation: { y: 0 } } },
    switchRoom(value) { this.inside = value; this.underground = false; },
    switchFloor(value) { this.underground = value; },
    resize() { operations.push('restore-size'); },
    renderScene() { operations.push('render'); },
  });
  scene.roomLook = new RoomLookControls(scene.renderer.domElement, scene.camera, scene.controls, () => true, () => true);
  scene.camera.position.set(-1, 2, 0);
  scene.camera.lookAt(scene.controls.target);
  return scene;
}

(async () => {
  const motion = sceneFixture(), centerIdentity = motion.atmosphereCenter;
  motion.atmosphereCenterReady = false;
  assert.equal(motion.updateAtmosphereCenter(0), centerIdentity);
  assert(motion.atmosphereCenter.equals(motion.atmosphereCenterTarget), '首次中心直接对齐镜头前方');
  assert(motion.atmosphereCenterReady && motion.atmosphereCenter.y === 0);
  motion.camera.position.x += 80;
  let maximumCenterStep = 0;
  for (const dt of [1, .1, .04, 1 / 60, 0, -.5, NaN, Infinity]) {
    const before = motion.atmosphereCenter.clone();
    assert.equal(motion.updateAtmosphereCenter(dt), centerIdentity);
    const step = before.distanceTo(motion.atmosphereCenter);
    maximumCenterStep = Math.max(maximumCenterStep, step);
    assert(step <= .16 + 1e-12, '普通中心移动不超过每帧.16m');
    if (Number.isFinite(dt) && dt >= .04) assert(Math.abs(step - .16) < 1e-12, '有限长帧仍按4m/s和40ms上限跟随');
    if (dt <= 0 || !Number.isFinite(dt)) assert.equal(step, 0, '无效或非正dt不移动已初始化中心');
  }
  assert(motion.atmosphereCenter.distanceTo(motion.atmosphereCenterTarget) > 70, '普通探索保留实际滞后中心');
  motion.updateAtmosphereCenter(0, true);
  assert(motion.atmosphereCenter.equals(motion.atmosphereCenterTarget), '摄影显式snap不受dt限制');
  const engineAst = ts.createSourceFile('engine.ts', fs.readFileSync('src/lib/scene/engine.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const engineClass = engineAst.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'ChristmasScene');
  const constructor = engineClass.members.find(ts.isConstructorDeclaration);
  assert(constructor.getText(engineAst).includes('this.updateAtmosphereCenter(0, true)'), '真实构造首帧提交snap中心');

  const scene = sceneFixture();
  const camera = scene.camera, renderer = scene.renderer;
  const position = camera.position.clone(), target = scene.controls.target.clone();
  const lagCenter = scene.atmosphereCenter.clone();
  const capture = scene.beginFilmCapture(1920, 1080);
  assert.equal(scene.composer.renderTarget1.samples, 2);
  assert.equal(scene.composer.renderTarget2.samples, 2);
  assert(scene.renderingDeferred && !scene.explorationEnabled && !scene.controls.enabled);
  assert.equal(camera.aspect, 16 / 9);
  assert.equal(scene.host.style.pointerEvents, 'none');
  assert.throws(() => scene.beginFilmCapture(), /场景就绪/);
  capture.drawFrame(0);
  assert(!scene.atmosphereCenter.equals(lagCenter), '影片实际改变雪场中心');
  assert(scene.atmosphereCenter.equals(scene.atmosphereCenterTarget), '影片帧使用真实snap方法');
  capture.close(); capture.close();
  assert.equal(scene.composer.renderTarget1.samples, 0);
  assert.equal(scene.composer.renderTarget2.samples, 0);
  assert.equal(scene.inside, true); assert.equal(scene.underground, true);
  assert.equal(scene.camera, camera); assert.equal(scene.renderer, renderer);
  assert(camera.position.equals(position)); assert(scene.controls.target.equals(target));
  assert.equal(camera.fov, 68); assert.equal(scene.elapsed, 12);
  assert(!scene.renderingDeferred && scene.explorationEnabled && scene.controls.enabled);
  assert.equal(scene.host.style.pointerEvents, '');
  assert.equal(scene.world.chalet.door.openness, 0.3); assert.equal(scene.interior.door.openness, 0.7);
  assert.equal(scene.lastCameraZone, -1);
  assert.equal(scene.lastAtmosphere.time, 12, '关闭摄影立即恢复粒子绝对时间');
  assert.equal(scene.lastAtmosphere.level, 2, '关闭摄影立即恢复原地下室粒子层级');
  assert(scene.atmosphereCenter.equals(lagCenter), '关闭摄影恢复实际滞后中心，不重新对齐镜头');
  assert(scene.atmosphereCenterReady);
  assert.deepEqual(scene.lastAtmosphere.center, lagCenter.toArray());
  assert.deepEqual(scene.lastAtmosphereSeek.center, lagCenter.toArray());
  scene.renderer.domElement.toBlob = callback => callback(null);
  await assert.rejects(scene.capture(), /画面导出失败/);
  assert(scene.atmosphereCenter.equals(lagCenter), '保存失败不改写已恢复的雪场中心');
  const { AtmosphereParticles } = load('src/lib/scene/AtmosphereParticles.ts', name =>
    name === 'three' ? THREE : { randomSource: seed => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) });
  const phaseScene = sceneFixture();
  const particles = new AtmosphereParticles(new THREE.Scene(), new THREE.Group(), new THREE.Group());
  const phaseCenter = phaseScene.atmosphereCenter.clone();
  particles.update(10, 2, 50, false, true, phaseCenter);
  particles.update(12, 2, 50, true, true, phaseCenter);
  Object.assign(phaseScene, {
    atmosphere: particles, reducedMotion: { matches: true },
    sky: { material: { uniforms: { time: { value: 12 } } } },
    basement: { update() {} },
  });
  phaseScene.interior.update = () => {};
  phaseScene.renderer.info = { reset() {} };
  const phaseCapture = phaseScene.beginFilmCapture(1920, 1080);
  phaseCapture.drawFrame(10);
  assert.equal(particles.interior.material.uniforms.time.value, 20, '影片从已冻结的视觉相位推进');
  assert.equal(particles.visualTime, 10, '真实影片apply不改写live相位');
  phaseCapture.drawFrame(9);
  phaseCapture.drawFrame(10);
  assert.equal(particles.interior.material.uniforms.time.value, 20, '真实影片乱序seek可重复');
  phaseCapture.close();
  assert(phaseScene.atmosphereCenter.equals(phaseCenter));
  assert.equal(particles.center.x, phaseCenter.x);
  assert.equal(particles.center.z, phaseCenter.z);
  assert.equal(particles.basement.visible, true, '影片关闭恢复原地下粒子层级');
  assert.equal(particles.basement.material.uniforms.time.value, 10, '影片关闭恢复冻结前相位');
  particles.update(12 + 1 / 60, 2, 50, false, true);
  assert(Math.abs(particles.visualTime - (10 + 1 / 60)) < 1e-9, '影片后退出reduce只推进下一帧，不追赶影片或冻结时长');
  const failed = sceneFixture();
  const failedCenter = failed.atmosphereCenter.clone();
  assert.throws(() => failed.beginFilmCapture(10000, 1080), /尺寸无效/);
  assert(!failed.filmCaptureActive && !failed.renderingDeferred, '尺寸错误也恢复场景');
  assert(failed.atmosphereCenter.equals(failedCenter));
  for (const failure of ['pose', 'native-render', 'async-render', 'async-blob']) {
    const broken = sceneFixture(), originalCenter = broken.atmosphereCenter.clone();
    broken.atmosphereCenterReady = false;
    let seeks = 0;
    const originalSeek = broken.atmosphere.seek;
    broken.atmosphere.seek = (...args) => {
      if (failure === 'pose' && seeks++ === 0) throw new Error('film-pose-failure');
      originalSeek(...args);
    };
    if (failure.includes('render')) broken.renderScene = () => { throw new Error('film-render-failure'); };
    const brokenFilm = broken.beginFilmCapture(640, 360);
    if (failure === 'pose' || failure === 'native-render') assert.throws(() => brokenFilm.drawFrame(0), /film-/);
    else {
      const pending = brokenFilm.frame(0);
      if (failure === 'async-blob') blobCallback(null);
      await assert.rejects(pending);
    }
    assert(broken.atmosphereCenter.equals(originalCenter), `${failure}异常即刻恢复真实滞后center`);
    assert.equal(broken.atmosphereCenterReady, false, '异常恢复原ready状态');
    assert.deepEqual(broken.lastAtmosphereSeek.center, originalCenter.toArray());
    assert(!broken.filmCaptureActive && !broken.renderingDeferred);
    assert.equal(broken.composer.renderTarget1.samples, 0, `${failure}归还第一多采样目标`);
    assert.equal(broken.composer.renderTarget2.samples, 0, `${failure}归还第二多采样目标`);
    brokenFilm.close();
  }

  let restores = 0;
  const direct = new film.SceneFilmCapture({ renderer, composer: scene.composer, camera,
    apply: () => operations.push('pose'), render: () => operations.push('render'),
    restore: () => restores++ }, 1920, 1080);
  const nativeFrame = direct.drawFrame(0);
  assert.equal(nativeFrame.width, 1920); assert.equal(nativeFrame.height, 1080);
  assert.deepEqual(operations.slice(-4), ['pose', 'render', 'copy', 'fade'], '原生VideoFrame使用同任务复制及黑场画布');
  const first = direct.frame(0);
  assert.deepEqual(operations.slice(-4), ['pose', 'render', 'copy', 'fade'], '同一任务内复制后再黑场切镜');
  await assert.rejects(direct.frame(1), /状态无效/, '防止并发帧覆盖');
  assert.throws(() => direct.drawFrame(1), /状态无效/, '原生帧不能覆盖异步JPEG捕获');
  blobCallback({ size: 1024 }); await first;
  const cancelled = direct.frame(2.5);
  direct.close(); blobCallback({ size: 1024 });
  await assert.rejects(cancelled, /已取消/);
  direct.close(); assert.equal(restores, 1);
  await assert.rejects(direct.frame(1), /状态无效/);
  assert.throws(() => direct.drawFrame(1), /状态无效/);
  for (const failure of ['pose', 'render', 'blob']) {
    let restored = 0;
    const broken = new film.SceneFilmCapture({ renderer, composer: scene.composer, camera,
      apply: () => { if (failure === 'pose') throw new Error('pose failed'); },
      render: () => { if (failure === 'render') throw new Error('render failed'); },
      restore: () => restored++ }, 1920, 1080);
    const pending = broken.frame(1);
    if (failure === 'blob') blobCallback(null);
    await assert.rejects(pending);
    assert.equal(restored, 1, `${failure}失败自动归还场景控制`);
    broken.close(); assert.equal(restored, 1);
  }
  let nativeRestores = 0;
  const brokenNative = new film.SceneFilmCapture({ renderer, composer: scene.composer, camera,
    apply: () => { throw new Error('native pose failed'); }, render: () => {},
    restore: () => nativeRestores++ }, 1920, 1080);
  assert.throws(() => brokenNative.drawFrame(0), /native pose failed/);
  brokenNative.close(); assert.equal(nativeRestores, 1, '原生帧绘制失败也恢复同一场景');
  console.log(JSON.stringify({ ok: true, originalCaptureCasesPreserved: true,
    maximumCenterStep, firstCenterSnap: true, cinematicCenterSnap: true,
    laggedCenterRestoredImmediately: true, saveFailurePreservesCenter: true,
    integratedFilmFailureModes: 4, originalReadyStateRestored: true }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
