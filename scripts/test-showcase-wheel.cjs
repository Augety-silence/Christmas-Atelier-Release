const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { GiftShowcase } = load('src/lib/scene/GiftShowcase.ts');
  const source = ts.createSourceFile('engine.ts', fs.readFileSync('src/lib/scene/engine.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const definition = source.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'ChristmasScene');
  const wheel = definition.members.find(node => node.name?.getText(source) === 'onShowcaseWheel');
  assert(wheel, '执行真实详情滚轮方法');
  function probe(method = wheel.getText(source), reduced = false, height = 800) {
    const exported = {};
    vm.runInNewContext(ts.transpileModule(`export class Probe { ${method} }`, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, { exports: exported, THREE });
    const controller = new exported.Probe();
    const showcase = new GiftShowcase();
    const camera = new THREE.PerspectiveCamera(60, 1.6, .1, 100);
    showcase.resize(camera);
    const content = new THREE.Mesh(new THREE.BoxGeometry(.3, .4, .2), new THREE.MeshStandardMaterial());
    content.name = 'wheel-detail';
    assert(showcase.open(content, '纪念物'));
    if (reduced) showcase.update(0, true);
    else for (let i = 0; i < 120; i++) showcase.update(1 / 60);
    controller.showcase = showcase;
    controller.renderer = { domElement: { clientHeight: height } };
    const event = (deltaY, deltaMode = 0) => ({ deltaY, deltaMode,
      prevented: 0, stopped: 0,
      preventDefault() { this.prevented++; }, stopPropagation() { this.stopped++; } });
    return { controller, showcase, event, apply(delta, mode = 0) {
      const input = event(delta, mode);
      controller.onShowcaseWheel(input);
      assert.equal(input.prevented, 1, '活动详情阻止页面滚动');
      assert.equal(input.stopped, 1, '活动详情不泄漏给室内步行');
      return showcase.zoomLevel;
    } };
  }
  const close = (actual, expected, reason) => assert(Math.abs(actual - expected) < 1e-12, reason);
  for (const reduced of [false, true]) {
    for (const direction of [-1, 1]) {
      const once = probe(undefined, reduced), split = probe(undefined, reduced), fine = probe(undefined, reduced);
      const expected = Math.exp(-direction * 200 * .002);
      close(once.apply(direction * 200), expected, '200px手势立即使用完整增量');
      for (let i = 0; i < 2; i++) split.apply(direction * 100);
      for (let i = 0; i < 20; i++) fine.apply(direction * 10);
      close(split.showcase.zoomLevel, once.showcase.zoomLevel, '同总量的两事件缩放一致');
      close(fine.showcase.zoomLevel, once.showcase.zoomLevel, '触控板细分事件缩放一致');
      const scaled = once.showcase.root.getObjectByName('wheel-detail').getWorldScale(new THREE.Vector3()).x;
      once.apply(-direction * 200);
      close(once.showcase.zoomLevel, 1, '反向输入立即恢复，无待完成动量');
      assert.notEqual(once.showcase.root.getObjectByName('wheel-detail').getWorldScale(new THREE.Vector3()).x, scaled,
        '真实展示模型随滚轮当帧更新');
      for (const fixture of [once, split, fine]) fixture.showcase.dispose();
    }
    const pixel = probe(undefined, reduced), line = probe(undefined, reduced), page = probe(undefined, reduced);
    close(pixel.apply(-160), line.apply(-10, 1), '行单位16px与像素等效');
    close(page.apply(-.2, 2), pixel.showcase.zoomLevel, '页单位按实际视口高度归一化');
    for (const fixture of [pixel, line, page]) fixture.showcase.dispose();
  }
  const safe = probe();
  for (const value of [0, NaN, Infinity, -Infinity]) {
    safe.apply(value); assert.equal(safe.showcase.zoomLevel, 1, '非法及零输入不改变缩放');
  }
  const max = safe.apply(-Number.MAX_VALUE);
  assert(max >= 1 && max <= 2.2 && Number.isFinite(max), '极大输入仍受真实模型安全边界约束');
  assert.equal(safe.apply(Number.MAX_VALUE), .6, '极小缩放保留原下限');
  safe.showcase.close(); safe.showcase.update(0, true);
  const inactive = safe.event(-200); safe.controller.onShowcaseWheel(inactive);
  assert.equal(inactive.prevented, 0); assert.equal(inactive.stopped, 0, '关闭详情不拦截场景滚轮');
  safe.showcase.dispose();

  const oldMethod = `private onShowcaseWheel = (event: WheelEvent) => {
    if (!this.showcase.active) return;
    event.preventDefault(); event.stopPropagation();
    this.showcase.zoom(Math.exp(-THREE.MathUtils.clamp(event.deltaY, -100, 100) * .002));
  };`;
  const oldOnce = probe(oldMethod), oldSplit = probe(oldMethod), oldLine = probe(oldMethod);
  const oldValue = oldOnce.apply(-200);
  oldSplit.apply(-100); oldSplit.apply(-100);
  assert.throws(() => close(oldValue, oldSplit.showcase.zoomLevel, '旧截断必须被拒绝'), /AssertionError/);
  assert.throws(() => close(oldLine.apply(-10, 1), Math.exp(160 * .002), '旧单位必须被拒绝'), /AssertionError/);
  for (const fixture of [oldOnce, oldSplit, oldLine]) fixture.showcase.dispose();
  console.log('真实详情滚轮：事件分块／行页单位、立即反向、减少动态、模型变换、上下限与关闭路径通过；旧截断及旧单位负例有效。');
})().catch(error => { console.error(error); process.exitCode = 1; });
