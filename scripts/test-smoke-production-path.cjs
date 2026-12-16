const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const plain = value => JSON.parse(JSON.stringify(value));
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

(async () => {
  const files = ['src/lib/scene/chalet.ts', 'src/lib/scene/exterior/SmokeWindTrajectory.ts',
    'src/lib/scene/landscape.ts', 'src/lib/scene/world.ts'];
  const sourceHashes = Object.fromEntries(files.map(file => [file, sha(file)]));
  const { load, THREE } = await createSceneLoader();
  const { GiftBoxes } = load('src/lib/scene/GiftBoxes.ts');
  class OfflineGiftBoxes extends GiftBoxes { constructor() { super({ loadAssets: false }); } }
  const landscapeApi = load('src/lib/scene/landscape.ts');
  const candleApi = load('src/lib/scene/props/Candle.ts');
  let landscape;
  const candles = [], exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/world.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, window: { matchMedia: () => ({ matches: false }) }, require(name) {
    if (name === 'three') return THREE;
    if (name === './GiftBoxes') return { GiftBoxes: OfflineGiftBoxes };
    if (name === './landscape') return { ...landscapeApi, createLandscape() {
      landscape = landscapeApi.createLandscape(); return landscape;
    } };
    if (name === './props/Candle') return { ...candleApi, createCandle(options) {
      const candle = candleApi.createCandle(options), original = candle.update, index = candles.length;
      candles.push(0); candle.update = function(...args) { candles[index]++; return original.apply(this, args); };
      return candle;
    } };
    return load(`src/lib/scene/${name.slice(2)}.ts`);
  } });
  const world = exports.createWorld(), chalet = world.chalet;
  assert.equal(landscape.update, chalet.update, '生产烟更新已被真实 landscape 捕获，未依赖临时安装器');
  const methods = { update: world.update, seek: world.seek, chalet: chalet.update };
  const smoke = chalet.root.getObjectByName('chalet-chimney-smoke'), puffs = [...smoke.children];
  assert.equal(puffs.length, 9); assert.equal(candles.length, 2);
  const resources = puffs.map(puff => ({ geometry: puff.geometry, material: puff.material, map: puff.material.map }));
  const snapshot = () => plain(puffs.map(puff => ({ position: puff.position.toArray(), scale: puff.scale.toArray(), opacity: puff.material.opacity })));
  const wind = load('src/lib/scene/cpuAtmosphere.ts').atmosphereAt;
  const independent = (time, index) => {
    const phase = (time * .15 + index / 9) % 1, age = phase / .15, birth = time - age;
    const steps = 4000, step = age / steps;
    let dx = 0, dz = 0;
    for (let j = 0; j < steps; j++) {
      const at = birth + (j + .5) * step, field = at < 0 ? { windX: .18, windZ: 0 } : wind(at);
      dx += field.windX * step; dz += field.windZ * step;
    }
    return { x: -1.7 + dx * .45 + Math.sin(phase * 2 + index) * .08,
      y: 5.9 + phase * 2.6, z: -.7 + phase * .2 + dz * .45,
      scale: .28 + phase * .9, opacity: Math.sin(Math.PI * phase) * .13 };
  };
  let giftCalls = 0;
  const originalGiftUpdate = world.gifts.update;
  world.gifts.update = function(...args) { giftCalls++; return originalGiftUpdate.apply(this, args); };
  const cases = [], frames = new Map();
  let maximumHorizontalError = 0;
  for (const [method, time] of [['seek', 0], ['seek', 3], ['update', 8], ['seek', 16],
    ['update', 180], ['seek', 36000], ['seek', 3], ['update', 8], ['seek', 0]]) {
    const beforeCandles = [...candles], beforeGifts = giftCalls;
    world[method](time);
    const state = snapshot();
    state.forEach((puff, index) => {
      const expected = independent(time, index);
      const error = Math.max(Math.abs(puff.position[0] - expected.x), Math.abs(puff.position[2] - expected.z));
      maximumHorizontalError = Math.max(maximumHorizontalError, error); assert(error < 2e-8);
      assert.equal(puff.position[1], expected.y); assert.equal(puff.scale[2], expected.scale);
      const phase = (time * .15 + index / 9) % 1;
      const q = phase * phase * (3 - 2 * phase), envelope = Math.sin(Math.PI * phase);
      const expectedShape = [expected.scale * (.64 + .15 * q + .025 * envelope * Math.sin(index * 1.71 + phase * 4.2)),
        expected.scale * (1.32 + .12 * q + .035 * envelope * Math.sin(index * 1.13 + phase * 3.1 + .4)), expected.scale];
      assert.deepEqual(puff.scale, expectedShape, '新默认烟缕仅改变非等比形态，原高度和深度尺度保持');
      assert.equal(puff.opacity, expected.opacity);
    });
    const candleUpdates = candles.map((value, index) => value - beforeCandles[index]);
    assert.deepEqual(candleUpdates, [1, 1]);
    const giftUpdates = giftCalls - beforeGifts; assert.equal(giftUpdates, method === 'update' ? 1 : 0);
    if (frames.has(time)) assert.deepEqual(state, frames.get(time)); else frames.set(time, state);
    cases.push({ method, time, candleUpdates, giftUpdates });
  }
  for (let cycle = 0; cycle < 20; cycle++) {
    chalet.setBurning(false); assert.equal(smoke.visible, false);
    world.update(12 + cycle / 60); assert.equal(smoke.visible, false);
    const state = snapshot(); chalet.setBurning(true); assert.equal(smoke.visible, true);
    assert.deepEqual(snapshot(), state);
  }
  const stable = snapshot();
  for (const invalid of [NaN, Infinity, -Infinity, -1]) {
    assert.throws(() => chalet.update(invalid), /有限非负时间/); assert.deepEqual(snapshot(), stable);
  }
  assert.equal(world.update, methods.update); assert.equal(world.seek, methods.seek); assert.equal(chalet.update, methods.chalet);
  assert.equal(landscape.update, methods.chalet);
  puffs.forEach((puff, index) => { for (const key of ['geometry', 'material']) assert.equal(puff[key], resources[index][key]);
    assert.equal(puff.material.map, resources[index].map); });
  for (const file of files) assert.equal(sha(file), sourceHashes[file]);
  const report = { ok: true, currentProductionFactory: true, noCandidateInstaller: true,
    actualCreateWorldAndCapturedLandscape: true, sourceHashes, cases, maximumHorizontalError,
    independentMidpointStepsPerPuff: 4000, deterministicOutOfOrderTime: true, burningToggleCycles: 20,
    originalSpriteAndResourceIdentity: true, originalHeightScaleZAndOpacity: true, currentWispShapeIndependentlyChecked: true,
    invalidChaletTimeRejectedBeforeMutation: true,
    scope: '当前源码真实 factory/world CPU 契约；只禁用礼物异步下载，不是浏览器帧率、视频或整world非法输入原子性证明。' };
  fs.writeFileSync('docs/exploration/smoke-production-path.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
})().catch(error => { console.error(error); process.exitCode = 1; });
