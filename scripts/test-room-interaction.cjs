const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const parsed = ts.createSourceFile('engine.ts', fs.readFileSync('src/lib/scene/engine.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const scene = parsed.statements.find(n => ts.isClassDeclaration(n) && n.name.text === 'ChristmasScene');
  const selected = ['activateRoomFocus', 'describeRoomFocus', 'publishInteraction', 'setFocusInteraction', 'onPointerDown', 'onPointerUp', 'clearPointerGesture', 'pickVisibleRoomHit'];
  const members = scene.members.filter(n => n.name && selected.includes(n.name.getText(parsed)));
  assert.equal(members.length, selected.length, '保留真实交互方法与清理/拾取依赖');
  const lookExports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/RoomLookControls.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: lookExports, require: () => THREE,
    window: { addEventListener() {}, removeEventListener() {} },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} } });
  const exported = {};
  vm.runInNewContext(ts.transpileModule(`export class Probe { ${members.map(n => n.getText(parsed)).join('\n')} }`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: exported, THREE, COMPUTER_EGG_ID: 'study-computer', CustomEvent,
    IDLE_INTERACTION: load('src/lib/scene/interactionState.ts').IDLE_INTERACTION, performance });
  const room = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false });
  await room.readyPromise;
  const desk = room.root.getObjectByName('arc-memory-desk');
  const computer = desk.getObjectByName('large-study-monitor');
  const paper = desk.getObjectByName('cet6-exam-paper-0');
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 2.05, 4.4);
  const controls = { target: new THREE.Vector3(0, 1.55, -2.9), enabled: true, update() {} };
  const bounds = { minX: -5.65, maxX: 5.65, minZ: -4.27, maxZ: 5.12 };
  const obstacles = [];
  room.root.updateMatrixWorld(true);
  room.root.traverse(o => {
    if (!o.userData.walkObstacle) return;
    const b = new THREE.Box3().setFromObject(o);
    obstacles.push({ minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z });
  });
  const { canWalkSafelyAt } = load('src/lib/scene/WalkControls.ts');
  const safe = (x, z) => canWalkSafelyAt(x, z, true, obstacles, bounds);
  const { ExhibitFocus } = load('src/lib/scene/ExhibitFocus.ts');
  const focus = new ExhibitFocus(camera, controls, safe, bounds);
  const events = [];
  const probe = new exported.Probe();
  const element = { addEventListener() {}, removeEventListener() {}, hasPointerCapture: () => false, releasePointerCapture() {} };
  Object.assign(probe, {
    currentFocus: focus, walking: { clear() {} },
    roomLook: new lookExports.RoomLookControls(element, camera, controls, () => controls.enabled && !focus.busy, safe),
    previewTouches: new Map(), previewPinch: 0, activePointer: -1, pointerDragged: false, pointerGestureVersion: 0,
    renderer: { domElement: element }, inside: true, underground: false, interior: { root: room.root }, raycaster: new THREE.Raycaster(),
    interaction: { phase: 'idle', name: '', actionLabel: '' }, interactionTarget: null, explorationEnabled: true,
    host: { dataset: {}, dispatchEvent: e => events.push(e) },
  });
  probe.activateRoomFocus(computer);
  assert(focus.busy, '电脑首次点击沿书桌净空路线靠近');
  assert.equal(events.filter(event => event.type === 'desk-easter-egg').length, 0, '移动完成前不展示电脑图片');
  assert.equal(events.at(-1).detail.phase, 'approaching', '第一次靠近发布真实移动状态');
  for (let i = 0; i < 240 && focus.busy; i++) {
    focus.update(1 / 60);
    assert(safe(camera.position.x, camera.position.z), '电脑靠近每帧保留净空');
  }
  assert.equal(focus.focusedId, 'upper-desk');
  const position = camera.position.clone();
  const target = controls.target.clone();
  probe.activateRoomFocus(computer);
  assert.equal(events.at(-1).detail, 'computer', '到位第二次点击打开横版电脑详情');
  probe.activateRoomFocus(paper);
  assert.equal(events.at(-1).detail, 'papers', '同一桌前位置可打开散落草稿纸');
  assert(camera.position.equals(position) && controls.target.equals(target), '图片详情不改动底层相机姿态');
  let picked = 0;
  Object.assign(probe, {
    activePointer: -1, pointerStart: new THREE.Vector2(), showcasePointer: new THREE.Vector2(),
    previewTouches: new Map(), showcase: { active: false }, journey: { busy: false },
    presentation: { blocked: false },
    floorJourney: { busy: false }, pendingGift: '',
    pickMemory: () => null, pickAction: () => { picked++; return null; },
    pickExhibit: () => null, pickRoomFocus: () => null,
  });
  const event = { pointerId: 7, isPrimary: true, pointerType: 'mouse', button: 0, clientX: 100, clientY: 100 };
  probe.onPointerUp(event);
  assert.equal(picked, 0, '没有按下过程的释放不能触发场景动作');
  probe.onPointerDown({ ...event, button: 2 });
  probe.onPointerUp({ ...event, button: 2 });
  assert.equal(picked, 0, '右键不打开物件');
  probe.onPointerDown(event);
  probe.onPointerUp({ ...event, pointerId: 8 });
  assert.equal(picked, 0, '其他指针释放不触发且不打断原指针');
  probe.onPointerUp(event);
  assert.equal(picked, 1, '匹配的主左键点击正常拾取');
  probe.onPointerDown(event);
  probe.onPointerUp({ ...event, clientX: event.clientX + 7 });
  assert.equal(picked, 1, '达到七像素转头阈值时不再触发物件点击');
  probe.onPointerDown(event);
  probe.onPointerUp({ ...event, clientX: event.clientX + 6 });
  assert.equal(picked, 2, '阈值以内仍可正常点击');
  probe.onPointerDown(event);
  probe.pointerDragged = true;
  probe.onPointerUp(event);
  assert.equal(picked, 2, '拖动后回到起点也不误触物件');
  probe.presentation.blocked = true;
  probe.onPointerDown(event);
  probe.onPointerUp(event);
  assert.equal(picked, 2, '入场和主题转场期间不误触场景物品');
  console.log('电脑/草稿纸先靠近再打开、真实逐帧净空、相机保留、主指针和拖动点击区分通过。');
})().catch(error => { console.error(error); process.exitCode = 1; });
