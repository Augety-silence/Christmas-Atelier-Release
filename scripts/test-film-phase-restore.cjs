const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const document = {
    querySelector: () => null,
    createElement: () => ({ width: 0, height: 0,
      getContext: () => ({ drawImage() {}, fillRect() {} }),
      toBlob: callback => callback(new Blob(['phase-frame'])),
    }),
  };
  let filmZone = 'exterior';
  const filmExports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/SceneFilmCapture.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: filmExports, document, require: () => ({
    sampleCinematicTour: () => ({ zone: filmZone, position: [0, 2, 3], target: [0, 1, 0],
      fov: 65, shotProgress: 0, inspectYaw: 0, doorOpen: false, fade: 0 }),
  }) });
  const source = ts.createSourceFile('engine.ts', fs.readFileSync('src/lib/scene/engine.ts', 'utf8'),
    ts.ScriptTarget.Latest, true);
  const sceneClass = source.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'ChristmasScene');
  const selected = sceneClass.members.filter(node => node.name && ['beginFilmCapture', 'capture', 'updateAtmosphereCenter'].includes(node.name.getText(source)));
  assert.equal(selected.length, 3, '使用真实engine的摄影、立即保存及中心更新方法');
  const realMethods = selected.map(node => node.getText(source)).join('\n');
  const unrestoredMethods = realMethods.replace('this.atmosphereCenter.copy(previous.atmosphereCenter);', '/* 负例：遗漏原中心恢复 */');
  const resnappedMethods = realMethods.replace('this.atmosphereCenter.copy(previous.atmosphereCenter);', 'this.updateAtmosphereCenter(0, true);');
  assert.notEqual(unrestoredMethods, realMethods); assert.notEqual(resnappedMethods, realMethods);
  const api = {};
  vm.runInNewContext(ts.transpileModule(`export class Probe {
    get currentFocus() { return this.underground ? this.basementFocus : this.exhibitFocus; }
    ${realMethods}
  }
  export class UnrestoredProbe {
    get currentFocus() { return this.underground ? this.basementFocus : this.exhibitFocus; }
    ${unrestoredMethods}
  }
  export class ResnappedProbe {
    get currentFocus() { return this.underground ? this.basementFocus : this.exhibitFocus; }
    ${resnappedMethods}
  }`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: api, document, THREE, SceneFilmCapture: filmExports.SceneFilmCapture,
    holdCaptureAntialias: load('src/lib/scene/CaptureAntialias.ts').holdCaptureAntialias,
    stillFrameSize: load('src/lib/scene/renderBudget.ts').stillFrameSize });

  // 只关闭异步小熊下载；礼盒构造、状态变化、seek/update都使用实际模块。
  const { GiftBoxes } = load('src/lib/scene/GiftBoxes.ts');
  class OfflineGiftBoxes extends GiftBoxes { constructor() { super({ loadAssets: false }); } }
  const worldApi = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/world.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: worldApi, window: { matchMedia: () => ({ matches: false }) },
    require: name => name === 'three' ? THREE : name === './GiftBoxes' ? { GiftBoxes: OfflineGiftBoxes }
      : load(`src/lib/scene/${name.slice(2)}.ts`) });
  const world = worldApi.createWorld();
  const neighbourSmoke = world.root.getObjectByName('neighbour-chimney-wisps').material;
  const fireplace = load('src/lib/scene/fireplace.ts').createFireplace();
  const flameMaterial = fireplace.root.getObjectByName('firebox-flames').children[0].material;
  const sparks = fireplace.root.getObjectByName('firebox-sparks');
  const poster = load('src/lib/scene/basement/BedroomProjection.ts').createPosterProjectionTexture(() => ({
    naturalWidth: 1600, naturalHeight: 900,
    set src(value) { this.onload?.(); },
  }));
  assert.equal(poster.texture.userData.loadedCount, 12, '真实投影播放列表载入，能够观察时间定位造成的换帧');
  const memories = new (load('src/lib/scene/memories.ts').TreeMemories)([]);
  const photo = new THREE.Object3D();
  memories.items.set('phase-photo', { object: photo, phase: .31 }); memories.root.add(photo);
  const { AtmosphereParticles } = load('src/lib/scene/AtmosphereParticles.ts');
  const { CpuSnow } = load('src/lib/scene/cpuAtmosphere.ts');
  const smoke = [];
  world.chalet.root.traverse(object => { if (object.isSprite) smoke.push(object); });
  assert.equal(smoke.length, 9);
  const giftState = () => world.gifts.items.map(item => ({ open: item.open, progress: item.progress,
    lidRotation: item.lid.rotation.x, lidY: item.lid.position.y,
    contentY: item.content.position.y, contentScale: item.content.scale.toArray() }));
  const smokeState = () => smoke.map(puff => ({ position: puff.position.toArray(),
    scale: puff.scale.toArray(), opacity: puff.material.opacity }));
  const noop = () => {};
  const door = () => ({ openness: .3, setOpen(value) { this.openness = value; }, update: noop });
  const reports = [];

  for (const zone of ['interior', 'basement', 'exterior']) {
    world.seek(12); fireplace.update(12); poster.update(12); memories.update(12);
    world.gifts.items.forEach((item, i) => { item.open = i === 1; item.progress = i === 1 ? .43 : 0; });
    world.gifts.update(0, false);
    const giftsBefore = giftState();
    const phase = new AtmosphereParticles(new THREE.Scene(), new THREE.Group(), new THREE.Group());
    const zoneIndex = ['interior', 'basement', 'exterior'].indexOf(zone);
    const lagCenter = new THREE.Vector3(-2.75 + zoneIndex * 4, 0, 7.25 - zoneIndex * 3);
    const level = zone === 'exterior' ? 0 : zone === 'basement' ? 2 : 1;
    phase.update(10, level, 100, false, true, lagCenter);
    phase.update(12, level, 100, true, true, lagCenter);
    assert.equal(phase.visualTime, 10, 'live粒子相位独立冻结于10秒');
    const origin = Float32Array.from({ length: 96 }, (_, i) => i % 3 === 1 ? i / 12 : i / 9 - 5);
    const snow = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial());
    snow.geometry.setAttribute('position', new THREE.BufferAttribute(origin.slice(), 3));
    snow.geometry.setDrawRange(0, origin.length / 3);
    const simulation = new CpuSnow(origin);
    simulation.update(snow.geometry.attributes.position.array, origin.length / 3, 10, false);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1), new THREE.ShaderMaterial({ uniforms: { time: { value: 12 } } }));
    const star = new THREE.Object3D(); star.rotation.y = Math.sin(12 * .35) * .2;
    const probe = new api.Probe();
    let lastRendered;
    const state = () => ({ neighbourSmoke: { cycle: neighbourSmoke.uniforms.smokeCycle.value,
      wind: neighbourSmoke.uniforms.smokeWind.value.toArray() }, sky: sky.material.uniforms.time.value, flame: flameMaterial.uniforms.time.value,
      sparks: sparks.geometry.attributes.position.array.slice(), fireLight: fireplace.light.intensity,
      posterIndex: poster.texture.userData.currentIndex, posterBlend: poster.texture.userData.blend,
      photoRotation: photo.rotation.z, smoke: smokeState(), cpuSnow: snow.geometry.attributes.position.array.slice(),
      starRotation: star.rotation.y, atmosphereCenter: probe.atmosphereCenter.toArray(),
      atmosphereCenterReady: probe.atmosphereCenterReady, particleCenter: phase.center });
    Object.assign(probe, {
      disposed: false, filmCaptureActive: false, roomAssetsReady: true,
      presentation: { changing: false, arriving: false }, journey: { busy: false }, floorJourney: { busy: false },
      exhibitFocus: { busy: false }, basementFocus: { busy: false }, showcase: { active: false }, pendingGift: '',
      inside: zone !== 'exterior', underground: zone === 'basement',
      camera: new THREE.PerspectiveCamera(65), controls: { target: new THREE.Vector3(0, 1, 0), enabled: true, autoRotate: false },
      host: { style: { pointerEvents: '' } }, elapsed: 12, manualExploration: true,
      atmosphereCenter: lagCenter.clone(), atmosphereCenterTarget: new THREE.Vector3(), atmosphereCenterReady: true,
      renderingDeferred: true, explorationEnabled: true, pendingRoomRender: false,
      world, interior: { door: door(), update: time => fireplace.update(time) }, basement: { update: time => poster.update(time) },
      atmosphere: phase, sky, snow, snowSimulation: simulation, memories, tree: { star },
      settings: { snow: 100 }, reducedMotion: { matches: true }, softwareRendering: true,
      renderer: { setPixelRatio: noop, setSize: noop, info: { reset: noop },
        domElement: { toBlob: callback => callback(new Blob(['saved-frame'])) } },
      composer: { setPixelRatio: noop, setSize: noop }, defocus: { resize: noop },
      setExplorationEnabled(value) { this.explorationEnabled = value; },
      switchRoom(value) { this.inside = value; this.underground = false; },
      switchFloor(value) { this.underground = value; }, resize: noop,
      renderScene() { lastRendered = state(); },
    });
    probe.camera.lookAt(probe.controls.target);
    const centerIdentity = probe.atmosphereCenter;
    const centerUniform = phase.exterior.material.uniforms.snowCenter.value;
    const before = state(), cameraBefore = probe.camera.position.clone();
    const film = probe.beginFilmCapture(640, 360);
    // 实际摄影先经过外景，再经过上层和地下室；每层都必须确实偏离原状态。
    for (const [nextZone, time] of [['exterior', 6], ['interior', 7], ['basement', 8]]) {
      filmZone = nextZone; film.drawFrame(time);
      assert(probe.atmosphereCenter.equals(probe.atmosphereCenterTarget), '真实摄影每帧立即snap到镜头前方');
      assert.equal(phase.center.x, probe.atmosphereCenter.x);
      assert.equal(phase.center.z, probe.atmosphereCenter.z);
      assert.deepEqual(giftState(), giftsBefore, '摄影seek不得推进半开的真实礼盒');
    }
    assert.equal(probe.elapsed, 20); assert.equal(sky.material.uniforms.time.value, 20);
    assert.equal(flameMaterial.uniforms.time.value, 19);
    assert.equal(poster.texture.userData.currentIndex, 2, '影片20秒真实投影切换到第三张图');
    assert.notEqual(photo.rotation.z, before.photoRotation, '影片外景确实改变实际照片摆动');
    assert.notDeepEqual(snow.geometry.attributes.position.array, before.cpuSnow, '影片确实改变CPU雪缓冲');
    assert.notEqual(star.rotation.y, before.starRotation);
    assert.notDeepEqual(smokeState(), before.smoke, '影片确实推进木屋烟团');
    assert.equal(phase.visualTime, 10, '摄影seek不污染live粒子时钟');
    assert(!probe.atmosphereCenter.equals(lagCenter), '摄影确实改变原滞后中心');
    film.close(); film.close();
    assert.equal(probe.elapsed, 12); assert.equal(probe.renderingDeferred, true);
    assert.equal(probe.inside, zone !== 'exterior'); assert.equal(probe.underground, zone === 'basement');
    assert(probe.camera.position.equals(cameraBefore));
    assert.deepEqual(state(), before, 'close后无需RAF，所有实际动画与雪缓冲立即恢复原画面');
    assert.equal(probe.atmosphereCenter, centerIdentity, '恢复复用原center对象');
    assert.equal(phase.exterior.material.uniforms.snowCenter.value, centerUniform, '恢复复用原雪场uniform对象');
    assert.deepEqual(giftState(), giftsBefore, '恢复不推进真实礼盒操作状态');
    assert.equal(phase.visualTime, 10);
    for (const points of [phase.exterior, phase.interior, phase.basement])
      assert.equal(points.material.uniforms.time.value, 10, '恢复保留独立冻结的粒子相位');
    const uploads = snow.geometry.attributes.position.version;
    await probe.capture();
    assert.deepEqual(lastRendered, before, '真实capture立即保存原动画画面，未等待RAF');
    assert.equal(snow.geometry.attributes.position.version, uploads, '立即保存不额外改写雪缓冲');
    const originalToBlob = probe.renderer.domElement.toBlob;
    probe.renderer.domElement.toBlob = callback => callback(null);
    await assert.rejects(probe.capture(), /画面导出失败/);
    assert.deepEqual(state(), before, '立即保存失败仍保留已恢复的实际center和画面');
    probe.renderer.domElement.toBlob = originalToBlob;
    const originalRender = probe.renderScene;
    probe.renderScene = () => { throw new Error('film-center-render-failure'); };
    const failedFilm = probe.beginFilmCapture(640, 360);
    filmZone = 'exterior';
    assert.throws(() => failedFilm.drawFrame(6), /film-center-render-failure/);
    assert.deepEqual(state(), before, '影片提交异常也在当前任务恢复实际滞后center及全部动画');
    assert(!probe.filmCaptureActive); failedFilm.close(); probe.renderScene = originalRender;
    if (zone === 'interior') {
      for (const [Negative, label] of [[api.UnrestoredProbe, '遗漏center恢复'], [api.ResnappedProbe, '按原相机重snap替代滞后center']]) {
        const originalBegin = probe.beginFilmCapture;
        probe.beginFilmCapture = Negative.prototype.beginFilmCapture;
        const negativeFilm = probe.beginFilmCapture(640, 360);
        negativeFilm.drawFrame(6); negativeFilm.close();
        assert.throws(() => assert.deepEqual(state(), before), label + '负例被拒绝');
        assert(!probe.atmosphereCenter.equals(lagCenter), label + '确实改变center');
        probe.beginFilmCapture = originalBegin;
        probe.atmosphereCenter.copy(lagCenter); probe.atmosphereCenterReady = true;
        phase.seek(10, level, 100, false, probe.atmosphereCenter);
        assert.deepEqual(state(), before, '负例后只还原夹具中心，原动画已经由真实restore还原');
      }
    }
    // world.seek必须还原normal update时钟，否则摄影的20秒会冻结后续礼盒响应。
    world.update(12 + 1 / 60);
    assert(world.gifts.items[1].progress > giftsBefore[1].progress, '恢复后第一帧礼盒继续响应，不被影片last时钟卡住');
    reports.push({ originalZone: zone, restoredElapsed: probe.elapsed, frozenParticlePhase: phase.visualTime,
      actualPosterIndex: before.posterIndex, realFireplace: true, realCpuSnowRestored: true,
      actualGiftStatePreserved: true, immediateCaptureWithoutRAF: true,
      laggedCenter: lagCenter.toArray(), centerRestoredWithoutRAF: true,
      centerAndUniformIdentityPreserved: true, saveFailurePreservesCenter: true,
      filmFailureRestoresCenter: true });
  }
  console.log(JSON.stringify({ ok: true, originalDeferred: true, sequenceDuration: 8,
    centerRestoreNegativeCases: 2, reports }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
