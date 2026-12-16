const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createSchopenhauerBook, SCHOPENHAUER_PASSAGE } = load('src/lib/scene/props/SchopenhauerBook.ts');
  const { GiftShowcase } = load('src/lib/scene/GiftShowcase.ts');
  const source = createSchopenhauerBook();
  const showcase = new GiftShowcase();
  assert(showcase.open(source, source.userData.inspectName));
  showcase.update(1, true);
  assert(showcase.toggleDetail(), '床头书在详情中可展开');
  showcase.update(1, true);
  const hinge = showcase.root.getObjectByName('schopenhauer-front-hinge');
  assert(hinge.rotation.z > Math.PI * .9, '克隆书展开至完整两页');
  assert.equal(source.getObjectByName('schopenhauer-front-hinge').rotation.z, 0, '详情展开不改变床头实体');
  assert.equal(source.userData.passageTitle,'Counsels and Maxims — Arthur Schopenhauer');
  const normalize = value => value.trim().replace(/\s+/g,' ');
  assert.equal(normalize(source.userData.passagePages.join('\n')),normalize(SCHOPENHAUER_PASSAGE.passage),
    '真实详情源包含用户完整英文正文，四页无遗漏');
  assert.equal(showcase.bookReading.count,2,'统一详情识别两组完整双页');
  assert(showcase.turnBookSpread(1),'统一详情能翻到第二组双页');
  assert.equal(showcase.model.getObjectByName('schopenhauer-left-reading-page').userData.pageIndex,2);
  assert.equal(showcase.model.getObjectByName('schopenhauer-right-reading-page').userData.pageIndex,3);
  assert.equal(source.getObjectByName('schopenhauer-left-reading-page').userData.pageIndex,0,
    '详情整双页翻阅不修改床头实体');
  const page = source.getObjectByName('schopenhauer-right-reading-page');
  const block = source.getObjectByName('schopenhauer-bound-page-block');
  source.updateMatrixWorld(true);
  assert(new THREE.Box3().setFromObject(page).min.y > new THREE.Box3().setFromObject(block).max.y,
    '用户正文右页印刷面露在实体页芯之上');
  showcase.root.updateWorldMatrix(true, true);
  showcase.model.traverse(object => {
    if (!(object instanceof THREE.Mesh) || !object.visible) return;
    if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
    const box = object.geometry.boundingBox;
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) {
          const projected = new THREE.Vector3(x,y,z).applyMatrix4(object.matrixWorld).project(showcase.camera);
          assert(Math.abs(projected.x) <= .731 && Math.abs(projected.y) <= .731,
            '完整双页真实几何投影保留观察边距');
        }
  });
  assert(showcase.toggleDetail());
  showcase.update(1, true);
  assert.equal(hinge.rotation.z, 0, '再次点击可合上');
  showcase.close(); showcase.update(1, true);
  assert.equal(showcase.active, false);
  const parsed = ts.createSourceFile('engine.ts', fs.readFileSync('src/lib/scene/engine.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const scene = parsed.statements.find(n => ts.isClassDeclaration(n) && n.name.text === 'ChristmasScene');
  const selected = ['activateRoomFocus', 'describeRoomFocus', 'publishInteraction', 'setFocusInteraction', 'clearPointerGesture'];
  const methods = scene.members.filter(n => n.name && selected.includes(n.name.getText(parsed)));
  assert.equal(methods.length, selected.length, '真实相册互动方法与指针清理依赖完整抽取');
  const lookExports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/RoomLookControls.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: lookExports, require: () => THREE,
    window: { addEventListener() {}, removeEventListener() {} },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} } });
  const exported = {};
  vm.runInNewContext(ts.transpileModule(`export class Probe { ${methods.map(method => method.getText(parsed)).join('\n')} }`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: exported, THREE, COMPUTER_EGG_ID: 'study-computer', CustomEvent,
    IDLE_INTERACTION: load('src/lib/scene/interactionState.ts').IDLE_INTERACTION, performance });
  const album = load('src/lib/scene/props/CoupleAlbumBook.ts').createCoupleAlbumBook({loadAssets:false});
  album.userData.roomFocus = {id:'table-album', position:new THREE.Vector3(), target:new THREE.Vector3()};
  const events=[]; let state='moving';
  const probe=new exported.Probe();
  const captures=new Set();
  const element={addEventListener(){},removeEventListener(){},setPointerCapture:pointer=>captures.add(pointer),
    hasPointerCapture:pointer=>captures.has(pointer),releasePointerCapture:pointer=>captures.delete(pointer)};
  const lookCamera=new THREE.PerspectiveCamera();
  const lookControls={enabled:true,target:new THREE.Vector3()};
  Object.assign(probe, {currentFocus:{request:()=>state}, walking:{clear(){}},
    roomLook:new lookExports.RoomLookControls(element,lookCamera,lookControls,()=>true,()=>true),
    renderer:{domElement:element},previewTouches:new Map(),previewPinch:0,
    activePointer:-1,pointerDragged:false,pointerGestureVersion:0,
    interaction:{phase:'idle',name:'',actionLabel:''},interactionTarget:null,
    memories:{photos:()=>[{record:{id:'photo-01'}}]},host:{dataset:{},dispatchEvent:e=>events.push(e)}});
  probe.activateRoomFocus(album);
  assert.equal(events.filter(event=>event.type==='album-open').length,0,'实体相册观察移动完成前不打开');
  assert.equal(events.at(-1).detail.phase,'approaching','实体相册首次靠近发布真实移动状态');
  state='detail';probe.activateRoomFocus(album);
  assert.equal(events.at(-1).type,'album-open');assert.equal(events.at(-1).detail,'photo-01','实体相册从封面打开现有只读相册');
  assert.equal(probe.pointerGestureVersion,2,'首次靠近与第二次打开均经过真实指针清理');
  probe.roomLook.dispose();
  console.log('床头书克隆展开/合上、用户正文可见、展开拟合、相册先靠近再打开检查通过。');
})().catch(e=>{console.error(e);process.exitCode=1});
