const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const THREE = require('three');

const scriptPath = '/tmp/aime-agent-shared-dir/atelier-software-direct-cost-probe.js';
const script = fs.readFileSync(scriptPath, 'utf8');

async function main() {
  // 使用安装版本真实RenderPass/OutputPass，只替换renderer为控制夹具；无浏览器或GPU计时。
  const { RenderPass } = await import('three/examples/jsm/postprocessing/RenderPass.js');
  const { OutputPass } = await import('three/examples/jsm/postprocessing/OutputPass.js');
  const results = [];

  function fixture(variant, mode = 'normal', options = {}) {
    let now = 0, timerCallback = null, originalBudgetCalls = 0, sceneCalls = 0, outputCalls = 0;
    const microtasks = [];
    const flush = () => { while (microtasks.length) microtasks.shift()(); };
    const scene = new THREE.Scene();
    const mesh = name => { const object = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial()); object.name = name; scene.add(object); return object; };
    const needles = mesh('needles'), frosted = mesh('frosted'), foliage = mesh('foliage');
    const forest = mesh('landscape-frosted-firs'), ground = mesh('landscape-snow-ground'), bulbs = mesh('bulbs');
    scene.add(new THREE.PointLight(0xffccaa, 1));
    const camera = new THREE.PerspectiveCamera(43, 390 / 318, .1, 500);
    camera.position.set(1.7, 4.6, 15.5);
    const read = new THREE.WebGLRenderTarget(312, 254, { type: THREE.UnsignedByteType });
    const write = read.clone();
    const originalTarget = mode === 'nondefault-target' ? new THREE.WebGLRenderTarget(20, 12) : null;
    const originalCubeFace = originalTarget ? 2 : 0, originalMipmap = originalTarget ? 1 : 0;
    const renderer = {
      ratio: .2, target: originalTarget, cubeFace: originalCubeFace, mipmap: originalMipmap,
      viewport: new THREE.Vector4(0, 0, 1950, 1590), scissor: new THREE.Vector4(0, 0, 1950, 1590), scissorTest: false,
      domElement: { width: 390, height: 318 }, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.14,
      outputColorSpace: THREE.SRGBColorSpace, autoClear: true, autoClearColor: true, autoClearDepth: true, autoClearStencil: true,
      clearColor: new THREE.Color(0x132333), clearAlpha: .7, shadowMap: { enabled: false },
      info: { render: { calls: 0, triangles: 0, points: 0 }, memory: { textures: 32 }, programs: [] },
      properties: { get() { return {}; } },
      getContext() { return { getContextAttributes() { return { antialias: true, alpha: false }; } }; },
      getSize(value) { return value.set(1950, 1590); }, getPixelRatio() { return this.ratio; },
      setPixelRatio(ratio) { this.ratio = ratio; this.setSize(1950, 1590); },
      setSize(width, height) { this.domElement.width = Math.floor(width * this.ratio); this.domElement.height = Math.floor(height * this.ratio); this.viewport.set(0, 0, width, height); },
      getViewport(value) { return value.copy(this.viewport); }, setViewport(value) { this.viewport.copy(value); },
      getCurrentViewport(value) { return value.copy(this.target ? this.target.viewport : this.viewport.clone().multiplyScalar(this.ratio).round()); },
      getScissor(value) { return value.copy(this.scissor); }, setScissor(value) { this.scissor.copy(value); },
      getScissorTest() { return this.scissorTest; }, setScissorTest(value) { this.scissorTest = value; },
      getRenderTarget() { return this.target; }, getActiveCubeFace() { return this.cubeFace; }, getActiveMipmapLevel() { return this.mipmap; },
      setRenderTarget(target, cubeFace = 0, mipmap = 0) { this.target = target; this.cubeFace = cubeFace; this.mipmap = mipmap; },
      getClearColor(value) { return value.copy(this.clearColor); }, getClearAlpha() { return this.clearAlpha; },
      setClearColor(value, alpha = 1) { this.clearColor.set(value); this.clearAlpha = alpha; }, setClearAlpha(value) { this.clearAlpha = value; },
      clear() {}, clearDepth() {},
      render(renderedScene) {
        if (renderedScene === scene) {
          sceneCalls++;
          if (variant.startsWith('scene-to-screen')) {
            assert.equal(this.target, null, '真实RenderPass必须提交到默认framebuffer');
            assert.equal(this.toneMapping, variant.endsWith('untransformed') ? 0 : THREE.ACESFilmicToneMapping);
            assert.equal(this.outputColorSpace, variant.endsWith('untransformed') ? 'srgb-linear' : 'srgb');
            assert.equal(this.toneMappingExposure, 1.14);
          }
          now += 8;
          this.info.render.calls += 290; this.info.render.triangles += 1028622; this.info.render.points += 560;
          if (mode === 'render-failure') throw new Error('injected-render-failure');
        } else {
          outputCalls++; now += 1;
          this.info.render.calls++; this.info.render.triangles++;
        }
      },
    };
    const scenePass = new RenderPass(scene, camera);
    scenePass.renderToScreen = false;
    if (mode === 'render-failure') { scenePass.overrideMaterial = new THREE.MeshBasicMaterial(); scenePass.clearColor = new THREE.Color(0xeeeeee); scenePass.clearAlpha = .3; }
    const outputPass = new OutputPass(); outputPass.renderToScreen = true;
    outputPass.uniforms.tDiffuse.value = read.texture;
    const savedExposureUniform = outputPass.uniforms.toneMappingExposure.value;
    const composer = {
      _pixelRatio: .16, _width: 1950, _height: 1590, readBuffer: read, writeBuffer: write, passes: [scenePass, outputPass],
      setPixelRatio(value) { this._pixelRatio = value; read.setSize(Math.floor(1950 * value), Math.floor(1590 * value)); write.setSize(read.width, read.height); },
      setSize() {},
    };
    const lod = Object.create({ update() { return true; } }); lod.isLowDetail = false;
    const budget = Object.create({ sample() { originalBudgetCalls++; this.quality = .6; return { changed: true }; } }); budget.quality = .72;
    const prototype = {
      renderScene() {
        const target = renderer.getRenderTarget();
        scenePass.renderToScreen = false; scenePass.render(renderer, composer.writeBuffer, composer.readBuffer);
        outputPass.renderToScreen = true; outputPass.render(renderer, composer.writeBuffer, composer.readBuffer);
        [composer.readBuffer, composer.writeBuffer] = [composer.writeBuffer, composer.readBuffer];
        renderer.setRenderTarget(target, originalCubeFace, originalMipmap);
      },
    };
    let injectedResize = false;
    const s = Object.assign(Object.create(prototype), {
      softwareRendering: true, roomAssetsReady: true, renderingDeferred: false, disposed: false, inside: false,
      settings: { world: 'chalet' }, filmCaptureActive: false, journey: { busy: false }, floorJourney: { busy: false }, currentFocus: { busy: false },
      showcase: { active: false }, presentation: { blocked: false }, pendingGift: '', renderer, composer, scene, camera,
      controls: { target: new THREE.Vector3(1.3, 2.4, -1.2), autoRotate: true, enabled: true },
      world: { root: scene }, tree: { root: scene, needles, frosted, foliage, bulbs }, treeSphereLod: lod, budget,
      defocus: { resize() { if (mode === 'setup-failure' && !injectedResize) { injectedResize = true; throw new Error('injected-setup-resize'); } } },
      atmosphere: { resize() {} }, explorationEnabled: true, elapsed: 11.4, last: 0,
      deferRendering(value) { this.renderingDeferred = value; this.last = 0; },
    });
    const savedClear = renderer.clearColor.clone(), savedOverride = scene.overrideMaterial;
    const context = {
      window: { atelierExploreScene: s }, document: { hidden: false, querySelector() { return null; } },
      performance: { now() { return now; }, getEntriesByType() { return []; } }, Date,
      queueMicrotask(callback) { microtasks.push(callback); }, setTimeout(callback) { timerCallback = callback; return 1; }, clearTimeout() { timerCallback = null; },
    };
    const installation = vm.runInNewContext(script, context);
    assert.equal(installation.automaticallyRendered, false); assert.equal(sceneCalls + outputCalls, 0);
    const api = context.window.atelierSoftwareDirectCostProbe;
    if (mode === 'legacy-running') {
      context.window.atelierSoftwareCostProbe = { status() { return { running: true }; } };
      assert.equal(api.begin(variant).reason, 'legacy-cost-probe-running');
      return { variant, mode, ok: true, guard: true };
    }
    const start = api.begin(variant, { warmupFrames: 2, maximumIntervals: 6, timeBudgetMs: 45000, ...options });
    if (mode === 'setup-failure') assert.equal(start.reason, 'setup-failure'); else assert.equal(start.started, true);
    assert.equal(api.begin(variant).reason, mode === 'setup-failure' ? 'idle-visible-normal-software-raf-required' : 'another-cost-stage-running');
    let caught = false;
    for (let tick = 1; tick <= 12 && api.status().running; tick++) {
      now = tick * (mode === 'time-budget' ? 10000 : 16); s.last = now; s.elapsed += .016;
      renderer.info.render = { calls: 0, triangles: 0, points: 0 };
      if (mode === 'visibility-lost' && tick === 2) context.document.hidden = true;
      try { s.renderScene(); } catch (error) { assert.match(String(error), /injected-render-failure/); caught = true; }
      if (!caught) s.budget.sample(16, now); // 真实animate在renderScene返回后仍调用budget.sample。
      flush();
      assert.equal(renderer.toneMapping, THREE.ACESFilmicToneMapping); assert.equal(renderer.toneMappingExposure, 1.14);
      assert.equal(renderer.outputColorSpace, 'srgb'); assert.equal(renderer.getRenderTarget(), originalTarget);
      assert.equal(renderer.getActiveCubeFace(), originalCubeFace); assert.equal(renderer.getActiveMipmapLevel(), originalMipmap);
      assert.equal(renderer.autoClear, true); assert(renderer.clearColor.equals(savedClear)); assert.equal(renderer.clearAlpha, .7);
      assert.equal(scene.overrideMaterial, savedOverride);
      if (mode === 'requested-stop' && tick === 2) api.stop();
      if (mode === 'timer-stop' && tick === 2) { now = 50000; timerCallback(); }
      if (mode === 'external-hook' && tick === 2) { s.renderScene = () => 'external'; api.stop(); }
    }
    const report = api.status();
    assert.equal(report.done, true); assert.equal(report.running, false);
    assert.equal(report.restored, mode !== 'external-hook');
    assert.equal(report.rendererStateRestored, true);
    assert.equal(s.renderingDeferred, options.pauseAfter === false ? false : true);
    assert.equal(renderer.ratio, .2); assert.equal(composer._pixelRatio, .16);
    assert.equal(s.controls.enabled, true); assert.equal(s.controls.autoRotate, true); assert.equal(s.explorationEnabled, true);
    assert.equal(budget.quality, .72); assert.equal(originalBudgetCalls, 0, '结束帧不能提前恢复预算方法并触发自适应');
    assert.equal(composer.readBuffer, read); assert.equal(composer.writeBuffer, write);
    assert.equal(outputPass.uniforms.tDiffuse.value, read.texture); assert.equal(outputPass.uniforms.toneMappingExposure.value, savedExposureUniform);
    assert.equal(Object.hasOwn(lod, 'update'), false); assert.equal(Object.hasOwn(budget, 'sample'), false);
    if (mode !== 'external-hook') assert.equal(Object.hasOwn(s, 'renderScene'), false);
    if (mode === 'normal' || mode === 'nondefault-target') {
      assert.equal(report.samples.length, 6); assert.equal(report.submissions.length, 9);
      assert.equal(report.stopReason, 'maximum-intervals');
      for (const sample of report.samples) {
        assert.equal(sample.intervalMs, sample.rafTimestampMs - sample.previousRafTimestampMs);
        assert(sample.fromSubmission >= 3, '前一帧也必须属于正式期');
        assert.equal(sample.toSubmission, sample.fromSubmission + 1);
      }
    }
    if (variant.startsWith('scene-to-screen') && report.submissions.length) {
      assert.equal(outputCalls, 0); assert(report.submissions.every(entry => entry.defaultFramebufferAtSubmissionEnd));
      assert(report.submissions.every(entry => entry.draws === 290 && entry.triangles === 1028622));
    }
    if (mode === 'render-failure') { assert(caught); assert.equal(report.stopReason, 'render-failure'); }
    if (mode === 'time-budget' || mode === 'timer-stop') { assert.equal(report.actualBudgetOverrunMs, 5000); assert(report.samples.length < 6); }
    if (mode === 'external-hook') { assert.equal(report.externalRenderHookConflict, true); assert.equal(s.renderScene(), 'external'); }
    scenePass.overrideMaterial?.dispose(); outputPass.dispose(); read.dispose(); write.dispose(); originalTarget?.dispose();
    scene.traverse(object => { object.geometry?.dispose(); object.material?.dispose(); });
    return { variant, mode, ok: true, samples: report.samples.length, submissions: report.submissions.length, restored: report.restored,
      rendererStateRestored: report.rendererStateRestored, stopReason: report.stopReason, originalBudgetCalls, sceneCalls, outputCalls,
      actualBudgetOverrunMs: report.actualBudgetOverrunMs };
  }
  for (const variant of ['baseline', 'half-resolution', 'scene-to-screen', 'scene-to-screen-untransformed', 'scene-pass-only', 'output-only', 'hide-needles', 'hide-alpha-foliage', 'point-lights-off']) results.push(fixture(variant));
  for (const mode of ['nondefault-target', 'render-failure', 'time-budget', 'requested-stop', 'timer-stop', 'visibility-lost', 'external-hook', 'legacy-running']) results.push(fixture('scene-to-screen-untransformed', mode));
  results.push(fixture('half-resolution', 'setup-failure'));
  results.push(fixture('scene-to-screen', 'normal', { pauseAfter: false }));
  const report = { ok: true, results, scope: '真实r170 RenderPass/OutputPass + mock renderer，仅验证直屏调用、正式rAF证据结构、上限、暂停、异常和状态恢复；未执行浏览器、不证明GPU性能。' };
  fs.writeFileSync('/tmp/software-direct-cost-probe-dry-run.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
