const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const THREE = require('three');

function setup(reduced) {
  const media = { matches: reduced };
  const exports = {};
  const elements = [];
  const events = [];
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/ScenePresentation.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports, require: () => THREE, window: { matchMedia: () => media },
    document: { createElement() {
      const el = { style: {}, setAttribute() {}, remove() { el.removed = true; } };
      elements.push(el); return el;
    } },
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options?.detail; } },
  });
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(1.7, 4, 13.6);
  const original = camera.position.clone();
  const controls = { enabled: true, autoRotate: true, target: new THREE.Vector3(1.7, 2.6, -1.2) };
  const host = { dataset: {}, appendChild() {}, dispatchEvent(event) { events.push(event); } };
  const motion = new exports.ScenePresentation({ host, camera, controls, restore() { controls.enabled = true; controls.autoRotate = true; } });
  return { motion, camera, original, controls, host, elements, events, media };
}

for (const reduced of [false, true]) {
  const { motion, camera, original, controls, elements, events } = setup(reduced);
  let completed = 0;
  motion.hold(true);
  assert.equal(controls.enabled, false, '邀请期间不接受场景操作');
  assert(motion.arrive(() => completed++));
  if (!reduced) {
    assert(camera.position.distanceTo(original) > 2);
    assert.equal(motion.arrive(() => completed++), false, '重复开始不会重置或追加回调');
    motion.update(.4);
    assert(camera.position.distanceTo(original) > 0 && camera.position.distanceTo(original) < 2);
    motion.finishArrival();
  }
  assert.equal(completed, 1);
  assert(camera.position.distanceTo(original) < 1e-8, '跳过和正常完成都回到原视角');
  assert.equal(motion.blocked, true, '完成相机后等待邀请界面退场释放控制');
  motion.hold(false);
  assert.equal(controls.enabled, true);
  motion.arrive(() => completed++);
  motion.update(5);
  motion.update(5);
  assert.equal(completed, 2, '慢帧只完成一次');
  const applied = [];
  motion.change(() => applied.push('first'), '冬夜');
  if (!reduced) {
    motion.update(.04);
    const opacity = elements[0].style.opacity;
    motion.change(() => applied.push('latest'), '暖光');
    assert.equal(elements[0].style.opacity, opacity, '快速重选从当前透明度继续');
    assert.equal(events.filter(e => e.type === 'appearance-start').length, 1);
    motion.update(3);
    assert.equal(elements[0].style.opacity, '1', '慢帧也保留一次遮挡帧');
    assert.deepEqual(applied, ['latest'], '只应用最后一次完整设置');
    motion.update(3);
    assert.equal(events.filter(e => e.type === 'appearance-end').length, 1);
  } else {
    assert.deepEqual(applied, ['first']);
    assert.equal(motion.changing, false);
    assert.equal(events.length, 0, '减少动态即时应用，不发出虚假的旅程事件');
  }
  assert.equal(motion.blocked, false);
  assert.equal(controls.enabled, true);
  assert.equal(elements[0].style.opacity || '0', '0');
  motion.dispose();
  assert(elements[0].removed);
}

const rig = setup(false);
rig.motion.change(() => { throw new Error('expected'); }, '错误清理');
assert.throws(() => rig.motion.update(.2), /expected/);
assert.equal(rig.motion.blocked, false);
assert.equal(rig.controls.enabled, true);
assert.equal(rig.elements[0].style.opacity, '0');
rig.motion.dispose();
console.log('首访相机、重复开始、跳过、慢帧、最新预设、减少动态、错误释放和销毁验证通过');
