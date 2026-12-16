const fs = require('node:fs'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const sha = path => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');

(async () => {
  const source = 'src/lib/scene/exterior/SmokeWindTrajectory.ts';
  const staticPath = 'docs/exploration/smoke-world-static.json';
  const versionPath = 'docs/exploration/smoke-world-static-version.json';
  const adapterPath = 'docs/exploration/smoke-world-adapter-qa.json';
  const capture = JSON.parse(fs.readFileSync(staticPath));
  const version = JSON.parse(fs.readFileSync(versionPath));
  const adapter = JSON.parse(fs.readFileSync(adapterPath));
  const sourceBefore = sha(source), inputs = Object.fromEntries([staticPath, versionPath, adapterPath].map(path => [path, sha(path)]));
  assert.equal(sourceBefore, adapter.moduleSha256);
  assert.equal(version.moduleSha256, '962373a96e379036a7179eded6028a2cf684bfc997b527589f97f366a1db24cf');
  assert.notEqual(version.moduleSha256, sourceBefore);
  assert(capture.ok && capture.restored && capture.shaderErrors.length === 0);
  const { load } = await createSceneLoader();
  const { sampleSmokeWindTrajectory: sample } = load(source);
  const { atmosphereAt } = load('src/lib/scene/cpuAtmosphere.ts');
  const notes = {
    0: '两张完整图和对齐放大完全一致；相同九团构成向右轻弯的柔边烟柱。',
    3: '候选上半段比baseline略收直，整体仍连续、上粗下细；这是水平位置变化，形态没有显著升级。',
    8: '候选与baseline差别很小，放大可见上段轻微位置变化；烟柱仍右弯，未见新增明显断裂。',
    16: '候选上段比baseline更偏右，保留较早风力的水平输运；底部位置近似保持，原有柔边串珠感仍可见。',
  };
  const pairs = [], computedStates = [], derivativeCases = [];
  for (const time of [0, 3, 8, 16]) {
    const baseline = capture.pictures.find(p => p.time === time && !p.candidate);
    const candidate = capture.pictures.find(p => p.time === time && p.candidate);
    assert.equal(baseline.puffs.length, 9); assert.equal(candidate.puffs.length, 9);
    const budgetKeys = ['calls', 'triangles', 'textures', 'lines', 'points'];
    for (const key of budgetKeys) assert.equal(baseline[key], candidate[key]);
    let maxError = 0, maxBaselineError = 0, maxEnvelopeError = 0, maxHorizontalChange = 0;
    for (let index = 0; index < 9; index++) {
      const expected = sample(time, index, -1.7), puff = candidate.puffs[index], old = baseline.puffs[index];
      const field = atmosphereAt(time), phase = (time * .15 + index / 9) % 1;
      const legacy = [-1.7 + field.windX * phase * 3 + Math.sin(phase * 2 + index) * .08,
        5.9 + phase * 2.6, -.7 + phase * (.2 + field.windZ * 3)];
      const errors = [expected.x, expected.y, expected.z].map((value, i) => Math.abs(value - puff.position[i]));
      errors.push(...puff.scale.map(value => Math.abs(value - expected.scale)), Math.abs(expected.opacity - puff.opacity));
      maxError = Math.max(maxError, ...errors);
      maxBaselineError = Math.max(maxBaselineError, ...legacy.map((value, i) => Math.abs(value - old.position[i])));
      maxEnvelopeError = Math.max(maxEnvelopeError, Math.abs(puff.position[1] - old.position[1]),
        ...puff.scale.map((value, i) => Math.abs(value - old.scale[i])), Math.abs(puff.opacity - old.opacity));
      maxHorizontalChange = Math.max(maxHorizontalChange, Math.hypot(puff.position[0] - old.position[0], puff.position[2] - old.position[2]));
      computedStates.push({ time, index, ...expected, recordedPuff: puff, maximumError: Math.max(...errors) });
      if (time > 0) {
        const h = 1e-5, a = sample(time - h, index, -1.7), b = sample(time + h, index, -1.7);
        assert(Math.abs(a.phase - b.phase) < .00001, '避开回收边界');
        const numeric = { x: (b.x - a.x) / (2 * h), z: (b.z - a.z) / (2 * h) };
        const predicted = { x: .45 * field.windX + .024 * Math.cos(phase * 2 + index), z: .03 + .45 * field.windZ };
        const error = Math.max(Math.abs(numeric.x - predicted.x), Math.abs(numeric.z - predicted.z));
        assert(error < 1e-8, '当前轨迹的水平速度跟随当前风场，保持原颤动/轴向z扩散');
        derivativeCases.push({ time, index, numeric, predicted, error,
          legacyAdditionalVelocity: { x: 3 * phase * .16 * .23 * Math.cos(time * .23), z: 3 * phase * .06 * .19 * Math.cos(time * .19) } });
      }
    }
    assert(maxError < 1e-12 && maxBaselineError < 1e-12 && maxEnvelopeError === 0);
    const beforePath = `docs/exploration/${baseline.file}`, candidatePath = `docs/exploration/${candidate.file}`;
    const sameJpegBytes = fs.readFileSync(beforePath).equals(fs.readFileSync(candidatePath));
    if (time === 0) { assert.equal(baseline.rgbaHash, candidate.rgbaHash); assert(sameJpegBytes); }
    else { assert.notEqual(baseline.rgbaHash, candidate.rgbaHash); assert(!sameJpegBytes); assert(maxHorizontalChange > 0); }
    assert(Math.abs(maxHorizontalChange - capture.pairs.find(p => p.time === time).maximumHorizontalChange) < 1e-12);
    pairs.push({ time, baseline: { path: beforePath, sha256: sha(beforePath), rgbaHash: baseline.rgbaHash },
      candidate: { path: candidatePath, sha256: sha(candidatePath), rgbaHash: candidate.rgbaHash },
      personallyInspectedBothFullImages: true, personallyInspectedAlignedMagnifiedCrop: true,
      cropPixels: [640, 55, 875, 403], observation: notes[time], sameJpegBytes,
      maximumCurrentFormulaToCapturedPuffsError: maxError, maximumLegacyFormulaToCapturedPuffsError: maxBaselineError,
      maximumEnvelopeError: maxEnvelopeError, maximumHorizontalChange: maxHorizontalChange,
      sameBudget: true, budget: Object.fromEntries(budgetKeys.map(key => [key, baseline[key]])) });
  }
  assert.equal(computedStates.length, 36); assert.equal(derivativeCases.length, 27);
  assert.equal(sha(source), sourceBefore);
  for (const [path, digest] of Object.entries(inputs)) assert.equal(sha(path), digest, '审阅期间输入保持同版');
  const report = {
    schemaVersion: 1, recordedUtc: new Date().toISOString(), ok: true,
    scope: '独立亲看0/3/8/16秒八张原生旧QA adapter A/B完整图及四组放大；用当前sampleSmokeWindTrajectory实际计算36团，与实图元数据逐项核对；27个非回收点检查速度。只新增本audit与报告，未操作浏览器或修改生产/原图。',
    decision: { recommendTrajectoryModel: true, conclusion: '出生到当前时刻的风场积分使烟团保留输运历史，修正旧式瞬时风乘年龄附加速度项，模型改善有明确数学证据。旧八图呈现轻微水平形态变化，没有明显新增断柱；仍是原九团Sprite烟柱，不能称为显著体积烟升级。',
      newAdapterHasCorrespondingRenderedEvidence: false, continuousVideoOrFpsProven: false,
      visualShapeRisk: '柔边Sprite重叠仍形成可辨认的团块或串珠感，底部本来就存在透明间隔。仅四个时刻、一个镜位，无法证明回收期间无闪变、移动视角透明排序或全时段烟柱形态。',
      currentAdapterContractEvidenceAccepted: adapter.ok && adapter.overlapCases.every(c => c.rejectedBeforeMutation),
      integrationScope: '支持采纳输运公式；新单目标安装守卫的验证来自独立adapter契约报告，不能把旧八图当作新bundle实图。正式入口接入方式由主负责人决定。' },
    versionBoundary: { capturedModuleSha256: version.moduleSha256, capturedBundleSha256: version.bundleSha256,
      currentModuleSha256: sourceBefore, capturedModuleEqualsCurrentModule: false,
      currentFormulaMatchesAll36CapturedStates: true,
      description: '八图绑定962373旧QA adapter与27f6f1旧bundle。当前180306模块加入同目标接管守卫；36个旧capture点与当前公式完全一致只证明这些点数值兼容，不能把旧图改标为新adapter渲染证据。' },
    evidenceHashes: inputs, source: { path: source, sha256: sourceBefore, unchangedAcrossAudit: true,
      atmospherePath: 'src/lib/scene/cpuAtmosphere.ts', atmosphereSha256: sha('src/lib/scene/cpuAtmosphere.ts') },
    captureControls: { build: capture.build, browserSession: capture.browserSession, hidden: capture.hidden,
      pixels: [1470, 695], fov: 43, controlsSource: 'smoke-world-static.json scope；尺寸另由完整原图确认',
      sameViewAtAllEightCapturesObserved: true, restored: capture.restored, shaderErrors: capture.shaderErrors },
    pairs, currentFormulaCrossCheck: { computedPuffCount: computedStates.length, times: [0, 3, 8, 16], chimneyX: -1.7,
      allCandidatePositionsScaleOpacityMatched: true, allBaselinePositionsMatchedLegacyFormula: true,
      allPairsPreserveYScaleOpacity: true, states: computedStates },
    motionModel: { formula: 'horizontal = integralWind(now) - integralWind(birth)，再乘0.45并保留原颤动；负出生时间按windX=0.18、windZ=0预热。',
      legacyFormula: 'horizontal = 当前wind × phase × 3；phase=age×0.15。',
      reason: '旧式速度含3×phase×windDerivative，当前风改变会同时重算烟团此前整段水平偏移；候选水平积分导数为当前风×0.45，因而更符合已有烟团随风输运。',
      preserved: ['9团', '6⅔秒回收周期', 'y=5.9+phase×2.6', 'scale=0.28+phase×0.9', 'opacity=sin(πphase)×0.13', '原水平小颤动'],
      derivativeCaseCount: derivativeCases.length, maximumDerivativeError: Math.max(...derivativeCases.map(c => c.error)),
      derivativeCases, coordinateLimit: '烟囱局部坐标；chalet root存在旋转/缩放，本审不声称烟与GPU雪逐点共享同一世界空间轨迹。' },
    budget: { puffs: 9, calls: 76, triangles: 979884, textures: 43, points: 1120, lines: 0,
      allEightMatch: true, additionalCallsTrianglesTextures: [0, 0, 0],
      cpuOrGpuTimingProvided: false, fpsGainProven: false,
      explanation: '相同提交预算证明本次改动复用原九团与资源；不证明积分计算CPU成本或透明混合GPU成本相同。' },
    currentAdapterContract: { path: adapterPath, sha256: inputs[adapterPath], moduleSha256: adapter.moduleSha256,
      sameTargetOverlapRejected: adapter.overlapCases, releasedTargetReinstallCycles: adapter.releasedTargetReinstallCycles,
      concurrentDistinctWorlds: adapter.concurrentDistinctWorlds, retiredWrapperCases: adapter.retiredWrapperCases,
      callerFinallyRestoresOnException: adapter.exceptionCases.every(c => c.callerFinallyRestored),
      limits: '本审读取源码及新契约报告，不重跑会重写该报告的专项脚本；新守卫契约与旧渲染版本分别记录。' },
    script: { path: 'scripts/audit-smoke-world-independent.cjs', sha256: sha('scripts/audit-smoke-world-independent.cjs') },
    limitations: ['静态四时刻不构成连续视频，也不证明回收边界无闪变。', '没有GPU计时、FPS或新adapter对应构建的实图。', '本报告不改写旧公式审计或旧adapter失败历史。']
  };
  const path = 'docs/exploration/smoke-world-independent-visual.json';
  fs.writeFileSync(path, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ok: true, path, capturedModuleSha256: version.moduleSha256, currentModuleSha256: sourceBefore,
    computedPuffs: computedStates.length, maximumCapturedStateError: Math.max(...computedStates.map(s => s.maximumError)),
    zeroSecondsJpegBytesAndRgbaHashMatch: pairs[0].sameJpegBytes,
    horizontalChanges: pairs.map(p => ({ time: p.time, maximum: p.maximumHorizontalChange })),
    maximumDerivativeError: report.motionModel.maximumDerivativeError, recommendTrajectoryModel: true }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
