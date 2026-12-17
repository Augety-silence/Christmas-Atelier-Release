const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--report' || !args[1])) {
    throw new Error('用法：node scripts/test-nearby-details.cjs [--report PATH]');
  }
  const reportPath = args.length ? path.resolve(args[1]) : null;
  const { load, THREE } = await createSceneLoader();
  const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js');
  const { GiftShowcase } = load('src/lib/scene/GiftShowcase.ts');
  const { ExhibitFocus } = load('src/lib/scene/ExhibitFocus.ts');
  const { canWalkAt } = load('src/lib/scene/WalkControls.ts');
  const { BASEMENT_BOUNDS } = load('src/lib/scene/Basement.ts');
  const UPPER_BOUNDS = { minX: -5.65, maxX: 5.65, minZ: -4.27, maxZ: 5.12 };
  const room = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false });
  await room.readyPromise;
  const basement = load('src/lib/scene/Basement.ts').createBasement();
  room.root.visible = basement.root.visible = true;
  room.root.updateMatrixWorld(true); basement.root.updateMatrixWorld(true);
  const accessories = room.root.getObjectByName('entry-winter-accessories');
  // 复用 engine 构造器对衣帽的真实观察位置接入。
  accessories?.children.filter(o => o.userData.inspectable).forEach(item => {
    item.userData.roomFocus = { id: item.name, position: new THREE.Vector3(2.6, 2.03, 3.9),
      target: new THREE.Box3().setFromObject(item).getCenter(new THREE.Vector3()) };
  });
  const cabinet = room.root.getObjectByName('glass-memory-display-cabinet');
  cabinet.userData.exhibitId = 'cabinet'; room.wall.root.userData.exhibitId = 'photos';
  const parsed = ts.createSourceFile('engine.ts', fs.readFileSync('src/lib/scene/engine.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const definition = parsed.statements.find(n => ts.isClassDeclaration(n) && n.name.text === 'ChristmasScene');
  const names = new Set(['pickVisibleRoomHit', 'pickRoomFocus', 'pickExhibit', 'pickCollectible', 'collectibleDistance',
    'activateRoomFocus', 'activateExhibit', 'describeRoomFocus', 'publishInteraction', 'setFocusInteraction',
    'cancelInteraction', 'setExplorationEnabled', 'activateInteraction', 'syncInteraction', 'onPointerDown',
    'onPointerUp', 'onPointerMove', 'onGiftKey', 'closeGiftView', 'previewTouchDistance', 'clearPointerGesture']);
  const methods = definition.members.filter(n => n.name && names.has(n.name.getText(parsed)));
  assert.equal(methods.length, names.size, '执行真实方法，不重写拾取或直开逻辑');
  const lookExports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/RoomLookControls.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: lookExports, require: () => THREE,
    window: { addEventListener() {}, removeEventListener() {} },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} } });
  class Element { closest() { return null; } }
  const exported = {};
  vm.runInNewContext(ts.transpileModule(`export class Probe { ${methods.map(n => n.getText(parsed)).join('\n')} }`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: exported, THREE, CustomEvent, Element, COMPUTER_EGG_ID: 'study-computer', performance,
    document: { querySelector: () => null, hidden: false },
    IDLE_INTERACTION: load('src/lib/scene/interactionState.ts').IDLE_INTERACTION });
  const report = { result: '', cabinet: [], roomItems: [], boundaries: [], blockers: [], problems: [] };
  const obstacles = root => {
    const result = []; root.traverse(o => { if (o.userData.walkObstacle) {
      const b = new THREE.Box3().setFromObject(o); result.push({ minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z });
    } }); return result;
  };
  const upperObstacles = obstacles(room.root), basementObstacles = obstacles(basement.root);
  function fixture(root = room.root, underground = false, safe = true) {
    const probe = new exported.Probe(), events = [], camera = new THREE.PerspectiveCamera(65, 4/3, .1, 180);
    camera.position.set(3.9, 1.45, -1.4);
    const controls = new OrbitControls(camera, null); controls.target.set(5.3, 1.2, -1.4); controls.update();
    const bounds = underground ? BASEMENT_BOUNDS : UPPER_BOUNDS;
    const focus = new ExhibitFocus(camera, controls, safe ? () => true : (x,z) => canWalkAt(x,z,true,underground ? basementObstacles : upperObstacles,bounds), bounds);
    const showcase = new GiftShowcase(); showcase.resize(camera);
    Object.assign(probe, { inside: true, underground, interior: { root, wall: { root: room.wall.root } }, basement,
      camera, controls, currentFocus: focus, exhibitFocus: focus, showcase, viewingGift: false,
      explorationEnabled: true, presentation: { blocked: false }, journey: { busy: false, hoverDoor() {} },
      floorJourney: { busy: false }, pendingGift: '', walking: { clear() {} },
      interaction: { phase: 'idle', name: '', actionLabel: '' }, interactionTarget: null,
      hoverInteractionTarget: null, hoverPose: null, blockedUntil: 0, previewTouches: new Map(), previewPinch: 0,
      activePointer: -1, pointerDragged: false, pointerGestureVersion: 0, pointerStart: new THREE.Vector2(), showcasePointer: new THREE.Vector2(),
      memoryHitDistance: Infinity, actionHitDistance: Infinity, raycaster: new THREE.Raycaster(),
      memories: { photos: () => [{ record: { id: 'photo-01' } }] }, basementAccess: { userData: {} },
      host: { dataset: {}, dispatchEvent(e) { events.push(e); } },
      renderer: { domElement: { style: {}, addEventListener() {}, removeEventListener() {},
        setPointerCapture() {}, hasPointerCapture: () => false, releasePointerCapture() {},
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 300 }) } },
      pickMemory(event) {
        camera.updateMatrixWorld(true); this.raycaster.setFromCamera(new THREE.Vector2(event.clientX/200-1, 1-event.clientY/150),camera);
        this.memoryHitDistance = Infinity; return null;
      }, pickAction() { this.actionHitDistance = Infinity; return null; } });
    probe.roomLook = new lookExports.RoomLookControls(probe.renderer.domElement, camera, controls,
      () => probe.explorationEnabled && controls.enabled && !focus.busy && !showcase.active, () => true);
    return { probe, camera, controls, focus, showcase, events };
  }
  const isDescendant = (hit, owner) => { for (let o=hit;o;o=o.parent) if(o===owner) return true; return false; };
  function candidatePoints(source) {
    const points = [new THREE.Box3().setFromObject(source).getCenter(new THREE.Vector3())];
    source.traverse(o => {
      if (!o.isMesh || !o.visible || o.userData.collisionOnly) return;
      const geometry = o.geometry; if (!geometry.boundingBox) geometry.computeBoundingBox();
      const count = o.isInstancedMesh ? Math.min(o.count, 16) : 1;
      for(let k=0;k<count;k++) {
        const instance = new THREE.Matrix4(); if(o.isInstancedMesh)o.getMatrixAt(k,instance);
        const matrix = o.matrixWorld.clone().multiply(instance);
        points.push(geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(matrix));
        const p=geometry.attributes.position;
        for(let i=0;i<p.count;i+=Math.max(3,Math.ceil(p.count/5)))
          points.push(new THREE.Vector3().fromBufferAttribute(p,i).applyMatrix4(matrix));
      }
    }); return points;
  }
  function targetFrom(f, source, origin) {
    for(const target of candidatePoints(source)) {
      f.camera.position.copy(origin); f.controls.target.copy(target); f.controls.update(); f.camera.updateMatrixWorld(true);
      f.probe.raycaster.setFromCamera(new THREE.Vector2(),f.camera);
      const hit=f.probe.pickVisibleRoomHit();
      if(hit && isDescendant(hit.object,source)) return { target:target.clone(), hit };
    } return null;
  }
  function action(f,input='e') {
    const pointer={ pointerId:7, isPrimary:true, pointerType:input==='touch'?'touch':'mouse', button:0, buttons:0, clientX:200, clientY:150 };
    f.probe.onPointerMove(pointer);
    if(input==='e') f.probe.onGiftKey({ key:'e', repeat:false, target:{closest:()=>null}, preventDefault(){}, stopImmediatePropagation(){} });
    else if(input==='touch') f.probe.activateInteraction();
    else { f.probe.onPointerDown(pointer); f.probe.onPointerUp(pointer); }
  }
  const stance=new THREE.Vector3(3.9,1.45,-1.4);
  assert(canWalkAt(stance.x,stance.z,true,upperObstacles,UPPER_BOUNDS),'新展柜观察落点真实可站立');
  const gallery=fixture(room.root,false,false);
  const contents=cabinet.children.filter(o=>o.userData.supportSurface);
  assert(contents.length>=8);
  for(const [index,source] of contents.entries()) {
    const picked=targetFrom(gallery,source,stance);
    if(!picked) { report.problems.push({name:source.name,issue:'从公共观察落点未找到无遮挡实际表面'}); continue; }
    const distance=gallery.probe.collectibleDistance(source);
    const before=gallery.camera.position.clone(), beforeTarget=gallery.controls.target.clone(), sourceMatrix=source.matrixWorld.clone();
    assert.equal(gallery.probe.pickCollectible(),source,'真实射线选中具体展品');
    assert(distance<=2+1e-6,`${source.name}在公共观察点距实际表面不超过2米: ${distance}`);
    action(gallery,index%2?'click':'e');
    assert(gallery.showcase.active && !gallery.focus.busy,`${source.name}打开时不再次移动`);
    assert(gallery.camera.position.equals(before));
    gallery.showcase.update(1,true);
    // UI关闭时禁用探索会清除focus；马上恢复，再点另一件，不需要额外等待。
    gallery.probe.setExplorationEnabled(false); gallery.probe.closeGiftView(); gallery.probe.setExplorationEnabled(true);
    assert(!gallery.showcase.active && gallery.controls.enabled,'同步关闭立即归还输入');
    assert(gallery.camera.position.equals(before) && gallery.controls.target.equals(beforeTarget),'关闭保留进入详情前的相机姿态');
    assert(source.matrixWorld.equals(sourceMatrix),'详情与关闭不挪动展品实体');
    report.cabinet.push({name:source.name, label:source.userData.inspectName||'', distance, actualMesh:picked.hit.object.name, input:index%2?'click':'e', immediateClose:true});
  }
  for(const parent of [room.root,cabinet]) {
    const source=contents.find(o=>report.cabinet.some(r=>r.name===o.name));
    const picked=targetFrom(gallery,source,stance);assert(picked);
    const direction=picked.hit.point.clone().sub(stance).normalize();
    const blocker=new THREE.Mesh(new THREE.BoxGeometry(.8,.8,.04),new THREE.MeshBasicMaterial());
    blocker.position.copy(stance).lerp(picked.hit.point,parent === cabinet ? 0.9 : 0.5);blocker.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),direction);
    if(parent===cabinet)blocker.position.copy(cabinet.worldToLocal(blocker.position.clone()));
    if(parent===cabinet)blocker.quaternion.premultiply(cabinet.getWorldQuaternion(new THREE.Quaternion()).invert());
    parent.add(blocker);room.root.updateMatrixWorld(true);
    for(const input of ['e','click']) {
      action(gallery,input);assert(!gallery.showcase.active && !gallery.focus.busy,'真实墙与柜内隔板均阻止穿透拿起');
      report.blockers.push({kind:parent===cabinet?'cabinet-divider':'room-wall',input,blocked:true});
    }
    blocker.removeFromParent();blocker.geometry.dispose();blocker.material.dispose();room.root.updateMatrixWorld(true);
  }
  for(const [root,underground] of [[room.root,false],[basement.root,true]]) {
    const items=[]; root.traverse(o=>{if(o.userData.inspectable && !isDescendant(o,cabinet))items.push(o)});
    for(const source of items) {
      let owner=source; while(owner&&!owner.userData.roomFocus)owner=owner.parent;
      if(!owner) { report.problems.push({name:source.name,issue:'可查看源物没有任何观察位置祖先'}); continue; }
      const f=fixture(root,underground,false);
      const b=new THREE.Box3().setFromObject(source), center=b.getCenter(new THREE.Vector3());
      const origins=[owner.userData.roomFocus.position.clone()];
      // 弧形书桌的真实可站区域常在斜侧；四个轴向样本无法覆盖它。
      // 扩充探测站位，仍逐点验证实际步行净空、无遮挡实体及两米表面距离。
      for(const radius of [1.1,1.4,1.7,2]) for(let step=0;step<16;step++) {
        const angle=step*Math.PI/8;
        origins.push(center.clone().add(new THREE.Vector3(Math.cos(angle)*radius,0,Math.sin(angle)*radius)).setY(Math.max(1.1,Math.min(2.3,center.y+.35))));
      }
      let picked=null;
      for(const origin of origins) {
        if(!canWalkAt(origin.x,origin.z,true,underground?basementObstacles:upperObstacles,underground?BASEMENT_BOUNDS:UPPER_BOUNDS))continue;
        picked=targetFrom(f,source,origin); if(picked && picked.hit.distance<=2+1e-6)break; picked=null;
      }
      if(!picked) { report.problems.push({name:source.name,issue:'无法从已采样合法站位找到两米内无遮挡实体'}); continue; }
      const chosen=f.probe.pickRoomFocus();
      if(chosen?.object!==source) {report.problems.push({name:source.name,issue:'射线返回祖先而不是可拿起物件',picked:chosen?.object?.name||null});continue;}
      const before=f.camera.position.clone(), beforeTarget=f.controls.target.clone();
      for(const input of ['e','click']) {
        const startEvent=f.events.length;
        action(f,input);
        const displayed=f.showcase.active || f.events.slice(startEvent).some(e=>e.type==='desk-easter-egg'||e.type==='memory-select'||e.type==='album-open');
        if(!displayed || f.focus.busy){report.problems.push({name:source.name,issue:input+'两米内未直接拿起',phase:f.probe.interaction.phase});break;}
        assert(f.camera.position.equals(before));f.showcase.update(1,true);
        f.probe.setExplorationEnabled(false);f.probe.closeGiftView();f.probe.setExplorationEnabled(true);
        assert(!f.showcase.active && f.controls.enabled);
        assert(f.camera.position.equals(before) && f.controls.target.equals(beforeTarget));
      }
      report.roomItems.push({name:source.name,distance:picked.hit.distance,zone:underground?'basement':'interior',actualMesh:picked.hit.object.name});
    }
  }
  // 以真实书封实体的射线命中面构建2米边界，原探索专项已覆盖三种输入的完整边界矩阵。
  for(const distance of [1.99,2,2.01]) {
    const realBook=load('src/lib/scene/props/FerrymanBooks.ts').createFerrymanBook(1);
    realBook.position.set(0,1.4,0);realBook.userData.roomFocus={id:'boundary-book',position:new THREE.Vector3(0,1.4,3),target:new THREE.Vector3(0,1.4,0)};
    const root=new THREE.Group();root.add(realBook);root.updateMatrixWorld(true);
    const f=fixture(root);f.probe.interior.wall.root=new THREE.Group();
    const center=new THREE.Box3().setFromObject(realBook).getCenter(new THREE.Vector3());
    const direction=new THREE.Vector3(0,-.5,-1).normalize();
    const ray=new THREE.Raycaster(center.clone().addScaledVector(direction,-5),direction);
    const surface=ray.intersectObject(realBook,true)[0];assert(surface,'真实书本存在可命中外面');
    f.camera.position.copy(surface.point).addScaledVector(direction,-distance);f.controls.target.copy(surface.point);f.controls.update();f.camera.updateMatrixWorld(true);
    f.probe.raycaster.setFromCamera(new THREE.Vector2(),f.camera);
    const hit=f.probe.pickRoomFocus();assert.equal(hit.object,realBook);assert(Math.abs(hit.distance-distance)<1e-6);
    action(f,'e');
    assert.equal(f.showcase.active,distance<=2,'两米边界以实际表面为准');
    assert.equal(f.focus.busy,distance>2);
    report.boundaries.push({distance,actualDistance:hit.distance,opened:f.showcase.active,moving:f.focus.busy});
    if(f.showcase.active)f.probe.closeGiftView();
  }
  report.result=report.problems.length?'发现需处理问题':'真实展品与房间可查看物品两米直开、连续切换、关闭即时释放及表面边界通过';
  if (reportPath) {
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  }
  console.log(JSON.stringify(report,null,2));
  assert.equal(report.problems.length,0,'所有已采样的真实物品都应可正常拿起，详见附近交互审计JSON');
})().catch(e=>{console.error(e);process.exitCode=1});
