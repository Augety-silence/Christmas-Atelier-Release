const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

const inputs = [
  ['static', 'static-needle-cloud-static.json'],
  ['A1', 'software-needle-pair-baseline.json'], ['B1', 'static-needle-software-cost.json'],
  ['A2', 'static-needle-software-baseline-2.json'], ['B2', 'static-needle-software-cost-2.json'],
  ['B3', 'static-needle-software-cost-3.json'], ['A3', 'static-needle-software-baseline-3.json'],
];
const root = path.resolve(__dirname, '..');
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const near = (a, b, tolerance = 1e-6) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tolerance;
const sort = values => [...values].sort((a, b) => a - b);
const quantile = (values, fraction) => sort(values)[Math.max(0, Math.ceil(values.length * fraction) - 1)];
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const median = values => { const ordered = sort(values), k = Math.floor(ordered.length / 2); return ordered.length % 2 ? ordered[k] : (ordered[k - 1] + ordered[k]) / 2; };
const distribution = values => ({ n: values.length, values, sorted: sort(values), minimum: Math.min(...values), maximum: Math.max(...values),
  nearestRankP50: quantile(values, .5), nearestRankP95: quantile(values, .95), conventionalMedian: median(values),
  lowerMiddle: sort(values)[Math.floor((values.length - 1) / 2)], upperMiddle: sort(values)[Math.floor(values.length / 2)], mean: mean(values) });

