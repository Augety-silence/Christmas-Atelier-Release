const fs = require('node:fs');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

const plain = value => JSON.parse(JSON.stringify(value));
const sha = path => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');

(async () => {
  const files = ['src/lib/scene/exterior/SmokeWispsCandidate.ts', 'src/lib/scene/exterior/SmokeWindTrajectory.ts',
    'src/lib/scene/chalet.ts', 'src/lib/scene/world.ts', 'src/lib/scene/landscape.ts'];
  const sources = Object.fromEntries(files.map(path => [path, sha(path)]));
  const { load } = await createSceneLoader();
  const wisps = load(files[0]);
  const trajectoryApi = load(files[1]), trajectory = trajectoryApi.sampleSmokeWindTrajectory;
  let sampleCalls = 0;
  trajectoryApi.sampleSmokeWindTrajectory = function(...args) { sampleCalls++; return trajectory.apply(this, args); };
  const giftsApi = load('src/lib/scene/GiftBoxes.ts'), RealGiftBoxes = giftsApi.GiftBoxes;
  giftsApi.GiftBoxes = class extends RealGiftBoxes { constructor() { super({ loadAssets: false }); } };
  const world = load('src/lib/scene/world.ts').createWorld();
  const smoke = world.chalet.root.getObjectByName('chalet-chimney-smoke'), puffs = [...smoke.children];
  assert.equal(puffs.length, 9);
  const resources = puffs.map(p => ({ material: p.material, geometry: p.geometry, map: p.material.map }));
  const snapshot = () => plain(puffs.map(p => ({ position: p.position.toArray(), scale: p.scale.toArray(),
    opacity: p.material.opacity, rotation: p.material.rotation, materialVersion: p.material.version,
    map: p.material.map.uuid })));

  // 实际world工厂上安装前后同时间；安装本身不更新形态。
  world.seek(3);
  const initial = snapshot(), originalUpdate = world.update, originalSeek = world.seek;
  const candidate = wisps.installSmokeWispsCandidate(world);
  const immediatelyInstalled = snapshot();
  assert.equal(candidate.stats().applicationCount, 0);
  assert(immediatelyInstalled.every((p, i) => p.scale.every((v, a) => v === initial[i].scale[a]) &&
    p.position.every((v, a) => v === initial[i].position[a]) && p.opacity === initial[i].opacity));
  assert(immediatelyInstalled.every((p, i) => p.map !== initial[i].map));
  const initialSampleCalls = sampleCalls;
  world.seek(3);
  const initialized = snapshot();
  assert.equal(sampleCalls - initialSampleCalls, 9);
  assert.equal(candidate.stats().applicationCount, 1);
  const initialChanges = initialized.map((p, i) => ({ index: i, opacity: p.opacity,
    beforeScale: immediatelyInstalled[i].scale, afterScale: p.scale,
    positionAndOpacityPreserved: p.opacity === initial[i].opacity && p.position.every((v, a) => v === initial[i].position[a]),
    scaleDelta: p.scale.map((v, a) => v - immediatelyInstalled[i].scale[a]) }));

  let textureMaxAlpha = 0;
  for (let i = 3; i < candidate.texture.image.data.length; i += 4)
    textureMaxAlpha = Math.max(textureMaxAlpha, candidate.texture.image.data[i] / 255);
  const alphaSlopePerSecond = textureMaxAlpha * .13 * Math.PI * .15;
  const formulaState = (phase, index) => {
    const q = phase * phase * (3 - 2 * phase), e = Math.sin(Math.PI * phase), s = .28 + phase * .9;
    return { scale: [s * (.64 + .15 * q + .025 * e * Math.sin(index * 1.71 + phase * 4.2)),
      s * (1.32 + .12 * q + .035 * e * Math.sin(index * 1.13 + phase * 3.1 + .4)), s],
      rotation: .09 * e * Math.sin(index * 1.57 + phase * 2.3) };
  };
  const resetLimits = Array.from({ length: 9 }, (_, index) => {
    const before = formulaState(1, index), after = formulaState(0, index);
    return { index, beforeScale: before.scale, afterScale: after.scale,
      scaleJump: after.scale.map((v, a) => v - before.scale[a]),
      rotationJump: after.rotation - before.rotation, effectiveAlphaLimitBothSides: 0 };
  });

  const boundaryCases = [], repeatedStates = new Map();
  let maxPositionOpacityError = 0, maxShapeFormulaError = 0, maxFrameSampleCalls = 0;
  const evaluate = (method, time) => {
    const calls = sampleCalls, applications = candidate.stats().applicationCount;
    world[method](time);
    assert.equal(sampleCalls - calls, 9, '真实world每次只保留9次默认烟采样');
    assert.equal(candidate.stats().applicationCount - applications, 1);
    maxFrameSampleCalls = Math.max(maxFrameSampleCalls, sampleCalls - calls);
    const state = snapshot();
    state.forEach((p, index) => {
      const base = trajectory(time, index, -1.7), expected = formulaState(base.phase, index);
      const positionOpacityError = Math.max(Math.abs(p.opacity - base.opacity),
        ...p.position.map((v, a) => Math.abs(v - [base.x, base.y, base.z][a])));
      const shapeError = Math.max(Math.abs(p.rotation - expected.rotation),
        ...p.scale.map((v, a) => Math.abs(v - expected.scale[a])));
      assert(positionOpacityError < 1e-12); assert(shapeError < 1e-12);
      maxPositionOpacityError = Math.max(maxPositionOpacityError, positionOpacityError);
      maxShapeFormulaError = Math.max(maxShapeFormulaError, shapeError);
      assert.equal(puffs[index].material, resources[index].material);
      assert.equal(puffs[index].geometry, resources[index].geometry);
      assert.equal(p.materialVersion, initial[index].materialVersion);
    });
    return state;
  };
  // 每个索引四个出生边界，跨近帧/毫秒/极小步长；较长边界约1e6秒。
  for (const cycle of [1, 27, 5400, 150000]) for (let index = 0; index < 9; index++) {
    const birth = (cycle - index / 9) / .15;
    for (const epsilon of [1 / 60, .001, .00001]) {
      const before = evaluate('seek', birth - epsilon)[index];
      const at = evaluate('seek', birth)[index];
      const after = evaluate('seek', birth + epsilon)[index];
      const phaseRoundoffAllowance = 8 * Number.EPSILON * Math.max(1, birth * .15);
      const alphaBound = textureMaxAlpha * .13 * Math.PI * (epsilon * .15 + phaseRoundoffAllowance);
      const measuredAlphaMax = textureMaxAlpha * Math.max(before.opacity, after.opacity);
      assert(measuredAlphaMax <= alphaBound + 1e-14);
      assert(textureMaxAlpha * at.opacity <= textureMaxAlpha * .13 * Math.PI * phaseRoundoffAllowance + 1e-14);
      boundaryCases.push({ index, cycle, birth, epsilon,
        before: { opacity: before.opacity, scale: before.scale, position: before.position, rotation: before.rotation },
        atOpacity: at.opacity,
        after: { opacity: after.opacity, scale: after.scale, position: after.position, rotation: after.rotation },
        measuredMaxEffectivePixelAlpha: measuredAlphaMax,
        effectivePixelAlphaBoundPerSide: alphaBound,
        fixedBoundedBackgroundSingleResetSpriteDifferenceBound: 2 * alphaBound,
        phaseRoundoffAllowance });
    }
  }

  const timeline = [0, 1 / 60, 3, 16, 180, 36000.123, 1e6 + .37, 1e9 + .123,
    16, 0, 1e9 + .123, 3, 36000.123, 180, 1 / 60, 1e6 + .37, 16];
  const timelineCases = timeline.map((time, index) => {
    const method = index % 2 ? 'seek' : 'update', state = evaluate(method, time), repeated = repeatedStates.has(time);
    if (repeated) assert.deepEqual(state, repeatedStates.get(time), '乱序重放相同时间逐项完全一致');
    else repeatedStates.set(time, state);
    const before = snapshot(), samples = sampleCalls;
    candidate.apply(time);
    assert.deepEqual(snapshot(), before, '重复apply不累积尺度或旋转');
    assert.equal(sampleCalls, samples, 'apply不额外采样轨迹或改写位置');
    return { time, method, finite: state.every(p => [...p.position, ...p.scale, p.opacity, p.rotation].every(Number.isFinite)),
      repeatedStateExactlyEqual: repeated ? true : null, repeatedApplyExactlyEqual: true };
  });
  assert(timelineCases.every(p => p.finite));
  world.chalet.setBurning(false); evaluate('update', 3); assert.equal(smoke.visible, false);
  world.chalet.setBurning(true); assert.equal(smoke.visible, true);
  const textureVersion = candidate.texture.version;
  assert.equal(textureVersion, 1);
  const disposal = plain(candidate.dispose());
  assert.equal(disposal.restored, true); assert.equal(world.update, originalUpdate); assert.equal(world.seek, originalSeek);
  assert(puffs.every((p, i) => p.material.map === resources[i].map));
  for (const [path, digest] of Object.entries(sources)) assert.equal(sha(path), digest, '审核期间生产及候选源码没有改变');
  trajectoryApi.sampleSmokeWindTrajectory = trajectory;

  const report = { schemaVersion: 1, recordedUtc: new Date().toISOString(), ok: true,
    scope: '独立CPU专项：当前真实createWorld/createChalet工厂和候选模块，浏览器画布以scene-test-loader替代，仅检查实际对象状态及数学边界，不运行浏览器、GPU或视频。未修改生产及候选。',
    sourceHashes: sources,
    decision: { cpuContinuityAcceptedAfterInitialization: true, mathematicalAlphaWeightedResetContinuity: true,
      firstFrameInitializationGapObserved: true, motionVideoProven: false,
      conclusion: '尺度和位置回收确有有限跳变，原opacity在边界趋零，有限纹理alpha使单个回收Sprite的混色贡献连续趋零。真实world跨全部9出生边界检查通过，长时间与乱序回放确定；安装立即换map但applicationCount仍0，首个world更新前尺度尚为旧形态，必须在第一次候选渲染前初始化当前时间。',
      firstFrameAction: '已运行的world可在安装后、渲染前执行world.seek(currentTime)以同步轨迹和形态；仅apply适合已有当前轨迹状态。新工厂应先从world入口初始化时间，避免默认9团0.13 opacity初始状态直接渲染。' },
    firstFrame: { time: 3, applicationCountImmediatelyAfterInstall: 0,
      mapChangedImmediately: true, scalePositionOpacityUnchangedImmediately: true,
      firstSeekSampleCalls: 9, applicationCountAfterFirstSeek: 1, changes: initialChanges,
      limit: '证明潜在一次形态初始化差异；没有拍摄夹在install与seek之间的实际帧，也不宣称现有A/B入口发生首帧闪烁。' },
    math: { textureMaximumNormalizedAlpha: textureMaxAlpha, opacity: '0.13*sin(pi*phase)',
      phaseRatePerSecond: .15, cycleSeconds: 1 / .15,
      effectiveAlphaSlopeUpperBoundNearBirthPerSecond: alphaSlopePerSecond,
      perSideBound: 'textureMaxAlpha * 0.13 * pi * 0.15 * abs(dt)，另加浮点相位舍入界',
      oneSixtiethSecondEffectiveAlphaBoundPerSideIgnoringRoundoff: alphaSlopePerSecond / 60,
      mathematicalLimit: 'phase→1−或0+时opacity→0，texture alpha有限、scale有限，因此单回收烟片混色贡献→0；rotation偏移两端也→0。scale与position本身不连续，不能称连续几何或连续导数。',
      compositingLimit: '2×alpha界仅针对固定背景、有限[0,1]线性RGB下单个回收Sprite的常规alpha混合差；不是屏幕最终8bit、bloom或动态整帧像素差保证。',
      resetLimits },
    boundaryAudit: { uniqueBirthBoundaries: 36, indexes: 9, epsilonCasesPerBoundary: 3,
      sampledBoundaryCases: boundaryCases.length, sampledWorldFrames: boundaryCases.length * 3,
      maximumMeasuredEffectivePixelAlpha: Math.max(...boundaryCases.map(p => p.measuredMaxEffectivePixelAlpha)),
      maximumAtBoundaryOpacity: Math.max(...boundaryCases.map(p => p.atOpacity)), cases: boundaryCases },
    timelineAudit: { timeRangeSeconds: [0, 1e9 + .123], cases: timelineCases,
      unboundedTimeClaim: false, limit: '仅这些有限时间点；极大时间会丢失浮点相位精度，不宣称任意Number有限时间的精细连续性。' },
    actualWorldStateAudit: { maxPositionOpacityError, maxShapeFormulaError, maximumSampleCallsPerWorldInvocation: maxFrameSampleCalls,
      positionAndOpacityPreserved: true, materialIdentityGeometryVersionPreserved: true,
      textureVersion, burningSwitchPreserved: true, disposal },
    limitations: ['CPU状态和alpha极限不是实际视频、GPU帧时或透明排序验收。',
      '回收点带来opacity导数方向改变与形态重置，没有宣称C1连续。',
      '非回收年龄中的共享纹理重复感、侧视billboard朝向和连续风运动仍需实际画面判断。',
      '9000作者shape样本未作为本次独立运动视频证据。'] };
  const path = 'docs/exploration/smoke-wisps-continuity-independent.json';
  fs.writeFileSync(path, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ path, ok: report.ok, decision: report.decision, math: { textureMaxAlpha,
    alphaSlopePerSecond, sixtyHzPerSide: alphaSlopePerSecond / 60 }, boundaryCases: boundaryCases.length,
    worldFrames: boundaryCases.length * 3, timelineCases: timelineCases.length, maxPositionOpacityError, maxShapeFormulaError }));
})().catch(error => { console.error(error); process.exitCode = 1; });
