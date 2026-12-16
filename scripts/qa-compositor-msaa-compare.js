/* 原生离线对照入口：只改变既有两张HDR颜色缓冲的采样数；不接生产默认。 */
(async () => {
  const s = window.atelierExploreScene;
  if (!s?.roomAssetsReady || s.softwareRendering || s.disposed || s.inside || s.filmCaptureActive
      || s.showcase.active || s.journey.busy || s.floorJourney.busy)
    return { ok: false, reason: 'idle-native-exterior-required' };
  const targets = [s.composer.renderTarget1, s.composer.renderTarget2];
  const gl = s.renderer.getContext();
  const maximumSamples = Math.min(s.renderer.capabilities.maxSamples, gl.getParameter(gl.MAX_SAMPLES));
  if (maximumSamples < 4 || targets.some(t => t.samples !== 0 || t.depthTexture))
    return { ok: false, reason: 'original-zero-sample-hdr-targets-required', maximumSamples };
  const old = {
    targets: targets.map(t => ({ target: t, texture: t.texture, samples: t.samples })),
    deferred: s.renderingDeferred, film: s.filmCaptureActive, enabled: s.controls.enabled,
    auto: s.controls.autoRotate, exploration: s.explorationEnabled,
    position: s.camera.position.clone(), quaternion: s.camera.quaternion.clone(), target: s.controls.target.clone(),
    fov: s.camera.fov, aspect: s.camera.aspect, projection: s.camera.projectionMatrix.clone(),
    inverseProjection: s.camera.projectionMatrixInverse.clone(),
    size: s.renderer.getSize({ set(x, y) { this.x = x; this.y = y; return this; } }),
    ratio: s.renderer.getPixelRatio(), cw: s.composer._width, ch: s.composer._height, cr: s.composer._pixelRatio,
    time: s.sky.material.uniforms.time.value, elapsed: s.elapsed, star: s.tree.star.rotation.y,
    at: s.atmosphere.exterior.material.uniforms.time.value,
    ah: s.atmosphere.exterior.material.uniforms.viewportHeight.value, center: { ...s.atmosphere.center },
    atmosphereCenter: s.atmosphereCenter.clone(), atmosphereTarget: s.atmosphereCenterTarget.clone(),
    atmosphereReady: s.atmosphereCenterReady, hook: s.scene.onBeforeRender,
    debug: s.renderer.debug.onShaderError, check: s.renderer.debug.checkShaderErrors,
    shadowNeedsUpdate: s.renderer.shadowMap.needsUpdate, photos: s.memories.photos().length,
    forest: s.forestSilhouette, read: s.composer.readBuffer, write: s.composer.writeBuffer,
  };
  const out = {
    ok: false, pictures: [], shaderErrors: [], hidden: document.hidden, software: false,
    maximumSamples, photos: old.photos, startedUtc: new Date().toISOString(),
    build: performance.getEntriesByType('resource').filter(x => /engine-.*\.js/.test(x.name)).map(x => x.name),
    scope: '同原生场景0/2/4采样静态对照；仅既有两张HDR颜色缓冲重新分配，原照片/材质/灯光/几何/后处理pass保持。实际场景framebuffer采样另记；不把CPU提交或离线图称FPS/GPU性能。',
  };
  let actualSamples = null;
  const setSamples = samples => {
    for (const t of targets) if (t.samples !== samples) { t.dispose(); t.samples = samples; }
  };
  try {
    s.deferRendering(true); s.filmCaptureActive = true;
    s.controls.enabled = false; s.controls.autoRotate = false; s.explorationEnabled = false;
    s.renderer.setPixelRatio(1); s.composer.setPixelRatio(1);
    s.renderer.setSize(1470, 695, false); s.composer.setSize(1470, 695);
    s.scene.onBeforeRender = function (...args) {
      old.hook.apply(this, args); actualSamples = gl.getParameter(gl.SAMPLES);
    };
    s.renderer.debug.checkShaderErrors = true;
    s.renderer.debug.onShaderError = (context, program, vertex, fragment) => out.shaderErrors.push({
      program: context.getProgramInfoLog(program), vertex: context.getShaderInfoLog(vertex), fragment: context.getShaderInfoLog(fragment),
    });
    for (const [name, position, target] of [
      ['overview', [1.7, 4.6, 15.5], [1.3, 2.4, -1.2]],
      ['tree-near', [-1.4, 2.9, 5.8], [0, 2.7, 0]],
    ]) {
      s.camera.position.set(...position); s.controls.target.set(...target); s.camera.fov = 43; s.camera.aspect = 1470 / 695;
      s.camera.lookAt(s.controls.target); s.camera.updateProjectionMatrix(); s.camera.updateMatrixWorld(true);
      s.world.seek(11.4); s.memories.update(11.4); s.sky.material.uniforms.time.value = 11.4;
      s.tree.star.rotation.y = Math.sin(11.4 * .35) * .2;
      s.atmosphere.resize(695); s.atmosphere.seek(11.4, 0, s.settings.snow, true, s.updateAtmosphereCenter(0, true));
      for (const samples of [0, 2, 4]) {
        setSamples(samples); s.renderer.shadowMap.needsUpdate = true;
        s.renderScene(true); s.renderer.info.reset(); const start = performance.now(); s.renderScene(true);
        const cpuSubmitMs = performance.now() - start;
        const canvas = document.createElement('canvas'); canvas.width = 1470; canvas.height = 695;
        canvas.getContext('2d').drawImage(s.renderer.domElement, 0, 0);
        out.pictures.push({ name: 'compositor-msaa-' + name + '-' + samples, pose: name, position, target, samples,
          actualSceneFramebufferSamples: actualSamples, image: canvas.toDataURL('image/jpeg', .94),
          pixels: [1470, 695], cpuSubmitMs, exposure: s.renderer.toneMappingExposure,
          ...s.renderer.info.render, textures: s.renderer.info.memory.textures,
          targets: targets.map(t => ({ samples: t.samples, type: t.texture.type, width: t.width, height: t.height })),
          targetsAndTexturesPreserved: old.targets.every((v, i) => targets[i] === v.target && targets[i].texture === v.texture),
        });
      }
    }
    out.ok = out.shaderErrors.length === 0 && out.photos === 50 && out.pictures.length === 6
      && out.pictures.every(p => p.targetsAndTexturesPreserved && p.actualSceneFramebufferSamples >= p.samples);
  } catch (cause) { out.failure = String(cause); }
  finally {
    try {
      old.targets.forEach(v => { if (v.target.samples !== v.samples) { v.target.dispose(); v.target.samples = v.samples; } });
      s.composer.readBuffer = old.read; s.composer.writeBuffer = old.write;
      s.camera.position.copy(old.position); s.camera.quaternion.copy(old.quaternion); s.controls.target.copy(old.target);
      s.camera.fov = old.fov; s.camera.aspect = old.aspect; s.camera.updateMatrixWorld(true);
      s.camera.projectionMatrix.copy(old.projection); s.camera.projectionMatrixInverse.copy(old.inverseProjection);
      s.renderer.setPixelRatio(old.ratio); s.renderer.setSize(old.size.x, old.size.y, false);
      s.composer.setPixelRatio(old.cr); s.composer.setSize(old.cw, old.ch);
      s.world.seek(old.time); s.memories.update(old.time); s.sky.material.uniforms.time.value = old.time;
      s.elapsed = old.elapsed; s.tree.star.rotation.y = old.star;
      s.atmosphere.resize(old.ah); s.atmosphere.seek(old.at, 0, s.settings.snow, true, old.center);
      s.atmosphereCenter.copy(old.atmosphereCenter); s.atmosphereCenterTarget.copy(old.atmosphereTarget);
      s.atmosphereCenterReady = old.atmosphereReady; s.scene.onBeforeRender = old.hook;
      s.renderScene(true);
    } catch (cause) { out.restoreFailure = String(cause); }
    s.filmCaptureActive = old.film; s.controls.enabled = old.enabled; s.controls.autoRotate = old.auto;
    s.explorationEnabled = old.exploration; s.renderer.debug.onShaderError = old.debug;
    s.renderer.debug.checkShaderErrors = old.check; s.renderer.shadowMap.needsUpdate = old.shadowNeedsUpdate;
    s.deferRendering(old.deferred);
    out.restored = !out.restoreFailure && old.targets.every(v => v.target.samples === v.samples && v.target.texture === v.texture)
      && s.scene.onBeforeRender === old.hook && s.forestSilhouette === old.forest && s.memories.photos().length === old.photos;
    out.ok = out.ok && out.restored; out.finishedUtc = new Date().toISOString();
  }
  window.atelierCompositorMsaaReport = out;
  return out;
})()
