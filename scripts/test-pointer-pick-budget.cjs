const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const THREE = require('three');

const text = fs.readFileSync('src/lib/scene/engine.ts', 'utf8');
const source = ts.createSourceFile('engine.ts', text, ts.ScriptTarget.Latest, true);
const definition = source.statements.find(n => ts.isClassDeclaration(n) && n.name?.text === 'ChristmasScene');
const names = new Set(['pickVisibleRoomHit', 'pickRoomFocus', 'pickExhibit', 'pickCollectible',
  'collectibleDistance', 'onPointerMove', 'onPointerUp', 'onPointerDown',
  'previewTouchDistance', 'publishInteraction', 'describeRoomFocus', 'onGiftKey']);
const members = definition.members.filter(n => n.name && names.has(n.name.getText(source)));
assert.equal(members.length, names.size);
const exportsObject = {};
vm.runInNewContext(ts.transpileModule(`export class Probe {${members.map(n => n.getText(source)).join('\n')}}`, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: exportsObject, THREE, CustomEvent, COMPUTER_EGG_ID: 'study-computer',
  IDLE_INTERACTION: { phase: 'idle', name: '', actionLabel: '' }, document: { querySelector: () => null } });

function fixture(cabinetMode = true) {
  const probe = new exportsObject.Probe();
  const root = new THREE.Group(), cabinet = new THREE.Group(), wall = new THREE.Group();
  cabinet.name = 'glass-memory-display-cabinet'; cabinet.userData.exhibitId = 'cabinet';
  root.add(cabinet, wall);
  const book = new THREE.Mesh(new THREE.BoxGeometry(.5, .5, .15), new THREE.MeshBasicMaterial());
  book.position.set(0, 1.6, -2);
  book.userData = { supportSurface: true, inspectable: true, inspectName: 'probe-book' };
  if (cabinetMode) cabinet.add(book);
  else { book.userData.roomFocus = { id: 'book-focus' }; root.add(book); }
  const camera = new THREE.PerspectiveCamera(65, 4/3, .1, 100);
  camera.position.set(0, 1.6, 0); camera.lookAt(0, 1.6, -2); camera.updateMatrixWorld(true);
  const raycaster = new THREE.Raycaster(), original = raycaster.intersectObject;
  let scans = 0;
  raycaster.intersectObject = function(object, ...args) { if (object === root) scans++; return original.call(this, object, ...args); };
  const selected = [];
  Object.assign(probe, { camera, controls: { target: new THREE.Vector3(0, 1.6, -2) },
    raycaster, inside: true, underground: false, interior: { root, wall: { root: wall } },
    basement: { root }, explorationEnabled: true, presentation: { blocked: false },
    journey: { busy: false, hoverDoor() {} }, floorJourney: { busy: false }, currentFocus: { busy: false },
    showcase: { active: false }, interaction: { phase: 'idle', name: '', actionLabel: '' },
    interactionTarget: null, hoverInteractionTarget: null, hoverPose: null, pendingGift: '',
    host: { dataset: {}, dispatchEvent() {} }, basementAccess: { userData: {} },
    renderer: { domElement: { style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) } },
    activePointer: -1, pointerGestureVersion: 0, pointerDragged: false,
    pointerStart: new THREE.Vector2(), showcasePointer: new THREE.Vector2(), previewTouches: new Map(), previewPinch: 0,
    pickMemory(event) { raycaster.setFromCamera(new THREE.Vector2(event.clientX/400-1, 1-event.clientY/300), camera); this.memoryHitDistance = Infinity; return null; },
    pickAction() { this.actionHitDistance = Infinity; return null; },
    activateExhibit(id, memoryId, content, distance) { selected.push({ id, content, distance }); },
    activateRoomFocus(object, distance) { selected.push({ object, distance }); },
  });
  const event = { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 0, clientX: 400, clientY: 300 };
  return { probe, root, book, raycaster, event, selected, reset() { scans = 0; root.updateMatrixWorld(true); }, get scans() { return scans; } };
}

const results = [];
for (const cabinetMode of [true, false]) {
  const f = fixture(cabinetMode);
  f.reset(); f.probe.onPointerMove(f.event);
  assert.equal(f.probe.interaction.name, 'probe-book');
  assert.equal(f.scans, 1, '一次悬停整屋遮挡只扫描一次');
  f.reset(); f.probe.onPointerDown({ ...f.event, buttons: 1 }); f.probe.onPointerUp(f.event);
  assert.equal(f.scans, 1, '点击重新取射线，单次整屋扫描一次');
  assert.equal(f.selected.length, 1);
  assert.equal(cabinetMode ? f.selected[0].content : f.selected[0].object, f.book);
  f.reset(); f.probe.onPointerDown({ ...f.event, buttons: 1 });
  f.probe.onPointerMove({ ...f.event, buttons: 1, clientX: 408 });
  assert.equal(f.scans, 0, '导航拖动不执行物品或遮挡扫描');
  assert.equal(f.probe.hoverInteractionTarget, null, '拖动清除悬停目标');
  assert.equal(f.probe.hoverPose, null, '拖动清除旧悬停镜位');
  assert.equal(f.probe.pointerDragged, true);
  f.probe.onPointerUp({ ...f.event, clientX: 408 });
  assert.equal(f.selected.length, 1, '导航拖动松手不误拿起');
  const blocker = new THREE.Mesh(new THREE.BoxGeometry(.5, .5, .1), new THREE.MeshBasicMaterial());
  blocker.position.set(0, 1.6, -1); f.root.add(blocker);
  f.reset(); f.probe.onPointerMove(f.event);
  assert.equal(f.probe.hoverInteractionTarget, null, '下一事件中的新遮挡重新判定');
  assert.equal(f.scans, 1);
  blocker.visible = false;
  f.reset(); f.probe.onPointerMove(f.event);
  assert.equal(f.probe.interaction.name, 'probe-book', '隐藏遮挡保持既有过滤');
  f.book.position.x = 4;
  f.reset(); f.probe.onPointerMove(f.event);
  assert.equal(f.probe.hoverInteractionTarget, null, '目标移动后不能使用跨事件旧命中');
  f.probe.pickMemory(f.event);
  assert.equal(f.probe.pickVisibleRoomHit(), null);
  assert.equal(f.probe.pickRoomFocus(), null, '独立调用仍自行拾取');
  f.book.position.x = 0; f.reset();
  f.probe.hoverInteractionTarget = null; f.probe.interactionTarget = null;
  f.probe.onGiftKey({ key: 'e', code: 'KeyE', repeat: false, target: null, preventDefault() {} });
  assert.equal(f.scans, 1, 'E中心射线也只扫描一次整屋');
  assert.equal(f.selected.length, 2);
  assert.equal(cabinetMode ? f.selected[1].content : f.selected[1].object, f.book);
  results.push({ cabinetMode, hoverAndClickScans: 1, freshOcclusion: true });
}
console.log(JSON.stringify({ status: 'passed', results, scope: '真实engine方法和Three几何；不代表浏览器实时帧率' }));
