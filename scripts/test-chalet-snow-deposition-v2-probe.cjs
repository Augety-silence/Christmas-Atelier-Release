const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const { loadRound19BaselineChalet } = require('./round19-baseline-factories.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const factory = load('src/lib/scene/exterior/ChaletSnowDepositionCandidate.ts').createChaletSnowDepositionCandidate;
  const path = '/tmp/aime-agent-shared-dir/atelier-chalet-snow-deposition-v2-compare.js';
  const source = fs.readFileSync(path, 'utf8');
  const code = source.replace(/await import\('\/qa-chalet-snow-deposition-v2\.js\?module=[a-f0-9]+'\)/, 'await Promise.resolve({ createChaletSnowDepositionCandidate: candidateFactory })');
  assert.notEqual(code, source);
  const cases = [];
  for (const failAt of [null, 5]) {
    const root = loadRound19BaselineChalet(load).createChalet().root;
    const roof = root.getObjectByName('chalet-roof-snow'), original = roof.geometry;
    assert.equal(original.attributes.position.count / 3, 1972);
    assert.equal(original.userData.chaletSnowRimCandidate, true);
    let sourceDisposed = 0, candidateDisposed = 0, tick = 0;
    original.addEventListener('dispose', () => sourceDisposed++);
    const stats = { render: { calls: 0, triangles: 0 }, memory: { textures: 43, geometries: 249 }, programs: [0], reset() {} };
    const renderer = {
      width: 1280, height: 720, ratio: 2, info: stats, debug: { onShaderError: undefined, checkShaderErrors: false },
      shadowMap: { needsUpdate: false }, domElement: {}, toneMappingExposure: 1.04,
      getSize: v => v.set(renderer.width, renderer.height), getPixelRatio: () => renderer.ratio,
      setPixelRatio: v => { renderer.ratio = v; }, setSize: (w, h) => { renderer.width = w; renderer.height = h; },
    };
    const composer = { _width: 1280, _height: 720, _pixelRatio: 2,
      setPixelRatio(v) { this._pixelRatio = v; }, setSize(w, h) { this._width = w; this._height = h; } };
    const sky = { material: { uniforms: { time: { value: 7.2 }, top: { value: new THREE.Color('#050b17') },
      bottom: { value: new THREE.Color('#142439') }, stars: { value: .65 }, aurora: { value: 0 } } } };
    const camera = new THREE.PerspectiveCamera(65, 1280 / 720, .1, 200);
    camera.position.set(2, 3, 17); camera.lookAt(0, 2, 0); camera.updateMatrixWorld(true);
    const controls = { autoRotate: true, enabled: true, target: new THREE.Vector3(0, 2, 0) };
    const atmosphere = { center: new THREE.Vector3(2, 0, 3), exterior: { material: { uniforms: { time: { value: 7.2 }, viewportHeight: { value: 720 } } } },
      resize(h) { this.exterior.material.uniforms.viewportHeight.value = h; },
      seek(t, room, snow, high, center) { this.exterior.material.uniforms.time.value = t; this.center.copy(center); } };
    const renders = [];
    const s = { roomAssetsReady: true, settings: { world: 'chalet', snow: 35 }, softwareRendering: false, disposed: false,
      inside: false, filmCaptureActive: false, journey: { busy: false }, floorJourney: { busy: false }, showcase: { active: false },
      currentFocus: { busy: false }, pendingGift: null, presentation: { arriving: false, changing: false },
      renderingDeferred: false, explorationEnabled: true, sky, renderer, composer, camera, controls,
      atmosphere, atmosphereCenter: new THREE.Vector3(2, 0, 3), atmosphereCenterTarget: new THREE.Vector3(2, 0, 3), atmosphereCenterReady: true,
      tree: { star: { rotation: { y: .17 } }, bulbs: { geometry: new THREE.SphereGeometry(.1, 24, 16) } },
      world: { root, seek(t) { this.time = t; } }, memories: { update(t) { this.time = t; } },
      deferRendering(v) { this.renderingDeferred = v; }, updateAtmosphereCenter() { return this.atmosphereCenter; },
      renderScene(force) {
        renders.push({ force, source: roof.geometry === original });
        if (renders.length === failAt) throw new Error('injected-render-failure');
        stats.render.calls = 307; stats.render.triangles = 1000000 + roof.geometry.attributes.position.count / 3 * 2;
      },
    };
    const before = { position: camera.position.toArray(), quaternion: camera.quaternion.toArray(), target: controls.target.toArray(),
      projection: camera.projectionMatrix.toArray(), inverse: camera.projectionMatrixInverse.toArray(), fov: camera.fov, aspect: camera.aspect,
      center: s.atmosphereCenter.toArray(), atmosphereCenter: atmosphere.center.toArray(), material: roof.material, flags: [roof.castShadow, roof.receiveShadow] };
    const document = { hidden: true, querySelector: () => null,
      createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage() {} }), toDataURL: () => 'data:image/jpeg;base64,dGVzdA==' }) };
    const context = { window: { atelierExploreScene: s }, document, performance: { now: () => ++tick,
      getEntriesByType: () => [{ name: 'https://example.test/assets/engine-CgG8JVuq.js' }] },
      candidateFactory(sourceGeometry) {
        const result = factory(sourceGeometry); result.geometry.addEventListener('dispose', () => candidateDisposed++); return result;
      } };
    const report = await vm.runInNewContext(code, context, { filename: path });
    assert.equal(report.restored, true);
    assert.equal(report.candidateVersion, 2);
    assert.equal(report.candidateGeometry.badEdges, 0);
    assert.equal(report.candidateGeometry.candidateVersion, 2);
    assert(report.candidateGeometry.candidateTriangles > 1972 && report.candidateGeometry.candidateTriangles <= 9000);
    assert.equal(report.candidateGeometry.addedTriangles, report.candidateGeometry.candidateTriangles - 1972);
    assert.equal(context.window.atelierChaletSnowDepositionV2CandidateReport, report);
    assert.equal(context.window.atelierChaletSnowRimCandidateReport, undefined);
    assert(report.pictures.every(picture => picture.name.startsWith('chalet-snow-deposition-v2-')));
    assert.equal(roof.geometry, original); assert.equal(roof.material, before.material);
    assert.deepEqual([roof.castShadow, roof.receiveShadow], before.flags);
    assert.equal(sourceDisposed, 0); assert.equal(candidateDisposed, 1);
    assert.deepEqual(camera.position.toArray(), before.position); assert.deepEqual(camera.quaternion.toArray(), before.quaternion);
    assert.deepEqual(camera.projectionMatrix.toArray(), before.projection); assert.deepEqual(camera.projectionMatrixInverse.toArray(), before.inverse);
    assert.deepEqual(controls.target.toArray(), before.target); assert.equal(camera.fov, before.fov); assert.equal(camera.aspect, before.aspect);
    assert.deepEqual([renderer.width, renderer.height, renderer.ratio], [1280, 720, 2]);
    assert.deepEqual([composer._width, composer._height, composer._pixelRatio], [1280, 720, 2]);
    assert.equal(s.renderingDeferred, false); assert.equal(s.explorationEnabled, true);
    assert.equal(controls.autoRotate, true); assert.equal(controls.enabled, true);
    assert.equal(sky.material.uniforms.time.value, 7.2); assert.equal(atmosphere.exterior.material.uniforms.time.value, 7.2);
    assert.deepEqual(s.atmosphereCenter.toArray(), before.center); assert.deepEqual(atmosphere.center.toArray(), before.atmosphereCenter);
    assert.equal(atmosphere.exterior.material.uniforms.viewportHeight.value, 720); assert.equal(s.tree.star.rotation.y, .17);
    assert(renders.every(render => render.force === true)); assert.equal(renders.at(-1).source, true);
    if (failAt === null) { assert.equal(report.ok, true); assert.equal(report.pictures.length, 8); assert.equal(report.pairs.length, 4); assert.equal(renders.length, 33); }
    else { assert.equal(report.ok, false); assert(report.failure.includes('injected-render-failure')); assert.equal(renders.length, 6); }
    cases.push({ failAt, ok: report.ok, restored: report.restored, renderCalls: renders.length, allForcedHigh: true, candidateDisposed, sourceDisposed });
    let productionDisposed = 0;
    original.addEventListener('dispose', () => productionDisposed++);
    assert.equal(roof.geometry, original);
    assert.equal(productionDisposed, 0);
    cases.at(-1).productionGeometryRestored = true;
    cases.at(-1).productionDisposed = productionDisposed;
  }
  const result = { ok: true, probe: path, probeSha256: crypto.createHash('sha256').update(source).digest('hex'), cases,
    scope: '真实模型配合模拟渲染器执行完整探针；验证finally与固定状态，不代表WebGL、实际图像或性能验收。' };
  fs.writeFileSync('docs/exploration/chalet-snow-deposition-v2-probe-qa.json', JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