function audit(records) {
  const checks = [];
  const check = (name, passed, detail = '') => checks.push({ name, passed: Boolean(passed), detail });
  const staticReport = records.static, labels = ['A1', 'B1', 'A2', 'B2', 'B3', 'A3'], reference = records.A1;
  const expectedBuildSuffix = '/assets/engine-CgG8JVuq.js';
  const fixed = { pose: [1.7, 4.599999999999999, 15.5], target: [1.3, 2.4, -1.2], fov: 43,
    quality: .72, canvas: [390, 318], sceneBufferRecorded: [312.75137636228993, 254.59916731992664],
    draws: 291, triangles: 1028623, points: 560, textures: 32, pointLightsVisible: 23 };
  const sourceFields = ['pixels', 'sceneBuffer', 'draws', 'triangles', 'points', 'textures', 'programs', 'quality', 'lowDetail',
    'geometryIdentityMatched', 'hidden', 'elapsed', 'toneMapping', 'toneMappingExposure', 'outputColorSpace',
    'defaultFramebufferAtSubmissionEnd', 'currentViewportPixels', 'pointLightsVisible', 'phase', 'cpuSubmissionMs', 'atMs'];
  const candidateRuns = [], baselineRuns = [], runSummaries = [];
  for (const label of labels) {
    const r = records[label], isCandidate = label.startsWith('B'), values = r.samples.map(sample => sample.intervalMs);
    const samples = r.samples, submissions = r.submissions, meta = distribution(values);
    check(`${label}.complete`, r.running === false && r.done === true && r.stage === 'done' && r.ok !== false);
    check(`${label}.same-build-session`, eq(r.build, reference.build) && r.build.length === 1 && r.build[0].endsWith(expectedBuildSuffix) &&
      r.browserSession === reference.browserSession && r.browserTab === reference.browserTab);
    check(`${label}.pose-budget`, eq(r.fixedPose, fixed.pose) && eq(r.fixedTarget, fixed.target) && r.fov === fixed.fov &&
      r.quality === fixed.quality && eq(r.originalPixels, fixed.canvas) && eq(r.originalSceneBuffer, fixed.sceneBufferRecorded));
    check(`${label}.same-pipeline`, r.variant === 'baseline' && r.variantSource === '原engine完整composer链路。' && r.directOutputTransform === null &&
      r.shadowEnabled === false && eq(r.enabledPasses, reference.enabledPasses) && eq(r.framebufferAttributes, reference.framebufferAttributes) &&
      r.sceneTargetSamples === reference.sceneTargetSamples && r.sceneTargetType === reference.sceneTargetType && r.sceneTargetColorSpace === reference.sceneTargetColorSpace &&
      eq(r.originalRendererState, reference.originalRendererState));
    check(`${label}.complete-formal-six`, samples.length === 6 && submissions.length === 7 && r.maximumIntervals === 6 &&
      r.requestedWarmupFrames === 0 && r.warmupSubmissions === 0 && submissions.every((entry, i) => entry.submission === i + 1 && entry.phase === 'formal'));
    check(`${label}.monotonic-and-finite`, submissions.every((entry, i) => Number.isFinite(entry.rafTimestampMs) && Number.isFinite(entry.atMs) &&
      Number.isFinite(entry.cpuSubmissionMs) && entry.cpuSubmissionMs >= 0 && Number.isFinite(entry.elapsed) &&
      (!i || entry.rafTimestampMs > submissions[i - 1].rafTimestampMs && entry.atMs >= submissions[i - 1].atMs && entry.elapsed >= submissions[i - 1].elapsed)));
    check(`${label}.intervals-from-actual-adjacent-submissions`, samples.every((sample, i) => {
      const from = submissions[i], to = submissions[i + 1];
      return sample.fromSubmission === from.submission && sample.toSubmission === to.submission && sample.submission === to.submission &&
        near(sample.previousRafTimestampMs, from.rafTimestampMs) && near(sample.rafTimestampMs, to.rafTimestampMs) &&
        near(sample.intervalMs, to.rafTimestampMs - from.rafTimestampMs) && sample.intervalMs > 0 &&
        near(sample.previousCpuSubmissionMs, from.cpuSubmissionMs) && sourceFields.every(key => eq(sample[key], to[key]));
    }));
    check(`${label}.every-submission-fixed-raster-and-visible`, submissions.every(entry => eq(entry.pixels, fixed.canvas) &&
      eq(entry.sceneBuffer, fixed.sceneBufferRecorded) && eq(entry.currentViewportPixels, [0, 0, ...fixed.canvas]) && entry.hidden === false &&
      entry.defaultFramebufferAtSubmissionEnd === true && entry.quality === fixed.quality && entry.lowDetail === false && entry.geometryIdentityMatched === true));
    check(`${label}.every-submission-same-scene-counts`, submissions.every(entry => entry.draws === fixed.draws && entry.triangles === fixed.triangles &&
      entry.points === fixed.points && entry.textures === fixed.textures && entry.pointLightsVisible === fixed.pointLightsVisible));
    check(`${label}.every-submission-same-output`, submissions.every(entry => entry.toneMapping === 4 && entry.toneMappingExposure === 1.04 && entry.outputColorSpace === 'srgb'));
    check(`${label}.recomputed-quantiles`, near(r.p50RafIntervalMs, meta.nearestRankP50) && near(r.p95RafIntervalMs, meta.nearestRankP95));
    check(`${label}.restored-and-bounded`, r.restored === true && r.rendererStateRestored === true && r.pausedAfter === true &&
      eq(r.frameRestoreFailures, []) && !r.restoreFailure && !r.restoreFailures?.length && !r.restoreStateFailures?.length &&
      !r.failure && !r.pauseFailure && r.stopReason === 'maximum-intervals' && r.requestedBudgetMs === 45000 && r.actualBudgetOverrunMs === 0 &&
      r.elapsedBeforeRestoreMs <= r.requestedBudgetMs && r.totalElapsedIncludingRestoreMs <= r.requestedBudgetMs);
    check(`${label}.program-count-identifies-variant`, submissions.every(entry => entry.programs === (isCandidate ? 142 : 141)));
    check(`${label}.representative-original-programs-stable`, eq(r.programEvidence, reference.programEvidence),
      '此处needles指隐藏的原材质30，不能当作候选shader；候选使用candidateStats自己的programId。');
    const stats = r.candidateStats;
    if (isCandidate) {
      check(`${label}.candidate-provenance`, r.staticNeedleCandidate === true && stats && stats.disposed === false &&
        stats.bufferBytes === 20996152 && near(stats.bufferMiB, stats.bufferBytes / 1024 / 1024) && stats.maximumGpuBufferBytes === 24 * 1024 * 1024 &&
        stats.bufferBytes <= stats.maximumGpuBufferBytes && stats.triangles === 177332 && stats.originalInstanceCount === 44333 && stats.syncCount >= 8 &&
        stats.addedRenderDraws === 0 && stats.addedTextures === 0 && stats.perFrameBufferWrites === 0 && stats.shaderHooksAdded === 0);
      check(`${label}.both-batch-layouts`, stats?.batches?.length === 2 && stats.batches.every((batch, i) =>
        batch.instances === [39900, 4433][i] && batch.triangles === batch.instances * 4 && batch.sourceVerticesPerInstance === 15 &&
        batch.referencedVerticesPerInstance === 10 && batch.vertices === batch.instances * 10 && batch.indices === batch.instances * 12 &&
        batch.indexBytes === [4, 2][i] && batch.bufferBytes === [19471200, 1524952][i] && batch.sourceMatrixVersion === 0 &&
        batch.opacity === 1 && batch.transparent === false && Number.isFinite(batch.programId)));
      check(`${label}.material-ownership-and-source-version`, stats?.batches?.length === 2 &&
        stats.batches[0].originalMaterialUuid === reference.programEvidence.find(item => item.name === 'needles').materialUuid &&
        stats.batches[0].originalMaterialVersion === 4 && stats.batches[0].materialUuid !== stats.batches[0].originalMaterialUuid &&
        stats.batches[0].materialVersion === 1 && stats.batches[0].vertexColors === true && stats.batches[0].ownsMaterial === true &&
        stats.batches[1].originalMaterialUuid === stats.batches[1].materialUuid && stats.batches[1].ownsMaterial === false &&
        stats.batches[1].vertexColors === false && stats.batches[1].originalMaterialVersion === 4);
      check(`${label}.disposal`, eq(r.candidateDisposal, { restored: true, conflicts: [], disposedGeometries: 2, disposedMaterials: 1 }) &&
        eq(r.originalNeedlesVisibleAfterDisposal, [true, true]));
      candidateRuns.push({ label, r, meta });
    } else {
      check(`${label}.baseline-no-candidate-stats-or-disposal`, !stats && !r.candidateDisposal &&
        (label === 'A1' || eq(r.originalNeedlesVisibleAfterDisposal, [true, true])));
      baselineRuns.push({ label, r, meta });
    }
    runSummaries.push({ label, role: isCandidate ? 'candidate' : 'baseline', startedUtc: r.startedUtc, finishedUtc: r.finishedUtc,
      distributionMs: meta, withoutFirstIntervalMs: distribution(values.slice(1)),
      cpuSubmissionMs: distribution(submissions.map(entry => entry.cpuSubmissionMs)),
      gameTimeRangeSeconds: [submissions[0].elapsed, submissions.at(-1).elapsed],
      totalElapsedIncludingRestoreMs: r.totalElapsedIncludingRestoreMs, rafSpanMs: values.reduce((sum, value) => sum + value, 0),
      rafSpanMinusWallMs: values.reduce((sum, value) => sum + value, 0) - r.totalElapsedIncludingRestoreMs,
      recordedCandidateFlag: r.staticNeedleCandidate ?? null, variantEvidence: { hasCandidateStats: Boolean(stats), programs: isCandidate ? 142 : 141,
        originalInstancesVisibleAfterDisposal: r.originalNeedlesVisibleAfterDisposal ?? null },
      constructionMs: stats?.constructionMs ?? null, candidateProgramIds: stats?.batches.map(batch => batch.programId) ?? [],
      disposal: r.candidateDisposal ?? null });
  }
  const chronological = labels.map(label => ({ label, start: Date.parse(records[label].startedUtc), end: Date.parse(records[label].finishedUtc) }));
  check('chronological-order-A1-B1-A2-B2-B3-A3', chronological.every((item, i) => Number.isFinite(item.start) && Number.isFinite(item.end) &&
    item.end >= item.start && (!i || item.start >= chronological[i - 1].end)));
  const idleGapsSeconds = chronological.slice(1).map((item, i) => ({ from: labels[i], to: item.label, seconds: (item.start - chronological[i].end) / 1000 }));
  check('last-four-ABBA', eq(labels.slice(-4).map(label => label[0]), ['A', 'B', 'B', 'A']));
  check('candidate-programs-distinct-installations', new Set(candidateRuns.map(run => run.r.candidateStats.batches[0].materialUuid)).size === 3 &&
    eq(candidateRuns.map(run => run.r.candidateStats.batches[0].programId), [147, 148, 149]));
  check('three-disposals-total-six-geometries-three-materials', candidateRuns.every(run => run.r.candidateDisposal.restored && !run.r.candidateDisposal.conflicts.length));
  const aValues = baselineRuns.flatMap(run => run.meta.values), bValues = candidateRuns.flatMap(run => run.meta.values);
  const abbaA = [records.A2, records.A3].flatMap(run => run.samples.map(sample => sample.intervalMs));
  const abbaB = [records.B2, records.B3].flatMap(run => run.samples.map(sample => sample.intervalMs));
  const contrast = (a, b) => ({ baselineMs: a, candidateMs: b, intervalRatio: a / b, intervalReductionPercent: (1 - b / a) * 100 });
  const pairs = [1, 2, 3].map(i => ({ pair: i, order: i === 3 ? 'B3→A3' : `A${i}→B${i}`,
    nearestRankP50: contrast(records[`A${i}`].p50RafIntervalMs, records[`B${i}`].p50RafIntervalMs),
    conventionalMedian: contrast(median(records[`A${i}`].samples.map(sample => sample.intervalMs)), median(records[`B${i}`].samples.map(sample => sample.intervalMs))),
    everyCandidateIntervalBelowEveryBaseline: Math.max(...records[`B${i}`].samples.map(sample => sample.intervalMs)) < Math.min(...records[`A${i}`].samples.map(sample => sample.intervalMs)) }));
  check('all-18-candidate-intervals-below-all-18-baseline-intervals', Math.max(...bValues) < Math.min(...aValues));
  const pictures = staticReport.pictures, pictureFields = ['pixels', 'position', 'target', 'fov', 'quality', 'calls', 'triangles', 'points', 'lines', 'textures'];
  check('static-same-build-session', eq(staticReport.build, reference.build) && staticReport.browserSession === reference.browserSession && staticReport.browserTab === reference.browserTab);
  check('static-complete-restored-no-shader-errors', staticReport.ok && staticReport.restored && eq(staticReport.shaderErrors, []) &&
    eq(staticReport.restoreFailures, []) && eq(staticReport.disposal, { restored: true, conflicts: [], disposedGeometries: 2, disposedMaterials: 1 }));
  check('static-recorded-same-pose-and-budget', pictures.length === 2 && pictures[0].enabled === false && pictures[1].enabled === true &&
    pictureFields.every(key => eq(pictures[0][key], pictures[1][key])) && eq(pictures[0].pixels, fixed.canvas) &&
    eq(pictures[0].position, fixed.pose) && eq(pictures[0].target, fixed.target) && pictures[0].calls === fixed.draws && pictures[0].triangles === fixed.triangles && pictures[0].textures === fixed.textures);
  check('static-same-rgba-hash-and-image-byte-count', pictures.length === 2 && pictures[0].rgbaHash === pictures[1].rgbaHash && pictures[0].bytes === pictures[1].bytes,
    '相同32位RGBA hash和JPEG字节数支持该镜位无差异，但未独立读取图片内容，不能证明逐像素或全部视角相同。');
  check('static-candidate-same-budget-and-provenance', staticReport.bundleSha256 === 'e4f82308085c9f309f25c3b4f6f5756e06a51819efeb0ddace644d6bad0dc1a4' &&
    pictures[1].candidateStats.bufferBytes === 20996152 && pictures[1].programs === pictures[0].programs + 1);
  const hardFailures = checks.filter(item => !item.passed), passed = hardFailures.length === 0;
  const metadataCorrections = [
    { issue: 'p50统计口径', correction: '脚本使用最近秩ceil(p*n)-1；六样本p50取排序第3个，即lowerMiddle，不能称上中位。报告同时提供通常中位数（第3/4均值）与upperMiddle；性能方向不依赖此口径。' },
    { issue: 'staticNeedleCandidate标记', affectedRuns: ['A2', 'A3'], correction: '两基线也为true；按明确组角色、candidateStats/Disposal缺失、程序141、原实例恢复为true分类，不依赖这个共同标记。' },
    { issue: '代表needles程序身份', correction: '六组programEvidence.needles仍指原材质program30。B组实际绿针clone程序147/148/149在candidateStats；不能将原program证据当候选shader。' },
    { issue: 'sceneBuffer小数', correction: '312.751×254.599是renderTarget对象的记录字段，不能称小数物理像素；所有组该字段一致，真实canvas记录为390×318。' },
    { issue: 'rAF span与wall time不同', correction: '两者时间原点和回调调度不同，B组span比诊断wall多约0.37至0.46秒；逐样本确实等于相邻rAF时间戳差。不得替换成CPU、计时器或GPU耗时。' },
  ];
  return { ok: passed, generatedUtc: new Date().toISOString(), auditScope: '仅独立读取指定7份证据并重算；不操作浏览器、不中断测试、不修改engine/候选/默认。',
    decision: passed ? '证据支持有条件采用software默认；须完成集成与新构建验证。' : '证据存在硬性不一致，修复或说明前不能据此采用默认。',
    checks: { count: checks.length, passedCount: checks.length - hardFailures.length, hardFailures, all: checks },
    recordedControls: { ...fixed, build: reference.build, browserSession: reference.browserSession, browserTab: reference.browserTab,
      toneMapping: 4, exposure: 1.04, colorSpace: 'srgb', shadowEnabled: false, enabledPasses: reference.enabledPasses },
    runOrder: labels, lastFourOrder: labels.slice(-4), idleGapsSeconds, runs: runSummaries, pairs,
    pooledDescriptive: { baseline: distribution(aValues), candidate: distribution(bValues),
      nearestRankP50Contrast: contrast(quantile(aValues, .5), quantile(bValues, .5)), conventionalMedianContrast: contrast(median(aValues), median(bValues)),
      meanContrast: contrast(mean(aValues), mean(bValues)), completeSeparation: { maximumCandidateMs: Math.max(...bValues), minimumBaselineMs: Math.min(...aValues) },
      limit: '36间隔来自同一次云端会话，帧及组间相关；合并仅描述，不当36次独立实验或给统计置信度。' },
    abba: { baseline: distribution(abbaA), candidate: distribution(abbaB),
      groupP50MeanContrast: contrast((records.A2.p50RafIntervalMs + records.A3.p50RafIntervalMs) / 2, (records.B2.p50RafIntervalMs + records.B3.p50RafIntervalMs) / 2),
      conventionalPooledMedianContrast: contrast(median(abbaA), median(abbaB)),
      baselineP50DriftPercent: (records.A3.p50RafIntervalMs / records.A2.p50RafIntervalMs - 1) * 100,
      candidateP50DriftPercent: (records.B3.p50RafIntervalMs / records.B2.p50RafIntervalMs - 1) * 100,
      limit: 'A2 B2 B3 A3反转后收益仍在，削弱简单单调顺序漂移解释；组间有暂停间隙且非随机化，不能排除所有云端负载变化。' },
    staticImageEvidence: { sameRecordedBudget: checks.find(item => item.name === 'static-recorded-same-pose-and-budget').passed,
      rgbaHash: pictures[0].rgbaHash, imageBytesEach: pictures[0].bytes,
      bundleSha256: staticReport.bundleSha256, pictures: pictures.map(picture => ({ name: picture.name, file: picture.file, bytes: picture.bytes,
        programs: picture.programs, rgbaHash: picture.rgbaHash })),
      limit: '一组单镜位静态图，未记录time字段、未在本审计读取JPEG。不是近景/透明散开/全部照片或原生硬件视觉验收。' },
    memoryAndLifecycle: { extraBufferBytes: 20996152, extraBufferMiB: 20996152 / 1024 / 1024,
      maximumExtraBufferBytes: 24 * 1024 * 1024, estimatedIncludingPreservedOriginalNeedleBuffersMiB: 23.18694305419922,
      constructionMs: candidateRuns.map(run => ({ group: run.label, milliseconds: run.r.candidateStats.constructionMs })),
      disposalRecords: candidateRuns.map(run => ({ group: run.label, ...run.r.candidateDisposal })),
      totalGeometriesDisposed: candidateRuns.reduce((sum, run) => sum + run.r.candidateDisposal.disposedGeometries, 0),
      totalMaterialsDisposed: candidateRuns.reduce((sum, run) => sum + run.r.candidateDisposal.disposedMaterials, 0),
      limits: '额外GPU预算为attribute/index估计，不含驱动副本/程序及临时上传；CPU typed arrays也约20MiB。卸载记录为dispose成功/原实例恢复，未做GPU内存完成计时。' },
    metadataCorrections,
    requiredAdoptionConditions: [
      { condition: '仅softwareRendering分支启用，硬件路径保持原实例；原4tri/位置/normal/color/UV和照片/其它树不变。', status: '集成代码待验收' },
      { condition: '构造在开始真实采样前单独记录，24MiB硬上限；失败原子撤销后回退原实例，避免丢针叶或崩溃。', status: '候选记录支持；默认构造失败路径待验收' },
      { condition: '实例矩阵/count/color保持静态；动态材质在Scene收集透明列表前同步，散开opacity/transparent与近景排序必须验收。', status: '本六组只有opacity=1；透明场景未覆盖' },
      { condition: '初始化/Scene回调/切场景/engine.dispose均只持有一份候选；释放2geometry/1owned material，保留原geometry/material；重入及异常无泄漏。', status: '临时三次卸载支持；engine生命周期待验收' },
      { condition: '完整npm test通过，再在接入雪/烟/雾的当前新构建验证software默认原composer、相同预算与恢复。', status: '测试状态和新构建不在本7份证据中，待负责人确认' },
      { condition: '新构建至少核对固定视图/近景与散开透明图、原50照片数量及资料引用；保存实际program及source/bundle SHA。', status: '仅Cg单镜位hash支持，六组未各自记录bundle SHA/照片检查' },
      { condition: '保留明确回退开关与原实例；初次上传/冷编译延迟单独记录。不得宣称native FPS、GPU唯一瓶颈或已流畅。', status: '所有组零暖场，B首interval2.67–2.87秒；稳态仍约1.5–1.6秒' },
    ],
    residualRisks: [
      '固定同一Cg/SwiftShader会话与镜位，不能推广到全部软件实现、分辨率或原生GPU。',
      'A1与B1间隔约14分钟，末四组也有暂停；ABBA减少顺序影响但不是随机化/并行负载控制。',
      '每组六interval，p95最近秩就是最大值，不能作可靠长期尾延迟保证；不删除B首个较慢interval。',
      'time/烟雪/风等继续推进，各组成live elapsed不同；只记录点灯数量，非逐帧相同光照/场景像素。',
      '临时Shader/材质已热、原renderer程序缓存与当前CSCP默认不同；新构建首次上传及效果组合仍需验收。',
      '候选每次新clone程序147/148/149，若默认反复重建或未释放会积累缓冲/程序；现有三个临时dispose并不证明所有生命周期。',
    ],
    conclusion: passed ? '同Cg完整composer下，三对方向一致、ABBA反转保持且所有候选interval低于所有基线，支持该软件环境的显著rAF间隔缩短。推荐完成上述默认集成条件后采用software路径；仍然不是nativeFPS或GPU服务时间结论。'
      : '存在硬性证据不一致；当前报告的分布仅供定位，不能据此采用software默认或宣称nativeFPS。' };
}

