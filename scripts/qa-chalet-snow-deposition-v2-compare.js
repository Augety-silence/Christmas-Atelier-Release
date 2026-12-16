(async () => {
  const s = window.atelierExploreScene;
  if (!s?.roomAssetsReady || s.softwareRendering || s.disposed) {
    return { ok: false, reason: 'ready-native-scene-required' };
  }
  if (s.settings.world !== 'chalet' || s.inside || s.filmCaptureActive || s.journey.busy
      || s.floorJourney.busy || s.showcase.active || s.currentFocus.busy || s.pendingGift
      || s.presentation.arriving || s.presentation.changing || document.querySelector('dialog[open]')) {
    return { ok: false, reason: 'idle-exterior-chalet-required', world: s.settings.world };
  }
  const material = s.sky.material;
  const roof = s.world.root.getObjectByName('chalet-roof-snow');
  if (!roof?.isMesh || !roof.userData.joinedPorchRoof || !roof.geometry.userData.chaletSnowRimCandidate
      || roof.geometry.userData.chaletSnowDepositionCandidate || (roof.geometry.index?.count ?? roof.geometry.attributes.position.count) / 3 !== 1972) {
    return { ok: false, reason: 'verified-v3-joined-snow-roof-required' };
  }
  const originalGeometry = roof.geometry, roofMaterial = roof.material;
  const originalFlags = [roof.castShadow, roof.receiveShadow];
  const { createChaletSnowDepositionCandidate } = await import('/qa-chalet-snow-deposition-v2.js?module=__MODULE_SHA__');
  const candidate = createChaletSnowDepositionCandidate(originalGeometry);
  if (candidate.stats.candidateVersion !== 2 || candidate.stats.sourceTriangles !== 1972 || candidate.stats.badEdges !== 0) {
    candidate.geometry.dispose();
    return { ok: false, reason: 'closed-v3-deposition-candidate-required', stats: candidate.stats };
  }
  const size = s.renderer.getSize({ set(x, y) { this.x = x; this.y = y; return this; } });
  const previous = {
    deferred: s.renderingDeferred, autoRotate: s.controls.autoRotate,
    enabled: s.controls.enabled, exploration: s.explorationEnabled,
    position: s.camera.position.clone(), quaternion: s.camera.quaternion.clone(),
    target: s.controls.target.clone(), fov: s.camera.fov, aspect: s.camera.aspect,
    projection: s.camera.projectionMatrix.clone(), inverseProjection: s.camera.projectionMatrixInverse.clone(),
    width: size.x, height: size.y, ratio: s.renderer.getPixelRatio(),
    composerWidth: s.composer._width, composerHeight: s.composer._height,
    composerRatio: s.composer._pixelRatio,
    time: material.uniforms.time.value,
    atmosphereCenter: s.atmosphereCenter.clone(), atmosphereCenterReady: s.atmosphereCenterReady,
    atmosphereTarget: s.atmosphereCenterTarget.clone(),
    atmosphereTime: s.atmosphere.exterior.material.uniforms.time.value,
    atmosphereSnowCenter: s.atmosphere.center,
    atmosphereHeight: s.atmosphere.exterior.material.uniforms.viewportHeight.value,
    starRotation: s.tree.star.rotation.y,
    debug: s.renderer.debug.onShaderError, checkShaderErrors: s.renderer.debug.checkShaderErrors,
  };
  const fixed = { width: 1470, height: 695, fov: 43, time: 11.4, warmupFrames: 3 };
  const poses = [
    { id: 'overview', position: [1.7, 4.6, 15.5], target: [1.3, 2.4, -1.2] },
    { id: 'roof-approach', position: [5.1, 1.9, 4.2], target: [5.6, 3.0, -4.8] },
    { id: 'roof-oblique', position: [11.3, 7.8, 3.0], target: [5.6, 3.0, -4.1] },
    { id: 'porch-side', position: [12.0, 3.4, 0.1], target: [5.6, 3.0, -3.0] },
  ];
  const pictures = [], shaderErrors = [], pairs = [];
  const report = {
    ok: false, world: 'chalet', hidden: document.hidden, software: false,
    pixels: [fixed.width, fixed.height], fov: fixed.fov, time: fixed.time,
    warmupFramesPerVariant: fixed.warmupFrames, highTreeDetail: true,
    shaderErrors, pictures, pairs,
    originalGeometryUuid: originalGeometry.uuid, originalMaterialUuid: roofMaterial.uuid,
    candidateGeometry: candidate.stats, candidateVersion: 2, productionMounted: false,
    candidateModuleSha256: '__MODULE_SHA__',
    build: performance.getEntriesByType('resource').filter(item => /engine-.*\.js/.test(item.name)).map(item => item.name),
    scope: '同一原生v3场景、固定chalet/时间/像素/FOV，仅交换雪盖geometry。简化宽雪枕与C2沉降过渡；4镜位覆盖上坡和门廊；两版均renderScene(true)。三角增量以candidateGeometry为准，draw/material/texture保持；静态JPEG与同步提交统计不构成GPU计时或FPS。',
  };
  const stats = () => ({
    roofTriangles: (roof.geometry.index?.count ?? roof.geometry.attributes.position.count) / 3,
    sameMaterial: roof.material === roofMaterial,
    sameFlags: roof.castShadow === originalFlags[0] && roof.receiveShadow === originalFlags[1],
    draws: s.renderer.info.render.calls, triangles: s.renderer.info.render.triangles,
    textures: s.renderer.info.memory.textures, geometries: s.renderer.info.memory.geometries,
    programs: s.renderer.info.programs?.length ?? null,
    bulbSegments: [s.tree.bulbs.geometry.parameters.widthSegments, s.tree.bulbs.geometry.parameters.heightSegments],
    exposure: s.renderer.toneMappingExposure,
    skyTop: material.uniforms.top.value.getHexString(), skyBottom: material.uniforms.bottom.value.getHexString(),
    stars: material.uniforms.stars.value, aurora: material.uniforms.aurora.value,
  });
  const render = () => {
    s.renderer.info.reset();
    const start = performance.now();
    s.renderScene(true);
    return { ...stats(), frameCpuSubmitMs: performance.now() - start };
  };
  s.renderer.debug.checkShaderErrors = true;
  s.renderer.debug.onShaderError = (gl, program, vertex, fragment) => shaderErrors.push({
    program: gl.getProgramInfoLog(program), vertex: gl.getShaderInfoLog(vertex), fragment: gl.getShaderInfoLog(fragment),
  });
  try {
    s.deferRendering(true);
    s.controls.autoRotate = false; s.controls.enabled = false; s.explorationEnabled = false;
    s.renderer.setPixelRatio(1); s.composer.setPixelRatio(1);
    s.renderer.setSize(fixed.width, fixed.height, false); s.composer.setSize(fixed.width, fixed.height);
    for (const pose of poses) {
      s.camera.position.set(...pose.position); s.controls.target.set(...pose.target);
      s.camera.fov = fixed.fov; s.camera.aspect = fixed.width / fixed.height;
      s.camera.lookAt(s.controls.target); s.camera.updateProjectionMatrix(); s.camera.updateMatrixWorld(true);
      s.world.seek(fixed.time); s.memories.update(fixed.time); material.uniforms.time.value = fixed.time;
      s.tree.star.rotation.y = Math.sin(fixed.time * .35) * .2;
      s.atmosphere.resize(fixed.height);
      s.atmosphere.seek(fixed.time, 0, s.settings.snow, true, s.updateAtmosphereCenter(0, true));
      const pair = [];
      for (const enabled of [false, true]) {
        roof.geometry = enabled ? candidate.geometry : originalGeometry;
        s.renderer.shadowMap.needsUpdate = true;
        for (let warmup = 0; warmup < fixed.warmupFrames; warmup++) render();
        const frame = render();
        const canvas = document.createElement('canvas');
        canvas.width = fixed.width; canvas.height = fixed.height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('无法复制雪唇候选画面');
        context.drawImage(s.renderer.domElement, 0, 0, canvas.width, canvas.height);
        const picture = { name: 'chalet-snow-deposition-v2-' + pose.id + '-' + (enabled ? 'candidate' : 'before'),
          image: canvas.toDataURL('image/jpeg', .9), position: pose.position, target: pose.target,
          enabled, imagePixels: [canvas.width, canvas.height], ...frame };
        pictures.push(picture); pair.push(picture);
      }
      const controlsMatched = ['draws', 'textures', 'exposure', 'stars', 'aurora', 'skyTop', 'skyBottom', 'sameMaterial', 'sameFlags']
        .every(key => pair[0][key] === pair[1][key]);
      const treeHighMatched = pair.every(p => p.bulbSegments[0] === 24 && p.bulbSegments[1] === 16);
      pairs.push({ pose: pose.id, controlsMatched, treeHighMatched,
        localAddedTriangles: pair[1].roofTriangles - pair[0].roofTriangles,
        submittedAddedTriangles: pair[1].triangles - pair[0].triangles,
        before: { draws: pair[0].draws, triangles: pair[0].triangles, textures: pair[0].textures, frameCpuSubmitMs: pair[0].frameCpuSubmitMs },
        candidate: { draws: pair[1].draws, triangles: pair[1].triangles, textures: pair[1].textures, frameCpuSubmitMs: pair[1].frameCpuSubmitMs } });
    }
    report.ok = shaderErrors.length === 0 && pairs.every(pair => pair.controlsMatched && pair.treeHighMatched && pair.localAddedTriangles === candidate.stats.addedTriangles && pair.submittedAddedTriangles >= candidate.stats.addedTriangles);
  } catch (cause) {
    report.failure = cause instanceof Error ? cause.message : String(cause);
  } finally {
    // 先归还原几何，再释放候选；原雪盖、材质和标记始终保留。
    roof.geometry = originalGeometry; candidate.geometry.dispose();
    try {
      s.camera.position.copy(previous.position); s.camera.quaternion.copy(previous.quaternion);
      s.controls.target.copy(previous.target); s.camera.fov = previous.fov; s.camera.aspect = previous.aspect;
      s.camera.updateMatrixWorld(true);
      s.camera.projectionMatrix.copy(previous.projection); s.camera.projectionMatrixInverse.copy(previous.inverseProjection);
      s.renderer.setPixelRatio(previous.ratio); s.renderer.setSize(previous.width, previous.height, false);
      s.composer.setPixelRatio(previous.composerRatio);
      s.composer.setSize(previous.composerWidth, previous.composerHeight);
      material.uniforms.time.value = previous.time; s.world.seek(previous.time); s.memories.update(previous.time);
      s.tree.star.rotation.y = previous.starRotation;
      s.atmosphereCenter.copy(previous.atmosphereCenter); s.atmosphereCenterTarget.copy(previous.atmosphereTarget);
      s.atmosphereCenterReady = previous.atmosphereCenterReady;
      s.atmosphere.resize(previous.atmosphereHeight);
      s.atmosphere.seek(previous.atmosphereTime, 0, s.settings.snow, true, previous.atmosphereSnowCenter);
    } catch (cause) {
      report.restoreFailure = cause instanceof Error ? cause.message : String(cause);
    } finally {
      try {
        s.renderer.shadowMap.needsUpdate = true;
        report.restoreFrame = render();
      } catch (cause) {
        report.restoreRenderFailure = cause instanceof Error ? cause.message : String(cause);
      }
      s.controls.enabled = previous.enabled; s.controls.autoRotate = previous.autoRotate;
      s.explorationEnabled = previous.exploration; s.deferRendering(previous.deferred);
      s.renderer.debug.onShaderError = previous.debug; s.renderer.debug.checkShaderErrors = previous.checkShaderErrors;
      report.restored = roof.geometry === originalGeometry && roof.material === roofMaterial
        && roof.castShadow === originalFlags[0] && roof.receiveShadow === originalFlags[1]
        && material.uniforms.time.value === previous.time && !report.restoreFailure && !report.restoreRenderFailure;
      report.shaderErrorCount = shaderErrors.length;
      report.ok = report.ok && report.restored && report.shaderErrorCount === 0;
    }
  }
  window.atelierChaletSnowDepositionV2CandidateReport = report;
  return report;
})()
