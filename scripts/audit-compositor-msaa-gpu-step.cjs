/* CPU 流程复核：真实 EffectComposer/RenderPass/ShaderPass，GPU 与浏览器仍为模拟。 */
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const ts = require('typescript');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const binding = file => ({ file, sha256: sha(fs.readFileSync(file)), bytes: fs.statSync(file).size });

async function main() {
  const THREE = await import('three');
  const { EffectComposer } = await import('three/examples/jsm/postprocessing/EffectComposer.js');
  const { RenderPass } = await import('three/examples/jsm/postprocessing/RenderPass.js');
  const { ShaderPass } = await import('three/examples/jsm/postprocessing/ShaderPass.js');
  const { CopyShader } = await import('three/examples/jsm/shaders/CopyShader.js');
  const originalFile = 'scripts/qa-compositor-msaa-gpu.js';
  const stepFile = 'scripts/qa-compositor-msaa-gpu-step.js';
  const fixtureFile = 'docs/exploration/fixtures/compositor-msaa-gpu-b1ba5606.js';
  const original = fs.readFileSync(originalFile, 'utf8');
  const step = fs.readFileSync(stepFile, 'utf8');
  const fixture = fs.readFileSync(fixtureFile, 'utf8');
  assert.equal(sha(fixture), 'b1ba5606097e03fa99e7d9c0fec2aef6d54cc8c14870e7087b7efe1c4db5f95e');
  for (const [file, source] of [[originalFile, original], [stepFile, step]]) {
    assert.equal(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS).parseDiagnostics.length, 0);
  }

  function environment(scenario = 'normal', build = 'engine-CJc0LrUn.js') {
    let now = 0, nextTimer = 1, nextQuery = 1, queryCount = 0, deleted = 0;
    let active = null, lost = false, currentTarget = null, renders = 0, thrown = false;
    const timers = new Map(), listeners = new Map(), queries = new Set();
    const ext = { TIME_ELAPSED_EXT: 100, GPU_DISJOINT_EXT: 101 };
    const setTimer = (fn, ms = 0) => {
      const id = nextTimer++; timers.set(id, { at: now + ms, fn }); return id;
    };
    const gl = {
      MAX_SAMPLES: 102, SAMPLES: 103, CURRENT_QUERY: 104, QUERY_RESULT_AVAILABLE: 105, QUERY_RESULT: 106,
      getExtension: () => scenario === 'no-extension' ? null : ext, isContextLost: () => lost,
      getParameter: p => p === 102 ? 8 : p === 103 ? currentTarget?.samples || 0
        : p === 101 ? scenario === 'disjoint' && queryCount >= 3 : null,
      getQuery: () => active,
      createQuery() { const q = { id: nextQuery++ }; queries.add(q); return q; },
      beginQuery(_, q) { active = q; queryCount++; q.samples = s.composer.renderTarget1.samples; },
      endQuery() {
        if (active) {
          active.result = scenario === 'zero-result' && queryCount === 3 ? 0 : 5000000 + active.samples * 750000;
          active.ready = now + (scenario === 'query-timeout' ? Infinity : 5);
        }
        active = null;
      },
      flush() {},
      getQueryParameter: (q, p) => p === 105 ? now >= q.ready : q.result,
      deleteQuery(q) { assert(queries.has(q)); queries.delete(q); deleted++; },
    };
    const dom = { width: 1200, height: 600,
      addEventListener: (type, fn) => listeners.set(type, fn),
      removeEventListener: (type, fn) => { if (listeners.get(type) === fn) listeners.delete(type); } };
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, 2, .1, 100);
    camera.position.set(3, 4, 12); camera.lookAt(0, 2, 0); camera.updateMatrixWorld(true);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: new THREE.Texture() }));
    const star = new THREE.Object3D();
    const snowMaterial = new THREE.ShaderMaterial({ uniforms: { time: { value: 3 }, viewportHeight: { value: 400 } } });
    const exterior = new THREE.Points(new THREE.BufferGeometry(), snowMaterial);
    scene.add(mesh, star, exterior);
    const photos = Array.from({ length: 50 }, (_, i) => ({ texture: new THREE.Texture(), record: { id: String(i) } }));
    const controls = { enabled: true, autoRotate: true, target: new THREE.Vector3(0, 2, 0) };
    let ratio = 1.5, width = 800, height = 400;
    const renderer = {
      domElement: dom, capabilities: { maxSamples: 8 }, toneMappingExposure: 1.04,
      shadowMap: { needsUpdate: false }, debug: { onShaderError: null, checkShaderErrors: false },
      autoClear: true, autoClearColor: true, autoClearDepth: true, autoClearStencil: true,
      getContext: () => gl, getRenderTarget: () => currentTarget,
      setRenderTarget(target) {
        // 真正的 RenderPass/ShaderPass 必须经过 texture 链路；禁止 undefined 被 mock 吞掉。
        if (target !== null) assert(target.texture, 'render target texture required');
        currentTarget = target;
      },
      clear() {},
      render(object, usedCamera) {
        now += .25; renders++;
        if (scenario === 'render-throws' && active && !thrown) { thrown = true; throw new Error('synthetic render failure'); }
        if (object === scene && usedCamera === camera) {
          scene.onBeforeRender.call(scene);
          const overview = camera.position.x === 1.7;
          renderer.info.render = { calls: overview ? 469 : 159, triangles: overview ? 1439892 : 1001844,
            points: 1120, lines: 0 };
        } else renderer.info.render.calls++;
      },
      getPixelRatio: () => ratio,
      setPixelRatio(r) { ratio = r; dom.width = Math.floor(width * r); dom.height = Math.floor(height * r); },
      getSize: v => v.set(width, height),
      setSize(x, y) { width = x; height = y; dom.width = Math.floor(x * ratio); dom.height = Math.floor(y * ratio); },
      info: { render: { calls: 0, triangles: 0, points: 0, lines: 0 }, memory: { textures: 43 },
        reset() { this.render = { calls: 0, triangles: 0, points: 0, lines: 0 }; } },
    };
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new ShaderPass(CopyShader)); // 奇数 swap，恢复重绘后也必须保持保存的交换身份。
    const s = {
      roomAssetsReady: true, softwareRendering: false, disposed: false, inside: false, underground: false,
      filmCaptureActive: false, filmCapture: null, showcase: { active: false }, journey: { busy: false },
      floorJourney: { busy: false }, currentFocus: { busy: false }, presentation: { changing: false, arriving: false },
      pendingGift: null, memories: { style: 'wood', photos: () => photos, update() {} },
      renderer, composer, scene, camera, controls, host: { style: { pointerEvents: 'auto' } }, tree: { star },
      sky: { material: { uniforms: { time: { value: 3 } } } },
      atmosphere: { exterior, center: { x: 0, z: 0 }, visualTime: 3,
        resize(y) { snowMaterial.uniforms.viewportHeight.value = y; },
        seek(t, level, amount, hardware, center) { this.visualTime = t; snowMaterial.uniforms.time.value = t;
          this.center = { x: center.x, z: center.z }; } },
      settings: { snow: .6 }, elapsed: 7, atmosphereCenter: new THREE.Vector3(), atmosphereCenterTarget: new THREE.Vector3(),
      atmosphereCenterReady: false, renderingDeferred: false, explorationEnabled: true, manualExploration: false,
      pendingRoomRender: false, last: 123, nextFrame: 456, lastCameraZone: 2, world: { seek() {} },
      updateAtmosphereCenter() { this.atmosphereCenterReady = true; return this.atmosphereCenter; },
      renderScene() { composer.render(0); },
    };
    const before = { read: composer.readBuffer, write: composer.writeBuffer, p: camera.position.clone(), q: camera.quaternion.clone() };
    const window = { atelierExploreScene: s };
    const DateFake = class extends Date {
      constructor(...args) { super(...(args.length ? args : [1700000000000 + now])); }
      static now() { return 1700000000000 + now; }
    };
    const context = { window, navigator: { userAgent: 'CPU 模拟环境' }, document: { hidden: true, querySelector: () => null },
      performance: { now: () => now, getEntriesByType: () => [{ name: 'https://example.test/assets/' + build }] },
      setTimeout: setTimer, clearTimeout: id => timers.delete(id), Date: DateFake };
    return { s, context, window, timers, before, queries, advance: ms => { now += ms; },
      changeBuild: name => { build = name; }, loseContext: () => { lost = true; listeners.get('webglcontextlost')?.(); },
      counts: () => ({ queryCount, deleted, allocated: nextQuery - 1, renders }),
      async drain(reportKey) {
        for (let iteration = 0; iteration < 50000; iteration++) {
          for (let i = 0; i < 30; i++) await Promise.resolve();
          if (['complete', 'failed'].includes(window[reportKey].status)) return;
          const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
          assert(next, 'mock timer scheduler stalled'); timers.delete(next[0]); now = Math.max(now, next[1].at); next[1].fn();
        }
        throw Error('mock iteration limit exceeded');
      },
    };
  }
  function restored(env, report) {
    assert.equal(report.restored, true, JSON.stringify(report.restoreErrors));
    assert.equal(env.s.composer.readBuffer, env.before.read); assert.equal(env.s.composer.writeBuffer, env.before.write);
    assert(env.s.camera.position.equals(env.before.p)); assert(env.s.camera.quaternion.equals(env.before.q));
    assert.equal(env.s.filmCaptureActive, false); assert.equal(env.s.renderingDeferred, false);
    assert.equal(env.s.composer.renderTarget1.samples, 0); assert.equal(env.s.composer.renderTarget2.samples, 0);
    assert.equal(env.queries.size, 0); assert.equal(env.counts().deleted, env.counts().allocated);
  }
  const originalChecks = [];
  {
    const env = environment(); vm.runInNewContext(fixture, env.context);
    await env.drain('atelierCompositorMsaaGpuReport'); const r = env.window.atelierCompositorMsaaGpuReport;
    assert.equal(r.ok, false); assert.equal(r.restored, false);
    assert(r.restoreErrors.some(x => x.name === 'restored-render'));
    assert.equal(r.restorationChecks.readWrite, true); // 记录原 undefined===undefined 假通过。
    originalChecks.push({ scenario: 'b1ba-fixture-real-pass-reproduces-restore-bug', passed: true,
      restored: r.restored, falsePositiveReadWriteCheck: r.restorationChecks.readWrite,
      error: r.restoreErrors.find(x => x.name === 'restored-render').message, synthetic: true });
  }
  for (const scenario of ['normal', 'zero-result', 'disjoint', 'query-timeout', 'render-throws']) {
    const env = environment(scenario); vm.runInNewContext(original, env.context);
    await env.drain('atelierCompositorMsaaGpuReport'); const r = env.window.atelierCompositorMsaaGpuReport;
    restored(env, r); assert.equal(r.ok, scenario === 'normal');
    originalChecks.push({ scenario, passed: true, completed: r.samples.length, restored: r.restored,
      failureCode: r.failure?.code || null, ...env.counts(), synthetic: true });
  }
  const stepChecks = [];
  for (const scenario of ['normal', 'zero-result', 'disjoint', 'query-timeout', 'render-throws',
    'partial-finalize', 'total-timeout', 'context-lost', 'build-change', 'same-live-buffer',
    'undefined-pending-buffer', 'outside-pending-buffer', 'configurable-build']) {
    const env = environment(scenario, scenario === 'configurable-build' ? 'engine-testNew.js' : undefined);
    vm.runInNewContext(step, env.context); const api = env.window.atelierCompositorMsaaGpuStep;
    assert.equal(api.init({}).ok, false);
    assert.equal(api.init({ expectedBuild: scenario === 'configurable-build' ? 'engine-testNew.js' : 'engine-CJc0LrUn.js' }).ok, true);
    let sawPending = false, readRendered = false, failureRecoveryRendered = false;
    for (let i = 0; i < 24; i++) {
      if (scenario === 'total-timeout') env.advance(180001);
      if (scenario === 'same-live-buffer') env.s.composer.writeBuffer = env.s.composer.readBuffer;
      const began = api.beginNext();
      if (began.status === 'failed') break;
      assert.equal(api.beginNext().ok, false, 'duplicate begin must not allocate another query');
      if (scenario === 'context-lost') { env.loseContext(); break; }
      if (scenario === 'build-change') env.changeBuild('engine-Changed.js');
      if (scenario === 'undefined-pending-buffer') env.s.composer.readBuffer = undefined;
      if (scenario === 'outside-pending-buffer') env.s.composer.writeBuffer = new THREE.WebGLRenderTarget(1, 1);
      const renders = env.counts().renders;
      const firstRead = api.readCurrent(); sawPending ||= firstRead.pending === true;
      if (firstRead.status === 'failed') { failureRecoveryRendered ||= env.counts().renders !== renders; break; }
      readRendered ||= env.counts().renders !== renders;
      assert.equal(firstRead.pending, true);
      env.advance(scenario === 'query-timeout' ? 20001 : 25);
      const rendersBeforeResult = env.counts().renders;
      const done = api.readCurrent();
      if (done.status === 'failed') break;
      readRendered ||= env.counts().renders !== rendersBeforeResult;
      assert.equal(done.pending, false);
      if (scenario === 'partial-finalize' && i === 1) break;
    }
    const finished = api.finalize(); const r = env.window.atelierCompositorMsaaGpuStepReport;
    restored(env, r); assert.equal(env.timers.size, 0); assert.equal(readRendered, false);
    assert.equal(r.ok, ['normal', 'configurable-build'].includes(scenario));
    if (r.ok) {
      assert.equal(r.samples.length, 24); assert.equal(r.restorationChecks.readWrite, true);
      for (const pose of ['overview', 'tree-near']) for (const samples of [0, 4])
        assert.equal(r.samples.filter(p => p.pose === pose && p.samples === samples).length, 6);
      assert(r.samples.every(p => p.gpuMs > 0 && p.actualSceneFramebufferSamples === p.samples));
      assert.equal(r.summaries.length, 4);
    }
    stepChecks.push({ scenario, passed: true, completed: r.samples.length, restored: r.restored,
      failureCode: r.failure?.code || null, nonblockingPendingObserved: sawPending,
      normalReadCurrentDidNotRender: !readRendered, failureRecoveryRendered, browserTimersCreated: env.timers.size,
      ...env.counts(), synthetic: true });
  }
  for (const invalid of ['undefined', 'same', 'outside', 'null']) {
    const env = environment();
    if (invalid === 'undefined') env.s.composer.readBuffer = undefined;
    if (invalid === 'null') env.s.composer.readBuffer = null;
    if (invalid === 'same') env.s.composer.writeBuffer = env.s.composer.readBuffer;
    if (invalid === 'outside') env.s.composer.readBuffer = new THREE.WebGLRenderTarget(1, 1);
    vm.runInNewContext(step, env.context);
    const initialized = env.window.atelierCompositorMsaaGpuStep.init({ expectedBuild: 'engine-CJc0LrUn.js' });
    const r = env.window.atelierCompositorMsaaGpuStepReport;
    assert.equal(initialized.ok, false); assert.equal(r.failure.code, 'original-composer-buffers-invalid');
    assert.equal(env.counts().allocated, 0); assert.equal(env.s.filmCaptureActive, false);
    stepChecks.push({ scenario: 'initial-buffer-' + invalid, passed: true, rejectedBeforeMutation: true, synthetic: true });
  }
  {
    const env = environment(); vm.runInNewContext(step, env.context);
    const r = env.window.atelierCompositorMsaaGpuStep.init({ expectedBuild: 'engine-Wrong.js' });
    assert.equal(r.ok, false); assert.equal(env.counts().allocated, 0); assert.equal(env.s.filmCaptureActive, false);
    stepChecks.push({ scenario: 'explicit-build-mismatch', passed: true, rejectedBeforeMutation: true, synthetic: true });
  }
  const base = { ok: true, scope: '真实 three.js EffectComposer/RenderPass/ShaderPass 的 CPU mock 流程检查；WebGL timer/GPU 结果/浏览器仍是模拟，没有真实 GPU 性能结论。',
    audit: binding(__filename), realCpuModules: ['EffectComposer', 'RenderPass', 'ShaderPass(CopyShader)'],
    nativeFirstFailure: binding('docs/exploration/compositor-msaa-gpu-native-first.json'),
    limitations: ['真实 GPU 首轮失败记录保持原文件，没有修改或重跑。', '原 CPU 模拟未让 renderScene 读取 readBuffer.texture，因此其恢复成功结论存在覆盖缺口。',
      '新增 mock 使用真实后处理 pass 并强制读取 target.texture，能够复现 b1ba 原错误并验证修复；GPU 数字为人工值，不能当作真实 GPU 数据。',
      'step controller 没有内部 timer；20/180 秒截止在调用边界检查，外部驱动者必须及时轮询并 finalize。',
      'CPU mock 不验证真实 hidden 调度、EXT 支持、实际 shader 编译或新构建的场景验收。'], recordedUtc: new Date().toISOString() };
  const originalReport = { ...base, entry: binding(originalFile), previousSourceFixture: binding(fixtureFile),
    previousStructureFixture: binding('docs/exploration/fixtures/compositor-msaa-gpu-structure-before-native-failure.json'),
    correction: '补存 read/write，拒绝 undefined/null/同引用/池外引用；恢复重绘后再放回原交换身份。旧入口暂停真实执行，仅用于修复对照。', cpuChecks: originalChecks };
  const stepReport = { ...base, entry: binding(stepFile), originalFixedEntry: binding(originalFile),
    usage: { install: '先执行入口脚本，得到 installed；此时没有开始计时或修改场景。',
      init: 'window.atelierCompositorMsaaGpuStep.init({ expectedBuild: 实际构建文件名 })',
      beginNext: 'window.atelierCompositorMsaaGpuStep.beginNext()；一次调用预热并提交一个正式 query。',
      readCurrent: 'window.atelierCompositorMsaaGpuStep.readCurrent()；pending=true 时由外部稍后再次调用，内部不等待。',
      finalize: '完成 24 个样本后 finalize()；放弃时 finalize({cancel:true,reason:原因})。',
      readReport: 'window.atelierCompositorMsaaGpuStepReport',
      strictBuild: 'init 必须显式传入实际 filename；每个样本都严格保持同一 actual build。' },
    structuralChecks: { syntax: true, explicitBuildRequired: step.includes('explicit-expected-build-required'),
      noInternalTimers: !/setTimeout|setInterval|requestAnimationFrame/.test(step), noAsyncOrAwait: !/\basync\b|\bawait\b/.test(step),
      queryReadOnlyWhenAvailable: step.includes('if (!available) return state'), zeroRejected: step.includes('invalid-or-zero-gpu-result'),
      savedReadWrite: step.includes('read: s.composer.readBuffer, write: s.composer.writeBuffer'),
      strictBufferPool: step.includes('read !== write && targets.includes(read) && targets.includes(write)'),
      expectedSamples: 24, warmupRendersPerSwitch: 4, sequence: [0,4,4,0,0,4,4,0,0,4,4,0] }, cpuChecks: stepChecks };
  fs.writeFileSync('docs/exploration/compositor-msaa-gpu-structure.json', JSON.stringify(originalReport, null, 2) + '\n');
  fs.writeFileSync('docs/exploration/compositor-msaa-gpu-step-structure.json', JSON.stringify(stepReport, null, 2) + '\n');
  console.log(JSON.stringify({ ok: true, originalEntry: originalReport.entry, stepEntry: stepReport.entry,
    originalChecks: originalChecks.length, stepChecks: stepChecks.length }, null, 2));
}
main().catch(cause => { console.error(cause.stack); process.exitCode = 1; });
