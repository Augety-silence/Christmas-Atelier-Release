(async () => {
  const s = window.atelierExploreScene;
  if (!s?.roomAssetsReady || s.softwareRendering || s.disposed || s.inside || s.filmCaptureActive
      || s.journey.busy || s.floorJourney.busy || s.showcase.active || s.currentFocus.busy || s.pendingGift
      || s.presentation.arriving || s.presentation.changing || document.querySelector('dialog[open]'))
    return { ok: false, reason: 'idle-native-exterior-required' };
  const forest = s.world.root.getObjectByName('landscape-frosted-firs');
  const trunks = s.world.root.getObjectByName('landscape-fir-trunks');
  if (!forest?.isInstancedMesh || !trunks?.isInstancedMesh || forest.count !== 58 || trunks.count !== 58
      || forest.children.some(child => child.userData.forestLeaderCrownCandidate))
    return { ok: false, reason: 'original-full-58-firs-required' };
  const { createForestLeaderCrownCandidate } = await import('/qa-forest-leader-crown-v1.js?module=__MODULE_SHA__');
  const candidate = createForestLeaderCrownCandidate(forest, trunks), mesh = candidate.mesh;
  const snapshotAttribute = attribute => ({ attribute, version: attribute.version, values: Array.from(attribute.array) });
  const sky = s.sky.material, size = s.renderer.getSize({ set(x, y) { this.x = x; this.y = y; return this; } });
  const originals = [forest, trunks].map(source => ({ source, geometry: source.geometry, material: source.material,
    attributes: Object.fromEntries(Object.entries(source.geometry.attributes).map(([key, attribute]) => [key, snapshotAttribute(attribute)])),
    index: source.geometry.index ? snapshotAttribute(source.geometry.index) : null,
    matrix: source.matrix.clone(), matrixWorld: source.matrixWorld.clone(),
    instanceMatrix: source.instanceMatrix, matrixVersion: source.instanceMatrix.version,
    values: Array.from(source.instanceMatrix.array), count: source.count, children: source.children.slice(),
    map: source.material.map, mapVersion: source.material.map.version, materialVersion: source.material.version,
    castShadow: source.castShadow, receiveShadow: source.receiveShadow }));
  const previous = {
    deferred: s.renderingDeferred, autoRotate: s.controls.autoRotate, enabled: s.controls.enabled, exploration: s.explorationEnabled,
    position: s.camera.position.clone(), quaternion: s.camera.quaternion.clone(), target: s.controls.target.clone(),
    fov: s.camera.fov, aspect: s.camera.aspect, projection: s.camera.projectionMatrix.clone(), inverseProjection: s.camera.projectionMatrixInverse.clone(),
    width: size.x, height: size.y, ratio: s.renderer.getPixelRatio(), composerWidth: s.composer._width,
    composerHeight: s.composer._height, composerRatio: s.composer._pixelRatio, time: sky.uniforms.time.value,
    starRotation: s.tree.star.rotation.y, atmosphereCenter: s.atmosphereCenter.clone(),
    atmosphereCenterReady: s.atmosphereCenterReady, atmosphereTarget: s.atmosphereCenterTarget.clone(),
    atmosphereTime: s.atmosphere.exterior.material.uniforms.time.value, atmosphereSnowCenter: { ...s.atmosphere.center },
    atmosphereHeight: s.atmosphere.exterior.material.uniforms.viewportHeight.value,
    debug: s.renderer.debug.onShaderError, checkShaderErrors: s.renderer.debug.checkShaderErrors,
  };
  const near = (instance, id) => {
    const matrix = forest.matrix.clone(); forest.getMatrixAt(instance, matrix);
    const center = s.camera.position.clone().set(0, 5.35, 0).applyMatrix4(matrix).applyMatrix4(forest.matrixWorld);
    return { id, instance, position: [center.x + 5.5, center.y + .6, center.z + 5], target: center.toArray() };
  };
  const poses = [
    { id: 'overview', position: [1.7, 4.6, 15.5], target: [1.3, 2.4, -1.2] },
    { id: 'creek', position: [-8, 1.9, 11], target: [-12, 1, 2] },
    near(14, 'near-leader14'), near(36, 'near-leader36'),
  ];
  const fixed = { width: 1470, height: 695, time: 11.4, fov: 43, warmupFrames: 3 };
  const pictures = [], pairs = [], shaderErrors = [];
  const report = { ok: false, candidateVersion: 1, candidateModuleSha256: '__MODULE_SHA__',
    candidateGeometry: candidate.stats, productionMounted: false, world: s.settings.world,
    software: false, hidden: document.hidden, pixels: [1470, 695], fov: 43, time: 11.4,
    highTreeDetail: true, pictures, pairs, shaderErrors,
    resourcesPrewarmedForBothVariants: true,
    build: performance.getEntriesByType('resource').filter(item => /engine-.*\.js/.test(item.name)).map(item => item.name),
    scope: '同一原生场景四对八图：原58树冠/干/根保持，仅可见性切换1个附加顶梢Mesh。两版预热新旧资源、均renderScene(true)，相同时间/像素/FOV；texture常驻一致不代表新增0。真实近远图决定是否更自然；同步提交统计不是FPS/GPU计时。' };
  const attributeUnchanged = (current, old) => current === old.attribute && current.version === old.version
    && current.array.length === old.values.length && current.array.every((value, i) => Object.is(value, old.values[i]));
  const sourcesUnchanged = () => originals.every(old => old.source.geometry === old.geometry && old.source.material === old.material
    && Object.keys(old.source.geometry.attributes).length === Object.keys(old.attributes).length
    && Object.entries(old.attributes).every(([key, attribute]) => attributeUnchanged(old.source.geometry.attributes[key], attribute))
    && (old.index ? attributeUnchanged(old.source.geometry.index, old.index) : old.source.geometry.index === null)
    && old.source.matrix.equals(old.matrix) && old.source.matrixWorld.equals(old.matrixWorld)
    && old.source.instanceMatrix === old.instanceMatrix && old.source.instanceMatrix.version === old.matrixVersion
    && old.source.instanceMatrix.array.every((value, i) => Object.is(value, old.values[i])) && old.source.count === old.count
    && old.source.material.map === old.map && old.source.material.map.version === old.mapVersion && old.source.material.version === old.materialVersion
    && old.source.castShadow === old.castShadow && old.source.receiveShadow === old.receiveShadow);
  const render = () => {
    s.renderer.info.reset(); const started = performance.now(); s.renderScene(true);
    return { draws: s.renderer.info.render.calls, triangles: s.renderer.info.render.triangles,
      textures: s.renderer.info.memory.textures, geometries: s.renderer.info.memory.geometries,
      programs: s.renderer.info.programs?.length ?? null, frameCpuSubmitMs: performance.now() - started,
      exposure: s.renderer.toneMappingExposure, stars: sky.uniforms.stars.value, aurora: sky.uniforms.aurora.value,
      skyTop: sky.uniforms.top.value.getHexString(), skyBottom: sky.uniforms.bottom.value.getHexString(),
      bulbSegments: [s.tree.bulbs.geometry.parameters.widthSegments, s.tree.bulbs.geometry.parameters.heightSegments],
      originalSourcesUnchanged: sourcesUnchanged() };
  };
  try {
    s.deferRendering(true); s.controls.enabled = false; s.controls.autoRotate = false; s.explorationEnabled = false;
    s.renderer.setPixelRatio(1); s.composer.setPixelRatio(1);
    s.renderer.setSize(1470, 695, false); s.composer.setSize(1470, 695);
    s.renderer.debug.checkShaderErrors = true;
    s.renderer.debug.onShaderError = (gl, program, vertex, fragment) => shaderErrors.push({
      program: gl.getProgramInfoLog(program), vertex: gl.getShaderInfoLog(vertex), fragment: gl.getShaderInfoLog(fragment) });
    forest.add(mesh);
    for (const pose of poses) {
      s.camera.position.set(...pose.position); s.controls.target.set(...pose.target); s.camera.fov = 43; s.camera.aspect = 1470 / 695;
      s.camera.lookAt(s.controls.target); s.camera.updateProjectionMatrix(); s.camera.updateMatrixWorld(true);
      s.world.seek(11.4); s.memories.update(11.4); sky.uniforms.time.value = 11.4;
      s.tree.star.rotation.y = Math.sin(11.4 * .35) * .2;
      s.atmosphere.resize(695); s.atmosphere.seek(11.4, 0, s.settings.snow, true, s.updateAtmosphereCenter(0, true));
      // 先使新增小纹理和材质常驻，避免首版纹理上传混入单次A/B提交。
      for (const enabled of [true, false]) { mesh.visible = enabled; for (let frame = 0; frame < fixed.warmupFrames; frame++) render(); }
      const pair = [];
      for (const enabled of [false, true]) {
        mesh.visible = enabled;
        for (let frame = 0; frame < fixed.warmupFrames; frame++) render();
        const stats = render(), canvas = document.createElement('canvas'); canvas.width = 1470; canvas.height = 695;
        const context = canvas.getContext('2d'); if (!context) throw new Error('无法复制顶梢候选画面');
        context.drawImage(s.renderer.domElement, 0, 0);
        const picture = { name: 'forest-leader-crown-v1-' + pose.id + '-' + (enabled ? 'candidate' : 'baseline'),
          enabled, pose: pose.id, instance: pose.instance ?? null, position: pose.position, target: pose.target,
          imagePixels: [1470, 695], image: canvas.toDataURL('image/jpeg', .9), ...stats };
        pictures.push(picture); pair.push(picture);
      }
      const controlsMatched = ['textures', 'exposure', 'stars', 'aurora', 'skyTop', 'skyBottom', 'originalSourcesUnchanged']
        .every(key => pair[0][key] === pair[1][key]);
      pairs.push({ pose: pose.id, controlsMatched, sourcePreserved: pair.every(p => p.originalSourcesUnchanged),
        highTreeDetail: pair.every(p => p.bulbSegments[0] === 24 && p.bulbSegments[1] === 16),
        addedDraws: pair[1].draws - pair[0].draws, addedTriangles: pair[1].triangles - pair[0].triangles,
        before: { draws: pair[0].draws, triangles: pair[0].triangles, textures: pair[0].textures },
        candidate: { draws: pair[1].draws, triangles: pair[1].triangles, textures: pair[1].textures } });
    }
    report.ok = shaderErrors.length === 0 && pairs.every(pair => pair.controlsMatched && pair.sourcePreserved && pair.highTreeDetail
      && pair.addedDraws >= 0 && pair.addedDraws <= 1 && pair.addedTriangles >= 0 && pair.addedTriangles <= 2784);
  } catch (cause) { report.failure = cause instanceof Error ? cause.message : String(cause); }
  finally {
    try {
      if (mesh.parent !== forest && mesh.parent) throw new Error('顶梢已被第三方重挂，保留其更改');
      forest.remove(mesh); candidate.dispose();
    } catch (cause) { report.candidateRestoreFailure = cause instanceof Error ? cause.message : String(cause); }
    try {
      s.camera.position.copy(previous.position); s.camera.quaternion.copy(previous.quaternion); s.controls.target.copy(previous.target);
      s.camera.fov = previous.fov; s.camera.aspect = previous.aspect; s.camera.updateMatrixWorld(true);
      s.camera.projectionMatrix.copy(previous.projection); s.camera.projectionMatrixInverse.copy(previous.inverseProjection);
      s.renderer.setPixelRatio(previous.ratio); s.renderer.setSize(previous.width, previous.height, false);
      s.composer.setPixelRatio(previous.composerRatio); s.composer.setSize(previous.composerWidth, previous.composerHeight);
      s.world.seek(previous.time); s.memories.update(previous.time); sky.uniforms.time.value = previous.time;
      s.tree.star.rotation.y = previous.starRotation;
      s.atmosphereCenter.copy(previous.atmosphereCenter); s.atmosphereCenterTarget.copy(previous.atmosphereTarget);
      s.atmosphereCenterReady = previous.atmosphereCenterReady; s.atmosphere.resize(previous.atmosphereHeight);
      s.atmosphere.seek(previous.atmosphereTime, 0, s.settings.snow, true, previous.atmosphereSnowCenter);
    } catch (cause) { report.restoreFailure = cause instanceof Error ? cause.message : String(cause); }
    finally {
      try { report.restoreFrame = render(); } catch (cause) { report.restoreRenderFailure = cause instanceof Error ? cause.message : String(cause); }
      s.controls.enabled = previous.enabled; s.controls.autoRotate = previous.autoRotate; s.explorationEnabled = previous.exploration;
      s.deferRendering(previous.deferred); s.renderer.debug.onShaderError = previous.debug; s.renderer.debug.checkShaderErrors = previous.checkShaderErrors;
      report.sourcesRestored = sourcesUnchanged() && originals.every(old => old.source.children.length === old.children.length
        && old.source.children.every((child, i) => child === old.children[i]));
      report.restored = report.sourcesRestored && sky.uniforms.time.value === previous.time && mesh.parent === null
        && !report.candidateRestoreFailure && !report.restoreFailure && !report.restoreRenderFailure;
      report.shaderErrorCount = shaderErrors.length; report.ok = report.ok && report.restored && report.shaderErrorCount === 0;
    }
  }
  window.atelierForestLeaderCrownV1Report = report;
  return report;
})()
