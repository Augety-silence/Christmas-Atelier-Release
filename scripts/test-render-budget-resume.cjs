const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load } = await createSceneLoader();
  const { RenderBudget } = load('src/lib/scene/renderBudget.ts');
  const { FrameHealth } = load('src/lib/scene/FrameHealth.ts');
  const { frameDeadline } = load('src/lib/scene/FramePacing.ts');
  const file = process.env.ENGINE_SOURCE || 'src/lib/scene/engine.ts';
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const scene = source.statements.find(n => ts.isClassDeclaration(n) && n.name?.text === 'ChristmasScene');
  const member = name => scene.members.find(n => n.name?.getText(source) === name);
  const statements = [...member('animate').initializer.body.statements];
  const end = statements.findIndex(n => n.getText(source).startsWith('this.elapsed += animationDt'));
  const measurement = statements.find(n => n.getText(source).startsWith('const measurement ='));
  const resize = statements.find(n => n.getText(source).startsWith('if (measurement?.changed)'));
  assert(end > 0 && measurement && resize, '使用真实动画前缀、预算采样与尺寸更新');
  const document = { hidden: false, dialogOpen: false, querySelector() { return this.dialogOpen ? {} : null; } };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(`export class Probe {
    last = 0; nextFrame = 0; elapsed = 0; resized = 0;
    resize() { this.resized++; }
    onExplorationBlur() {}
    ${member('onVisibilityChange').getText(source)}
    animate(timestamp) {
      ${statements.slice(0, end + 1).map(n => n.getText(source)).join('\n')}
      const cpuMs = 0;
      ${measurement.getText(source)}
      ${resize.getText(source)}
    }
  }`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports, document, frameDeadline });
  const fixture = () => Object.assign(new exports.Probe(), { budget: new RenderBudget(), frameHealth: new FrameHealth() });
  const pause = (s, mode) => {
    if (mode === 'visibility') { document.hidden = true; s.onVisibilityChange(); }
    if (mode === 'dialog') document.dialogOpen = true;
    if (mode === 'deferred') s.renderingDeferred = true;
    s.animate(3600000);
    document.hidden = false; document.dialogOpen = false; s.renderingDeferred = false;
    if (mode === 'visibility') s.onVisibilityChange();
  };
  const results = [];
  for (const mode of ['visibility', 'dialog', 'deferred']) {
    const s = fixture();
    // 一段慢帧已完整统计，下一段只积累了一部分，然后暂停。
    for (let now = 40; now <= 2880; now += 40) s.animate(now);
    assert.equal(s.budget.quality, 1, '一个完整慢窗口尚不降档');
    pause(s, mode);
    s.animate(3600040);
    assert.equal(s.budget.quality, 1, mode + '恢复首帧不得混入暂停前慢样本降档');
    assert.equal(s.resized, 0, mode + '恢复不触发多余缓冲重建');
    for (let now = 3600080; now < 3604040; now += 40) s.animate(now);
    assert.equal(s.budget.quality, 1, '恢复后不足两个连续慢窗口仍保留高清');
    s.animate(3604040);
    assert.equal(s.budget.quality, .86, '恢复后真实持续慢帧仍正常降档');
    assert.equal(s.resized, 1);
    pause(s, mode);
    s.animate(7200040);
    assert.equal(s.budget.quality, .86, '暂停不强制提升已有档位');
    results.push({ mode, preservedQuality: true, realSlowFramesAdapt: true });
  }
  // 稳定帧也必须重新积累完整窗口，不能用暂停跨过恢复等待时间。
  const s = fixture();
  for (let now = 40; now <= 4120; now += 40) s.animate(now);
  assert.equal(s.budget.quality, .86);
  pause(s, 'visibility');
  const start = 3600040;
  s.animate(start);
  for (let frame = 1; frame <= 719; frame++) s.animate(start + frame * 1000 / 60);
  assert.equal(s.budget.quality, .86, '不足六个连续稳定窗口不提升');
  for (let frame = 720; frame <= 732; frame++) s.animate(start + frame * 1000 / 60);
  assert.equal(s.budget.quality, .93, '重新积累约12秒稳定帧后恢复一级');
  console.log(JSON.stringify({ pauses: results, stableRecoverySeconds: 12, sampleSource: '真实engine动画与RenderBudget' }));
})().catch(error => { console.error(error); process.exitCode = 1; });
