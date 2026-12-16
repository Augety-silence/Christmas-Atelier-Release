const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const plain = value => JSON.parse(JSON.stringify(value));
const sha = path => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
(async () => {
  const { load, THREE } = await createSceneLoader();
  require('./smoke-legacy-fixture.cjs').loadLegacySmokeChalet(load);
  const source = 'src/lib/scene/exterior/SmokeWindTrajectory.ts';
  const { installWorldSmokeWindTrajectory: install, installSmokeWindTrajectory: installSmoke, sampleSmokeWindTrajectory: sample } = load(source);
  const history = { firstFailure: sha('docs/exploration/smoke-world-adapter-first-qa.json'), oldFormulaAudit: sha('docs/exploration/smoke-wind-trajectory-cross-audit.json') };
  const { GiftBoxes } = load('src/lib/scene/GiftBoxes.ts');
  class OfflineGiftBoxes extends GiftBoxes { constructor() { super({ loadAssets: false }); } }
  const landscapeApi = load('src/lib/scene/landscape.ts'), candleApi = load('src/lib/scene/props/Candle.ts');
  let capturedLandscape;
  const candleCalls = [], worldApi = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/world.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: worldApi, window: { matchMedia: () => ({ matches: false }) },
    require: name => name === 'three' ? THREE : name === './GiftBoxes' ? { GiftBoxes: OfflineGiftBoxes }
      : name === './landscape' ? { ...landscapeApi, createLandscape() { capturedLandscape = landscapeApi.createLandscape(); return capturedLandscape; } }
      : name === './props/Candle' ? { ...candleApi, createCandle(options) {
        const c = candleApi.createCandle(options), update = c.update, index = candleCalls.length; candleCalls.push(0);
        c.update = (...args) => { candleCalls[index]++; return update(...args); }; return c;
      } } : load(`src/lib/scene/${name.slice(2)}.ts`) });
  const world = worldApi.createWorld(), chalet = world.chalet, firstLandscape = capturedLandscape;
  const smoke = chalet.root.getObjectByName('chalet-chimney-smoke'), puffs = [...smoke.children];
  assert.equal(puffs.length, 9); assert.equal(capturedLandscape.update, chalet.update);
  assert.equal(candleCalls.length, 2);
  const snapshot = () => plain(puffs.map(p => ({ position: p.position.toArray(), scale: p.scale.toArray(), opacity: p.material.opacity })));
  const expected = (time, chimneyX = -1.7) => Array.from({ length: 9 }, (_, index) => {
    const p = sample(time, index, chimneyX); return { position: [p.x, p.y, p.z], scale: [p.scale, p.scale, p.scale], opacity: p.opacity };
  });
  const error = (a, b) => Math.max(...a.flatMap((p, i) => [...p.position.map((x, j) => Math.abs(x - b[i].position[j])),
    ...p.scale.map((x, j) => Math.abs(x - b[i].scale[j])), Math.abs(p.opacity - b[i].opacity)]));
  const descriptors = { update: Object.getOwnPropertyDescriptor(world, 'update'), seek: Object.getOwnPropertyDescriptor(world, 'seek'),
    chalet: Object.getOwnPropertyDescriptor(chalet, 'update') };
  const original = { update: world.update, seek: world.seek, chalet: chalet.update };
  const giftDescriptor = Object.getOwnPropertyDescriptor(world.gifts, 'update'), giftUpdate = world.gifts.update;
  let giftCalls = 0;
  world.gifts.update = function(...args) { giftCalls++; return giftUpdate.apply(this, args); };
  const resources = puffs.map(p => ({ material: p.material, map: p.material.map, geometry: p.geometry }));
  const reset = () => {
    Object.defineProperty(world, 'update', descriptors.update); Object.defineProperty(world, 'seek', descriptors.seek);
    Object.defineProperty(chalet, 'update', descriptors.chalet); world.seek(12);
  };
  const assertOriginalMethods = () => {
    assert.equal(world.update, original.update); assert.equal(world.seek, original.seek); assert.equal(chalet.update, original.chalet);
    assert.deepEqual(Object.getOwnPropertyDescriptor(world, 'update'), descriptors.update);
    assert.deepEqual(Object.getOwnPropertyDescriptor(world, 'seek'), descriptors.seek);
    assert.deepEqual(Object.getOwnPropertyDescriptor(chalet, 'update'), descriptors.chalet);
    assert.equal(firstLandscape.update, original.chalet, '真实landscape闭包保持原函数快照');
  };
  reset(); const before = snapshot(), installed = install(world, -1.7), sixCases = [], frames = new Map();
  for (const [method, time] of [['seek', 0], ['seek', 3], ['update', 8], ['seek', 16], ['seek', 3], ['update', 8]]) {
    const candles = [...candleCalls], gifts = giftCalls;
    world[method](time); const state = snapshot(), maximumError = error(state, expected(time)); assert(maximumError < 1e-12);
    const candleUpdates = candleCalls.map((value, i) => value - candles[i]); assert.deepEqual(candleUpdates, [1, 1]);
    const giftUpdates = giftCalls - gifts; assert.equal(giftUpdates, method === 'update' ? 1 : 0);
    if (frames.has(time)) assert.deepEqual(state, frames.get(time)); else frames.set(time, state);
    sixCases.push({ method, time, maximumError, candleUpdates, giftUpdates });
  }
  const invalidCases = [];
  for (const method of ['update', 'seek']) for (const time of [NaN, Infinity, -Infinity, -1]) {
    const stable = snapshot(), candles = [...candleCalls], gifts = giftCalls;
    assert.throws(() => world[method](time), /有限非负时间/); assert.deepEqual(snapshot(), stable);
    assert.deepEqual(candleCalls, candles); assert.equal(giftCalls, gifts); invalidCases.push({ method, time: String(time), rejectedBeforeWorldUpdate: true });
  }
  installed.dispose(); installed.dispose(); assertOriginalMethods(); assert.deepEqual(snapshot(), before);
  for (const chimneyX of [NaN, Infinity, undefined]) assert.throws(() => install(world, chimneyX), /原烟囱9个Sprite/);
  assertOriginalMethods();
  const exceptionCases = [];
  for (const method of ['update', 'seek']) {
    reset(); const stateBefore = snapshot(), failureOriginal = world[method], candles = [...candleCalls], gifts = giftCalls;
    const failing = function(time) { failureOriginal.call(this, time); throw new Error('injected-original-world-failure'); };
    world[method] = failing;
    const hook = install(world, -1.7);
    try { assert.throws(() => world[method](8), /injected-original-world-failure/); }
    finally { hook.dispose(); }
    assert.equal(world[method], failing); assert.equal(chalet.update, original.chalet); assert.deepEqual(snapshot(), stateBefore);
    assert.deepEqual(candleCalls.map((value, i) => value - candles[i]), [1, 1]); assert.equal(giftCalls - gifts, method === 'update' ? 1 : 0);
    exceptionCases.push({ method, kind: 'original-world-throws-after-real-work', callerFinallyRestored: true }); reset();
  }
  reset(); const renderBefore = snapshot(), rendering = install(world, -1.7);
  try { world.seek(16); assert.throws(() => { throw new Error('injected-render-failure'); }, /injected-render-failure/); }
  finally { rendering.dispose(); }
  assertOriginalMethods(); assert.deepEqual(snapshot(), renderBefore);
  exceptionCases.push({ kind: 'render-throws-after-real-seek', callerFinallyRestored: true });

  const thirdPartyCases = [];
  for (const replacement of ['update', 'seek', 'both', 'chalet']) {
    reset(); const hook = install(world, -1.7); world.seek(8);
    const foreign = () => {}, next = () => {};
    if (replacement === 'update' || replacement === 'both') world.update = foreign;
    if (replacement === 'seek' || replacement === 'both') world.seek = next;
    if (replacement === 'chalet') chalet.update = foreign;
    puffs[0].position.x += 1.25; const foreignState = snapshot();
    hook.dispose(); hook.dispose(); assert.deepEqual(snapshot(), foreignState, '第三方已有烟状态不能被dispose重置');
    if (replacement === 'update' || replacement === 'both') assert.equal(world.update, foreign); else assert.equal(world.update, original.update);
    if (replacement === 'seek' || replacement === 'both') assert.equal(world.seek, next); else assert.equal(world.seek, original.seek);
    if (replacement === 'chalet') assert.equal(chalet.update, foreign); else assert.equal(chalet.update, original.chalet);
    thirdPartyCases.push({ replacement, preservesForeignEntryAndState: true, ownWorldEntriesRestored: true }); reset();
  }

  // 新契约明确禁止同目标叠加，在任何状态写入前拒绝。
  const overlapCases = [];
  reset(); const overlapBefore = snapshot(), active = install(world, -1.7); world.seek(3);
  const activeDescriptors = { update: Object.getOwnPropertyDescriptor(world, 'update'), seek: Object.getOwnPropertyDescriptor(world, 'seek'),
    chalet: Object.getOwnPropertyDescriptor(chalet, 'update') }, activeState = snapshot();
  const alias = { ...world };
  for (const [name, action] of [
    ['same-world', () => install(world, 2.3)], ['same-smoke-via-direct-installer', () => installSmoke(chalet, 2.3)],
    ['different-world-object-shared-chalet', () => install(alias, 2.3)],
  ]) {
    const candles = [...candleCalls], gifts = giftCalls, aliasUpdate = alias.update, aliasSeek = alias.seek;
    assert.throws(action, /已有接管，必须先释放/);
    assert.deepEqual(snapshot(), activeState); assert.deepEqual(candleCalls, candles); assert.equal(giftCalls, gifts);
    assert.deepEqual(Object.getOwnPropertyDescriptor(world, 'update'), activeDescriptors.update);
    assert.deepEqual(Object.getOwnPropertyDescriptor(world, 'seek'), activeDescriptors.seek);
    assert.deepEqual(Object.getOwnPropertyDescriptor(chalet, 'update'), activeDescriptors.chalet);
    assert.equal(alias.update, aliasUpdate); assert.equal(alias.seek, aliasSeek);
    overlapCases.push({ name, rejectedBeforeMutation: true });
  }
  active.dispose(); active.dispose(); assertOriginalMethods(); assert.deepEqual(snapshot(), overlapBefore);
  const directOnly = installSmoke(chalet, -1.7), directState = snapshot(), directUpdate = chalet.update;
  assert.throws(() => install(world, -1.7), /已有接管，必须先释放/);
  assert.equal(world.update, original.update); assert.equal(world.seek, original.seek); assert.equal(chalet.update, directUpdate); assert.deepEqual(snapshot(), directState);
  overlapCases.push({ name: 'active-direct-smoke-rejects-world-adapter', rejectedBeforeMutation: true }); directOnly.dispose(); assertOriginalMethods();
  for (let i = 0; i < 3; i++) {
    const beforeReinstall = snapshot(), repeat = install(world, -1.7); world.seek(16); assert(error(snapshot(), expected(16)) < 1e-12);
    repeat.dispose(); assertOriginalMethods(); assert.deepEqual(snapshot(), beforeReinstall);
  }

  // 第三方捕获旧wrapper时，释放后只能转发旧源，不能重新提交已释放候选。
  const retiredWrapperCases = [];
  reset(); const legacy16 = (() => { original.chalet(16); return snapshot(); })(); reset();
  const captured = install(world, -1.7), dead = { update: world.update, seek: world.seek, chalet: chalet.update };
  world.seek(8);
  const forwardingUpdate = time => dead.update.call(world, time), forwardingSeek = time => dead.seek.call(world, time), forwardingChalet = time => dead.chalet.call(chalet, time);
  world.update = forwardingUpdate; world.seek = forwardingSeek; chalet.update = forwardingChalet;
  const ownedByThirdParty = snapshot(); captured.dispose(); captured.dispose(); assert.deepEqual(snapshot(), ownedByThirdParty);
  assert.equal(world.update, forwardingUpdate); assert.equal(world.seek, forwardingSeek); assert.equal(chalet.update, forwardingChalet);
  for (const method of ['update', 'seek', 'chalet']) {
    const candles = [...candleCalls], gifts = giftCalls;
    if (method === 'chalet') chalet.update(16); else world[method](16);
    assert.deepEqual(snapshot(), legacy16, '已释放wrapper只转发真实旧源');
    assert(error(snapshot(), expected(16)) > .01, '旧wrapper不能复活已释放候选');
    assert.deepEqual(candleCalls.map((value, i) => value - candles[i]), method === 'chalet' ? [0, 0] : [1, 1]);
    assert.equal(giftCalls - gifts, method === 'update' ? 1 : 0);
    retiredWrapperCases.push({ method, originalSourceOnly: true, candidateNotResurrected: true });
  }
  const beforeRetiredReinstall = snapshot(), afterRetired = install(world, 2.3); world.seek(8); assert(error(snapshot(), expected(8, 2.3)) < 1e-12);
  afterRetired.dispose(); assert.equal(world.update, forwardingUpdate); assert.equal(world.seek, forwardingSeek);
  assert.equal(chalet.update, forwardingChalet); assert.deepEqual(snapshot(), beforeRetiredReinstall); reset(); assertOriginalMethods();

  // 两个真实createWorld有独立烟源，允许同时接管，释放一个不影响另一个。
  const firstDistinctBefore = snapshot(), otherWorld = worldApi.createWorld(), otherChalet = otherWorld.chalet;
  const otherPuffs = [...otherChalet.root.getObjectByName('chalet-chimney-smoke').children];
  const otherSnapshot = () => plain(otherPuffs.map(p => ({ position: p.position.toArray(), scale: p.scale.toArray(), opacity: p.material.opacity })));
  const otherMethods = { update: otherWorld.update, seek: otherWorld.seek, chalet: otherChalet.update };
  otherWorld.seek(12); const otherBefore = otherSnapshot();
  const firstDistinct = install(world, -1.7), secondDistinct = install(otherWorld, 2.3);
  const firstCandles = [...candleCalls]; world.seek(8); assert(error(snapshot(), expected(8)) < 1e-12);
  assert.deepEqual(candleCalls.map((value, i) => value - firstCandles[i]), [1, 1, 0, 0]);
  const firstStable = snapshot(), secondCandles = [...candleCalls]; otherWorld.seek(3);
  assert(error(otherSnapshot(), expected(3, 2.3)) < 1e-12); assert.deepEqual(snapshot(), firstStable);
  assert.deepEqual(candleCalls.map((value, i) => value - secondCandles[i]), [0, 0, 1, 1]);
  firstDistinct.dispose(); assertOriginalMethods(); assert.deepEqual(snapshot(), firstDistinctBefore);
  otherWorld.seek(16); assert(error(otherSnapshot(), expected(16, 2.3)) < 1e-12);
  const firstAgain = install(world, -1.7); world.seek(3); assert(error(snapshot(), expected(3)) < 1e-12); firstAgain.dispose();
  secondDistinct.dispose(); secondDistinct.dispose(); assert.equal(otherWorld.update, otherMethods.update); assert.equal(otherWorld.seek, otherMethods.seek);
  assert.equal(otherChalet.update, otherMethods.chalet); assert.deepEqual(otherSnapshot(), otherBefore); assertOriginalMethods();
  const concurrentDistinctWorlds = { simultaneousInstallationAllowed: true, independentActualWorldUpdates: true,
    releasingOnePreservesOther: true, releasedTargetCanReinstallWhileOtherActive: true, bothOriginalMethodsAndPuffsRestored: true };
  assert(puffs.every((p, i) => p.material === resources[i].material && p.material.map === resources[i].map && p.geometry === resources[i].geometry));
  if (giftDescriptor) Object.defineProperty(world.gifts, 'update', giftDescriptor); else delete world.gifts.update;
  assert.equal(sha('docs/exploration/smoke-world-adapter-first-qa.json'), history.firstFailure);
  assert.equal(sha('docs/exploration/smoke-wind-trajectory-cross-audit.json'), history.oldFormulaAudit);
  const report = { ok: true, status: 'single-owner-real-world-adapter-contract-pass',
    module: source, moduleSha256: sha(source), script: 'scripts/test-smoke-world-adapter.cjs', scriptSha256: sha('scripts/test-smoke-world-adapter.cjs'),
    sixCases, invalidCases, exceptionCases, thirdPartyCases,
    overlapCases, releasedTargetReinstallCycles: 3, retiredWrapperCases, concurrentDistinctWorlds,
    ownershipContract: '同一world或烟源不允许重叠接管，已有接管必须先释放；两个独立world允许并存。没有声称支持任意嵌套恢复。',
    realCreateWorld: true, landscapeCapturedOriginalReference: true, originalSpritesMaterialsMapsAndGeometry: true,
    smokeFactory: '精确接入前chalet fixture；当前默认生产另测smoke-production-path。',
    firstFailureHistory: { path: 'docs/exploration/smoke-world-adapter-first-qa.json', sha256: history.firstFailure, unchanged: true },
    oldFormulaCrossAuditUnchanged: true, sourceFilesEdited: false,
    decision: '正式adapter的真实world路径与单目标接管契约通过；重叠明确拒绝、释放后重装和已释放wrapper转发旧源均经过实模型验证，视觉仍需对应构建确认。',
    limits: ['真实createWorld模型与闭包，只关闭异步小熊下载；没有mock世界、浏览器或性能证明。',
      '异常恢复由调用方finally执行dispose，不是包装器抛错时自动清理。', '旧公式cross-audit绑定旧模块SHA，未重写为新adapter的证据。'] };
  fs.writeFileSync('docs/exploration/smoke-world-adapter-qa.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
