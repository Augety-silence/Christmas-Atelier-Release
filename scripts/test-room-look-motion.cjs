const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const THREE = require('three');

class Events {
  listeners = new Map();
  addEventListener(type, fn) { this.listeners.set(type, fn); }
  removeEventListener(type) { this.listeners.delete(type); }
  dispatch(type, event = {}) { this.listeners.get(type)?.(event); }
}
const source = ts.transpileModule(fs.readFileSync('src/lib/scene/RoomLookControls.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function fixture(canWalk = () => true, heightBounds) {
  const element = new Events(), window = new Events(), document = new Events();
  const captured = new Set();
  element.clientHeight = 400;
  element.setPointerCapture = id => captured.add(id);
  element.hasPointerCapture = id => captured.has(id);
  element.releasePointerCapture = id => captured.delete(id);
  document.hidden = false;
  const exports = {};
  vm.runInNewContext(source, { exports, require: () => THREE, window, document });
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 1.68, 3);
  const controls = { target: new THREE.Vector3(0, 1.68, -3) };
  camera.lookAt(controls.target);
  let available = true, navigation = 0;
  const control = new exports.RoomLookControls(element, camera, controls, () => available,
    canWalk, () => navigation++, heightBounds);
  const wheel = (deltaY, extra = {}) => element.dispatch('wheel', {
    deltaY, deltaMode: 0, preventDefault() {}, ...extra,
  });
  const pointer = (x = 100, y = 100) => ({ pointerId: 1, isPrimary: true, pointerType: 'mouse',
    button: 0, buttons: 1, clientX: x, clientY: y });
  const tick = (frames, dt = 1 / 60, reduced = false) => {
    for (let frame = 0; frame < frames; frame++) control.update(dt, reduced);
  };
  return { element, window, document, captured, camera, controls, control, wheel, pointer, tick,
    setAvailable: value => { available = value; }, navigation: () => navigation };
}

const at200ms = [];
for (const hz of [30, 60, 120]) {
  const f = fixture();
  f.wheel(-100);
  assert.equal(f.camera.position.z, 3, '滚轮事件只提交输入，主循环连续移动');
  f.control.update(1 / hz);
  assert(f.camera.position.z < 3 && f.camera.position.z > 2.8, '第一帧反馈发生且不瞬移到终点');
  // 共同采样0.2秒，三个帧率均对应整数帧数。
  f.tick(hz / 5 - 1, 1 / hz);
  at200ms.push(f.camera.position.z);
  f.tick(hz, 1 / hz);
  assert(Math.abs(f.camera.position.z - 2.8) < 1e-9, '完整消费输入距离');
  const position = f.camera.position.clone(), target = f.controls.target.clone();
  f.tick(hz * 2, 1 / hz);
  assert(f.camera.position.equals(position) && f.controls.target.equals(target), '余量收敛后不漂移');
  assert.equal(f.control.update(1 / hz), false, '静止主循环无移动');
  f.control.dispose();
}
assert(Math.max(...at200ms) - Math.min(...at200ms) < 1e-9, '30/60/120Hz同时间位置一致');

{
  const f = fixture();
  for (let i = 0; i < 20; i++) f.wheel(-1000);
  f.tick(120);
  assert(Math.abs(f.camera.position.z - 2.65) < 1e-9, '高密度滚轮余量限制在原单次最大步幅，避免长尾滑行');
  const stopped = f.camera.position.clone();
  for (const extra of [{ ctrlKey: true }, { metaKey: true }]) f.wheel(-100, {
    ...extra, preventDefault() { throw Error('系统缩放手势不得被截获'); },
  });
  f.tick(120); assert(f.camera.position.equals(stopped), '系统缩放不留下移动余量');
  f.control.dispose();
}