function selfCheck(records) {
  assert.equal(quantile([1, 2, 3, 4, 5, 6], .5), 3); assert.equal(median([1, 2, 3, 4, 5, 6]), 3.5);
  assert.equal(distribution([1, 2, 3, 4, 5, 6]).upperMiddle, 4);
  const raster = JSON.parse(JSON.stringify(records)); raster.B2.samples[0].textures = 33;
  assert.equal(audit(raster).ok, false, '应识别纹理预算/样本对应关系变化');
  const clock = JSON.parse(JSON.stringify(records)); clock.B3.samples[0].intervalMs += 1;
  assert.equal(audit(clock).ok, false, '应识别interval非真实时间戳差');
  const disposal = JSON.parse(JSON.stringify(records)); disposal.B1.candidateDisposal.disposedMaterials = 0;
  assert.equal(audit(disposal).ok, false, '应识别owned材质未释放');
  return { ok: true, quantileTerminologyChecked: true, injectedRasterMismatchDetected: true,
    injectedTimestampMismatchDetected: true, injectedDisposalMismatchDetected: true };
}

if (require.main === module) {
  const records = {}, fingerprints = [];
  for (const [label, name] of inputs) {
    const relative = `docs/exploration/${name}`, data = fs.readFileSync(path.join(root, relative));
    records[label] = JSON.parse(data); fingerprints.push({ label, file: relative, sha256: sha(data), bytes: data.byteLength });
  }
  const report = audit(records); report.inputs = fingerprints; report.selfVerification = selfCheck(records);
  report.inputsUnchangedDuringAudit = fingerprints.every(item => sha(fs.readFileSync(path.join(root, item.file))) === item.sha256);
  assert(report.inputsUnchangedDuringAudit, '审计期间输入变化，不能保存混合版本结论。');
  const output = path.join(root, 'docs/exploration/static-needle-evidence-independent.json');
  fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ok: report.ok, report: path.relative(root, output), checks: report.checks.count,
    hardFailures: report.checks.hardFailures, pairs: report.pairs, abba: report.abba.groupP50MeanContrast,
    decision: report.decision, selfVerification: report.selfVerification }, null, 2));
  if (!report.ok) process.exitCode = 1;
}
module.exports = { audit, distribution, quantile };
