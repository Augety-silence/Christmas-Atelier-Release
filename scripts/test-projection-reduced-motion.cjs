const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { performance } = require('node:perf_hooks');
const { createSceneLoader } = require('./scene-test-loader.cjs');

const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createPosterProjectionTexture, posterFrameAt } = load('src/lib/scene/basement/BedroomProjection.ts');
  const pending = [];
  const projection = createPosterProjectionTexture(() => {
    const image = { naturalWidth: 1600, naturalHeight: 900, onload: null, onerror: null, src: '' };
    pending.push(image); return image;
  });
  const { texture } = projection;
  assert.equal(pending.length, 12);
  projection.update(7.4, true);
  for (const image of pending) {
    image.onload();
    assert.equal(texture.userData.blend, 0, '晚到图片强制重绘仍遵守当前减少动态设置');
  }
  assert.equal(texture.userData.loadedCount, 12);
  const originalImage = texture.image, originalVersion = texture.version;
  const originalFilter = texture.minFilter;
  assert.equal(texture.generateMipmaps, false); assert.equal(originalFilter, THREE.LinearFilter);

  // 使用实际 Basement 工厂返回的 update 方法体和真实蒸汽模块，验证传参而不创建渲染器。
  const source = fs.readFileSync('src/lib/scene/Basement.ts', 'utf8');
  const ast = ts.createSourceFile('Basement.ts', source, ts.ScriptTarget.Latest, true);
  const factory = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'createBasement');
  const returned = factory.body.statements.find(node => ts.isReturnStatement(node));
  const update = returned.expression.properties.find(node => node.name?.getText(ast) === 'update');
  assert(update && ts.isMethodDeclaration(update));
  const exports = {};
  vm.runInNewContext(ts.transpileModule(`export function bind(projection, steam) { return { ${update.getText(ast)} }; }`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports });
  const room = new THREE.Group();
  const { createCoffeeCup } = load('src/lib/scene/props/CoffeeCup.ts');
  room.add(createCoffeeCup()); const second = createCoffeeCup(); second.position.x = 1; room.add(second);
  const steam = load('src/lib/scene/home/HotDrinkSteam.ts').addHotDrinkSteam(room);
  const model = exports.bind(projection, steam), buffers = new Map();
  for (const attribute of Object.values(steam.mesh.geometry.attributes)) buffers.set(attribute,
    { version: attribute.version, array: attribute.array.slice() });
  const measurements = [];
  for (const reduced of [false, true]) {
    const runs = [], requests = [];
    for (let run = 0; run < 5; run++) {
      model.update(0, reduced);
      const before = texture.version, start = performance.now();
      for (let frame = 0; frame < 600; frame++) model.update(frame / 60, reduced);
      runs.push(performance.now() - start); requests.push(texture.version - before);
      assert.equal(steam.mesh.visible, !reduced, '实际地下室 update 同时透传蒸汽和投影设置');
      assert.equal(texture.version - before, reduced ? 1 : 15,
        '同一十秒时间线，普通模式保持15次淡化/换图标脏，减少动态模式仅8秒换图标脏一次');
    }
    measurements.push({ reduced, frames: 600, runsCPUms: runs, medianCPUms: median(runs), textureUploadRequests: requests });
  }
  model.update(7.4, false);
  const fade = texture.userData.blend, nextIndex = texture.userData.nextIndex;
  assert(fade > 0 && fade < 1);
  let before = texture.version;
  model.update(7.4, true);
  assert.equal(texture.userData.blend, 0); assert.equal(texture.userData.currentIndex, 0);
  assert.equal(texture.version - before, 1, '切换设置立即纠正当前淡化画面');
  before = texture.version;
  for (let i = 0; i < 30; i++) model.update(7.4, true);
  assert.equal(texture.version, before, '同一海报静态保持，无重复上传请求');
  model.update(7.4); // 默认参数必须恢复普通模式。
  assert.equal(texture.userData.blend, fade); assert.equal(texture.userData.nextIndex, nextIndex);
  assert.equal(texture.version - before, 1);
  for (const time of [8, 16, 88, 96, 7.4, 70.9, 7.4, -1, NaN, Infinity]) {
    const expected = posterFrameAt(time);
    model.update(time, true);
    assert.equal(texture.userData.currentIndex, expected.index);
    assert.equal(texture.userData.nextIndex, expected.nextIndex);
    assert.equal(texture.userData.blend, 0, '减少动态中的seek仍按绝对时间选完整海报');
    model.update(time, false);
    assert.equal(texture.userData.currentIndex, expected.index);
    assert.equal(texture.userData.blend, expected.blend, '恢复普通模式保留原淡化采样');
  }
  // 淡化首个bucket通常也叫0；模式键必须区别，防止设置切换漏掉很浅的淡化。
  model.update(6.82, true); model.update(6.82, false); assert(texture.userData.blend > 0);
  before = texture.version; model.update(6.82, true);
  assert.equal(texture.userData.blend, 0); assert.equal(texture.version - before, 1);
  assert.equal(texture.image, originalImage); assert.equal(texture.minFilter, originalFilter);
  assert(texture.version > originalVersion);
  for (const [attribute, original] of buffers) {
    assert.equal(attribute.version, original.version); assert.deepEqual(attribute.array, original.array);
  }
  const late = [], waiting = createPosterProjectionTexture(() => {
    const image = { naturalWidth: 1600, naturalHeight: 900, onload: null, onerror: null, src: '' };
    late.push(image); return image;
  });
  waiting.update(7.4, true);
  const callbacks = late.map(image => image.onload);
  const waitingBefore = waiting.texture.version;
  waiting.texture.dispose(); callbacks.forEach(callback => callback()); waiting.update(8, false);
  assert.equal(waiting.texture.version, waitingBefore, '释放后的晚到解码与update不再标脏');
  assert(late.every(image => image.onload === null && image.onerror === null));
  texture.dispose(); const disposedVersion = texture.version;
  projection.update(120, true); projection.update(7.4);
  assert.equal(texture.version, disposedVersion);
  console.log(JSON.stringify({ ok: true, measurements, immediateModeCorrection: true, defaultFadePreserved: true,
    absoluteSeek: true, loadedRepaintUsesCurrentMode: true, disposedCallbacksStopped: true, steamBuffersUnchanged: true,
    scope: '实际投影工厂与Basement返回update方法、真实蒸汽几何；图片尺寸/Canvas绘制替身；version为上传请求，不代表已测GPU上传或帧率。' }));
})().catch(error => { console.error(error); process.exitCode = 1; });
