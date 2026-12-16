const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const THREE = require('three');

const source = fs.readFileSync('src/lib/scene/RoomLookControls.ts', 'utf8');
const ast = ts.createSourceFile('RoomLookControls.ts', source, ts.ScriptTarget.Latest, true);
const definition = ast.statements.find(ts.isClassDeclaration);
const lostMember = definition.members.find(member => member.name?.getText(ast) === 'onCaptureLost');
assert(lostMember);
const oldSource = source.replace(lostMember.getText(ast), `private onCaptureLost = (event: PointerEvent) => {
  if (event.pointerId === this.pointer) this.clear();
};`);
assert.notEqual(oldSource, source);
class Events {
  listeners = new Map();
  addEventListener(type, listener) { this.listeners.set(type, listener); }
  removeEventListener(type, listener) { assert.equal(this.listeners.get(type), listener); this.listeners.delete(type); }
  dispatch(type, event = {}) { this.listeners.get(type)?.(event); }
}
function fixture({ old = false, hasCaptureApi = true } = {}) {
  const element = new Events(), window = new Events(), document = new Events(), captures = new Set();
  document.hidden = false; element.clientHeight = 400;
  element.setPointerCapture = id => captures.add(id);
  element.releasePointerCapture = id => captures.delete(id);
  if (hasCaptureApi) element.hasPointerCapture = id => captures.has(id);
  const exports = {};
  vm.runInNewContext(ts.transpileModule(old ? oldSource : source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: () => THREE, window, document });
  const camera = new THREE.PerspectiveCamera(); camera.position.set(0, 1.68, 3);
  const controls = { target: new THREE.Vector3(0, 1.68, -3) }; camera.lookAt(controls.target);
  let navigation = 0;
  const control = new exports.RoomLookControls(element, camera, controls, () => true, () => true, () => navigation++);
  const pointer = (id, x = 100, type = 'mouse') => ({ pointerId: id, isPrimary: true, pointerType: type,
    button: 0, buttons: 1, clientX: x, clientY: 100 });
  const down = (id, x = 100, type = 'mouse') => element.dispatch('pointerdown', pointer(id, x, type));
  const move = (id, x, type = 'mouse') => element.dispatch('pointermove', pointer(id, x, type));
  return { element, window, document, captures, camera, controls, control, pointer, down, move, navigation: () => navigation };
}

(async () => {
  const reports = [];
  for (const pointerType of ['mouse', 'touch']) for (const old of [true, false]) {
    const f = fixture({ old });
    f.down(1, 100, pointerType); f.move(1, 140, pointerType); f.element.dispatch('pointerup', f.pointer(1, 140, pointerType));
    f.down(1, 200, pointerType); assert(f.captures.has(1));
    f.element.dispatch('lostpointercapture', { pointerId: 1 }); await Promise.resolve();
    const target = f.controls.target.clone(); f.move(1, 230, pointerType);
    const delta = f.controls.target.distanceTo(target);
    if (old) assert.equal(delta, 0, '负例：原同步清理会丢失新手势');
    else { assert(f.captures.has(1)); assert(delta > 0.1, '旧通知迟到不停止仍持有捕获的新拖动'); }
    reports.push({ pointerType, mode: old ? 'old-negative' : 'current', staleLostViewDelta: delta }); f.control.dispose();
  }
  for (const hasCaptureApi of [true, false]) {
    const f = fixture({ hasCaptureApi });
    f.down(1); f.move(1, 140); f.captures.delete(1);
    f.element.dispatch('lostpointercapture', { pointerId: 1 }); await Promise.resolve();
    const stopped = f.controls.target.clone(); f.move(1, 180);
    assert(f.controls.target.equals(stopped), '真正丢失捕获结束拖动，缺少可选查询 API 时仍兼容');
    f.down(2, 200); f.move(2, 230); assert(f.controls.target.distanceTo(stopped) > 0.1);
    f.control.dispose(); reports.push({ hasCaptureApi, actualLostStops: true, nextGestureWorks: true });
  }
  for (const id of [1, 2]) {
    const f = fixture({ hasCaptureApi: false });
    f.down(1); f.captures.delete(1); f.element.dispatch('lostpointercapture', { pointerId: 1 });
    // 旧通知已入队，但用户在回调前结束旧手势并开始同 id 或另一 id 的新手势。
    f.element.dispatch('pointerup', f.pointer(1)); f.down(id, 200);
    await Promise.resolve(); const target = f.controls.target.clone(); f.move(id, 230);
    assert(f.controls.target.distanceTo(target) > 0.1, '版本变化保护新手势，无查询 API 也不受旧队列影响');
    f.control.dispose(); reports.push({ queuedOldLostNewId: id, protected: true });
  }
  for (const type of ['pointerup', 'pointercancel']) {
    const f = fixture(); f.down(1); f.move(1, 140);
    f.element.dispatch(type, f.pointer(1, 140));
    assert(!f.captures.has(1), '正常结束同步归还捕获');
    const target = f.controls.target.clone(); f.move(1, 180);
    assert(f.controls.target.equals(target), '正常up/cancel不等待微任务即可结束旧拖动');
    f.control.dispose(); reports.push({ type, synchronous: true });
  }
  {
    const f = fixture(); f.down(1); f.move(1, 140);
    f.element.dispatch('lostpointercapture', { pointerId: 99 }); await Promise.resolve();
    const target = f.controls.target.clone(); f.move(1, 160);
    assert(f.captures.has(1) && f.controls.target.distanceTo(target) > 0.1, '无关指针丢失不结束主手势');
    f.control.dispose();
  }
  {
    const f = fixture(); f.down(1); f.captures.delete(1);
    f.element.dispatch('lostpointercapture', { pointerId: 1 });
    f.control.dispose(); const version = f.control.gestureVersion;
    await Promise.resolve(); assert.equal(f.control.gestureVersion, version, '销毁后的旧微任务不再更改状态');
    assert.equal(f.element.listeners.size + f.window.listeners.size + f.document.listeners.size, 0);
    assert.equal(f.control.pointer, null);
  }
  {
    const f = fixture(); f.down(1); f.captures.delete(1); f.element.dispatch('lostpointercapture', { pointerId: 1 });
    f.element.dispatch('pointerup', f.pointer(1));
    f.element.dispatch('wheel', { deltaY: -100, deltaMode: 0, preventDefault() {} });
    assert.equal(f.control.pendingDistance, 0.2); await Promise.resolve();
    assert.equal(f.control.pendingDistance, 0.2, '旧lost队列不清除新滚轮输入');
    f.control.update(1 / 60, true); assert(Math.abs(f.camera.position.z - 2.8) < 1e-9);
    assert.equal(f.control.pendingDistance, 0); assert(f.navigation() > 0); f.control.dispose();
  }
  console.log(JSON.stringify({ ok: true, reports, unrelatedLostIgnored: true, disposedQueueIgnored: true,
    reducedMotionWheelPreserved: true, listenersRemoved: true,
    scope: '真实RoomLookControls与THREE相机，受控事件/微任务顺序和捕获API；未包含浏览器事件频率或完整渲染器。' }));
})().catch(error => { console.error(error); process.exitCode = 1; });
