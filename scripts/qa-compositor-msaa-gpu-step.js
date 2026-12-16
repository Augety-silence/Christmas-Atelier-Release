/* 单次工具调用驱动的 GPU query 控制器：init / beginNext / readCurrent / finalize。 */
(() => {
  if (window.atelierCompositorMsaaGpuStepReport &&
      ['initialized', 'query-pending', 'ready', 'awaiting-finalize'].includes(window.atelierCompositorMsaaGpuStepReport.status))
    return { ok: false, reason: 'existing-step-controller-active' };
  let expectedBuild = null, started = 0, startedWall = 0, report;
  const totalLimitMs = 180000, queryLimitMs = 20000;
  const sequence = [0, 4, 4, 0, 0, 4, 4, 0, 0, 4, 4, 0];
  const poses = [
    { name: 'overview', position: [1.7, 4.6, 15.5], target: [1.3, 2.4, -1.2] },
    { name: 'tree-near', position: [-1.4, 2.9, 5.8], target: [0, 2.7, 0] },
  ];
  const plan = poses.flatMap(pose => sequence.map((samples, index) => ({ pose, samples, index })));
  let gl, ext, old, targets, releaseTreeDetail, activeQuery = null, current = null;
  let actualSamples = null, mutated = false, initialized = false, finalized = false, cursor = 0;
  let previousPose = null, previousSamples = null;
  const liveQueries = new Set(), signatures = new Map();
  const freshReport = () => window.atelierCompositorMsaaGpuStepReport = report = {
    ok: false, status: 'uninitialized', expectedBuild, totalLimitMs, queryLimitMs,
    expectedSamples: 24, samples: [], warmups: [], pollReads: [], shaderErrors: [], restored: false,
    progress: { completed: 0, total: 24, phase: 'uninitialized' },
    scope: '显式指定单个真实构建；两镜位各 ABBA×3，0/4 各六次，固定 1470×695/FOV43/time11.4。无 timer 自循环，由外部逐次驱动。',
    deadlineScope: '180 秒总截止与 20 秒单 query 截止在每次方法调用/同步阶段边界检查；无 timer watchdog，调用者必须持续 readCurrent 并在结束或放弃时 finalize。',
    restorationScope: 'restored 核验摄影、相机、两 target 及场景引用等 JS 状态并尝试重绘；contextlost 下不宣称 GPU 上下文或原帧已经恢复。',
  };
  freshReport();
  const buildInfo = () => {
    const resources = performance.getEntriesByType('resource')
      .filter(x => /\/engine-[^/]+\.js(?:[?#]|$)/.test(x.name)).map(x => x.name);
    return { resources, actualBuild: resources.at(-1) || null };
  };
  const error = (code, message = code) => Object.assign(new Error(message), { code });
  const recordFailure = cause => {
    report.failure = { code: cause.code || 'exception', message: String(cause.message || cause),
      elapsedMs: performance.now() - started, completed: report.samples.length };
    report.ok = false;
  };
  const s = window.atelierExploreScene;
  const precondition = () => {
    if (!s?.roomAssetsReady || s.softwareRendering || s.disposed || s.inside || s.underground
        || s.filmCaptureActive || s.filmCapture || s.showcase.active || s.journey.busy
        || s.floorJourney.busy || s.currentFocus?.busy || s.presentation?.changing
        || s.presentation?.arriving || s.pendingGift || document.querySelector('dialog[open]'))
      throw error('idle-native-exterior-required');
    const build = buildInfo();
    if (!build.actualBuild || !build.actualBuild.split(/[?#]/)[0].endsWith('/' + expectedBuild))
      throw error('expected-cjc-build-required');
    if (s.memories.photos().length !== 50) throw error('exactly-50-photos-required');
    return build;
  };
  const collectObjects = () => {
    const objects = [];
    s.scene.traverse(object => objects.push(object));
    return objects;
  };
  const captureReferences = () => collectObjects().map(object => {
    const materials = object.material ? (Array.isArray(object.material) ? object.material : [object.material]) : [];
    return { object, material: object.material, materials: materials.slice(), geometry: object.geometry,
      textures: materials.map(material => Object.entries(material)
        .filter(([key, value]) => key === 'map' || key.endsWith('Map') || value?.isTexture)) };
  });
  const referenceState = () => {
    const objects = collectObjects(), photos = s.memories.photos();
    const sameObjects = objects.length === old.references.length
      && objects.every((object, i) => object === old.references[i].object);
    const materialReferencesPreserved = old.references.every(v => v.object.material === v.material
      && (Array.isArray(v.material) ? v.material : v.material ? [v.material] : [])
        .every((material, i) => material === v.materials[i])
      && (!Array.isArray(v.material) || v.material.length === v.materials.length)
      && v.textures.every((entries, i) => entries.every(([key, texture]) => v.materials[i][key] === texture)));
    const geometryReferencesPreserved = old.references.every(v => v.object.geometry === v.geometry);
    const photosPreserved = photos.length === 50 && photos.length === old.photos.length
      && photos.every((photo, i) => photo.texture === old.photos[i].texture
        && JSON.stringify(photo.record) === old.photos[i].recordJson);
    return { objectCount: objects.length, materialObjectCount: old.materialCount, photoCount: photos.length,
      sceneObjectReferencesPreserved: sameObjects, materialReferencesPreserved,
      geometryReferencesPreserved, photosPreserved, frameStylePreserved: s.memories.style === old.frameStyle,
      targetsAndTexturesPreserved: old.targets.every((v, i) => targets[i] === v.target
        && s.composer['renderTarget' + (i + 1)] === v.target && v.target.texture === v.texture) };
  };
  const requireReferences = state => {
    if (!state.sceneObjectReferencesPreserved || !state.materialReferencesPreserved
        || !state.geometryReferencesPreserved || !state.photosPreserved || !state.frameStylePreserved
        || !state.targetsAndTexturesPreserved) throw error('scene-reference-or-photo-changed');
  };
  const setSamples = samples => {
    for (const target of targets) if (target.samples !== samples) { target.dispose(); target.samples = samples; }
  };
  const validBufferPair = (read, write) => targets?.length === 2 && read !== undefined && write !== undefined
    && read !== null && write !== null && read !== write && targets.includes(read) && targets.includes(write)
    && Boolean(read.texture && write.texture);
  const deleteQuery = query => {
    if (!query || !liveQueries.has(query)) return;
    try { gl.deleteQuery(query); }
    catch (cause) { (report.queryCleanupErrors ||= []).push(String(cause)); }
    finally { liveQueries.delete(query); }
  };
  const statistics = values => {
    const sorted = values.slice().sort((a, b) => a - b);
    return { count: sorted.length, minMs: sorted[0], medianMs: (sorted[2] + sorted[3]) / 2,
      maxMs: sorted.at(-1), meanMs: sorted.reduce((a, b) => a + b, 0) / sorted.length };
  };
  const restore = () => {
    report.progress.phase = 'restoring';
    const errors = report.restoreErrors = [];
    const attempt = (name, fn) => { try { fn(); } catch (cause) { errors.push({ name, message: String(cause) }); } };
    if (!old || !mutated) { report.restorationRequired = false; report.restored = true; return; }
    attempt('target-samples', () => old.targets.forEach(v => {
      if (v.target.samples !== v.samples) { v.target.dispose(); v.target.samples = v.samples; }
    }));
    attempt('composer-buffers', () => {
      if (!validBufferPair(old.read, old.write)) throw error('saved-composer-buffers-invalid');
      s.composer.readBuffer = old.read; s.composer.writeBuffer = old.write;
    });
    attempt('camera', () => {
      s.camera.position.copy(old.position); s.camera.quaternion.copy(old.quaternion);
      s.camera.scale.copy(old.cameraScale); s.controls.target.copy(old.target);
      s.camera.fov = old.fov; s.camera.aspect = old.aspect; s.camera.updateMatrixWorld(true);
      s.camera.projectionMatrix.copy(old.projection); s.camera.projectionMatrixInverse.copy(old.inverseProjection);
    });
    attempt('renderer-composer-size', () => {
      s.renderer.setPixelRatio(old.ratio); s.renderer.setSize(old.size.x, old.size.y, false);
      s.composer.setPixelRatio(old.cr); s.composer.setSize(old.cw, old.ch);
    });
    attempt('world-and-photo-time', () => { s.world.seek(old.elapsed); s.memories.update(old.elapsed); });
    attempt('atmosphere', () => {
      s.atmosphere.resize(old.ah); s.atmosphere.seek(old.at, 0, old.snow, true, old.center);
      s.atmosphereCenter.copy(old.atmosphereCenter); s.atmosphereCenterTarget.copy(old.atmosphereTarget);
      s.atmosphereCenterReady = old.atmosphereReady;
    });
    attempt('exact-object-transforms', () => old.transforms.forEach(v => {
      v.object.position.copy(v.position); v.object.quaternion.copy(v.quaternion); v.object.scale.copy(v.scale);
      v.object.visible = v.visible; if (v.intensity !== undefined) v.object.intensity = v.intensity;
      v.object.updateMatrix();
    }));
    attempt('sky-and-time', () => {
      s.sky.material.uniforms.time.value = old.skyTime; s.elapsed = old.elapsed;
      s.tree.star.rotation.y = old.star; s.scene.onBeforeRender = old.hook;
    });
    attempt('restored-render', () => {
      try { s.renderScene(true); }
      finally {
        if (validBufferPair(old.read, old.write)) {
          s.composer.readBuffer = old.read; s.composer.writeBuffer = old.write;
        }
      }
    });
    attempt('tree-detail', () => { releaseTreeDetail?.(); });
    attempt('photography-and-controls', () => {
      s.filmCaptureActive = old.film; s.filmCapture = old.filmCapture;
      s.renderingDeferred = old.deferred; s.controls.enabled = old.enabled; s.controls.autoRotate = old.auto;
      s.explorationEnabled = old.exploration; s.manualExploration = old.manual;
      s.pendingRoomRender = old.pendingRoomRender; s.host.style.pointerEvents = old.pointerEvents;
      s.last = old.last; s.nextFrame = old.nextFrame; s.lastCameraZone = old.lastCameraZone;
      s.renderer.debug.onShaderError = old.debug; s.renderer.debug.checkShaderErrors = old.check;
      s.renderer.shadowMap.needsUpdate = old.shadowNeedsUpdate;
    });
    attempt('restore-verification', () => {
      const state = report.restoredReferences = referenceState();
      requireReferences(state);
      report.restorationChecks = {
        samples: old.targets.every(v => v.target.samples === v.samples),
        readWrite: validBufferPair(old.read, old.write)
          && validBufferPair(s.composer.readBuffer, s.composer.writeBuffer)
          && s.composer.readBuffer === old.read && s.composer.writeBuffer === old.write,
        sceneHook: s.scene.onBeforeRender === old.hook,
        camera: s.camera.position.equals(old.position) && s.camera.quaternion.equals(old.quaternion)
          && s.controls.target.equals(old.target) && s.camera.fov === old.fov && s.camera.aspect === old.aspect
          && s.camera.projectionMatrix.equals(old.projection) && s.camera.projectionMatrixInverse.equals(old.inverseProjection),
        sizes: s.renderer.getPixelRatio() === old.ratio && s.renderer.domElement.width === old.canvasWidth
          && s.renderer.domElement.height === old.canvasHeight && s.composer._width === old.cw
          && s.composer._height === old.ch && s.composer._pixelRatio === old.cr,
        photography: s.filmCaptureActive === old.film && s.filmCapture === old.filmCapture
          && s.renderingDeferred === old.deferred && s.host.style.pointerEvents === old.pointerEvents,
        controls: s.controls.enabled === old.enabled && s.controls.autoRotate === old.auto
          && s.explorationEnabled === old.exploration && s.manualExploration === old.manual,
        debug: s.renderer.debug.onShaderError === old.debug && s.renderer.debug.checkShaderErrors === old.check,
        forest: s.forestSilhouette === old.forest,
      };
      if (!Object.values(report.restorationChecks).every(Boolean)) throw error('restore-verification-failed');
    });
    report.restored = errors.length === 0;
  };

  const elapsed = () => Math.max(performance.now() - started, Date.now() - startedWall);
  const guard = () => {
    if (!initialized && !gl) throw error('controller-not-initialized');
    if (elapsed() >= totalLimitMs) throw error('total-timeout');
    if (s.disposed || gl.isContextLost()) throw error('context-lost');
    if (gl.getParameter(ext.GPU_DISJOINT_EXT)) throw error('gpu-disjoint');
    if (targets && !validBufferPair(s.composer.readBuffer, s.composer.writeBuffer))
      throw error('live-composer-buffers-invalid');
    if (buildInfo().actualBuild !== report.initialBuild.actualBuild) throw error('actual-build-changed');
  };
  const state = extra => ({ ok: !report.failure, status: report.status, completed: report.samples.length,
    total: 24, progress: report.progress, report: 'window.atelierCompositorMsaaGpuStepReport', ...extra });
  const contextLost = () => stop(error('context-lost'));
  const finish = () => {
    if (finalized) return state();
    finalized = true;
    s?.renderer?.domElement.removeEventListener('webglcontextlost', contextLost);
    if (activeQuery) {
      try { gl.endQuery(ext.TIME_ELAPSED_EXT); gl.flush(); }
      catch (cause) { (report.queryCleanupErrors ||= []).push(String(cause)); }
      activeQuery = null;
    }
    for (const query of liveQueries) deleteQuery(query);
    current = null;
    restore();
    report.contextLostAtFinish = gl?.isContextLost() ?? null;
    report.liveQueriesAfterCleanup = liveQueries.size;
    report.elapsedMs = initialized || old ? elapsed() : 0;
    report.finishedUtc = new Date().toISOString();
    if (report.elapsedMs >= totalLimitMs && !report.failure) recordFailure(error('total-timeout'));
    report.ok = report.measurementComplete === true && report.samples.length === 24 && report.restored
      && !report.failure && !report.shaderErrors.length && report.liveQueriesAfterCleanup === 0
      && !report.queryCleanupErrors?.length && report.contextLostAtFinish === false;
    report.status = report.ok ? 'complete' : 'failed';
    report.progress = { completed: report.samples.length, total: 24, phase: report.status };
    return state({ ok: report.ok });
  };
  const stop = cause => { if (!report.failure) recordFailure(cause); return finish(); };
  const init = config => {
    if (initialized || finalized) return state({ ok: false, reason: 'controller-already-started' });
    if (!config || typeof config.expectedBuild !== 'string' || !/^engine-[A-Za-z0-9_-]+\.js$/.test(config.expectedBuild))
      return state({ ok: false, reason: 'explicit-expected-build-required' });
    expectedBuild = config.expectedBuild;
    started = performance.now(); startedWall = Date.now(); freshReport();
    report.expectedBuild = expectedBuild; report.startedUtc = new Date(startedWall).toISOString();
    report.userAgent = navigator.userAgent; report.initialHidden = document.hidden;
    try {
      report.initialBuild = precondition();
      gl = s.renderer.getContext();
      ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
      if (!ext || typeof gl.createQuery !== 'function') throw error('webgl2-gpu-timer-unavailable');
      if (gl.isContextLost()) throw error('context-lost');
      if (gl.getParameter(ext.GPU_DISJOINT_EXT)) throw error('gpu-disjoint');
      if (gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) throw error('another-gpu-query-active');
      targets = [s.composer.renderTarget1, s.composer.renderTarget2];
      if (!validBufferPair(s.composer.readBuffer, s.composer.writeBuffer))
        throw error('original-composer-buffers-invalid');
      report.maximumSamples = Math.min(s.renderer.capabilities.maxSamples, gl.getParameter(gl.MAX_SAMPLES));
      if (report.maximumSamples < 4 || targets.some(t => t.samples !== 0 || t.depthTexture || t.texture.type !== 1016))
        throw error('original-zero-sample-half-float-targets-required');
      const references = captureReferences();
      old = {
        read: s.composer.readBuffer, write: s.composer.writeBuffer,
        targets: targets.map(target => ({ target, texture: target.texture, samples: target.samples })), references,
        materialCount: new Set(references.flatMap(v => v.materials)).size,
        transforms: references.map(({ object }) => ({ object, position: object.position.clone(),
          quaternion: object.quaternion.clone(), scale: object.scale.clone(), visible: object.visible, intensity: object.intensity })),
        photos: s.memories.photos().map(photo => ({ texture: photo.texture, recordJson: JSON.stringify(photo.record) })),
        frameStyle: s.memories.style, forest: s.forestSilhouette, exposure: s.renderer.toneMappingExposure,
        deferred: s.renderingDeferred, film: s.filmCaptureActive, filmCapture: s.filmCapture,
        enabled: s.controls.enabled, auto: s.controls.autoRotate, exploration: s.explorationEnabled,
        manual: s.manualExploration, pendingRoomRender: s.pendingRoomRender, pointerEvents: s.host.style.pointerEvents,
        position: s.camera.position.clone(), quaternion: s.camera.quaternion.clone(), cameraScale: s.camera.scale.clone(),
        target: s.controls.target.clone(), fov: s.camera.fov, aspect: s.camera.aspect,
        projection: s.camera.projectionMatrix.clone(), inverseProjection: s.camera.projectionMatrixInverse.clone(),
        size: s.renderer.getSize({ set(x, y) { this.x = x; this.y = y; return this; } }), ratio: s.renderer.getPixelRatio(),
        canvasWidth: s.renderer.domElement.width, canvasHeight: s.renderer.domElement.height,
        cw: s.composer._width, ch: s.composer._height, cr: s.composer._pixelRatio,
        skyTime: s.sky.material.uniforms.time.value, elapsed: s.elapsed, star: s.tree.star.rotation.y,
        at: s.atmosphere.visualTime, ah: s.atmosphere.exterior.material.uniforms.viewportHeight.value,
        snow: s.settings.snow, center: { ...s.atmosphere.center }, atmosphereCenter: s.atmosphereCenter.clone(),
        atmosphereTarget: s.atmosphereCenterTarget.clone(), atmosphereReady: s.atmosphereCenterReady,
        hook: s.scene.onBeforeRender, debug: s.renderer.debug.onShaderError, check: s.renderer.debug.checkShaderErrors,
        shadowNeedsUpdate: s.renderer.shadowMap.needsUpdate, last: s.last, nextFrame: s.nextFrame, lastCameraZone: s.lastCameraZone,
      };
      guard(); mutated = true; report.restorationRequired = true; report.status = 'running';
      s.renderingDeferred = true; s.filmCaptureActive = true;
      s.controls.enabled = false; s.controls.autoRotate = false; s.explorationEnabled = false;
      s.host.style.pointerEvents = 'none'; releaseTreeDetail = s.treeSphereLod?.holdHighDetail();
      s.renderer.setPixelRatio(1); s.composer.setPixelRatio(1);
      s.renderer.setSize(1470, 695, false); s.composer.setSize(1470, 695);
      s.scene.onBeforeRender = function (...args) {
        old.hook.apply(this, args); actualSamples = gl.getParameter(gl.SAMPLES);
      };
      s.renderer.debug.checkShaderErrors = true;
      s.renderer.debug.onShaderError = (context, program, vertex, fragment) => report.shaderErrors.push({
        program: context.getProgramInfoLog(program), vertex: context.getShaderInfoLog(vertex), fragment: context.getShaderInfoLog(fragment),
      });
      s.renderer.domElement.addEventListener('webglcontextlost', contextLost);

      initialized = true; report.status = 'initialized';
      report.progress = { completed: 0, total: 24, phase: 'ready' };
      return state();
    } catch (cause) { return stop(cause); }
  };
  const applyPose = pose => {
    s.camera.position.set(...pose.position); s.controls.target.set(...pose.target);
    s.camera.fov = 43; s.camera.aspect = 1470 / 695;
    s.camera.lookAt(s.controls.target); s.camera.updateProjectionMatrix(); s.camera.updateMatrixWorld(true);
    s.elapsed = 11.4; s.world.seek(11.4); s.memories.update(11.4); s.sky.material.uniforms.time.value = 11.4;
    s.tree.star.rotation.y = Math.sin(11.4 * .35) * .2;
    s.atmosphere.resize(695); s.atmosphere.seek(11.4, 0, old.snow, true, s.updateAtmosphereCenter(0, true));
  };
  const beginNext = () => {
    if (!initialized || finalized) return state({ ok: false, reason: 'active-initialized-controller-required' });
    if (current) return state({ ok: false, reason: 'query-pending-use-readCurrent' });
    if (cursor >= plan.length) return state({ status: 'awaiting-finalize' });
    const { pose, samples, index } = plan[cursor];
    try {
      guard();
      if (!validBufferPair(s.composer.readBuffer, s.composer.writeBuffer)) throw error('live-composer-buffers-invalid');
      report.progress = { completed: cursor, total: 24, pose: pose.name, index, samples, phase: 'warmup' };
      if (previousPose !== pose.name) { applyPose(pose); previousSamples = null; previousPose = pose.name; }
      if (previousSamples !== samples) {
        setSamples(samples);
        const warmup = { pose: pose.name, index, samples, renders: 0, frames: [], startedElapsedMs: elapsed() };
        report.warmups.push(warmup);
        const warmupStarted = performance.now();
        for (let i = 0; i < 4; i++) {
          guard(); const frameStarted = performance.now();
          s.renderer.shadowMap.needsUpdate = true; s.renderScene(true); gl.flush();
          warmup.frames.push({ index: i, cpuSubmitMs: performance.now() - frameStarted, elapsedMs: elapsed() });
          warmup.renders++;
        }
        warmup.cpuWallMs = performance.now() - warmupStarted; previousSamples = samples;
      }
      guard(); requireReferences(referenceState());
      if (gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) throw error('another-gpu-query-active');
      const query = gl.createQuery(); if (!query) throw error('query-allocation-failed');
      liveQueries.add(query);
      current = { query, queryStarted: performance.now(), pose, samples, index, reads: 0 };
      s.renderer.shadowMap.needsUpdate = true; s.renderer.info.reset(); actualSamples = null;
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query); activeQuery = query;
      if (gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY) !== query) throw error('query-begin-failed');
      let cpuSubmitMs;
      try {
        const cpuStarted = performance.now(); s.renderScene(true); cpuSubmitMs = performance.now() - cpuStarted;
      } finally { gl.endQuery(ext.TIME_ELAPSED_EXT); activeQuery = null; gl.flush(); }
      current.submitted = { ...s.renderer.info.render, textures: s.renderer.info.memory.textures,
        cpuSubmitMs, actualSceneFramebufferSamples: actualSamples, hidden: document.hidden,
        exposure: s.renderer.toneMappingExposure, position: pose.position, target: pose.target,
        fov: s.camera.fov, pixels: [s.renderer.domElement.width, s.renderer.domElement.height], time: 11.4,
        targets: targets.map(t => ({ width: t.width, height: t.height, samples: t.samples, type: t.texture.type })) };
      if (actualSamples !== samples) throw error('actual-framebuffer-samples-mismatch');
      report.status = 'query-pending'; report.progress.phase = 'query-pending';
      return state({ query: { pose: pose.name, index, samples, cpuSubmitMs,
        actualSceneFramebufferSamples: actualSamples, startedElapsedMs: elapsed() } });
    } catch (cause) { return stop(cause); }
  };
  const readCurrent = () => {
    if (!initialized || finalized || !current) return state({ pending: false });
    try {
      guard();
      const queryWallMs = performance.now() - current.queryStarted;
      if (queryWallMs >= queryLimitMs) throw error('query-timeout');
      const available = gl.getQueryParameter(current.query, gl.QUERY_RESULT_AVAILABLE);
      current.reads++;
      report.pollReads.push({ pose: current.pose.name, index: current.index, samples: current.samples,
        read: current.reads, elapsedMs: elapsed(), queryWallMs, hidden: document.hidden, available });
      if (!available) return state({ pending: true, queryWallMs, reads: current.reads });
      guard();
      const gpuNanoseconds = gl.getQueryParameter(current.query, gl.QUERY_RESULT);
      if (!Number.isFinite(gpuNanoseconds) || gpuNanoseconds <= 0) throw error('invalid-or-zero-gpu-result');
      if (report.shaderErrors.length) throw error('shader-error');
      const referencesNow = referenceState(); requireReferences(referencesNow);
      const p = current.submitted;
      if (p.fov !== 43 || p.pixels[0] !== 1470 || p.pixels[1] !== 695 || p.exposure !== old.exposure
          || s.camera.fov !== 43 || s.renderer.domElement.width !== 1470 || s.renderer.domElement.height !== 695
          || s.renderer.toneMappingExposure !== old.exposure || s.settings.snow !== old.snow
          || targets.some(t => t.samples !== current.samples || t.width !== 1470 || t.height !== 695 || t.texture.type !== 1016))
        throw error('capture-controls-changed');
      const signature = JSON.stringify([p.calls, p.triangles, p.points, p.lines, p.textures]);
      if (signatures.has(current.pose.name) && signatures.get(current.pose.name) !== signature)
        throw error('draw-or-resource-statistics-changed');
      signatures.set(current.pose.name, signature);
      const sample = { pose: current.pose.name, index: current.index, samples: current.samples,
        mode: current.samples === 0 ? 'baseline' : 'candidate', ...buildInfo(), ...p, ...referencesNow,
        gpuNanoseconds, gpuMs: gpuNanoseconds / 1e6, queryWallMs, reads: current.reads,
        submittedHidden: p.hidden, readHidden: document.hidden };
      report.samples.push(sample); deleteQuery(current.query); current = null; cursor++;
      report.status = cursor === 24 ? 'awaiting-finalize' : 'ready';
      report.progress = { completed: cursor, total: 24, phase: report.status };
      return state({ pending: false, sample });
    } catch (cause) { return stop(cause); }
  };
  const finalize = (options = {}) => {
    if (finalized) return state({ ok: report.ok });
    if (options.cancel) return stop(error('caller-cancelled', options.reason || 'caller-cancelled'));
    try {
      if (!initialized) throw error('controller-not-initialized');
      guard();
      if (current || report.samples.length !== 24 || poses.some(pose => [0, 4].some(samples =>
          report.samples.filter(p => p.pose === pose.name && p.samples === samples).length !== 6)))
        throw error('incomplete-sample-matrix');
      report.summaries = poses.flatMap(pose => [0, 4].map(samples => {
        const records = report.samples.filter(p => p.pose === pose.name && p.samples === samples);
        return { pose: pose.name, samples, gpu: statistics(records.map(p => p.gpuMs)),
          cpuSubmit: statistics(records.map(p => p.cpuSubmitMs)) };
      }));
      report.measurementComplete = true;
      return finish();
    } catch (cause) { return stop(cause); }
  };
  window.atelierCompositorMsaaGpuStep = { init, beginNext, readCurrent, finalize };
  return { ok: true, status: 'installed', controller: 'window.atelierCompositorMsaaGpuStep',
    report: 'window.atelierCompositorMsaaGpuStepReport', expectedBuildRequired: true };
})()
