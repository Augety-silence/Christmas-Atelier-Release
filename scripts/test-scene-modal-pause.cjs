const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const source = ts.createSourceFile('engine.ts', fs.readFileSync('src/lib/scene/engine.ts', 'utf8'), ts.ScriptTarget.Latest, true);
const scene = source.statements.find(n => ts.isClassDeclaration(n) && n.name.text === 'ChristmasScene');
const animate = scene.members.find(n => n.name?.getText(source) === 'animate');
const exported = {};
let modal = 'album', queries = 0, simulated = 0;
vm.runInNewContext(ts.transpileModule(`export class Probe { ${animate.getText(source)} }`, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, {
  exports: exported,
  document: { hidden: false, querySelector(selector) {
    queries++;
    return modal === 'album' ? selector.includes('dialog.memory-viewer[open]') ? {} : null
      : modal === 'exam' ? selector.includes('dialog.exam-viewer[open]') ? {} : null : null;
  } },
  frameDeadline: (_, now) => now + 16,
  performance: { now: () => 0 },
});
const probe = new exported.Probe();
Object.assign(probe, { last: 500, nextFrame: 516, elapsed: 20,
  budget: { resetWindow() {} }, frameHealth: { sample() {} },
  presentation: { update() { simulated++; throw new Error('resume-frame'); } },
});
for (let i = 0; i < 600; i++) probe.animate(600 + i * 16);
assert.equal(simulated, 0, '阅读相册期间六百帧不模拟或提交三维场景');
assert.equal(probe.last, 0);
assert.equal(probe.nextFrame, 0);
assert.equal(probe.elapsed, 20, '相册期间保持背景画面时间');
modal = 'exam';
probe.animate(20_000);
assert.equal(simulated, 0);
modal = null;
assert.throws(() => probe.animate(30_000), /resume-frame/);
assert.equal(simulated, 1, '关闭后立即恢复下一帧');
assert.equal(probe.elapsed, 20.016, '恢复不累计阅读期间的跳变');
assert(queries > 0);
console.log('相册/图片详情暂停三维重复绘制；关闭后16ms基准恢复且时间不跳变。');
