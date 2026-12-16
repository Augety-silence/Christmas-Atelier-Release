const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { ExhibitFocus } = load('src/lib/scene/ExhibitFocus.ts');
  const { IDLE_INTERACTION } = load('src/lib/scene/interactionState.ts');
  const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js');
  const source = ts.createSourceFile('engine.ts', fs.readFileSync('src/lib/scene/engine.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const definition = source.statements.find(node => ts.isClassDeclaration(node) && node.name.text === 'ChristmasScene');
  const names = new Set([
    'publishInteraction', 'setFocusInteraction', 'syncInteraction', 'cancelInteraction',
    'setExplorationEnabled', 'setMoveIntent', 'activateInteraction', 'activateRoomFocus',
    'activateExhibit', 'pickRoomFocus', 'pickVisibleRoomHit', 'pickCollectible', 'collectibleDistance', 'pickExhibit', 'onGiftKey', 'onPointerDown',
    'onPointerUp', 'onPointerMove', 'onPointerCancel', 'previewTouchDistance',
    'onPointerLeave', 'onExplorationBlur', 'syncAutoRotate', 'describeRoomFocus', 'clearPointerGesture',
  ]);
  const members = definition.members.filter(node => node.name && names.has(node.name.getText(source)));
  assert.equal(members.length, names.size, '执行完整真实方法，不使用替代交互实现');
  let dialog = false, now = 100;
  class Element {
    constructor(selector = '') { this.selector = selector; }
    closest(selector) { return selector === this.selector ? this : null; }
  }
  const document = { querySelector: () => dialog ? {} : null, hidden: false, activeElement: null,
    addEventListener() {}, removeEventListener() {} };
  const walkingExports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/WalkControls.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: walkingExports, require: () => THREE, document,
    window: { addEventListener() {}, removeEventListener() {} } });
  const lookExports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/RoomLookControls.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: lookExports, require: () => THREE,
    window: { addEventListener() {}, removeEventListener() {} } });
  const exported = {};
  vm.runInNewContext(ts.transpileModule(`export class Probe { ${members.map(node => node.getText(source)).join('\n')} }`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: exported, THREE, IDLE_INTERACTION, COMPUTER_EGG_ID: 'study-computer',
    CustomEvent, Element, document, performance: { now: () => now } });

  function fixture() {
    dialog = false;
    const probe = new exported.Probe();
    const events = [], rotations = [], intents = [], opened = [];
    const camera = new THREE.PerspectiveCamera(60, 1, .1, 100);
    camera.position.set(0, 1.6, 4);
    const controls = new OrbitControls(camera, null);
    controls.target.set(0, 1.6, -2);
    controls.update();
    const bounds = { minX: -6, maxX: 6, minZ: -6, maxZ: 6 };
    let safe = true;
    const focus = new ExhibitFocus(camera, controls, () => safe, bounds);
    const root = new THREE.Group();
    const showcase = { active: false, bookReading: null, detailOpen: false,
      open(object, name) { opened.push({ object, name }); this.active = true; return true; },
      rotate(x, y) { rotations.push([x, y]); }, zoom() {}, canActivateDetail: () => false,
      activateDetail: () => false, toggleDetail: () => false };
    Object.assign(probe, {
      interaction: { ...IDLE_INTERACTION }, interactionTarget: null, hoverInteractionTarget: null, hoverPose: null, blockedUntil: 0,
      explorationEnabled: true, currentFocus: focus, exhibitFocus: focus,
      presentation: { blocked: false }, journey: { busy: false, hoverDoor() {} },
      floorJourney: { busy: false }, showcase, pendingGift: '', inside: true, underground: false,
      walking: { clear() {}, setIntent: (...args) => intents.push(args) },
      reducedMotion: { matches: false },
      host: { dataset: {}, dispatchEvent: event => events.push(event) }, camera, controls,
      settings: { rotation: true }, interior: { root, wall: { root: new THREE.Group() } }, basement: { root: new THREE.Group() },
      basementAccess: { userData: {} }, memories: { photos: () => [{ record: { id: 'photo-01' } }] },
      renderer: { domElement: { style: {}, addEventListener() {}, removeEventListener() {},
        setPointerCapture() {}, hasPointerCapture: () => false, releasePointerCapture() {},
        getBoundingClientRect: () => ({ left: 20, top: 30, width: 400, height: 300 }) } },
      activePointer: -1, pointerDragged: false, pointerGestureVersion: 0, pointerStart: new THREE.Vector2(),
      showcasePointer: new THREE.Vector2(), previewTouches: new Map(), previewPinch: 0,
      raycaster: new THREE.Raycaster(), actionHitDistance: Infinity, memoryHitDistance: Infinity,
      pickMemory(event) {
        this.memoryHitDistance = Infinity;
        const r = this.renderer.domElement.getBoundingClientRect();
        this.camera.updateMatrixWorld(true);
        this.raycaster.setFromCamera(new THREE.Vector2((event.clientX-r.left)/r.width*2-1, -(event.clientY-r.top)/r.height*2+1), this.camera);
        return null;
      },
      pickAction() { this.actionHitDistance = Infinity; return null; }, pickExhibit: () => null,
      closeGiftView() { showcase.active = false; },
    });
    probe.roomLook = new lookExports.RoomLookControls(probe.renderer.domElement, camera, controls,
      () => probe.explorationEnabled && controls.enabled && !focus.busy && !showcase.active, () => true);
    const book = new THREE.Mesh(new THREE.BoxGeometry(.7, .7, .15), new THREE.MeshBasicMaterial());
    book.position.set(0, 1.6, -2);
    book.userData = { inspectable: true, inspectName: '摆渡人 1', roomFocus: {
      id: 'desk-books', position: new THREE.Vector3(0, 1.6, 1), target: new THREE.Vector3(0, 1.6, -2),
    } };
    root.add(book); root.updateMatrixWorld(true);
    return { probe, focus, camera, controls, root, book, events, rotations, intents, opened,
      block: () => { safe = false; } };
  }
  function key(value = 'e', extra = {}) {
    return { key: value, repeat: false, target: { closest: () => null }, ctrlKey: false, metaKey: false, altKey: false,
      preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...extra };
  }
  function settle(fixture) {
    for (let i = 0; i < 180 && fixture.focus.busy; i++) fixture.focus.update(1 / 60);
    assert.equal(fixture.focus.busy, false);
    fixture.probe.syncInteraction();
  }
  function sideBook(fixture) {
    const book = fixture.book.clone();
    book.position.x = 1.8;
    book.userData = { inspectable: true, inspectName: '摆渡人 2', roomFocus: {
      id: 'side-book', position: new THREE.Vector3(1.8, 1.6, 1), target: new THREE.Vector3(1.8, 1.6, -2),
    } };
    fixture.root.add(book); fixture.root.updateMatrixWorld(true);
    return book;
  }
  function pointerTo(fixture, object) {
    fixture.camera.updateMatrixWorld(true);
    const projected = object.getWorldPosition(new THREE.Vector3()).project(fixture.camera);
    const rect = fixture.probe.renderer.domElement.getBoundingClientRect();
    return { pointerId: 7, buttons: 0, clientX: rect.left + (projected.x + 1) * rect.width / 2,
      clientY: rect.top + (1 - projected.y) * rect.height / 2 };
  }
  function wheelControls(fixture) {
    const listeners = new Map();
    const element = { clientHeight: 300, addEventListener: (name, handler) => listeners.set(name, handler),
      removeEventListener: name => listeners.delete(name) };
    const controls = new lookExports.RoomLookControls(element, fixture.camera, fixture.controls, () => true, () => true);
    fixture.probe.roomLook = controls;
    return { controls, wheel(deltaY) {
      let prevented = false;
      listeners.get('wheel')({ deltaY, deltaMode: 0, ctrlKey: false, metaKey: false,
        preventDefault() { prevented = true; } });
      assert(prevented, '实际滚轮事件由室内行走处理');
    } };
  }
  // 从实际表面射线测试两米边界，禁止用物品原点或预设观察位置替代距离。
  function nearFixture(distance) {
    const f = fixture();
    f.book.geometry.dispose(); f.book.geometry = new THREE.BoxGeometry(.5, .5, .5);
    f.camera.position.set(0, 1.6, f.book.position.z + .25 + distance);
    f.controls.target.copy(f.book.position); f.controls.update(); f.camera.updateMatrixWorld(true);
    f.root.updateMatrixWorld(true);
    return f;
  }
  function click(f, object, pointerType = 'mouse') {
    const pointer = { ...pointerTo(f, object), pointerType, isPrimary: true, button: 0, buttons: 1 };
    f.probe.onPointerDown(pointer);
    f.probe.onPointerUp({ ...pointer, buttons: 0 });
  }
  for (const distance of [1.99, 2, 2.01]) {
    for (const input of ['e', 'click', 'touch-button']) {
      const near = nearFixture(distance);
      const position = near.camera.position.clone(), target = near.controls.target.clone();
      near.probe.onPointerMove(pointerTo(near, near.book));
      assert(Math.abs(near.probe.hoverInteractionTarget.distance - distance) < 1e-9,
        '悬停距离来自实际射线命中的书本表面');
      assert.equal(near.probe.interaction.actionLabel, distance <= 2 ? '拿起查看' : '靠近');
      if (input === 'e') near.probe.onGiftKey(key());
      else if (input === 'click') click(near, near.book);
      else near.probe.activateInteraction();
      if (distance <= 2) {
        assert.equal(near.opened.length, 1, `${distance} 米 ${input} 首次输入直接打开`);
        assert.equal(near.opened[0].object, near.book);
        assert.equal(near.focus.busy, false, '近距交互不启动靠近路径');
        assert(near.camera.position.equals(position) && near.controls.target.equals(target),
          '直接拿起不会改变相机位置和朝向');
        assert.equal(near.probe.interaction.phase, 'idle');
        near.probe.onGiftKey(key('Escape'));
        assert.equal(near.probe.showcase.active, false, '近距详情可由 Esc 收起');
        assert(near.camera.position.equals(position) && near.controls.target.equals(target), '收起后保持原观察姿态');
      } else {
        assert.equal(near.opened.length, 0, '两米外不提前弹出详情');
        assert.equal(near.focus.busy, true, '两米外保留现有靠近流程');
        settle(near); near.probe.onPointerLeave(); near.probe.onGiftKey(key());
        assert.equal(near.opened[0].object, near.book, '靠近后仍可第二次 E 打开同一物品');
      }
    }
  }
  const badgeTouch = nearFixture(1.99);
  badgeTouch.probe.onPointerMove(pointerTo(badgeTouch, badgeTouch.book));
  badgeTouch.probe.onPointerLeave({ relatedTarget: new Element('.exploration-badge') });
  assert.equal(badgeTouch.probe.hoverInteractionTarget.object, badgeTouch.book,
    '从画布移到触屏提示按钮不丢失已指向物品');
  badgeTouch.probe.activateInteraction();
  assert.equal(badgeTouch.opened[0].object, badgeTouch.book, '移入触屏徽标后实际按钮仍可直接拿起');
  const closeFurniture = nearFixture(1.99);
  delete closeFurniture.book.userData.inspectable; delete closeFurniture.book.userData.inspectName;
  closeFurniture.book.userData.roomFocus.id = 'basement-bed';
  closeFurniture.probe.onPointerMove(pointerTo(closeFurniture, closeFurniture.book));
  assert.equal(closeFurniture.probe.interaction.actionLabel, '', '纯家具观察点无虚构拾取动作');
  closeFurniture.probe.onGiftKey(key());
  assert.equal(closeFurniture.opened.length, 0, '近处普通家具不弹出物品详情');
  assert.equal(closeFurniture.focus.busy, true, '普通家具仍移动到合理观察位置');
  const switched = fixture(); switched.probe.activateRoomFocus(switched.book); settle(switched);
  const nearB = switched.book.clone(); nearB.userData = { ...nearB.userData, inspectName: '摆渡人 2',
    roomFocus: { id: 'near-b', position: new THREE.Vector3(.55, 1.6, 1), target: new THREE.Vector3(.55, 1.6, -.5) } };
  nearB.position.set(.55, 1.6, -.5); switched.root.add(nearB); switched.root.updateMatrixWorld(true);
  switched.probe.onPointerMove(pointerTo(switched, nearB));
  assert.equal(switched.probe.hoverInteractionTarget.object, nearB, '已有 ready A 也即时更新鼠标指向 B');
  const switchedPosition = switched.camera.position.clone(); switched.probe.onGiftKey(key());
  assert.equal(switched.opened[0].object, nearB, '鼠标指向近距 B 时不错误打开旧 ready A');
  assert(switched.camera.position.equals(switchedPosition), '跨物品近距交互无需再次移动');

  for (const refresh of [false, true]) {
    const departed = fixture(); departed.probe.activateRoomFocus(departed.book); settle(departed);
    const b = departed.book.clone(); b.position.set(.55, 1.6, -.5);
    b.userData = { ...b.userData, inspectName: '摆渡人 2', roomFocus: { id: 'near-b',
      position: new THREE.Vector3(.55, 1.6, 1), target: b.position.clone() } };
    departed.root.add(b); departed.root.updateMatrixWorld(true);
    departed.probe.onPointerMove(pointerTo(departed, b));
    departed.camera.position.x += .4; departed.controls.target.x += .4; departed.controls.update();
    if (refresh) departed.probe.onPointerMove(pointerTo(departed, b));
    departed.probe.syncInteraction();
    assert.equal(departed.probe.interactionTarget, null, '离开 A 观察位置后旧 ready A 被清理');
    if (refresh) {
      assert.equal(departed.probe.hoverInteractionTarget.object, b, '移动后新指向 B 保留有效hover');
      departed.probe.onGiftKey(key());
      assert.equal(departed.opened[0].object, b, '新指向 B 仍能直接交互');
    } else {
      assert.equal(departed.probe.hoverInteractionTarget, null, '旧悬停姿态失效后清理 B');
      assert.equal(departed.probe.interaction.phase, 'idle', '没有有效hover时不残留 A 提示');
    }
  }
  function cabinetFixture(contentDistance, glassDistance) {
    const f = fixture(); f.book.removeFromParent();
    f.camera.position.set(0, 1.6, 0); f.controls.target.set(0, 1.6, -3); f.controls.update();
    const cabinet = new THREE.Group(); cabinet.name = 'glass-memory-display-cabinet'; cabinet.userData.exhibitId = 'cabinet';
    const content = new THREE.Mesh(new THREE.BoxGeometry(.5, .5, .5), new THREE.MeshBasicMaterial());
    content.position.set(0, 1.6, -contentDistance - .25);
    content.userData = { supportSurface: true, inspectName: '500 天的项链' };
    const glass = new THREE.Mesh(new THREE.BoxGeometry(2, 2, .125), new THREE.MeshBasicMaterial({ transparent: true, opacity: .12, depthWrite: false }));
    glass.position.set(0, 1.6, -glassDistance - .0625);
    cabinet.add(glass, content); f.root.add(cabinet); f.root.updateMatrixWorld(true);
    delete f.probe.pickExhibit;
    return { ...f, cabinet, content, glass };
  }
  const nearCabinet = cabinetFixture(1.99, 1.8);
  nearCabinet.probe.onPointerMove(pointerTo(nearCabinet, nearCabinet.content));
  assert.equal(nearCabinet.probe.hoverInteractionTarget.content, nearCabinet.content);
  assert(Math.abs(nearCabinet.probe.hoverInteractionTarget.distance - 1.99) < 1e-9);
  nearCabinet.probe.onGiftKey(key());
  assert.equal(nearCabinet.opened[0].object, nearCabinet.content, '透明玻璃后两米内具体纪念物直接打开');
  assert(!nearCabinet.focus.busy);
  const farCabinet = cabinetFixture(2.1, 1.9);
  farCabinet.probe.onPointerMove(pointerTo(farCabinet, farCabinet.content));
  assert(Math.abs(farCabinet.probe.hoverInteractionTarget.distance - 2.1) < 1e-9);
  farCabinet.probe.onGiftKey(key());
  assert.equal(farCabinet.opened.length, 0, '柜玻璃两米内但纪念物两米外不能直开');
  assert(farCabinet.focus.busy);
  for (const input of ['e', 'click']) {
    const hiddenCabinet = cabinetFixture(1.8, 1.6);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(2, 2, .125), new THREE.MeshBasicMaterial());
    wall.position.set(0, 1.6, -.8); hiddenCabinet.root.add(wall); hiddenCabinet.root.updateMatrixWorld(true);
    hiddenCabinet.probe.onPointerMove(pointerTo(hiddenCabinet, hiddenCabinet.content));
    assert.equal(hiddenCabinet.probe.interaction.phase, 'idle', '墙后展柜不出现拾取提示');
    if (input === 'e') hiddenCabinet.probe.onGiftKey(key()); else click(hiddenCabinet, hiddenCabinet.content);
    assert.equal(hiddenCabinet.opened.length, 0, 'E 和点击均不穿过不透明墙拿起藏品');
    assert.equal(hiddenCabinet.focus.busy, false);
  }
  const shelfOccluded = cabinetFixture(1.99, 1.6);
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(2, 2, .125), new THREE.MeshBasicMaterial());
  shelf.position.set(0, 1.6, -1.8); shelfOccluded.cabinet.add(shelf); shelfOccluded.root.updateMatrixWorld(true);
  shelfOccluded.probe.onPointerMove(pointerTo(shelfOccluded, shelfOccluded.content));
  shelfOccluded.probe.onGiftKey(key());
  assert.equal(shelfOccluded.opened.length, 0, '透明柜玻璃后的不透明隔板仍阻止直接穿板拾取藏品');
  for (const input of ['e', 'click', 'touch-button']) {
    const closePhoto = fixture(); closePhoto.book.removeFromParent();
    const photo = new THREE.Mesh(new THREE.BoxGeometry(.5, .5, .125), new THREE.MeshBasicMaterial());
    photo.position.set(0, 1.6, 2); closePhoto.root.add(photo); closePhoto.root.updateMatrixWorld(true);
    closePhoto.probe.pickExhibit = () => ({ id: 'photos', distance: 1.9375 });
    const rayMemory = closePhoto.probe.pickMemory;
    closePhoto.probe.pickMemory = function(event) {
      rayMemory.call(this, event);
      this.memoryHitDistance = this.raycaster.intersectObject(photo, true)[0]?.distance ?? Infinity;
      return Number.isFinite(this.memoryHitDistance) ? 'photo-close-42' : null;
    };
    closePhoto.probe.onPointerMove(pointerTo(closePhoto, photo));
    if (input === 'e') closePhoto.probe.onGiftKey(key());
    else if (input === 'click') click(closePhoto, photo);
    else closePhoto.probe.activateInteraction();
    assert.equal(closePhoto.events.findLast(event => event.type === 'memory-select')?.detail, 'photo-close-42',
      '近距查看直接打开鼠标指向的具体照片');
    assert.equal(closePhoto.focus.busy, false);
  }

  const hiddenPhoto = fixture(); hiddenPhoto.book.removeFromParent();
  const photoWall = new THREE.Group(); photoWall.userData.exhibitId = 'photos';
  const behindPhoto = new THREE.Mesh(new THREE.BoxGeometry(.5, .5, .125), new THREE.MeshBasicMaterial());
  behindPhoto.position.set(0, 1.6, 2); photoWall.add(behindPhoto);
  hiddenPhoto.root.add(photoWall); hiddenPhoto.probe.interior.wall.root = photoWall;
  const photoBlocker = new THREE.Mesh(new THREE.BoxGeometry(2, 2, .125), new THREE.MeshBasicMaterial());
  photoBlocker.position.set(0, 1.6, 3); hiddenPhoto.root.add(photoBlocker); hiddenPhoto.root.updateMatrixWorld(true);
  delete hiddenPhoto.probe.pickExhibit;
  const hiddenMemoryRay = hiddenPhoto.probe.pickMemory;
  hiddenPhoto.probe.pickMemory = function(event) {
    hiddenMemoryRay.call(this, event);
    this.memoryHitDistance = this.raycaster.intersectObject(behindPhoto, true)[0]?.distance ?? Infinity;
    return Number.isFinite(this.memoryHitDistance) ? 'photo-hidden-42' : null;
  };
  hiddenPhoto.probe.onPointerMove(pointerTo(hiddenPhoto, behindPhoto));
  assert.equal(hiddenPhoto.probe.interaction.phase, 'idle', '不透明家具遮挡照片时没有查看提示');
  click(hiddenPhoto, behindPhoto);
  assert(!hiddenPhoto.events.some(event => event.type === 'memory-select'),
    '单击的原始照片回退分支同样不穿过前方不透明家具');
  const hovered = fixture(), offAxis = sideBook(hovered);
  hovered.probe.onPointerMove(pointerTo(hovered, offAxis));
  assert.equal(hovered.probe.interaction.name, '摆渡人 2');
  hovered.probe.onGiftKey(key());
  assert.equal(hovered.probe.interactionTarget.object, offAxis, '鼠标旁 E 选择悬停书，而不是不同的视线中心书');
  assert(hovered.focus.busy && hovered.opened.length === 0, '悬停 E 沿用先靠近流程');
  settle(hovered);
  hovered.probe.onPointerLeave();
  hovered.probe.onGiftKey(key());
  assert.equal(hovered.opened[0].object, offAxis, '到位后没有有效鼠标悬停时 E 保留原物品');

  const leftCanvas = fixture(), abandoned = sideBook(leftCanvas);
  leftCanvas.probe.onPointerMove(pointerTo(leftCanvas, abandoned));
  leftCanvas.probe.onPointerLeave();
  assert.equal(leftCanvas.probe.interaction.phase, 'idle');
  assert.equal(leftCanvas.probe.hoverInteractionTarget, null, '离开画布清除悬停对象');
  leftCanvas.probe.onGiftKey(key());
  assert.equal(leftCanvas.probe.interactionTarget.object, leftCanvas.book, '离开画布后 E 回退视线中心，不误激活旧悬停书');

  const wheelHover = fixture(), formerBook = sideBook(wheelHover);
  const formerPointer = pointerTo(wheelHover, formerBook);
  wheelHover.probe.onPointerMove(formerPointer);
  assert.equal(wheelHover.probe.hoverInteractionTarget.object, formerBook);
  assert.notEqual(wheelHover.probe.hoverPose.position, wheelHover.camera.position, '悬停姿态保存副本');
  assert.notEqual(wheelHover.probe.hoverPose.target, wheelHover.controls.target);
  const wheel = wheelControls(wheelHover);
  for (let i = 0; i < 8; i++) {
    wheel.wheel(-1200);
    for (let frame = 0; frame < 20; frame++) wheel.controls.update(1 / 60);
  }
  wheelHover.probe.pickMemory(formerPointer);
  assert.equal(wheelHover.probe.pickRoomFocus(), null, '真实滚轮移动后原鼠标位置已不命中旧物品');
  let clearedWalking = 0;
  wheelHover.probe.walking.clear = () => { clearedWalking++; };
  wheelHover.probe.syncInteraction();
  assert.equal(wheelHover.probe.hoverInteractionTarget, null);
  assert.equal(wheelHover.probe.hoverPose, null);
  assert.equal(wheelHover.probe.interaction.phase, 'idle', '滚轮移动撤销旧悬停提示');
  assert.equal(clearedWalking, 0, '撤销悬停不清除正在行走的输入');
  wheel.controls.dispose();

  const immediateWheel = fixture(), immediateFormer = sideBook(immediateWheel);
  immediateWheel.probe.onPointerMove(pointerTo(immediateWheel, immediateFormer));
  const immediateControls = wheelControls(immediateWheel);
  immediateControls.wheel(-120);
  assert(immediateWheel.probe.hoverInteractionTarget, '尚未执行动画帧时旧悬停仍在');
  immediateWheel.probe.onGiftKey(key());
  assert.equal(immediateWheel.probe.hoverInteractionTarget, null);
  assert.equal(immediateWheel.probe.interactionTarget, null);
  assert.equal(immediateWheel.focus.busy, false, '滚轮后下一帧前立即 E 不激活失效悬停或其他物品');
  immediateControls.controls.dispose();

  const turned = fixture(); sideBook(turned);
  turned.probe.onPointerMove(pointerTo(turned, turned.book));
  turned.controls.target.x += .2; turned.camera.lookAt(turned.controls.target);
  turned.probe.onGiftKey(key());
  assert.equal(turned.probe.hoverInteractionTarget, null);
  assert.equal(turned.probe.interactionTarget, null, '转头后立即 E 不激活旧悬停');

  const readyWheel = fixture(); readyWheel.probe.activateRoomFocus(readyWheel.book); settle(readyWheel);
  const tinyWheel = wheelControls(readyWheel); tinyWheel.wheel(-6);
  readyWheel.probe.onGiftKey(key());
  assert.equal(readyWheel.opened[0].object, readyWheel.book, '一厘米以上轻微位移仍在合理观察范围时 E 保留 ready 物品');
  tinyWheel.controls.dispose();
  const departedReady = fixture(); departedReady.probe.activateRoomFocus(departedReady.book); settle(departedReady);
  departedReady.camera.position.x += .4;
  departedReady.probe.onGiftKey(key());
  assert.equal(departedReady.probe.interactionTarget, null);
  assert.equal(departedReady.opened.length, 0, '已离开 ready 观察范围时立即 E 清理旧选中且不重开详情');

  const hoverCabinet = fixture(), hoveredNecklace = new THREE.Group(), otherNecklace = new THREE.Group();
  hoveredNecklace.userData.inspectName = '500 天的项链'; otherNecklace.userData.inspectName = '其他纪念物';
  hoverCabinet.probe.pickRoomFocus = () => null;
  hoverCabinet.probe.pickExhibit = () => ({ id: 'cabinet', distance: 3 });
  hoverCabinet.probe.pickCollectible = () => hoveredNecklace;
  hoverCabinet.probe.onPointerMove({ pointerId: 7, buttons: 0, clientX: 350, clientY: 150 });
  assert.equal(hoverCabinet.probe.hoverInteractionTarget.content, hoveredNecklace);
  hoverCabinet.probe.pickCollectible = () => otherNecklace;
  hoverCabinet.probe.onGiftKey(key());
  assert.equal(hoverCabinet.probe.interactionTarget.content, hoveredNecklace, '悬停 E 保存具体展柜纪念物，不重选视线附近物品');
  settle(hoverCabinet); hoverCabinet.probe.onPointerLeave(); hoverCabinet.probe.onGiftKey(key());
  assert.equal(hoverCabinet.opened[0].object, hoveredNecklace, '到位后离开画布也保留具体展品');

  const hoverPhoto = fixture();
  hoverPhoto.probe.pickRoomFocus = () => null;
  hoverPhoto.probe.pickExhibit = () => ({ id: 'photos', distance: 3 });
  hoverPhoto.probe.pickMemory = () => 'photo-hovered-42';
  hoverPhoto.probe.onPointerMove({ pointerId: 7, buttons: 0, clientX: 350, clientY: 150 });
  assert.equal(hoverPhoto.probe.interaction.name, '照片墙');
  assert.equal(hoverPhoto.probe.interaction.actionLabel, '查看相册', '照片墙远处悬停也提示直接查看');
  assert.equal(hoverPhoto.probe.hoverInteractionTarget.memoryId, 'photo-hovered-42');
  hoverPhoto.probe.onGiftKey(key());
  assert.equal(hoverPhoto.focus.busy, false, '照片墙首次 E 直接打开，不先靠近');
  assert.equal(hoverPhoto.events.at(-1).detail, 'photo-hovered-42', '首次 E 保留鼠标悬停的具体照片');
  dialog = true; hoverPhoto.probe.syncInteraction();
  hoverPhoto.probe.pickMemory = () => 'photo-center-01';
  hoverPhoto.probe.onGiftKey(key());
  assert.equal(hoverPhoto.events.at(-1).detail, 'photo-hovered-42', '照片 E 保留鼠标悬停的具体照片');
  dialog = false;

  for (const clear of [
    f => f.probe.cancelInteraction(), f => f.probe.onExplorationBlur(),
    f => f.probe.setExplorationEnabled(false),
    f => { f.probe.presentation.blocked = true; f.probe.syncInteraction(); },
    f => { dialog = true; f.probe.syncInteraction(); },
    f => f.probe.onGiftKey(key('w')),
    f => f.probe.onPointerMove({ ...pointerTo(f, f.book), buttons: 1 }),
  ]) {
    const stale = fixture(); sideBook(stale);
    stale.probe.onPointerMove(pointerTo(stale, stale.book));
    assert(stale.probe.hoverInteractionTarget);
    clear(stale);
    assert.equal(stale.probe.hoverInteractionTarget, null, '取消、转场、非场景、失焦、输入移动或拖动清理旧悬停');
    assert.equal(stale.probe.interaction.phase, 'idle');
  }

  const sight = fixture();
  sight.probe.onGiftKey(key());
  assert(sight.focus.busy, 'E 以真实视线中心射线选择书本并先靠近');
  assert.equal(sight.probe.interaction.phase, 'approaching');
  assert.equal(sight.probe.host.dataset.exhibitState, 'moving');
  assert.equal(sight.opened.length, 0, '靠近完成前不弹出详情');
  settle(sight);
  assert.equal(sight.probe.interaction.phase, 'ready');
  const eventCount = sight.events.length;
  sight.probe.syncInteraction();
  assert.equal(sight.events.length, eventCount, '静止状态不逐帧派发重复界面事件');
  sight.probe.raycaster.set(new THREE.Vector3(50, 50, 50), new THREE.Vector3(1, 0, 0));
  const position = sight.camera.position.clone(), target = sight.controls.target.clone();
  sight.probe.activateInteraction();
  assert.equal(sight.opened[0].object, sight.book, '界面按钮使用保存对象，不依赖点击按钮后的射线');
  assert(sight.camera.position.equals(position) && sight.controls.target.equals(target), '拿起详情保留观察姿态');
  assert.equal(sight.probe.interaction.phase, 'idle');
  assert.equal(sight.probe.interactionTarget, null);

  const cabinet = fixture();
  const necklace = new THREE.Group(); necklace.userData.inspectName = '500 天的项链';
  cabinet.probe.pickCollectible = () => necklace;
  cabinet.probe.activateExhibit('cabinet');
  assert.equal(cabinet.probe.interactionTarget.content, necklace);
  settle(cabinet);
  cabinet.probe.pickCollectible = () => { throw new Error('按钮不能重新拾取展品'); };
  cabinet.probe.activateInteraction();
  assert.equal(cabinet.opened[0].object, necklace, '展柜按钮同样保存首次选择的具体纪念物');

  const drift = fixture(); drift.probe.activateRoomFocus(drift.book); settle(drift);
  drift.camera.position.x += .4;
  drift.probe.syncInteraction();
  assert.equal(drift.probe.interaction.phase, 'idle', 'WASD 离开观察点后撤销到位提示');
  assert.equal(drift.probe.interactionTarget, null);
  assert.equal(drift.probe.host.dataset.exhibitState, '');
  const held = fixture(); held.probe.activateRoomFocus(held.book); settle(held);
  held.probe.walking = new walkingExports.WalkControls(held.camera, held.controls, () => true, () => false);
  held.probe.walking.setInteriorObstacles(new THREE.Group(), { minX: -6, maxX: 6, minZ: -6, maxZ: 6 });
  held.probe.setMoveIntent('forward', true);
  for (let i = 0; i < 3; i++) { held.probe.walking.update(.05); held.probe.syncInteraction(); }
  assert.equal(held.probe.interaction.phase, 'idle');
  const continued = held.camera.position.clone(); held.probe.walking.update(.05);
  assert(held.camera.position.distanceTo(continued) > .05, '自然离开观察点不清除仍按住的真实触屏行走输入');
  held.probe.walking.dispose();
  const furniture = fixture(); delete furniture.book.userData.inspectable;
  delete furniture.book.userData.inspectName; furniture.book.userData.roomFocus.id = 'basement-bed';
  furniture.probe.activateRoomFocus(furniture.book); settle(furniture);
  assert.equal(furniture.probe.interaction.name, '床边');
  assert.equal(furniture.probe.interaction.actionLabel, '', '纯家具到位不出现没有详情的拿起按钮');
  const blocked = fixture(); blocked.probe.activateRoomFocus(blocked.book); blocked.block();
  blocked.focus.update(.1); blocked.probe.syncInteraction();
  assert.equal(blocked.probe.interaction.phase, 'blocked', '动态障碍停止靠近并给出可恢复反馈');
  assert.equal(blocked.probe.host.dataset.exhibitState, '', '障碍停下后不残留 moving');
  now += 2601; blocked.probe.syncInteraction();
  assert.equal(blocked.probe.interaction.phase, 'idle');
  const canceled = fixture(); canceled.probe.activateRoomFocus(canceled.book);
  const escape = key('Escape'); canceled.probe.onGiftKey(escape);
  assert(escape.prevented && escape.stopped);
  assert(!canceled.focus.busy && canceled.controls.enabled);
  assert.equal(canceled.probe.interactionTarget, null);
  assert.equal(canceled.probe.host.dataset.exhibitState, '');
  const blurred = fixture(); blurred.probe.activateRoomFocus(blurred.book);
  blurred.probe.previewTouches.set(1, new THREE.Vector2()); blurred.probe.activePointer = 1;
  blurred.probe.onExplorationBlur();
  assert(!blurred.focus.busy && blurred.controls.enabled);
  assert.equal(blurred.probe.interaction.phase, 'idle');
  assert.equal(blurred.probe.activePointer, -1); assert.equal(blurred.probe.previewTouches.size, 0);

  for (const extra of [
    { target: { closest: () => ({}) } }, { ctrlKey: true }, { metaKey: true }, { altKey: true }, { repeat: true },
  ]) {
    const isolated = fixture(), ignored = sideBook(isolated);
    isolated.probe.onPointerMove(pointerTo(isolated, ignored));
    isolated.probe.onGiftKey(key('e', extra));
    assert(!isolated.focus.busy && !isolated.probe.interactionTarget, '输入框、对话框、组合键和连发不启动查看');
    assert.equal(isolated.probe.hoverInteractionTarget.object, ignored, '被隔离的键盘事件不消费悬停物品');
  }
  const modal = fixture(); dialog = true; modal.probe.onGiftKey(key());
  assert(!modal.focus.busy); modal.probe.activateInteraction(); assert.equal(modal.opened.length, 0);
  const modalReady = fixture(); modalReady.probe.activateRoomFocus(modalReady.book); settle(modalReady);
  dialog = true; modalReady.probe.syncInteraction();
  assert.equal(modalReady.probe.interaction.phase, 'idle', '原生相册或图片详情接管时清理场景提示');
  assert.equal(modalReady.probe.interactionTarget, null);
  const occluded = fixture();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(2, 2, .1), new THREE.MeshBasicMaterial());
  wall.position.set(0, 1.6, 0); occluded.root.add(wall); occluded.root.updateMatrixWorld(true);
  occluded.probe.onGiftKey(key());
  assert(!occluded.focus.busy, 'E 不穿过近处不透明家具拾取后方书本');
  const disabled = fixture(); disabled.probe.setExplorationEnabled(false);
  disabled.probe.onGiftKey(key()); disabled.probe.setMoveIntent('forward', true);
  assert(!disabled.focus.busy); assert.deepEqual(disabled.intents.at(-1), ['forward', false]);
  disabled.probe.setExplorationEnabled(true); disabled.probe.setMoveIntent('forward', true);
  assert.deepEqual(disabled.intents.at(-1), ['forward', true]);
  disabled.probe.showcase.active = true; disabled.probe.setMoveIntent('forward', true);
  assert.deepEqual(disabled.intents.at(-1), ['forward', false], '详情中触屏行走也遵守控制锁');

  const touch = fixture(); touch.probe.showcase.active = true;
  const point = (pointerId, x, primary = true) => ({ pointerId, pointerType: 'touch', isPrimary: primary,
    button: 0, buttons: 1, clientX: x, clientY: 200 });
  touch.probe.onPointerDown(point(1, 100)); touch.probe.onPointerDown(point(2, 300, false));
  touch.probe.onPointerMove(point(1, 240));
  touch.probe.onPointerCancel({ pointerId: 2 });
  assert.equal(touch.probe.activePointer, 1);
  assert.equal(touch.probe.showcasePointer.x, 240, '双指取消重设剩余触点旋转锚点');
  touch.probe.onPointerMove(point(1, 244));
  assert.deepEqual(touch.rotations.at(-1), [4, 0], '双指接单指无过期锚点突跳');
  touch.probe.onPointerCancel({ pointerId: 99 });
  assert.equal(touch.probe.activePointer, 1, '无关指针取消不打断主指针');
  const count = touch.rotations.length;
  touch.probe.onPointerMove(point(99, 400, false));
  assert.equal(touch.rotations.length, count, '无关触点移动不旋转详情');
  touch.probe.onPointerDown(point(2, 320, false));
  touch.probe.onPointerMove(point(1, 250));
  touch.probe.onPointerUp(point(2, 320, false));
  assert.equal(touch.probe.showcasePointer.x, 250, '正常双指松手也对齐剩余触点');
  touch.probe.onPointerMove(point(1, 253));
  assert.deepEqual(touch.rotations.at(-1), [3, 0]);
  let toggled = 0;
  touch.probe.showcase.activateDetail = () => { toggled++; return true; };
  touch.probe.onPointerUp(point(1, 253));
  assert.equal(toggled, 0, '双指缩放和续转松手不误触书页或帽子细节');
  const photoHover = fixture();
  photoHover.probe.pickRoomFocus = () => null;
  photoHover.probe.pickExhibit = () => ({ id: 'photos', distance: 2 });
  photoHover.probe.onPointerMove({ pointerId: 1, buttons: 0, clientX: 220, clientY: 180 });
  assert.equal(photoHover.probe.interaction.phase, 'hover');
  assert.equal(photoHover.probe.interaction.name, '照片墙', '照片提示使用通用名称');
  photoHover.probe.onPointerLeave();
  assert.equal(photoHover.probe.interaction.phase, 'idle', '离开画布撤销悬停提示');

  const exterior = fixture(); exterior.probe.inside = false;
  exterior.controls.autoRotateSpeed = .45;
  exterior.probe.syncAutoRotate(); assert(exterior.controls.autoRotate);
  exterior.probe.showcase.active = true; exterior.probe.syncAutoRotate();
  const fixed = exterior.camera.position.clone();
  for (let i = 0; i < 60; i++) exterior.controls.update();
  assert.equal(exterior.controls.autoRotate, false);
  assert(exterior.camera.position.distanceTo(fixed) < 1e-10, '室外详情暂停真实 OrbitControls 自动旋转');
  for (const lock of ['pendingGift', 'journey', 'floorJourney', 'presentation']) {
    exterior.probe.showcase.active = false;
    if (lock === 'pendingGift') exterior.probe.pendingGift = 'gift';
    else exterior.probe[lock][lock === 'presentation' ? 'blocked' : 'busy'] = true;
    exterior.probe.syncAutoRotate(); assert.equal(exterior.controls.autoRotate, false);
    if (lock === 'pendingGift') exterior.probe.pendingGift = '';
    else exterior.probe[lock][lock === 'presentation' ? 'blocked' : 'busy'] = false;
  }
  // 直接执行实际动画里的控制事务，验证手动行走与自动旋转的执行顺序。
  const animate = definition.members.find(node => node.name?.getText(source) === 'animate');
  const statements = animate.initializer.body.statements;
  const start = statements.findIndex(node => node.getText(source).startsWith('this.presentation.update('));
  const end = statements.findIndex(node => node.getText(source).startsWith('this.sky.material.uniforms.time'));
  assert(start >= 0 && end > start);
  const frame = vm.runInNewContext(ts.transpileModule(`(function(animationDt, dt) { ${Array.from(statements).slice(start, end).map(node => node.getText(source)).join('\n')} });`, {
    compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
  }).outputText);
  const outdoorWalk = fixture(); outdoorWalk.probe.inside = false;
  outdoorWalk.camera.position.set(12, 1.68, 12); outdoorWalk.controls.target.set(12, 1.68, 0); outdoorWalk.controls.update();
  outdoorWalk.probe.presentation.update = () => {};
  outdoorWalk.probe.reducedMotion = { matches: false };
  outdoorWalk.probe.walking = new walkingExports.WalkControls(outdoorWalk.camera, outdoorWalk.controls, () => false, () => false);
  outdoorWalk.probe.walking.setIntent('forward', true);
  const facing = outdoorWalk.camera.getWorldDirection(new THREE.Vector3());
  for (let i = 0; i < 60; i++) {
    frame.call(outdoorWalk.probe, 1/60, 1/60);
    assert.equal(outdoorWalk.controls.autoRotate, false, '实际动画事务尊重手动行走对自动旋转的暂停');
  }
  assert(outdoorWalk.camera.position.z < 10, '室外真实按住行走正常前进');
  assert(outdoorWalk.camera.getWorldDirection(new THREE.Vector3()).distanceTo(facing) < 1e-8,
    '开启旋转设置时行走保持视角方向');
  outdoorWalk.probe.walking.dispose();
  console.log('探索真实状态、两米实际表面边界、E/点击/触屏直接查看与相机不移动、近B覆盖readyA、玻璃/墙/隔板遮挡、照片与具体藏品、远距靠近、滚轮/转头防误触、输入隔离、双指及自动旋转冻结通过。');
})().catch(error => { console.error(error); process.exitCode = 1; });