{
  const f = fixture(); f.wheel(-100); f.tick(1);
  const forward = f.camera.position.z;
  f.wheel(100); f.tick(1);
  assert(f.camera.position.z > forward, '反向滚轮第一帧立即反向，清除原方向余量');
  f.control.cancelMotion(); const stopped = f.camera.position.clone(); f.tick(120);
  assert(f.camera.position.equals(stopped), '按键接管可立即取消滚轮余量');
  f.wheel(-100); f.element.dispatch('pointerdown', f.pointer());
  f.control.cancelMotion(); assert(f.captured.has(1), '取消滚轮不释放另一只手正在环顾的捕获');
  f.tick(120); assert(f.camera.position.equals(stopped), '新拖动中断旧滚轮');
  const target = f.controls.target.clone();
  f.element.dispatch('pointermove', f.pointer(150));
  assert(f.controls.target.distanceTo(target) > .1, '拖动无缓动，事件后立即转头');
  f.element.dispatch('pointerup', f.pointer(150));
  const released = f.controls.target.clone(); f.tick(120);
  assert(f.controls.target.equals(released), '松开拖动无转头惯性');
  f.control.dispose();
}

for (const interruption of ['blur', 'visibility', 'unavailable', 'clear', 'dispose']) {
  const f = fixture(); f.wheel(-100); f.tick(1);
  const stopped = f.camera.position.clone();
  if (interruption === 'blur') f.window.dispatch('blur');
  else if (interruption === 'visibility') {
    f.document.hidden = true; f.document.dispatch('visibilitychange'); f.document.hidden = false;
  } else if (interruption === 'unavailable') {
    f.setAvailable(false); f.tick(1); f.setAvailable(true);
  } else f.control[interruption]();
  f.tick(120);
  assert(f.camera.position.equals(stopped), interruption + '恢复后不消费旧余量');
  f.control.dispose();
  assert.equal(f.element.listeners.size + f.window.listeners.size + f.document.listeners.size, 0,
    '卸载清理画布、窗口及后台监听');
}

{
  const f = fixture();
  for (const delta of [NaN, Infinity, -Infinity, 0]) f.wheel(delta);
  assert.equal(f.navigation(), 0, '无效滚轮不提交导航');
  f.wheel(-100);
  for (const dt of [NaN, Infinity, -1, 0]) assert.equal(f.control.update(dt), false);
  assert.equal(f.camera.position.z, 3, '无效帧时间不移动');
  f.control.update(100);
  assert(f.camera.position.z > 2.86, '长帧限幅避免瞬间大位移');
  f.control.clear(); f.camera.position.set(0, 1.68, 3);
  f.camera.lookAt(f.controls.target.set(0, 1.68, -3));
  f.wheel(-100); f.control.update(1 / 60, true);
  assert(Math.abs(f.camera.position.z - 2.8) < 1e-9, '减少动态时单帧消费输入，无持续滑行');
  assert.equal(f.control.update(1 / 60, true), false);
  f.wheel(-100); f.control.step(-.1);
  const stepped = f.camera.position.clone(); f.tick(120);
  assert(f.camera.position.equals(stepped), '同步按钮移动中断滚轮');
  f.control.dispose();
}

{
  let samples = 0;
  const f = fixture((x, z) => { samples++; return z >= 2.88; });
  f.wheel(-1000); f.tick(120);
  assert(f.camera.position.z >= 2.88 && f.camera.position.z < 2.895, '连续滚轮保持原路径碰撞净空');
  assert(samples > 8, '整段路径分步采样');
  const stopped = f.camera.position.clone(); f.tick(120);
  assert(f.camera.position.equals(stopped), '碰撞后余量及时清除'); f.control.dispose();
}

{
  const f = fixture(() => true, () => [.9, 3.3]);
  f.camera.position.set(0, 9, 3); f.camera.lookAt(f.controls.target.set(0, 7, -3));
  const separation = f.controls.target.clone().sub(f.camera.position);
  f.wheel(-100); f.tick(60);
  assert(f.camera.position.y < 9 && f.camera.position.y > 8.9, '高预设平滑逐步回落，不跳到高度上限');
  assert(f.controls.target.clone().sub(f.camera.position).distanceTo(separation) < 1e-8,
    '升降同步观察点，保持原姿态'); f.control.dispose();
}
console.log('滚轮连续反馈、30/60/120Hz一致性、反向与拖动接管、后台清理、减少动态、碰撞及高度保护通过');
