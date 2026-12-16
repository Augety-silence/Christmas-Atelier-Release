const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('typescript'), assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js');
  const motion = { matches: false }, nodes = [];
  const document = { createElement() { const node = { style: {}, setAttribute() {}, remove() { this.removed = true; } }; nodes.push(node); return node; } };
  class Event { constructor(type, options) { this.type = type; this.detail = options?.detail; } }
  function loadMotion(file, text = fs.readFileSync(file, 'utf8')) {
    const exports = {};
    vm.runInNewContext(ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
      { exports, document, CustomEvent: Event, window: { matchMedia: () => motion },
        require: name => name === 'three' ? THREE : loadMotion(path.resolve(path.dirname(file), name + '.ts')) });
    return exports;
  }
  const { RoomJourney } = loadMotion('src/lib/scene/RoomJourney.ts');
  const { FloorJourney } = loadMotion('src/lib/scene/FloorJourney.ts');
  const { ExhibitFocus } = load('src/lib/scene/ExhibitFocus.ts');
  const room = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false });
  const { createBasement, createBasementAccess, BASEMENT_ACCESS_POSITION } = load('src/lib/scene/Basement.ts');
  const basement = createBasement(); room.root.add(createBasementAccess());
  const bounds = [{ minX: -5.65, maxX: 5.65, minZ: -4.27, maxZ: 5.12 }, { minX: -6.65, maxX: 6.65, minZ: -5.65, maxZ: 5.6 }];
  const { canWalkSafelyAt } = load('src/lib/scene/WalkControls.ts');
  const obstacles = [room.root, basement.root].map(root => {
    root.updateWorldMatrix(true, true); const boxes = [];
    root.traverse(o => { if (o.userData.walkObstacle) { const b = new THREE.Box3().setFromObject(o); boxes.push({ minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z }); } });
    return boxes;
  });
  const safe = (level, p) => canWalkSafelyAt(p.x, p.z, true, obstacles[Number(level)], bounds[Number(level)]);
  function fixture() {
    const events = [], root = { addEventListener() {}, removeEventListener() {} };
    const element = { style: {}, clientWidth: 1000, clientHeight: 700, addEventListener() {}, removeEventListener() {}, getRootNode: () => root };
    const camera = new THREE.PerspectiveCamera(); camera.position.set(2, 4, 14);
    const controls = new OrbitControls(camera, element); controls.target.set(2, 2, -1); controls.enableDamping = true;
    const host = { dataset: {}, appendChild() {}, dispatchEvent: e => events.push(e) };
    let inside = false, level = false;
    const focuses = bounds.map((b, i) => new ExhibitFocus(camera, controls, (x, z) => safe(i === 1, { x, z }), b, (x, z) => safe(i === 1, { x, z })));
    const material = new THREE.MeshStandardMaterial(), exterior = load('src/lib/scene/CabinDoor.ts').createCabinDoor(material, material);
    exterior.root.position.set(5.6, .52, -2.4);
    const journey = new RoomJourney({ host, camera, controls, exterior, interior: room.door, inside: () => inside,
      switchRoom: value => { inside = value; }, interiorRestPosition: new THREE.Vector3(0, 2.05, 4.4),
      interiorRestTarget: new THREE.Vector3(0, 1.55, -2.9), planInteriorRoute: (from, to) => focuses[0].planPath(from, to) });
    const floor = new FloorJourney({ host, camera, controls, underground: () => level, switchFloor: value => { level = value; },
      downstairsPosition: basement.spawnPosition, downstairsTarget: basement.spawnTarget, upperEntrancePosition: BASEMENT_ACCESS_POSITION,
      planRoute: (from, to) => focuses[Number(level)].planPath(from, to) });
    return { events, host, camera, controls, journey, floor, focuses, inside: () => inside, level: () => level };
  }
  function run(f, journey) {
    let frames = 0;
    while (journey.busy && frames++ < 600) { journey.update(frames % 7 === 0 ? .07 : 1 / 60); if (f.inside()) assert(safe(f.level(), f.camera.position), '真实家具下每帧净空'); }
    assert(!journey.busy, '慢帧下完整结束'); assert.equal(f.controls.enabled, true); assert.equal(f.controls.enableDamping, true);
  }
  function noOrbitDrift(f) {
    const position = f.camera.position.clone(), target = f.controls.target.clone();
    for (let i = 0; i < 8; i++) f.controls.update();
    assert(f.camera.position.distanceTo(position) < 1e-8 && f.controls.target.distanceTo(target) < 1e-8, '真实Orbit归还后无旧阻尼漂移');
  }
  // 真实引擎交互方法负责相册选择，避免测试另写一套首次/二次点击规则。
  const engineFile = 'src/lib/scene/engine.ts', ast = ts.createSourceFile(engineFile, fs.readFileSync(engineFile, 'utf8'), ts.ScriptTarget.Latest, true);
  const scene = ast.statements.find(n => ts.isClassDeclaration(n) && n.name?.text === 'ChristmasScene');
  const names = ['activateRoomFocus', 'describeRoomFocus', 'setFocusInteraction', 'publishInteraction', 'clearPointerGesture'];
  const members = scene.members.filter(n => n.name && names.includes(n.name.getText(ast))); assert.equal(members.length, names.length);
  const exported = {};
  vm.runInNewContext(ts.transpileModule('export class Probe {' + members.map(n => n.getText(ast)).join('\n') + '}',
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { exports: exported, THREE, CustomEvent: Event, performance, COMPUTER_EGG_ID: 'study-computer', IDLE_INTERACTION: { phase: 'idle', name: '', actionLabel: '' } });
  for (const reduced of [false, true]) {
    motion.matches = reduced;
    const f = fixture(); f.controls._sphericalDelta.theta = .2;
    f.journey.request(true); run(f, f.journey); assert(f.inside()); noOrbitDrift(f);
    const probe = new exported.Probe();
    Object.assign(probe, { currentFocus: f.focuses[0], host: f.host, controls: f.controls, interaction: { phase: 'idle', name: '', actionLabel: '' },
      walking: { clear() {} }, roomLook: { clear() {} }, previewTouches: new Map(), previewPinch: 0, pointerGestureVersion: 0,
      renderer: { domElement: { hasPointerCapture: () => false, releasePointerCapture() {} } }, memories: { photos: () => [{ record: { id: 'original-memory' } }] } });
    const album = room.root.getObjectByName('table-album');
    probe.activateRoomFocus(album); assert(f.focuses[0].busy, '真实茶几相册首次点击只靠近');
    const route = f.focuses[0].plannedPath;
    const turns = route.slice(1, -1).map((p, i) => THREE.MathUtils.radToDeg(p.clone().sub(route[i]).angleTo(route[i + 2].clone().sub(p))));
    assert(Math.max(0, ...turns) < 10, '真实入屋站位到相册绕行转角不再瞬间折向');
    assert.equal(f.events.filter(e => e.type === 'album-open').length, 0);
    while (f.focuses[0].busy) { f.focuses[0].update(1 / 60, reduced); assert(safe(false, f.camera.position)); }
    noOrbitDrift(f);
    const albumPosition = f.camera.position.clone(), albumTarget = f.controls.target.clone();
    probe.activateRoomFocus(album); assert.equal(f.events.at(-1).type, 'album-open'); assert.equal(f.events.at(-1).detail, 'original-memory');
    f.focuses[0].clear(); assert(f.camera.position.equals(albumPosition) && f.controls.target.equals(albumTarget), '关闭相册保留底层站位');
    const computer = room.root.getObjectByName('large-study-monitor');
    probe.activateRoomFocus(computer); assert(f.focuses[0].busy, '纪念电脑沿真实家具路径靠近');
    while (f.focuses[0].busy) { f.focuses[0].update(1 / 60, reduced); assert(safe(false, f.camera.position)); }
    probe.activateRoomFocus(computer); assert.equal(f.events.at(-1).type, 'desk-easter-egg'); assert.equal(f.events.at(-1).detail, 'computer');
    f.focuses[0].clear(); const upper = f.camera.position.clone();
    f.floor.request(true); run(f, f.floor); assert(f.level()); noOrbitDrift(f);
    const sofa = basement.root.getObjectByName('basement-reading-sofa').userData.roomFocus;
    assert.equal(f.focuses[1].request(sofa.id, sofa.position, sofa.target), 'moving');
    while (f.focuses[1].busy) { f.focuses[1].update(1 / 60, reduced); assert(safe(true, f.camera.position)); }
    assert.equal(f.focuses[1].request(sofa.id, sofa.position, sofa.target), 'detail'); f.focuses[1].clear();
    f.floor.request(false); run(f, f.floor); assert(!f.level() && f.camera.position.distanceTo(upper) < 1e-8);
    f.journey.request(false); run(f, f.journey); assert(!f.inside()); noOrbitDrift(f);
    f.journey.dispose(); f.floor.dispose(); f.controls.dispose();
  }
  for (const kind of ['room', 'floor']) for (const crossed of [false, true]) for (const enabled of [true, false]) {
    motion.matches = false; const f = fixture();
    if (kind === 'floor') { f.journey.request(true); run(f, f.journey); }
    f.controls.enabled = enabled; f.controls.autoRotate = true;
    f.controls._sphericalDelta.theta = .2;
    const position = f.camera.position.clone(), target = f.controls.target.clone(), journey = kind === 'room' ? f.journey : f.floor;
    const previousChanges = f.events.filter(e => /^(room-change|level-change)$/.test(e.type)).length;
    const veil = nodes.at(-1 - Number(kind === 'room'));
    journey.request(true); journey.update(NaN); assert(journey.busy && f.camera.position.equals(position), '非有限dt不跳跃或锁死');
    if (crossed) {
      let frames = 0;
      while (!(kind === 'room' ? f.inside() : f.level()) && frames++ < 200) journey.update(.025);
      assert(kind === 'room' ? f.inside() : f.level(), '跨过真实业务门槛后取消');
    } else journey.update(.15);
    assert(journey.busy, '取消发生在旅程内');
    assert(journey.cancel()); assert(!journey.cancel(), '重复取消不重复end');
    assert.equal(f.controls.enabled, enabled); assert.equal(f.controls.autoRotate, true); assert.equal(f.controls.enableDamping, true);
    assert.equal(veil.style.opacity, '0'); assert.equal(f.events.at(-1).detail.cancelled, true);
    if (!crossed) { assert(f.camera.position.equals(position) && f.controls.target.equals(target));
      assert.equal(f.events.filter(e => /^(room-change|level-change)$/.test(e.type)).length, previousChanges); }
    else if (f.inside()) assert(safe(f.level(), f.camera.position), '已cross取消保留当前侧安全站位');
    f.controls.autoRotate = false; noOrbitDrift(f);
    f.journey.dispose(); f.floor.dispose(); f.controls.dispose();
  }
  {
    const f = fixture(); motion.matches = false; f.journey.request(true); f.journey.update(.2); motion.matches = true;
    f.journey.update(.01); assert(!f.inside(), '途中的偏好切换不改变门槛时间并瞬移');
    f.journey.dispose(); assert(!f.journey.busy && f.controls.enabled && f.host.dataset.journey === 'idle');
    f.journey.request(true); assert(!f.journey.busy, '销毁后不再启动'); f.floor.dispose(); f.controls.dispose();
  }
  console.log('完整真实家具流程：入屋→茶几相册首次靠近/二次选择→纪念电脑→下楼阅读角→上楼原位→出屋；正常/减少动态、真实Orbit阻尼、中断前后控制/遮罩恢复通过。');
})().catch(error => { console.error(error); process.exitCode = 1; });
