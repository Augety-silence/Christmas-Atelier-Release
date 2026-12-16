const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const room = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false });
  await room.readyPromise; room.root.visible = true; room.root.updateMatrixWorld(true);
  const source = room.root.getObjectByName('snacks-plate');
  const table = room.root.getObjectByName('coffee-table');
  assert(source.userData.inspectable && source.userData.inspectFullRotation);
  for (const name of ['tea-tray', 'teapot', 'coffee-cup', 'cup-saucer'])
    assert(!table.getObjectByName(name), '多余餐具不存在于实际茶几');
  const before = source.matrixWorld.clone();
  const originalMaterials = new Set(); source.traverse(o => { if (o.isMesh) originalMaterials.add(o.material); });
  const { GiftShowcase } = load('src/lib/scene/GiftShowcase.ts');
  const showcase = new GiftShowcase();
  const camera = new THREE.PerspectiveCamera(65, 1.6, .1, 180);
  showcase.resize(camera);
  const parsed = ts.createSourceFile('engine.ts', fs.readFileSync('src/lib/scene/engine.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const definition = parsed.statements.find(n => ts.isClassDeclaration(n) && n.name.text === 'ChristmasScene');
  const names = new Set(['pickVisibleRoomHit', 'pickRoomFocus', 'activateRoomFocus', 'describeRoomFocus', 'publishInteraction', 'setFocusInteraction', 'clearPointerGesture']);
  const methods = definition.members.filter(n => n.name && names.has(n.name.getText(parsed)));
  const exported = {};
  vm.runInNewContext(ts.transpileModule(`export class Probe { ${methods.map(n => n.getText(parsed)).join('\n')} }`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: exported, THREE, CustomEvent, COMPUTER_EGG_ID: 'study-computer', performance,
    IDLE_INTERACTION: load('src/lib/scene/interactionState.ts').IDLE_INTERACTION });
  const probe = new exported.Probe(), events = [];
  const lookExports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/RoomLookControls.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: lookExports, require: () => THREE,
    window: { addEventListener() {}, removeEventListener() {} },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} } });
  let requests = 0, cancellations = 0;
  const controls = { enabled: true, target: new THREE.Vector3() };
  Object.assign(probe, { inside: true, underground: false, interior: room, raycaster: new THREE.Raycaster(),
    showcase, controls, currentFocus: { cancel() { cancellations++; }, request() { requests++; return 'moving'; } },
    walking: { clear() {} }, previewTouches: new Map(), previewPinch: 0, activePointer: -1, pointerGestureVersion: 0,
    renderer: { domElement: { addEventListener() {}, removeEventListener() {}, hasPointerCapture: () => false } },
    interaction: { phase: 'idle', name: '', actionLabel: '' },
    host: { dataset: {}, dispatchEvent(e) { events.push(e); } } });
  probe.roomLook = new lookExports.RoomLookControls(probe.renderer.domElement, camera, controls, () => true, () => true);
  const center = source.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, .04, 0));
  probe.raycaster.set(center.clone().add(new THREE.Vector3(0, .7, 0)), new THREE.Vector3(0, -1, 0));
  const picked = probe.pickRoomFocus();
  assert.equal(picked.object, source, '射线命中真实盘面、点心或碎屑时都归属可查看的整盘');
  assert(picked.distance < 2);
  probe.activateRoomFocus(picked.object, picked.distance);
  assert.equal(requests, 0, '两米内打开详情不做二次观察移动');
  assert.equal(cancellations, 1);
  assert(showcase.active && probe.viewingGift && controls.enabled === false);
  assert.equal(events.at(-1).type, 'gift-view-change');
  assert.equal(events.at(-1).detail, '甜点拼盘');
  showcase.update(1, true);
  const pivotPosition = showcase.root.position.clone();
  const widths = [];
  for (let i = 0; i < 24; i++) {
    showcase.rotate(65, 65);
    assert(showcase.root.position.equals(pivotPosition), '旋转保持相机中心，不产生自身漂移');
    for (const x of [showcase.unitBounds.min.x, showcase.unitBounds.max.x])
      for (const y of [showcase.unitBounds.min.y, showcase.unitBounds.max.y])
        for (const z of [showcase.unitBounds.min.z, showcase.unitBounds.max.z]) {
          const p = new THREE.Vector3(x,y,z).applyEuler(showcase.pivot.rotation)
            .multiplyScalar(showcase.fitScale).add(showcase.root.position).project(showcase.camera);
          assert(Math.abs(p.x) <= .731 && Math.abs(p.y) <= .731 && p.z < 1, '整盘全角度默认取景不裁切');
        }
    widths.push(showcase.pivot.rotation.x);
  }
  assert(widths.some(v => Math.abs(v) > 1.1), '可翻看盘底，不受一般摆件俯仰限制');
  showcase.zoom(1.3); assert(showcase.zoomLevel > 1, '详情可以放大查看');
  assert(source.matrixWorld.equals(before), '拿起、旋转、缩放不改动桌上原物');
  showcase.model.traverse(o => { if (o.isMesh) assert(!originalMaterials.has(o.material), '详情材质与场景源分离'); });
  let disposed = 0; for (const m of originalMaterials) m.addEventListener('dispose', () => disposed++);
  showcase.close(); showcase.update(1, true);
  assert(!showcase.active && disposed === 0, '关闭只释放详情材质，保留原物资源');
  probe.activateRoomFocus(source, 2.01);
  assert.equal(requests, 1, '两米外沿用既有安全观察移动');
  assert(!showcase.active, '远距离移动完成前不提前展示');
  const { batchStaticGeometry } = load('src/lib/scene/renderBudget.ts');
  const parts = source.children.slice(); batchStaticGeometry(room.root);
  assert.equal(room.root.getObjectByName('snacks-plate'), source, '场景合批保留可交互的拼盘');
  for (const part of parts) assert.equal(part.parent, source, '合批没有移除详情必需子网格');
  console.log(JSON.stringify({ result: '实际甜点射线、两米直接拿起、360度居中取景与缩放、资源隔离和静态合批通过',
    source: source.name, farRequests: requests, closePreservesMaterials: true, rotationSamples: widths.length }));
})().catch(e => { console.error(e); process.exitCode = 1; });
