const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const THREE = require('three');

// 保留真实 OrbitControls 的 DOM 监听与完整 engine.animate；仅替代 WebGL 绘制和无关场景动画。
class Events {
  listeners = new Map();
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(listener);
  }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
  dispatch(type, value = {}) {
    const event = { type, preventDefault() {}, stopPropagation() {}, ...value };
    for (const listener of [...(this.listeners.get(type) || [])]) listener(event);
    return event;
  }
}

(async () => {
  const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js');
  const source = ts.createSourceFile('engine.ts', fs.readFileSync('src/lib/scene/engine.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const scene = source.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'ChristmasScene');
  const constructor = scene.members.find(ts.isConstructorDeclaration);
  const methods = ['syncAutoRotate', 'animate', 'updateAtmosphereCenter', 'currentFocus', 'onPointerDown', 'onPointerMove', 'onPointerUp', 'pickVisibleRoomHit', 'beginManualExploration', 'zoom'];
  const selected = scene.members.filter(node => node.name && methods.includes(node.name.getText(source)));
  assert.equal(selected.length, methods.length, '使用真实 engine 的更新、阻塞与点击方法');
  const centerFields = ['atmosphereCenter', 'atmosphereCenterTarget', 'atmosphereCenterReady'];
  const selectedCenterFields = scene.members.filter(node => ts.isPropertyDeclaration(node) &&
    node.name && centerFields.includes(node.name.getText(source)));
  assert.equal(selectedCenterFields.length, centerFields.length, '使用真实 engine 的三个雪场中心字段');
  const controlsSetup = constructor.body.statements.filter(node =>
    ts.isExpressionStatement(node) && node.getText(source).startsWith('this.controls.'));
  const manualSetup = constructor.body.statements.filter(node => ts.isExpressionStatement(node) &&
    ts.isBinaryExpression(node.expression) && ['this.walking', 'this.roomLook'].includes(node.expression.left.getText(source)));
  assert.equal(manualSetup.length, 2, '使用实际构造器的移动、环顾可用条件');
  const report = { result: '', drag: [], movement: [], collisionStops: [], blocked: [], clicks: [], autoRotate: false, manualPauses: [], atmosphereCenterReuseFrames: 0 };

  function fixture(height = 4.3, tilt = -1.4) {
    const window = new Events(), document = new Events(), element = new Events();
    document.hidden = false; document.activeElement = null; document.dialogOpen = false;
    document.querySelector = () => document.dialogOpen ? {} : null;
    element.style = {}; element.clientWidth = 1000; element.clientHeight = 700;
    element.getRootNode = () => document;
    element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 700 });
    const captured = new Set();
    element.setPointerCapture = id => captured.add(id);
    element.hasPointerCapture = id => captured.has(id);
    element.releasePointerCapture = id => captured.delete(id);
    const environment = { THREE, OrbitControls, window, document, CustomEvent, performance, console };
    function load(file) {
      const exports = {};
      vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      }).outputText, { ...environment, exports, require: () => THREE });
      return exports;
    }
    const { WalkControls, canWalkSafelyAt } = load('src/lib/scene/WalkControls.ts');
    const { RoomLookControls } = load('src/lib/scene/RoomLookControls.ts');
    const { constrainCameraMove } = load('src/lib/scene/CameraCollision.ts');
    const { frameDeadline } = load('src/lib/scene/FramePacing.ts');
    const exports = {};
    vm.runInNewContext(ts.transpileModule(`export class Probe {
      ${selectedCenterFields.map(node => node.getText(source)).join('\n')}
      ${selected.map(node => node.getText(source)).join('\n')}
      setupControls() { ${controlsSetup.map(node => node.getText(source)).join('\n')} }
      setupManual() { ${manualSetup.map(node => node.getText(source)).join('\n')} }
    }`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { ...environment, exports, WalkControls, RoomLookControls, constrainCameraMove, frameDeadline,
      IDLE_INTERACTION: { phase: 'idle', name: '', actionLabel: '' },
      UPPER_BOUNDS: { minX: -5.65, maxX: 5.65, minZ: -4.27, maxZ: 5.12 },
      BASEMENT_BOUNDS: { minX: -5.65, maxX: 5.65, minZ: -4.4, maxZ: 5.65 } });
    const camera = new THREE.PerspectiveCamera(43, 1000 / 700, .1, 180);
    camera.position.set(-8, height, 10);
    const controls = new OrbitControls(camera, element);
    const noop = () => {};
    const focus = () => ({ busy: false, update: noop, clear: noop });
    const material = () => ({ opacity: 1, transparent: false });
    const probe = new exports.Probe();
    Object.assign(probe, {
      camera, controls, restingTarget: new THREE.Vector3(-8, height + tilt, 3),
      renderer: { domElement: element, shadowMap: {}, info: { reset: noop, render: { calls: 0, triangles: 0 } } },
      host: { dataset: {}, dispatchEvent: event => probe.events.push(event) }, events: [],
      inside: false, underground: false, explorationEnabled: true, manualExploration: false, pendingGift: '', disposed: false,
      presentation: { blocked: false, update: noop }, journey: { busy: false, update: noop, hoverDoor: noop },
      floorJourney: { busy: false, update: noop }, showcase: { active: false, update: noop, rotate: noop, canActivateDetail: () => false, activateDetail: () => false },
      exhibitFocus: focus(), basementFocus: focus(), reducedMotion: { matches: false },
      settings: { rotation: false, snow: 0, scattered: false },
      budget: { quality: 1, sample: () => null, resetWindow: noop }, sky: { material: { uniforms: { time: { value: 0 } } } },
      frameHealth: { sample: noop, snapshot: () => ({p50: 0, p95: 0, p99: 0, longFrames: 0}) },
      atmosphere: { update: (...args) => assert.equal(args[5], probe.atmosphereCenter, '真实 animate 将复用的中心对象传给雪场') },
      world: { groundHeight: () => 0, update: noop, chalet: { door: { openness: 0, leaf: new THREE.Object3D() } }, gifts: { items: [] } },
      interior: { update: noop }, basement: { update: noop }, basementAccess: { userData: {} },
      cameraDoorBox: new THREE.Box3(), cameraDoorOpenness: NaN, cameraGiftBoxes: [], cameraGiftProgress: [],
      cameraObstacles: [[], [], []], lastCameraPose: camera.position.clone(), lastCameraZone: -1,
      memories: { update: noop }, snow: { geometry: { attributes: { position: {} } } },
      tree: { ornaments: [], needles: { material: material() }, frosted: { material: material() }, foliage: { material: material() }, star: { rotation: {} } },
      ornamentInstances: { update: noop }, elapsed: 0, last: 0, nextFrame: 0, lastStats: 0,
      lastShadow: 0, lastDoorShadow: 0, lastBasementShadow: 0, cpuTotal: 0, cpuSamples: 0,
      pointerStart: new THREE.Vector2(), showcasePointer: new THREE.Vector2(), activePointer: -1,
      previewTouches: new Map(), pointerDragged: false, interaction: { phase: 'idle' }, interactionTarget: null,
      syncInteraction: noop, renderScene: noop, resize: noop, publishInteraction: noop,
      canWalkRoom: (x, z) => canWalkSafelyAt(x, z, probe.inside, []),
      pickMemory: () => { probe.memoryHitDistance = 1; return 'test-memory'; },
      pickAction: () => { probe.actionHitDistance = Infinity; return null; },
      pickExhibit: () => null, pickRoomFocus: () => null,
    });
    probe.setupControls(); camera.lookAt(controls.target);
    probe.setupManual();
    element.addEventListener('pointerdown', probe.onPointerDown);
    element.addEventListener('pointermove', probe.onPointerMove);
    element.addEventListener('pointerup', probe.onPointerUp);
    let timestamp = 0;
    const centerReference = probe.atmosphereCenter, targetReference = probe.atmosphereCenterTarget;
    assert.equal(probe.atmosphereCenterReady, false, '真实字段初值尚未建立雪场中心');
    const tick = (frames = 1) => {
      for (let i = 0; i < frames; i++) {
        probe.animate(timestamp += 1000 / 60);
        assert.equal(probe.atmosphereCenter, centerReference, '完整 animate 复用雪场中心对象');
        assert.equal(probe.atmosphereCenterTarget, targetReference, '完整 animate 复用雪场目标对象');
        assert.equal(probe.atmosphereCenterReady, true, '真实更新建立中心状态');
        assert([...centerReference.toArray(), ...targetReference.toArray()].every(Number.isFinite), '中心和目标坐标保持有限值');
        assert.equal(centerReference.y, 0, '真实中心保持地平面高度');
        report.atmosphereCenterReuseFrames++;
      }
    };
    const pointer = (x, y, overrides = {}) => ({ pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0, buttons: 1,
      clientX: x, clientY: y, pageX: x, pageY: y, ctrlKey: false, metaKey: false, shiftKey: false, ...overrides });
    const key = (code, overrides = {}) => ({ code, metaKey: false, ctrlKey: false, altKey: false, ...overrides });
    const pose = () => ({ position: camera.position.clone(), target: controls.target.clone(), direction: camera.getWorldDirection(new THREE.Vector3()) });
    const assertStill = (before, message) => {
      assert(camera.position.distanceTo(before.position) < 1e-9, message + '位置');
      assert(controls.target.distanceTo(before.target) < 1e-9, message + '视线');
    };
    const cleanup = () => { probe.roomLook.dispose(); probe.walking.dispose(); controls.dispose(); };
    tick();
    return { probe, camera, controls, window, document, element, tick, pointer, key, pose, assertStill, cleanup };
  }

  {
    const f = fixture(), { camera, controls, element, pointer, tick, probe } = f;
    const original = f.pose();
    element.dispatch('pointerdown', pointer(100, 100));
    element.dispatch('pointermove', pointer(106, 100)); tick();
    f.assertStill(original, '六像素点击不触发拖动');
    element.dispatch('pointerup', pointer(106, 100, { buttons: 0 }));
    assert.equal(probe.events.filter(event => event.type === 'memory-select').length, 1, '七像素以内仍可点击');
    const clicks = probe.events.length;
    element.dispatch('pointerdown', pointer(100, 100));
    element.dispatch('pointermove', pointer(107, 100)); tick();
    assert(camera.position.distanceTo(original.position) < 1e-9, '七像素开始原地环顾');
    assert(controls.target.distanceTo(original.target) > .01, '室外环顾真实改变视线');
    element.dispatch('pointerup', pointer(107, 100, { buttons: 0 }));
    assert.equal(probe.events.length, clicks, '拖动后不误打开详情');
    report.clicks.push('6px点击保留', '7px拖动阻止误点击');
    element.dispatch('pointerdown', pointer(100, 100));
    for (const [name, x, y] of [['左转', 400, 100], ['完整环顾', 2000, 100], ['抬头极限', 2000, -10000], ['低头极限', 2000, 10000]]) {
      element.dispatch('pointermove', pointer(x, y)); tick();
      assert(camera.position.distanceTo(original.position) < 1e-9, name + '不围绕房屋公转');
      const polar = new THREE.Spherical().setFromVector3(controls.target.clone().sub(camera.position)).phi;
      assert(polar >= .08 - 1e-9 && polar <= Math.PI - .08 + 1e-9, name + '不翻转');
      report.drag.push({ action: name, positionChange: camera.position.distanceTo(original.position), polar });
    }
    element.dispatch('pointermove', pointer(2000, 9990)); tick();
    assert(camera.getWorldDirection(new THREE.Vector3()).y > -Math.cos(.08), '极限后反向拖动立即恢复');
    element.dispatch('pointerup', pointer(2000, 9990, { buttons: 0 }));
    const stopped = f.pose(); tick(120); f.assertStill(stopped, '停止拖动120帧不漂');
    for (const overrides of [{ button: 2, buttons: 2 }, { button: 0, ctrlKey: true }]) {
      const before = f.pose();
      element.dispatch('pointerdown', pointer(100, 100, overrides));
      element.dispatch('pointermove', pointer(220, 160, overrides));
      element.dispatch('pointerup', pointer(220, 160, { ...overrides, buttons: 0 })); tick(120);
      assert(camera.position.distanceTo(before.position) < 1e-9, '右键/修饰键不能轨道平移');
    }
    f.cleanup();
  }

  for (const height of [1.68, 4.3, 9]) for (const tilt of [-1.4, 1.4]) {
    for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'wheel', 'zoom-in', 'zoom-out']) {
      const f = fixture(height, tilt), before = f.pose();
      if (code === 'wheel') {
        for (let i = 0; i < 4; i++) { f.element.dispatch('wheel', { deltaY: -100, deltaMode: 0, ctrlKey: false, metaKey: false }); f.tick(); }
        f.tick(30); // 连续滚轮余量收敛后验证停止；保留真实 animate。
      } else if (code.startsWith('zoom-')) {
        f.probe.zoom(code === 'zoom-in' ? .9 : 1.1); f.tick();
      } else {
        f.window.dispatch('keydown', f.key(code)); f.tick(45); f.window.dispatch('keyup', f.key(code));
      }
      const after = f.pose(), movement = after.position.clone().sub(before.position);
      assert(movement.length() > .1, code + '从高预设也可真实移动');
      const directional = ['KeyW','KeyS','wheel','zoom-in','zoom-out'].includes(code);
      const ySign = Math.sign(before.direction.y) * (['KeyS','zoom-out'].includes(code) ? -1 : 1);
      const upwardBlocked = ySign > 0 && height >= 4.3;
      if (directional && !upwardBlocked) assert((after.position.y - height) * ySign > .01, code + '沿当前俯仰升降，后退反向');
      else assert(Math.abs(after.position.y-height)<1e-9, code + '侧移或上限不改变高度');
      if(height<=4.3) assert(after.position.y>=.9 && after.position.y<=4.3, '室外眼高受地面相对上下限约束');
      assert(after.target.clone().sub(after.position).distanceTo(before.target.clone().sub(before.position)) < 1e-9, code + '保持原视线向量');
      assert(after.direction.distanceTo(before.direction) < 1e-9, code + '不发生上下漂或俯仰回弹');
      const horizontal = new THREE.Vector3(before.direction.x, 0, before.direction.z).normalize();
      const right = new THREE.Vector3(-horizontal.z, 0, horizontal.x);
      const expected = code === 'KeyA' ? right.negate() : code === 'KeyD' ? right : code === 'KeyS' || code === 'zoom-out' ? horizontal.negate() : horizontal;
      assert(new THREE.Vector3(movement.x,0,movement.z).normalize().dot(expected) > .999999, code + '水平前后左右仍随视线方向移动');
      f.tick(120); f.assertStill(after, code + '松开120帧停止');
      report.movement.push({ input: code, height, tilt, resultHeight: after.position.y }); f.cleanup();
    }
  }

  for (const block of ['presentation', 'journey', 'floorJourney', 'showcase', 'focus', 'pendingGift', 'exploration', 'controls', 'dialog']) {
    const f = fixture();
    const setBlocked = value => {
      if (block === 'presentation') f.probe.presentation.blocked = value;
      else if (block === 'showcase') f.probe.showcase.active = value;
      else if (block === 'focus') f.probe.exhibitFocus.busy = value;
      else if (block === 'pendingGift') f.probe.pendingGift = value ? 'test' : '';
      else if (block === 'exploration') f.probe.explorationEnabled = !value;
      else if (block === 'controls') f.controls.enabled = !value;
      else if (block === 'dialog') f.document.dialogOpen = value;
      else f.probe[block].busy = value;
    };
    setBlocked(true); const before = f.pose();
    f.element.dispatch('pointerdown', f.pointer(100, 100));
    f.element.dispatch('pointermove', f.pointer(240, 160));
    f.element.dispatch('pointerup', f.pointer(240, 160, { buttons: 0 }));
    f.element.dispatch('wheel', { deltaY: -100, deltaMode: 0 });
    f.probe.zoom(.9);
    f.window.dispatch('keydown', f.key('KeyW'));
    // 待展品状态下完整 animate 会尝试打开真实礼盒；这里直接执行真实 walking.update。
    f.probe.walking.update(.04); f.assertStill(before, block + '阻止手动控制');
    setBlocked(false); f.tick(120); f.assertStill(before, block + '解除后没有残留移动');
    f.element.dispatch('pointerdown', f.pointer(100, 100));
    f.element.dispatch('pointermove', f.pointer(130, 100));
    f.window.dispatch('keydown', f.key('KeyW'));
    setBlocked(true); const interrupted = f.pose();
    f.element.dispatch('pointermove', f.pointer(260, 160));
    f.probe.walking.update(.04); f.assertStill(interrupted, block + '中途阻塞终止拖动与行走');
    setBlocked(false);
    f.element.dispatch('pointermove', f.pointer(300, 200));
    f.element.dispatch('pointerup', f.pointer(300, 200, { buttons: 0 }));
    f.tick(120); f.assertStill(interrupted, block + '中断后不恢复旧拖动与按键');
    report.blocked.push(block); f.cleanup();
  }

  for (const input of ['wheel', 'zoom-in', 'KeyW']) {
    const f = fixture(), before = f.pose();
    f.probe.cameraObstacles[0].push(new THREE.Box3(new THREE.Vector3(-9, 0, 9.35), new THREE.Vector3(-7, 10, 9.55)));
    if (input === 'wheel') f.element.dispatch('wheel', { deltaY: -1000, deltaMode: 0 });
    else if (input === 'zoom-in') f.probe.zoom(.8);
    else f.window.dispatch('keydown', f.key(input));
    f.tick(input === 'KeyW' || input === 'wheel' ? 30 : 1);
    if (input === 'KeyW') f.window.dispatch('keyup', f.key(input));
    const stopped = f.pose();
    assert(stopped.position.z >= 9.78 - 1e-6 && stopped.position.z < 9.81, input + '被实际挡体安全截停');
    assert(stopped.target.clone().sub(stopped.position).distanceTo(before.target.clone().sub(before.position)) < 1e-9,
      input + '实际碰撞修正同步观察点，不改变俯仰');
    assert(stopped.direction.distanceTo(before.direction) < 1e-9, input + '截停视线保持');
    f.tick(120); f.assertStill(stopped, input + '截停后120帧不漂');
    report.collisionStops.push(input); f.cleanup();
  }

  {
    const f = fixture(), before = f.pose();
    f.probe.settings.rotation = true; f.tick(60);
    assert(f.controls.autoRotate && f.camera.position.distanceTo(before.position) > .01, '显式自动展示仍能旋转');
    f.probe.settings.rotation = false; f.tick();
    const stopped = f.pose(); f.tick(120); f.assertStill(stopped, '关闭自动展示后无阻尼残留');
    report.autoRotate = true; f.cleanup();
  }
  for (const input of ['drag', 'KeyW', 'wheel', 'zoom-in', 'zoom-out']) {
    const f = fixture(); f.probe.settings.rotation = true; f.tick(30);
    assert(f.controls.autoRotate, '手动导航前自动展示正在旋转');
    if (input === 'drag') {
      f.element.dispatch('pointerdown', f.pointer(100, 100));
      f.element.dispatch('pointermove', f.pointer(180, 120));
      f.element.dispatch('pointerup', f.pointer(180, 120, { buttons: 0 }));
    } else if (input === 'KeyW') {
      f.window.dispatch('keydown', f.key(input)); f.tick(); f.window.dispatch('keyup', f.key(input));
    } else if (input === 'wheel') f.element.dispatch('wheel', { deltaY: -100, deltaMode: 0 });
    else f.probe.zoom(input === 'zoom-in' ? .9 : 1.1);
    f.tick();
    assert(f.probe.manualExploration && !f.controls.autoRotate, input + '立即暂停自动展示');
    if (input === 'wheel') f.tick(30);
    const stopped = f.pose(); f.tick(120); f.assertStill(stopped, input + '停止后不自动恢复绕屋公转');
    report.manualPauses.push(input); f.cleanup();
  }
  report.result = '真实OrbitControls与完整engine更新：室外原地环顾、高度保持、停止无漂移、点击阈值及阻塞保护通过';
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
