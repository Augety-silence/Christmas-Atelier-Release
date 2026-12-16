const fs = require('node:fs'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const plain = value => JSON.parse(JSON.stringify(value));
const sha = path => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');

(async () => {
  const files = ['src/lib/scene/chalet.ts', 'src/lib/scene/world.ts', 'src/lib/scene/landscape.ts',
    'src/lib/scene/exterior/SmokeWindTrajectory.ts', 'src/lib/scene/cpuAtmosphere.ts', 'src/lib/scene/chaletJoinery.ts'];
  const sourceHashes = Object.fromEntries(files.map(path => [path, sha(path)]));
  const chaletText = fs.readFileSync(files[0], 'utf8');
  assert(chaletText.includes('sampleSmokeWindTrajectory(time, i, chimneyX)'));
  assert(!/install(?:World)?SmokeWindTrajectory/.test(chaletText), '当前工厂直接采样，不通过临时adapter');
  const { load } = await createSceneLoader();
  const smokeApi = load('src/lib/scene/exterior/SmokeWindTrajectory.ts');
  const actualSample = smokeApi.sampleSmokeWindTrajectory;
  let sampleCalls = 0;
  // 只在当前Node进程的模块导出中加计数，仍调用未修改的真实sample。
  smokeApi.sampleSmokeWindTrajectory = function(...args) { sampleCalls++; return actualSample.apply(this, args); };
  const giftApi = load('src/lib/scene/GiftBoxes.ts'), ActualGiftBoxes = giftApi.GiftBoxes;
  giftApi.GiftBoxes = class extends ActualGiftBoxes { constructor() { super({ loadAssets: false }); } };
  const candleApi = load('src/lib/scene/props/Candle.ts'), actualCreateCandle = candleApi.createCandle;
  const candleCalls = [];
  candleApi.createCandle = function(...args) {
    const candle = actualCreateCandle.apply(this, args), index = candleCalls.length, update = candle.update;
    candleCalls.push(0);
    candle.update = function(...values) { candleCalls[index]++; return update.apply(this, values); };
    return candle;
  };
  const landscapeApi = load('src/lib/scene/landscape.ts'), actualCreateLandscape = landscapeApi.createLandscape;
  let landscape;
  landscapeApi.createLandscape = function(...args) { landscape = actualCreateLandscape.apply(this, args); return landscape; };
  const world = load('src/lib/scene/world.ts').createWorld(), chalet = world.chalet;
  assert.equal(landscape.update, chalet.update, '真实landscape捕获当前生产工厂更新函数');
  assert.equal(candleCalls.length, 2);
  const methods = { worldUpdate: world.update, worldSeek: world.seek, chaletUpdate: chalet.update, landscapeUpdate: landscape.update };
  const puffs = [...chalet.root.getObjectByName('chalet-chimney-smoke').children];
  assert.equal(puffs.length, 9);
  let positionWrites = 0;
  const originalPositionSet = puffs.map(puff => puff.position.set);
  puffs.forEach((puff, index) => {
    puff.position.set = function(...args) { positionWrites++; return originalPositionSet[index].apply(this, args); };
  });
  const originalResources = puffs.map(p => ({ material: p.material, geometry: p.geometry, map: p.material.map }));
  const snapshot = () => plain(puffs.map(p => ({ position: p.position.toArray(), scale: p.scale.toArray(), opacity: p.material.opacity })));
  let giftCalls = 0;
  const actualGiftUpdate = world.gifts.update;
  world.gifts.update = function(...args) { giftCalls++; return actualGiftUpdate.apply(this, args); };
  const counterSnapshot = () => ({ samples: sampleCalls, writes: positionWrites, candles: [...candleCalls], gifts: giftCalls });
  const counterDelta = before => ({ sampleCalls: sampleCalls - before.samples, puffPositionWrites: positionWrites - before.writes,
    candleUpdates: candleCalls.map((value, index) => value - before.candles[index]), giftUpdates: giftCalls - before.gifts });
  const assertDefaultCounts = (before, method) => {
    const delta = counterDelta(before);
    assert.equal(delta.sampleCalls, 9, '默认world路径每帧恰好更新9团，不重复烟采样');
    assert.equal(delta.puffPositionWrites, 9, '默认world路径每帧恰好写入9团位置');
    assert.deepEqual(delta.candleUpdates, [1, 1], '每盏真实蜡烛仅更新一次');
    assert.equal(delta.giftUpdates, method === 'update' ? 1 : 0);
    return delta;
  };
  const initialRoof = chalet.root.getObjectByName('chalet-roof-snow');
  const currentRoofTriangles = (initialRoof.geometry.index?.count ?? initialRoof.geometry.attributes.position.count) / 3;
  assert.equal(currentRoofTriangles, 8882, '当前真实工厂采用已验v2宏观雪积且保留v3屋檐');
  const timeline = [['seek', 2.375], ['update', 11.125], ['update', 4.75], ['seek', 2.375],
    ['update', 11.125], ['seek', 4.75], ['seek', 0], ['update', 0], ['seek', 2.375]];
  const frames = new Map(), pathCases = [];
  let maximumSampleStateError = 0;
  for (const [method, time] of timeline) {
    const before = counterSnapshot(); world[method](time); const state = snapshot();
    const counters = assertDefaultCounts(before, method);
    let frameError = 0;
    state.forEach((puff, index) => {
      const expected = actualSample(time, index, -1.7);
      frameError = Math.max(frameError, ...puff.position.map((value, axis) => Math.abs(value - [expected.x, expected.y, expected.z][axis])),
        Math.abs(puff.scale[2] - expected.scale), Math.abs(puff.opacity - expected.opacity));
    });
    assert(frameError < 1e-12); maximumSampleStateError = Math.max(maximumSampleStateError, frameError);
    const repeated = frames.has(time); if (repeated) assert.deepEqual(state, frames.get(time)); else frames.set(time, state);
    pathCases.push({ method, time, ...counters, maximumSampleStateError: frameError, repeatedStateExactlyEqual: repeated ? true : null });
  }
  const derivativeTimes = [.37, 3.17, 8.41, 16.29, 31.07, 180.33, 36000.123];
  const derivativeCases = [], h = .0001;
  for (const time of derivativeTimes) {
    const beforeMinus = counterSnapshot(); world.seek(time - h); const minus = snapshot(); assertDefaultCounts(beforeMinus, 'seek');
    const beforePlus = counterSnapshot(); world.seek(time + h); const plus = snapshot(); assertDefaultCounts(beforePlus, 'seek');
    for (let index = 0; index < 9; index++) {
      const phase = (time * .15 + index / 9) % 1;
      assert(phase > h * .15 && phase < 1 - h * .15, '本次速度检查避开回收边界');
      const numeric = { x: (plus[index].position[0] - minus[index].position[0]) / (2 * h),
        y: (plus[index].position[1] - minus[index].position[1]) / (2 * h),
        z: (plus[index].position[2] - minus[index].position[2]) / (2 * h),
        scale: (plus[index].scale[2] - minus[index].scale[2]) / (2 * h),
        opacity: (plus[index].opacity - minus[index].opacity) / (2 * h) };
      const expected = { x: .45 * (.18 + Math.sin(time * .23) * .16) + .024 * Math.cos(phase * 2 + index),
        y: .39, z: .03 + .45 * Math.sin(time * .19) * .06,
        scale: .135, opacity: .13 * Math.PI * .15 * Math.cos(Math.PI * phase) };
      const errors = Object.fromEntries(Object.keys(expected).map(key => [key, Math.abs(numeric[key] - expected[key])]));
      assert(Math.max(...Object.values(errors)) < 1e-6, '真实world默认烟速度符合当前风与原包络，不含旧windDerivative×age附加项');
      derivativeCases.push({ time, index, phase, numeric, expected, errors });
    }
  }
  const invalidInputs = [NaN, Infinity, -Infinity, -1, undefined, null, '3'];
  const stable = snapshot(), invalidChaletCases = [];
  for (const time of invalidInputs) {
    const before = counterSnapshot(); assert.throws(() => chalet.update(time), /有限非负时间/);
    assert.deepEqual(snapshot(), stable);
    const delta = counterDelta(before);
    assert.equal(delta.sampleCalls, 1, '第一团验证时间即拒绝，未写入任何烟团');
    assert.equal(delta.puffPositionWrites, 0);
    assert.deepEqual(delta.candleUpdates, [0, 0]); assert.equal(delta.giftUpdates, 0);
    invalidChaletCases.push({ input: String(time), rejectedBeforePuffMutation: true, ...delta });
  }
  // 单独测临时adapter的this绑定，不把其重复烟采样当作默认路径。
  const actualChaletUpdate = chalet.update, originalDescriptor = Object.getOwnPropertyDescriptor(chalet, 'update');
  let receiverChecks = 0;
  const thisDependentUpdate = function(time) {
    assert(this === chalet, '接管必须以真实chalet为this');
    assert.equal(this.root.getObjectByName('chalet-chimney-smoke').children[0], puffs[0]);
    receiverChecks++; actualChaletUpdate(time);
  };
  chalet.update = thisDependentUpdate;
  const adapterBefore = snapshot(), adapter = smokeApi.installWorldSmokeWindTrajectory(world, -1.7), adapterThisCases = [];
  try {
    for (const [method, time] of [['seek', 6.125], ['update', 9.375]]) {
      const before = counterSnapshot(), checks = receiverChecks;
      world[method](time);
      const delta = counterDelta(before);
      assert.equal(receiverChecks - checks, 1, '有this依赖的真实工厂委托确实执行');
      assert.equal(delta.sampleCalls, 18, '导出sample计数覆盖两次真实工厂更新；adapter内闭包sample不会经过导出计数');
      assert.equal(delta.puffPositionWrites, 27, '真实world烟9次、原chalet委托9次、候选烟9次均实际写入位置');
      assert.deepEqual(delta.candleUpdates, [1, 1]); assert.equal(delta.giftUpdates, method === 'update' ? 1 : 0);
      adapterThisCases.push({ method, time, ...delta, actualChaletReceiverCheckCalls: receiverChecks - checks });
    }
  } finally { adapter.dispose(); }
  assert.equal(chalet.update, thisDependentUpdate); assert.deepEqual(snapshot(), adapterBefore);
  assert.equal(world.update, methods.worldUpdate); assert.equal(world.seek, methods.worldSeek);
  const direct = smokeApi.installSmokeWindTrajectory(chalet, -1.7);
  let negativeUnboundReceiverRejected = false;
  try {
    const before = snapshot(); assert.throws(() => direct.update(9.375), /接管必须以真实chalet为this/);
    negativeUnboundReceiverRejected = true; assert.deepEqual(snapshot(), before);
    direct.update.call(chalet, 9.375);
  } finally { direct.dispose(); }
  Object.defineProperty(chalet, 'update', originalDescriptor);
  assert.equal(chalet.update, actualChaletUpdate);
  const finalCounters = counterSnapshot(); world.seek(2.375); assertDefaultCounts(finalCounters, 'seek');
  assert.deepEqual(snapshot(), frames.get(2.375), '临时adapter验收后默认world路径仍确定回放');
  assert.equal(world.update, methods.worldUpdate); assert.equal(world.seek, methods.worldSeek);
  assert.equal(chalet.update, methods.chaletUpdate); assert.equal(landscape.update, methods.landscapeUpdate);
  assert(puffs.every((p, index) => p.material === originalResources[index].material && p.geometry === originalResources[index].geometry && p.material.map === originalResources[index].map));
  for (const [path, digest] of Object.entries(sourceHashes)) assert.equal(sha(path), digest, '当前源码在独立audit期间保持同版');
  smokeApi.sampleSmokeWindTrajectory = actualSample;
  puffs.forEach((puff, index) => { puff.position.set = originalPositionSet[index]; });
  const sampleStart = fs.readFileSync('src/lib/scene/exterior/SmokeWindTrajectory.ts', 'utf8').indexOf('export function sampleSmokeWindTrajectory');
  const sampleEnd = fs.readFileSync('src/lib/scene/exterior/SmokeWindTrajectory.ts', 'utf8').indexOf('/** 可恢复的临时安装');
  const sampleFunctionSha256 = crypto.createHash('sha256').update(fs.readFileSync('src/lib/scene/exterior/SmokeWindTrajectory.ts', 'utf8').slice(sampleStart, sampleEnd)).digest('hex');
  const parentReportPath = 'docs/exploration/smoke-production-path.json';
  const parentReport = JSON.parse(fs.readFileSync(parentReportPath));
  const parentEvidenceMatchesCurrentSources = Object.entries(parentReport.sourceHashes).every(([path, digest]) => sourceHashes[path] === digest);
  const report = {
    schemaVersion: 1, recordedUtc: new Date().toISOString(), ok: true,
    scope: '独立执行当前真实createWorld/createLandscape/createChalet默认路径。仅关闭礼盒异步资源下载，在进程内给真实sample/蜡烛/礼盒委托加调用计数；不改工厂、root已有测试或生产文件。不重复4000中点积分。',
    decision: '当前直接sample生产接入通过：默认update与seek每次各9团采样、两盏蜡烛各一次，礼盒仅update推进；逆序与重复时间烟状态确定。真实world状态的63个非回收点速度检查通过，非法chalet输入不写烟状态。新adapter this绑定另用有this依赖的真实工厂委托及错误receiver负例通过。',
    sourceHashes, sampleFunctionSha256, currentFactoryHasNoInstaller: true,
    realLandscapeCapturesCurrentFactoryUpdate: true, currentFactoryRoofTriangles: currentRoofTriangles,
    pathCases, maximumSampleStateError, deterministicReplayAcrossSeekUpdateAndBackwardTime: true,
    defaultSmokeSamplesPerWorldCall: 9, defaultCandleUpdatesPerWorldCall: [1, 1], defaultGiftUpdates: { seek: 0, update: 1 },
    derivativeCheck: { method: '实际world.seek(time±0.0001)读取九团状态，独立按风速度/原颤动与包络计算导数；避开回收边界。',
      samples: derivativeCases.length, times: derivativeTimes, midpointIntegralRepeated: false,
      maximumHorizontalDerivativeError: Math.max(...derivativeCases.flatMap(c => [c.errors.x, c.errors.z])),
      maximumEnvelopeDerivativeError: Math.max(...derivativeCases.flatMap(c => [c.errors.y, c.errors.scale, c.errors.opacity])),
      cases: derivativeCases, limits: 'CPU双精度与有限差分，在选定非回收点有效，不证明跨回收边界的连续视觉。' },
    invalidChaletCases,
    currentAdapterThisBinding: { moduleSha256: sourceHashes['src/lib/scene/exterior/SmokeWindTrajectory.ts'],
      method: '将真实工厂update委托放入依赖this.root且要求this===chalet的函数，真实world闭包仍执行原生产工厂；当前adapter随后必须正确调用该函数。',
      cases: adapterThisCases, negativeUnboundInstallerReceiverRejected: negativeUnboundReceiverRejected,
      directCallWithChaletReceiverPassed: true, adapterDisposeRestoresFunctionsAndPuffState: true,
      defaultPathAfterAdapterStillNineSamples: true,
      interpretation: '临时adapter每次实际写27团位置：两次真实工厂更新各9次，候选提交9次；导出sample计数只覆盖前18次，候选内部闭包采样不经过该导出计数。默认生产每次仅9次采样/位置写入。两路径均不重复蜡烛或礼盒更新。this依赖是测试委托加在真实工厂上的约束，当前工厂本身是捕获闭包的arrow。' },
    originalSpriteMaterialGeometryMapIdentity: true, originalWorldAndLandscapeFunctionIdentitiesRestored: true,
    parentMidpointEvidence: { path: parentReportPath, sha256: sha(parentReportPath), matchesCurrentSources: parentEvidenceMatchesCurrentSources,
      independentMidpointStepsPerPuff: parentReport.independentMidpointStepsPerPuff, maximumHorizontalError: parentReport.maximumHorizontalError,
      interpretation: '父代理的独立中点积分作为已有另一项证据引用；本audit不重跑或改写。' },
    historicalEvidenceBoundary: '旧候选tests使用smoke-legacy-fixture的接入前工厂；旧八图为962373 QA adapter。它们没有被改写为当前f1c0fa工厂/be826b模块的默认生产或新构建实图。',
    script: { path: 'scripts/audit-smoke-production-independent.cjs', sha256: sha('scripts/audit-smoke-production-independent.cjs') },
    limits: ['未操作浏览器，没有当前生产构建的图像、连续视频、GPU计时或FPS证明。',
      '非法输入检查针对chalet烟状态与本audit计数，不声称任意world依赖的全域事务原子性。',
      '临时adapter的有this委托是接管契约测试，生产默认接入未使用adapter。']
  };
  const path = 'docs/exploration/smoke-production-independent.json';
  fs.writeFileSync(path, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ok: true, path, sourceHashes, defaultSmokeSamplesPerWorldCall: 9, derivativeSamples: derivativeCases.length,
    maximumHorizontalDerivativeError: report.derivativeCheck.maximumHorizontalDerivativeError,
    maximumEnvelopeDerivativeError: report.derivativeCheck.maximumEnvelopeDerivativeError,
    adapterThisBindingPassed: true, parentEvidenceMatchesCurrentSources }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
