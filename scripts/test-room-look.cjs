const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
const THREE = require('three');
(async () => {
const exportsObject = {};
const handlers = new Map();
const captured = new Set();
const element = {
  clientHeight: 400,
  addEventListener: (key, fn) => handlers.set(key, fn),
  removeEventListener: key => handlers.delete(key),
  setPointerCapture: id => captured.add(id),
  hasPointerCapture: id => captured.has(id),
  releasePointerCapture: id => captured.delete(id),
};
const windowHandlers = new Map();
const window = {
  addEventListener: (key, fn) => windowHandlers.set(key, fn),
  removeEventListener: key => windowHandlers.delete(key),
};
vm.runInNewContext(
  ts.transpileModule(
    fs.readFileSync('src/lib/scene/RoomLookControls.ts', 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText,
  { exports: exportsObject, require: () => THREE, window },
);
const camera = new THREE.PerspectiveCamera();
camera.position.set(0, 1.68, 3);
const controls = { target: new THREE.Vector3(0, 1.68, -3) };
camera.lookAt(controls.target);
let available = true;
let samples = 0;
const control = new exportsObject.RoomLookControls(
  element,
  camera,
  controls,
  () => available,
  (x, z) => {
    samples++;
    return Math.abs(x) < 1 && z >= 2.8;
  },
);
const event = (x, y) => ({
  pointerId: 1,
  isPrimary: true,
  button: 0,
  buttons: 1,
  clientX: x,
  clientY: y,
});
const original = camera.position.clone();
handlers.get('pointerdown')(event(100, 100));
handlers.get('pointermove')(event(103, 100));
assert.equal(controls.target.x, 0, '轻微点击不转头');
handlers.get('pointermove')(event(180, 115));
assert(camera.position.equals(original), '拖拽保持人物站位');
assert(Math.abs(controls.target.x) > 0.5, '拖拽确实改变视线');
assert(controls.target.y < camera.position.y, '向下拖动视线向下');
handlers.get('pointerup')(event(180, 115));
assert.equal(captured.size, 0, '松开拖动归还指针捕获');
camera.lookAt(controls.target.set(0, 1.68, -3));
handlers.get('pointerdown')(event(100, 100));
handlers.get('pointermove')(event(100, 70));
handlers.get('pointermove')(event(100, 95));
const nearStart = controls.target.y;
handlers.get('pointermove')(event(100, 100));
assert(controls.target.y < nearStart, '回拖越过起点时持续更新，不重入点击死区');
assert(Math.abs(controls.target.y - camera.position.y) < 1e-8, '回到起点准确恢复平视');
handlers.get('pointermove')(event(100, 105));
assert(controls.target.y < camera.position.y, '越过起点立即低头');
handlers.get('pointermove')(event(100, -10000));
assert(controls.target.y > camera.position.y, '大幅向上拖仍抬头');
assert(Math.abs(controls.target.x - camera.position.x) < 1e-8 && controls.target.z < camera.position.z, '俯仰限制不翻转水平方向');
captured.delete(1); // 真正的 lost 通知到达时，元素已不再持有该捕获。
handlers.get('lostpointercapture')(event(100, -10000));
await Promise.resolve();
const lostTarget = controls.target.clone();
handlers.get('pointermove')(event(100, 120));
assert(controls.target.equals(lostTarget), '捕获丢失后终止旧拖动');
camera.lookAt(controls.target.set(0, 1.68, -3));
handlers.get('pointerdown')(event(100, 100));
handlers.get('pointermove')(event(100, 60));
assert(controls.target.y > camera.position.y, '向上拖动视线向上');
assert(camera.position.equals(original), '垂直转头保持人物站位');
const upwardTarget = controls.target.clone();
handlers.get('pointermove')(event(100, 80));
assert(controls.target.y < upwardTarget.y, '拖动反向后视线及时回落');
handlers.get('pointerup')(event(100, 80));
camera.lookAt(controls.target.set(0, 1.68, -3));
handlers.get('pointerdown')(event(100, 100));
handlers.get('pointermove')(event(130, 100));
const secondPointer = { ...event(200, 100), pointerId: 2 };
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
  handlers.get(type)(secondPointer);
assert(captured.has(1), '第二根手指释放/取消不释放主指捕获');
const heldTarget = controls.target.clone();
handlers.get('pointerdown')(secondPointer);
handlers.get('pointermove')(event(160, 100));
assert(controls.target.distanceTo(heldTarget) > 0.2,
  '额外按下不覆盖主指，原拖动继续跟随');
handlers.get('pointercancel')(event(160, 100));
const cancelledTarget = controls.target.clone();
handlers.get('pointermove')(event(200, 100));
assert(controls.target.equals(cancelledTarget), '主指取消立即终止拖动');
assert.equal(captured.size, 0);
handlers.get('pointerdown')(event(100, 100));
windowHandlers.get('blur')();
assert.equal(captured.size, 0, '窗口失焦归还主指捕获');
const steeringTouch = {
  ...event(100, 100), pointerId: 3, pointerType: 'touch', isPrimary: false,
};
handlers.get('pointerdown')(steeringTouch);
const beforeSteering = controls.target.clone();
handlers.get('pointermove')({ ...steeringTouch, clientX: 130 });
assert(controls.target.distanceTo(beforeSteering) > 0.2,
  '按住触屏行走按钮时，另一只手仍能拖画布环顾');
handlers.get('pointerup')(steeringTouch);
const ignoredMouse = { ...event(100, 100), pointerType: 'mouse', isPrimary: false };
handlers.get('pointerdown')(ignoredMouse);
const beforeMouse = controls.target.clone();
handlers.get('pointermove')({ ...ignoredMouse, clientX: 180 });
assert(controls.target.equals(beforeMouse), '非主鼠标不接管环顾');
camera.lookAt(controls.target.set(0, 1.68, -3));
let prevented = false;
handlers.get('wheel')({
  deltaY: -1000,
  preventDefault() {
    prevented = true;
  },
});
assert(prevented);
for (let frame = 0; frame < 60; frame++) control.update(1 / 60);
assert(
  camera.position.z >= 2.8 && camera.position.z < 2.83,
  '滚轮在家具净空边缘停止',
);
assert(samples > 10, '大滚动连续检查路径');
function wheelPosition(deltaY, deltaMode) {
  control.clear();
  camera.position.set(0, 1.68, 3);
  camera.lookAt(controls.target.set(0, 1.68, -3));
  handlers.get('wheel')({ deltaY, deltaMode, preventDefault() {} });
  for (let frame = 0; frame < 60; frame++) control.update(1 / 60);
  return camera.position.z;
}
assert(Math.abs(wheelPosition(-1, 1) - wheelPosition(-16, 0)) < 1e-8,
  '一行滚轮与16像素滚轮距离一致');
assert(Math.abs(wheelPosition(-1, 2) - wheelPosition(-400, 0)) < 1e-8,
  '一页滚轮与实际视窗像素一致，仍遵守单次步幅和碰撞限制');
const stopped = camera.position.clone();
handlers.get('wheel')({ deltaY: -40, ctrlKey: true,
  preventDefault() { throw Error('系统缩放手势不得被截获'); } });
assert(camera.position.equals(stopped));
available = false;
handlers.get('wheel')({ deltaY: 100, preventDefault() {} });
handlers.get('pointerdown')(event(100, 100));
handlers.get('pointermove')(event(200, 100));
assert(camera.position.equals(stopped), '相册或旅程期间不移动');
control.dispose();
assert.equal(handlers.size, 0, '销毁清理监听器');
assert.equal(windowHandlers.size, 0, '销毁清理窗口监听器');
console.log('室内原地转头、点击阈值、多指归属与取消、滚轮单位和连续避障、旅程保护与监听器清理通过');
})().catch(error => { console.error(error); process.exitCode = 1; });
