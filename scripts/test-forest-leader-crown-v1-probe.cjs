const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const attributeHash = geometry => Object.fromEntries(Object.entries(geometry.attributes).map(([name, attribute]) =>
  [name, sha(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength))]));
(async () => {
  const { load, THREE } = await createSceneLoader();
  const factory = load('src/lib/scene/exterior/ForestLeaderCrownCandidate.ts').createForestLeaderCrownCandidate;
  const path = '/tmp/aime-agent-shared-dir/atelier-forest-leader-crown-v1-compare.js';
  const source = fs.readFileSync(path, 'utf8');
  const code = source.replace(/await import\('\/qa-forest-leader-crown-v1\.js\?module=[a-f0-9]+'\)/,
    'await Promise.resolve({ createForestLeaderCrownCandidate: candidateFactory })');
  assert.notEqual(code, source);
  const cases = [];
  for (const mode of ['normal', 'render-failure', 'third-party-reparent']) {
    const world = load('src/lib/scene/landscape.ts').createLandscape(), root = world.root;
    root.updateMatrixWorld(true);
    const forest = root.getObjectByName('landscape-frosted-firs'), trunks = root.getObjectByName('landscape-fir-trunks');
    const sources = [forest, trunks]; assert(sources.every(item => item.count === 58));
    const snapshot = sources.map(item => ({ geometry: item.geometry, attributes: attributeHash(item.geometry), material: item.material,
      texture: item.material.map, matrix: Array.from(item.instanceMatrix.array), children: item.children.slice() }));
    const sourceDisposed = { geometry: 0, material: 0, texture: 0 }, candidateDisposed = { geometry: 0, material: 0, texture: 0 };
    for (const item of sources) {
      item.geometry.addEventListener('dispose', () => sourceDisposed.geometry++);
      item.material.addEventListener('dispose', () => sourceDisposed.material++);
      item.material.map.addEventListener('dispose', () => sourceDisposed.texture++);
    }
    let tick = 0, resourcesResident = false, candidate, candidateMesh;
    const stats = { render: { calls: 0, triangles: 0 }, memory: { textures: 43, geometries: 249 }, programs: [0],
      reset() { this.render.calls = 0; this.render.triangles = 0; } };
    const renderer = { width: 1280, height: 720, ratio: 2, info: stats, domElement: {}, toneMappingExposure: 1.04,
      debug: { onShaderError: undefined, checkShaderErrors: false }, shadowMap: { needsUpdate: false },
      getSize: value => value.set(renderer.width, renderer.height), getPixelRatio: () => renderer.ratio,
      setPixelRatio: value => { renderer.ratio = value; }, setSize: (width, height) => { renderer.width = width; renderer.height = height; } };
    const composer = { _width: 1280, _height: 720, _pixelRatio: 2,
      setPixelRatio(value) { this._pixelRatio = value; }, setSize(width, height) { this._width = width; this._height = height; } };
    const sky = { material: { uniforms: { time: { value: 7.2 }, top: { value: new THREE.Color('#050b17') },
      bottom: { value: new THREE.Color('#142439') }, stars: { value: .65 }, aurora: { value: 0 } } } };
    const camera = new THREE.PerspectiveCamera(65, 1280 / 720, .1, 200);
    camera.position.set(2, 3, 17); camera.lookAt(0, 2, 0); camera.updateMatrixWorld(true);
    const controls = { autoRotate: true, enabled: true, target: new THREE.Vector3(0, 2, 0) };
    const snowCenter = new THREE.Vector3(2, 0, 3);
    const atmosphere = { get center() { return { x: snowCenter.x, z: snowCenter.z }; },
      exterior: { material: { uniforms: { time: { value: 7.2 }, viewportHeight: { value: 720 } } } },
      resize(height) { this.exterior.material.uniforms.viewportHeight.value = height; },
      seek(time, room, snow, high, center) { this.exterior.material.uniforms.time.value = time;
        snowCenter.x = center.x; snowCenter.z = center.z; } };
    const renders = [], thirdParty = new THREE.Group();
    const s = { roomAssetsReady: true, settings: { world: 'chalet', snow: 35 }, softwareRendering: false, disposed: false,
      inside: false, filmCaptureActive: false, journey: { busy: false }, floorJourney: { busy: false }, showcase: { active: false },
      currentFocus: { busy: false }, pendingGift: null, presentation: { arriving: false, changing: false },
      renderingDeferred: false, explorationEnabled: true, sky, renderer, composer, camera, controls,
      atmosphere, atmosphereCenter: new THREE.Vector3(2, 0, 3), atmosphereCenterTarget: new THREE.Vector3(2, 0, 3), atmosphereCenterReady: true,
      tree: { star: { rotation: { y: .17 } }, bulbs: { geometry: new THREE.SphereGeometry(.1, 24, 16) } },
      world: { root, time: 7.2, seek(time) { this.time = time; } }, memories: { time: 7.2, update(time) { this.time = time; } },
      deferRendering(value) { this.renderingDeferred = value; }, updateAtmosphereCenter() {
        this.atmosphereCenter.set(camera.position.x, 0, camera.position.z); this.atmosphereCenterTarget.copy(this.atmosphereCenter);
        this.atmosphereCenterReady = false; return this.atmosphereCenter; },
      renderScene(force) {
        const visible = candidateMesh?.parent === forest && candidateMesh.visible;
        renders.push({ force, visible: Boolean(visible) });
        if (renders.length === 5 && mode !== 'normal') {
          if (mode === 'third-party-reparent') thirdParty.add(candidateMesh);
          throw new Error('injected-render-failure');
        }
        if (visible) resourcesResident = true;
        stats.render.calls = 307 + (visible ? 1 : 0); stats.render.triangles = 1000000 + (visible ? 2784 : 0);
        stats.memory.textures = 43 + (resourcesResident ? 1 : 0); stats.memory.geometries = 249 + (resourcesResident ? 1 : 0);
      } };
    const before = { position: camera.position.toArray(), quaternion: camera.quaternion.toArray(), target: controls.target.toArray(),
      projection: camera.projectionMatrix.toArray(), inverse: camera.projectionMatrixInverse.toArray(), fov: camera.fov, aspect: camera.aspect,
      center: s.atmosphereCenter.toArray(), targetCenter: s.atmosphereCenterTarget.toArray(), snowCenter: snowCenter.toArray() };
    const document = { hidden: true, querySelector: () => null,
      createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage() {} }), toDataURL: () => 'data:image/jpeg;base64,dGVzdA==' }) };
    const context = { window: { atelierExploreScene: s }, document, performance: { now: () => ++tick,
      getEntriesByType: () => [{ name: 'https://example.test/assets/engine-CgG8JVuq.js' }] },
      candidateFactory(sourceForest, sourceTrunks) {
        candidate = factory(sourceForest, sourceTrunks); candidateMesh = candidate.mesh;
        candidate.mesh.geometry.addEventListener('dispose', () => candidateDisposed.geometry++);
        candidate.mesh.material.addEventListener('dispose', () => candidateDisposed.material++);
        candidate.mesh.material.map.addEventListener('dispose', () => candidateDisposed.texture++);
        return candidate;
      } };
    const report = await vm.runInNewContext(code, context, { filename: path });
    assert.equal(context.window.atelierForestLeaderCrownV1Report, report);
    assert.equal(report.candidateVersion, 1); assert.equal(report.candidateGeometry.totalTriangles, 2784);
    assert.equal(report.candidateGeometry.instances, 58); assert.equal(report.sourcesRestored, true);
    assert.equal(report.productionMounted, false); assert.equal(report.resourcesPrewarmedForBothVariants, true);
    sources.forEach((item, i) => {
      assert.equal(item.geometry, snapshot[i].geometry); assert.equal(item.material, snapshot[i].material);
      assert.equal(item.material.map, snapshot[i].texture); assert.deepEqual(attributeHash(item.geometry), snapshot[i].attributes);
      assert.deepEqual(Array.from(item.instanceMatrix.array), snapshot[i].matrix); assert.deepEqual(item.children, snapshot[i].children);
    });
    assert.deepEqual(sourceDisposed, { geometry: 0, material: 0, texture: 0 });
    assert.deepEqual(camera.position.toArray(), before.position); assert.deepEqual(camera.quaternion.toArray(), before.quaternion);
    assert.deepEqual(camera.projectionMatrix.toArray(), before.projection); assert.deepEqual(camera.projectionMatrixInverse.toArray(), before.inverse);
    assert.deepEqual(controls.target.toArray(), before.target); assert.equal(camera.fov, before.fov); assert.equal(camera.aspect, before.aspect);
    assert.deepEqual([renderer.width, renderer.height, renderer.ratio], [1280, 720, 2]);
    assert.deepEqual([composer._width, composer._height, composer._pixelRatio], [1280, 720, 2]);
    assert.equal(s.renderingDeferred, false); assert.equal(s.explorationEnabled, true); assert.equal(s.atmosphereCenterReady, true);
    assert.equal(controls.autoRotate, true); assert.equal(controls.enabled, true);
    assert.equal(sky.material.uniforms.time.value, 7.2); assert.equal(atmosphere.exterior.material.uniforms.time.value, 7.2);
    assert.equal(s.world.time, 7.2); assert.equal(s.memories.time, 7.2); assert.equal(s.tree.star.rotation.y, .17);
    assert.equal(atmosphere.exterior.material.uniforms.viewportHeight.value, 720);
    assert.deepEqual(s.atmosphereCenter.toArray(), before.center); assert.deepEqual(s.atmosphereCenterTarget.toArray(), before.targetCenter);
    assert.deepEqual(snowCenter.toArray(), before.snowCenter);
    assert.equal(renderer.debug.onShaderError, undefined); assert.equal(renderer.debug.checkShaderErrors, false);
    assert(renders.every(render => render.force === true)); assert.equal(renders.at(-1).visible, false);
    if (mode === 'normal') {
      assert.equal(report.ok, true); assert.equal(report.restored, true); assert.equal(report.pictures.length, 8); assert.equal(report.pairs.length, 4);
      assert.equal(renders.length, 57); assert(report.pictures.every(picture => picture.name.startsWith('forest-leader-crown-v1-')));
      assert(report.pairs.every(pair => pair.controlsMatched && pair.sourcePreserved && pair.highTreeDetail && pair.addedDraws === 1 && pair.addedTriangles === 2784));
      assert(report.pictures.every(picture => picture.textures === 44 && picture.originalSourcesUnchanged));
      assert.equal(candidateMesh.parent, null); assert.deepEqual(candidateDisposed, { geometry: 1, material: 1, texture: 1 });
    } else {
      assert.equal(report.ok, false); assert(report.failure.includes('injected-render-failure')); assert.equal(renders.length, 6);
      if (mode === 'render-failure') {
        assert.equal(report.restored, true); assert.equal(candidateMesh.parent, null);
        assert.deepEqual(candidateDisposed, { geometry: 1, material: 1, texture: 1 });
      } else {
        assert.equal(report.restored, false); assert(report.candidateRestoreFailure.includes('第三方重挂'));
        assert.equal(candidateMesh.parent, thirdParty); assert.deepEqual(candidateDisposed, { geometry: 0, material: 0, texture: 0 });
      }
    }
    const disposalAtProbeEnd = { ...candidateDisposed };
    if (mode === 'third-party-reparent') { thirdParty.remove(candidateMesh); candidate.dispose(); }
    assert.deepEqual(candidateDisposed, { geometry: 1, material: 1, texture: 1 });
    cases.push({ mode, ok: report.ok, restored: report.restored, sourcesRestored: report.sourcesRestored, renderCalls: renders.length,
      allForcedHigh: true, candidateDisposalAtProbeEnd: disposalAtProbeEnd, sourceDisposed, commonSceneStateRestored: true,
      thirdPartyReparentingPreserved: mode === 'third-party-reparent' ? true : null });
  }
  const result = { ok: true, probe: path, probeSha256: sha(source), cases,
    scope: '真实createLandscape与候选模型配合模拟渲染器执行完整57帧、第五帧故障与第三方重挂。验证原资源不变、固定状态、finally和处置；不代表WebGL、真实图像或性能验收。' };
  fs.writeFileSync('docs/exploration/forest-leader-crown-v1-probe-qa.json', JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
