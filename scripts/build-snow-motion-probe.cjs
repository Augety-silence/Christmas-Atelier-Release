const fs = require('node:fs'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const esbuild = require('esbuild');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const hashFile = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const hashArray = array => crypto.createHash('sha256').update(Buffer.from(array.buffer, array.byteOffset, array.byteLength)).digest('hex');

(async () => {
  const module = 'src/lib/scene/exterior/SnowMotionProbe.ts', bundle = 'dist/qa-snow-motion.js';
  const { load, THREE } = await createSceneLoader();
  const api = load(module), { AtmosphereParticles } = load('src/lib/scene/AtmosphereParticles.ts');
  const scene = new THREE.Scene(), atmosphere = new AtmosphereParticles(scene, new THREE.Group(), new THREE.Group());
  atmosphere.update(100, 0, 35, false, true, { x: 3, z: -2 });
  atmosphere.seek(7.1, 0, 35, true, { x: 3, z: -2 });
  const attrs = atmosphere.exterior.geometry.attributes, source = atmosphere.exterior.material;
  const originals = { geometry: atmosphere.exterior.geometry, material: source, uniforms: source.uniforms,
    arrays: Object.fromEntries(Object.entries(attrs).map(([key, attr]) => [key, hashArray(attr.array)])),
    versions: Object.fromEntries(Object.entries(attrs).map(([key, attr]) => [key, attr.version])) };
  const body = source.vertexShader.match(/if \(snow > 0\.5\) \{([\s\S]*?)\} else/)[1];
  const evaluate = new Function('p', 'seed', 't', 'snowCenter', 'mod', 'sin', 'cos', body + 'return p;');
  const wrap = (value, extent) => value - extent * Math.floor(value / extent);
  const at = (i, time) => evaluate({ x: attrs.position.getX(i), y: attrs.position.getY(i), z: attrs.position.getZ(i) },
    { x: attrs.seed.getX(i), y: attrs.seed.getY(i), z: attrs.seed.getZ(i), w: attrs.seed.getW(i) }, time,
    { x: 0, z: 0 }, wrap, Math.sin, Math.cos);
  const near = at(39, 11.4), nearTarget = api.SNOW_MOTION_POSES.near.target;
  assert(Math.max(...['x', 'y', 'z'].map((axis, index) => Math.abs(near[axis] - nearTarget[index]))) < 1e-12);
  const candidatePatch = load('src/lib/scene/exterior/SnowShutterCandidate.ts').patchSnowShutterCandidate(source.vertexShader, source.fragmentShader);
  assert.equal(candidatePatch.vertexShader.match(/if \(snow > 0\.5\) \{([\s\S]*?)\} else/)[1], body);
  let trajectorySamples = 0, maximumStepDistance = 0;
  for (let frame = 0; frame < 48; frame++) for (let i = 0; i < 1120; i++) {
    const time = api.snowMotionFrameTime(frame), point = at(i, time);
    assert(Object.values(point).every(Number.isFinite)); trajectorySamples++;
    if (frame && i === 39) {
      const prior = at(i, api.snowMotionFrameTime(frame - 1));
      maximumStepDistance = Math.max(maximumStepDistance, Math.hypot(point.x - prior.x, point.y - prior.y, point.z - prior.z));
    }
  }
  // 世界与烟使用实际源码；只有 renderer/复制画布是CPU调用顺序替身，不产生真实GPU图像。
  // 非本专项的异步礼物模型载入跳过；world.seek/实际烟与蜡烛源码保持。
  load('src/lib/scene/ImportedGiftAssets.ts').loadTeddyBear = async () => {};
  const world = load('src/lib/scene/world.ts').createWorld(); scene.add(world.root);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1), new THREE.ShaderMaterial({ uniforms: { time: { value: 8.4 } } }));
  scene.add(sky); const star = new THREE.Object3D(); scene.add(star);
  const camera = new THREE.PerspectiveCamera(50, 800 / 450, .1, 180); camera.position.set(2, 3, 9); camera.lookAt(0, 2, 0);
  const calls = [], resources = { geometries: 123, textures: 43 };
  let ratio = 1.25, size = new THREE.Vector2(800, 450), target = null, viewport = new THREE.Vector4(0, 0, 1000, 562), scissor = viewport.clone();
  const renderer = { domElement: { width: 1000, height: 562, style: { width: '800px', height: '450px' } },
    getSize: out => out.copy(size), getPixelRatio: () => ratio,
    setPixelRatio: value => { ratio = value; renderer.setSize(size.x, size.y); },
    setSize: (width, height) => { size.set(width, height); renderer.domElement.width = Math.floor(width * ratio); renderer.domElement.height = Math.floor(height * ratio); },
    toneMappingExposure: 1.04, autoClear: true, debug: { onShaderError: undefined }, shadowMap: { needsUpdate: true },
    getRenderTarget: () => target, setRenderTarget: value => { target = value; },
    getViewport: out => out.copy(viewport), setViewport: value => { viewport.copy(value); },
    getScissor: out => out.copy(scissor), setScissor: value => { scissor.copy(value); },
    getScissorTest: () => false, setScissorTest() {},
    info: { autoReset: true, memory: resources, render: { calls: 307, triangles: 1041150 }, reset() {} } };
  const composer = { _width: 800, _height: 450, _pixelRatio: 1.25,
    readBuffer: { width: 1000, height: 562 }, writeBuffer: { width: 1000, height: 562 },
    setPixelRatio(value) { this._pixelRatio = value; this.setSize(this._width, this._height); },
    setSize(width, height) { this._width = width; this._height = height;
      for (const buffer of [this.readBuffer, this.writeBuffer]) { buffer.width = Math.floor(width * this._pixelRatio); buffer.height = Math.floor(height * this._pixelRatio); } } };
  const defocus = { horizontal: { enabled: false, uniforms: { h: { value: 1 / 1000 } } },
    vertical: { enabled: false, uniforms: { v: { value: 1 / 562 } } },
    resize(width, height) { this.horizontal.uniforms.h.value = 1 / width; this.vertical.uniforms.v.value = 1 / height; } };
  let forcedRenderFailure = false;
  const engine = { scene, renderer, composer, camera, atmosphere, world, sky, tree: { star },
    controls: { enabled: true, autoRotate: true, target: new THREE.Vector3(0, 2, 0) },
    memories: { update: time => { calls.push(['memories', time]); } }, defocus,
    host: { style: { pointerEvents: 'auto' } }, settings: { snow: 35, scattered: false },
    elapsed: 8.4, renderingDeferred: false, filmCaptureActive: false, pendingRoomRender: false,
    last: 123, nextFrame: 456, softwareRendering: false, disposed: false, inside: false, underground: false,
    roomAssetsReady: true, pendingGift: '', presentation: { changing: false, arriving: false },
    journey: { busy: false }, floorJourney: { busy: false }, currentFocus: { busy: false }, showcase: { active: false },
    renderScene() { if (forcedRenderFailure) throw new Error('CPU injected render failure'); calls.push(['render', engine.elapsed]); } };
  const createCanvas = () => ({ width: 0, height: 0,
    getContext: () => ({ drawImage() { calls.push(['copy', engine.elapsed]); } }),
    toDataURL(type) { assert.equal(type, 'image/jpeg'); calls.push(['jpeg', engine.elapsed]); return 'data:image/jpeg;base64,Y3B1LW9ubHk='; } });
  const smoke = world.chalet.root.getObjectByName('chalet-chimney-smoke');
  const initialSmoke = smoke.children.map(puff => ({ position: puff.position.toArray(), scale: puff.scale.toArray(), opacity: puff.material.opacity, rotation: puff.material.rotation }));
  const initialCamera = camera.position.toArray(), initialProjection = camera.projectionMatrix.clone(), originalCenter = source.uniforms.snowCenter.value;
  const probe = api.installSnowMotionProbe(engine, { createCanvas });
  assert.throws(() => api.installSnowMotionProbe(engine, { createCanvas }));
  const runs = []; let candidateMaterial, disposals = 0, totalFrames = 0;
  for (const pose of ['near', 'overview']) for (const mode of ['baseline', 'candidate']) {
    probe.begin({ pose, mode });
    if (mode === 'candidate' && !candidateMaterial) {
      candidateMaterial = atmosphere.exterior.material; candidateMaterial.addEventListener('dispose', () => disposals++);
      assert.equal(candidateMaterial.uniforms, source.uniforms);
    }
    const run = { pose, mode, frameIndices: [], times: [], runId: null };
    for (let chunk = 0; chunk < 12; chunk++) {
      const before = calls.length, result = probe.step(4);
      assert.equal(result.frames.length, 4); assert.equal(result.status.busy, false);
      for (const frame of result.frames) {
        assert.equal(frame.pose, pose); assert.equal(frame.mode, mode); assert.equal(frame.points, 1120);
        assert.equal(frame.time, api.snowMotionFrameTime(frame.index)); assert.equal(frame.selectedIndex, pose === 'near' ? 39 : null);
        run.frameIndices.push(frame.index); run.times.push(frame.time); run.runId = frame.runId; totalFrames++;
      }
      assert.deepEqual(calls.slice(before).map(item => item[0]), Array.from({ length: 4 }, () => ['memories', 'render', 'copy', 'jpeg']).flat());
      assert.equal(atmosphere.visualTime, 100); assert.equal(source.uniforms.snowCenter.value, originalCenter);
      assert.equal(atmosphere.exterior.geometry, originals.geometry);
      for (const [key, attr] of Object.entries(attrs)) { assert.equal(hashArray(attr.array), originals.arrays[key]); assert.equal(attr.version, originals.versions[key]); }
    }
    assert.equal(probe.status().run.completed, true); assert.equal(probe.step(4).frames.length, 0);
    assert.deepEqual(run.frameIndices, Array.from({ length: 48 }, (_, index) => index)); runs.push(run);
  }
  const restored = probe.restore(); assert.equal(restored.restored, true);
  assert.equal(probe.restore(), restored); assert.equal(disposals, 1); assert.equal(atmosphere.exterior.material, source);
  assert.deepEqual(camera.position.toArray(), initialCamera); assert(camera.projectionMatrix.equals(initialProjection));
  assert.equal(source.uniforms.time.value, 7.1); assert.equal(JSON.stringify(atmosphere.center), JSON.stringify({ x: 3, z: -2 }));
  assert.equal(sky.material.uniforms.time.value, 8.4); assert.equal(engine.elapsed, 8.4); assert.equal(engine.controls.enabled, true);
  assert.deepEqual(smoke.children.map(puff => ({ position: puff.position.toArray(), scale: puff.scale.toArray(), opacity: puff.material.opacity, rotation: puff.material.rotation })), initialSmoke);
  const invalid = api.installSnowMotionProbe(engine, { createCanvas }); invalid.begin({ pose: 'near', mode: 'candidate' });
  const invalidMaterial = atmosphere.exterior.material; let invalidDisposals = 0;
  invalidMaterial.addEventListener('dispose', () => invalidDisposals++);
  assert.throws(() => invalid.step(5), /1至4帧/); assert.equal(invalid.status().closed, true); assert.equal(invalidDisposals, 1);
  assert.equal(invalid.restore().restored, true);
  const failure = api.installSnowMotionProbe(engine, { createCanvas }); failure.begin({ pose: 'overview', mode: 'candidate' });
  forcedRenderFailure = true; assert.throws(() => failure.step(4), /injected/); forcedRenderFailure = false;
  assert.equal(failure.restore().restored, true);
  const conflict = api.installSnowMotionProbe(engine, { createCanvas }); conflict.begin({ pose: 'near', mode: 'candidate' });
  const external = source.clone(); atmosphere.exterior.material = external;
  assert.throws(() => conflict.step(1), /归属改变/); assert.equal(atmosphere.exterior.material, external);
  assert.equal(conflict.restore().restored, false); external.dispose(); atmosphere.exterior.material = source;
  await esbuild.build({ entryPoints: [module], outfile: bundle, bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, legalComments: 'none' });
  const report = { ok: true, module, bundle, moduleSha256: hashFile(module), bundleSha256: hashFile(bundle),
    snowShutterModuleSha256: hashFile('src/lib/scene/exterior/SnowShutterCandidate.ts'), productionMounted: false,
    sequence: api.SNOW_MOTION_SEQUENCE, actualBufferPoints: attrs.position.count, activePoints: 1120,
    sourceShaderSha256: crypto.createHash('sha256').update(source.vertexShader).digest('hex'),
    originalBuffers: originals.arrays, originalBufferVersions: originals.versions,
    actualShaderTrajectorySamples: trajectorySamples, selectedNearIndex: 39, selectedNearPoint: near, maximumSelectedNearStepMetres: maximumStepDistance,
    candidateTransportBodyUnchanged: true, cpuCallOrderFrames: totalFrames, runs,
    restored, materialDisposedExactlyOnce: true, invalidChunkRestored: true, injectedRenderFailureRestored: true,
    thirdPartyMaterialPreserved: true, smokeTransformsAndMaterialsRestored: true, uniformsAndCenterIdentityPreserved: true,
    exampleInstall: "window.snowMotion = (await import('/qa-snow-motion.js?sha=" + hashFile(module) + "')).installSnowMotionProbe(engine)",
    exampleBeginNear: "window.snowMotion.begin({pose:'near',mode:'baseline'})",
    exampleBeginOverview: "window.snowMotion.begin({pose:'overview',mode:'candidate'})",
    exampleSingleBoundedStep: "window.snowMotion.step(4)", exampleRestore: "window.snowMotion.restore()",
    protocol: '每个begin独立48帧，12次step(4)完成；保存frames[].jpeg及runId/pose/mode/index/time。近雪与overview必须分开归档和审阅。同一install中的两模式复用单clone及同一原uniform/风场。',
    limits: 'CPU复核使用实际AtmosphereParticles/世界/烟源码和真实缓冲，跳过无关异步礼物模型载入；renderer及JPEG画布为明确替身，只证明调用顺序和恢复，不产生GPU视觉/原生FPS证据。原生GPU捕获由负责人执行。离线24Hz是展示时间，不是实际RAF速度。' };
  fs.writeFileSync('docs/exploration/snow-motion-cpu.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ok: report.ok, module, bundle, moduleSha256: report.moduleSha256,
    bundleSha256: report.bundleSha256, actualShaderTrajectorySamples: trajectorySamples, cpuCallOrderFrames: totalFrames,
    restoration: restored, scope: report.limits }));
})().catch(error => { console.error(error); process.exitCode = 1; });
