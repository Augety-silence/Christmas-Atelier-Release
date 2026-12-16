const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const candidate = load('src/lib/scene/exterior/SmokeWispsCandidate.ts');
  const trajectory = load('src/lib/scene/exterior/SmokeWindTrajectory.ts').sampleSmokeWindTrajectory;
  const scriptPath = '/tmp/aime-agent-shared-dir/atelier-smoke-wisps-static.js';
  const originalScript = fs.readFileSync(scriptPath, 'utf8');
  const importLine = "await import(options.moduleUrl ?? '/qa-smoke-wisps.js')";
  assert.equal(originalScript.split(importLine).length, 2);
  // 只在测试内以真实模块替换动态import；不修改待浏览器执行脚本。
  const script = originalScript.replace(importLine, 'await __loadCandidate()');
  const results = [];
  async function run(mode) {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 2, .1, 500);
    camera.position.set(1, 4, 12);
    const smoke = new THREE.Group(); smoke.name = 'chalet-chimney-smoke'; scene.add(smoke);
    const originalMap = new THREE.DataTexture(new Uint8Array(64 * 64 * 4), 64, 64); originalMap.needsUpdate = true;
    for (let i = 0; i < 9; i++) smoke.add(new THREE.Sprite(new THREE.SpriteMaterial({ map: originalMap, transparent: true, depthWrite: false })));
    const puffs = [...smoke.children]; let burning = mode !== 'unlit', seekCalls = 0;
    const chalet = { root: scene, update(time) { for (let i = 0; i < 9; i++) { const v = trajectory(time, i, -1.7);
      puffs[i].position.set(v.x, v.y, v.z); puffs[i].scale.setScalar(v.scale); puffs[i].material.opacity = v.opacity; } },
      get burning() { return burning; }, setBurning(value) { burning = value; smoke.visible = value; } };
    chalet.setBurning(burning);
    const world = { chalet, update(time) { assert.equal(this, world); chalet.update.call(chalet, time); },
      seek(time) { assert.equal(this, world); seekCalls++; chalet.update.call(chalet, time); } };
    world.seek(11.4);
    const read = new THREE.WebGLRenderTarget(500, 250), write = read.clone(), target = new THREE.WebGLRenderTarget(10, 6);
    const scenePass = { enabled: true, renderToScreen: false, scene, camera, _oldClearColor: new THREE.Color() };
    const outputPass = { enabled: true, renderToScreen: true, uniforms: { tDiffuse: { value: write.texture }, toneMappingExposure: { value: .8 } } };
    const composer = { _width: 2000, _height: 1000, _pixelRatio: .25, readBuffer: read, writeBuffer: write, passes: [scenePass, outputPass],
      setPixelRatio(ratio) { this._pixelRatio = ratio; this.setSize(this._width, this._height); },
      setSize(w, h) { this._width = w; this._height = h; read.setSize(Math.floor(w * this._pixelRatio), Math.floor(h * this._pixelRatio)); write.setSize(read.width, read.height); } };
    const resident = new Set([originalMap]); let renders = 0, failureInjected = false, disposedTextures = 0;
    const renderer = { ratio: .3, width: 2000, height: 1000, target, cubeFace: 2, mipmap: 1,
      domElement: { width: 600, height: 300 }, viewport: new THREE.Vector4(0, 0, 2000, 1000), scissor: new THREE.Vector4(0, 0, 2000, 1000), scissorTest: false,
      autoClear: true, clearColor: new THREE.Color(0x202733), clearAlpha: .9, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.14,
      outputColorSpace: THREE.SRGBColorSpace, shadowMap: { needsUpdate: false }, debug: { onShaderError: null, checkShaderErrors: false },
      info: { render: { calls: 0, triangles: 0, points: 0, lines: 0 }, memory: { textures: 32 }, programs: [] },
      getSize(v) { return v.set(this.width, this.height); }, getPixelRatio() { return this.ratio; }, setPixelRatio(v) { this.ratio = v; this.setSize(this.width, this.height); },
      setSize(w, h) { this.width = w; this.height = h; this.domElement.width = Math.floor(w * this.ratio); this.domElement.height = Math.floor(h * this.ratio); this.viewport.set(0, 0, w, h); },
      getRenderTarget() { return this.target; }, getActiveCubeFace() { return this.cubeFace; }, getActiveMipmapLevel() { return this.mipmap; },
      setRenderTarget(t, c = 0, m = 0) { this.target = t; this.cubeFace = c; this.mipmap = m; },
      getViewport(v) { return v.copy(this.viewport); }, setViewport(v) { this.viewport.copy(v); },
      getScissor(v) { return v.copy(this.scissor); }, setScissor(v) { this.scissor.copy(v); },
      getScissorTest() { return this.scissorTest; }, setScissorTest(v) { this.scissorTest = v; },
      getClearColor(v) { return v.copy(this.clearColor); }, getClearAlpha() { return this.clearAlpha; }, setClearColor(v, a) { this.clearColor.copy(v); this.clearAlpha = a; },
    };
    renderer.info.reset = () => { renderer.info.render = { calls: 0, triangles: 0, points: 0, lines: 0 }; };
    const engineCenter = new THREE.Vector3(1, 0, 2), actualCenter = { x: 2, z: 3 };
    const makePoints = () => new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ uniforms: { time: { value: 11.4 }, viewportHeight: { value: 300 } } }));
    const atmosphere = { exterior: makePoints(), interior: makePoints(), basement: makePoints(), get center() { return { ...actualCenter }; },
      resize(h) { for (const p of [this.exterior, this.interior, this.basement]) p.material.uniforms.viewportHeight.value = h; },
      seek(t, level, amount, hardware, center) { actualCenter.x = center.x; actualCenter.z = center.z; for (const p of [this.exterior, this.interior, this.basement]) {
        p.material.uniforms.time.value = t; p.visible = p === this.exterior; p.geometry.setDrawRange(0, 1120); } } };
    const s = { roomAssetsReady: true, softwareRendering: false, inside: false, disposed: false, filmCaptureActive: false,
      journey: { busy: false }, floorJourney: { busy: false }, showcase: { active: false }, currentFocus: { busy: false }, pendingGift: '',
      renderer, composer, scene, camera, world, atmosphere, atmosphereCenter: engineCenter, atmosphereCenterReady: true,
      settings: { snow: 35 }, renderingDeferred: mode === 'already-paused', explorationEnabled: true,
      controls: { enabled: true, autoRotate: true, target: new THREE.Vector3(1, 2, 0) }, defocus: { resize() {} },
      sky: { material: { uniforms: { time: { value: 11.4 } } } }, elapsed: 11.4, tree: { star: { rotation: { y: .1 } } },
      memories: { update() {}, photos() { return [1, 2]; } },
      deferRendering(value) { this.renderingDeferred = value; }, updateAtmosphereCenter() { engineCenter.set(5, 0, 6); return engineCenter; },
      renderScene() {
        renders++; const isCandidate = puffs[0].material.map !== originalMap;
        if (mode === 'render-failure' && isCandidate && !failureInjected) {
          failureInjected = true; renderer.autoClear = false; renderer.target = null; scene.overrideMaterial = new THREE.MeshBasicMaterial();
          throw new Error('injected-native-render');
        }
        for (const p of puffs) if (!resident.has(p.material.map)) {
          const texture = p.material.map; resident.add(texture);
          texture.addEventListener('dispose', () => { resident.delete(texture); disposedTextures++; renderer.info.memory.textures = 31 + resident.size; });
        }
        renderer.info.memory.textures = 31 + resident.size;
        renderer.info.render.calls += 76; renderer.info.render.triangles += 979884; renderer.info.render.points += 1120;
        outputPass.uniforms.tDiffuse.value = composer.readBuffer.texture; outputPass.uniforms.toneMappingExposure.value = renderer.toneMappingExposure;
        [composer.readBuffer, composer.writeBuffer] = [composer.writeBuffer, composer.readBuffer];
      },
    };
    const initial = { update: world.update, seek: world.seek, chaletUpdate: chalet.update, deferred: s.renderingDeferred,
      position: camera.position.clone(), quaternion: camera.quaternion.clone(), target: s.controls.target.clone(),
      puffs: puffs.map(p => ({ position: p.position.clone(), scale: p.scale.clone(), opacity: p.material.opacity, rotation: p.material.rotation })),
      clearColor: renderer.clearColor.clone(), outputTexture: outputPass.uniforms.tDiffuse.value, atmosphere: atmosphere.exterior.material.uniforms.time.value,
      center: { ...actualCenter }, engineCenter: engineCenter.clone() };
    const context = { window: { atelierExploreScene: s }, Date, performance: { getEntriesByType() { return []; } },
      __loadCandidate: async () => { if (mode === 'import-failure') throw new Error('injected-import'); return candidate; },
      document: { hidden: true, createElement() { return { getContext() { return { drawImage() {},
        getImageData() { return { data: new Uint8ClampedArray([puffs[0].material.map === originalMap ? 0 : 31, 255, 0, 255]) }; } }; }, toDataURL() { return 'data:image/jpeg;base64,mock'; } }; } } };
    assert.equal(vm.runInNewContext(script, context).automaticallyRendered, false); assert.equal(renders, 0);
    const api = context.window.atelierSmokeWispsProbe;
    assert.equal((await api.compare({ times: [NaN] })).reason, 'one-to-four-finite-nonnegative-times-required');
    const report = await api.compare({ times: [3, 8] });
    assert.equal(report.running, false);
    if (['import-failure', 'unlit'].includes(mode)) { assert.equal(report.ok, false); assert.equal(renders, 0); }
    else {
      assert.equal(report.restored, true); assert.equal(report.restoreFailures.length, 0); assert.equal(report.ok, mode !== 'render-failure');
      if (mode === 'render-failure') assert.match(report.error, /injected-native-render/);
      else { assert.equal(report.pairs.length, 2); assert.equal(report.pictures.length, 4); assert(report.pairs.every(p => p.texturePeakDelta === 1 && p.sameGeometryBudget)); }
    }
    assert.equal(world.update, initial.update); assert.equal(world.seek, initial.seek); assert.equal(chalet.update, initial.chaletUpdate);
    assert.equal(s.renderingDeferred, initial.deferred); assert.equal(s.filmCaptureActive, false); assert.equal(s.explorationEnabled, true);
    assert.equal(renderer.ratio, .3); assert.equal(composer._pixelRatio, .25); assert.equal(renderer.target, target);
    assert.equal(renderer.cubeFace, 2); assert.equal(renderer.mipmap, 1); assert.equal(renderer.autoClear, true);
    assert(renderer.clearColor.equals(initial.clearColor)); assert.equal(renderer.clearAlpha, .9); assert.equal(scene.overrideMaterial, null);
    assert.equal(composer.readBuffer, read); assert.equal(composer.writeBuffer, write); assert.equal(outputPass.uniforms.tDiffuse.value, initial.outputTexture);
    assert.equal(outputPass.uniforms.toneMappingExposure.value, .8);
    assert(camera.position.equals(initial.position) && camera.quaternion.equals(initial.quaternion) && s.controls.target.equals(initial.target));
    assert.deepEqual(actualCenter, initial.center); assert(engineCenter.equals(initial.engineCenter));
    puffs.forEach((p, i) => { assert.equal(p.material.map, originalMap); assert(p.position.equals(initial.puffs[i].position));
      assert(p.scale.equals(initial.puffs[i].scale)); assert.equal(p.material.opacity, initial.puffs[i].opacity); assert.equal(p.material.rotation, initial.puffs[i].rotation); });
    assert.equal(Object.getOwnPropertySymbols(world).length, 0); assert.equal(resident.size, 1);
    return { mode, ok: true, comparisons: report.pairs.length, renders, seekCalls, disposedTextures,
      restored: report.restored ?? null, expectedFailure: report.error ?? null };
  }
  for (const mode of ['normal', 'already-paused', 'render-failure', 'import-failure', 'unlit']) results.push(await run(mode));
  const report = { ok: true, results, scope: '真实候选模块与mock原生场景/renderer验证A/B入口及finally，不生成真实图、不证明GPU预算或视觉改善。' };
  fs.writeFileSync('/tmp/smoke-wisps-static-probe-dry-run.json', JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report));
})().catch(error => { console.error(error); process.exitCode = 1; });
