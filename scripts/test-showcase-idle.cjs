const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { GiftShowcase } = load('src/lib/scene/GiftShowcase.ts');
  const source = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.4, 0.2), new THREE.MeshStandardMaterial());
  base.name = 'visible-detail'; source.add(base);
  for (let index = 0; index < 2; index++) {
    const hidden = base.clone(); hidden.name = `hidden-${index}`; hidden.userData.inspectHidden = true; source.add(hidden);
  }
  const showcase = new GiftShowcase();
  assert(showcase.open(source, '纪念物'));
  assert(!showcase.root.getObjectByName('hidden-0'));
  assert(!showcase.root.getObjectByName('hidden-1'), '相邻隐藏部件全部移除，不因遍历时删除漏项');
  for (let frame = 0; frame < 180; frame++) showcase.update(1 / 60);
  assert.equal(showcase.openness, 1, '淡入明确抵达完全打开状态');
  const detail = showcase.root.getObjectByName('visible-detail').material;
  let opacityWrites = 0, depthWrites = 0, opacity = detail.opacity, depthWrite = detail.depthWrite;
  Object.defineProperty(detail, 'opacity', { get: () => opacity, set: value => { opacityWrites++; opacity = value; }, configurable: true });
  Object.defineProperty(detail, 'depthWrite', { get: () => depthWrite, set: value => { depthWrites++; depthWrite = value; }, configurable: true });
  for (let frame = 0; frame < 120; frame++) showcase.update(1 / 60);
  showcase.rotate(12, 6); showcase.zoom(1.1);
  assert.equal(opacityWrites, 0, '静止、旋转和缩放不重写全部详情材质透明度');
  assert.equal(depthWrites, 0, '静止不重写材质深度状态');
  const pivot = showcase.root.children[0];
  assert(pivot.rotation.y > 0 && showcase.zoomLevel > 1, '不跳过真实旋转和缩放');
  showcase.close(); showcase.update(0.08);
  assert(opacityWrites > 0 && opacity > 0 && opacity < 1, '关闭仍连续淡出');
  showcase.update(0, true); assert(!showcase.active);

  const pig = new THREE.Group(); pig.name = 'pig-ice-cream-keepsake';
  pig.add(base.clone());
  const lid = new THREE.Group(); lid.name = 'pig-hat-lid-pivot'; pig.add(lid);
  const ring = new THREE.Group(); ring.name = 'pig-hat-diamond-ring'; ring.visible = false; pig.add(ring);
  assert(showcase.open(pig, '猪猪冰淇淋')); showcase.update(0, true);
  const normalized = pivot.children[0];
  let lookupCalls = 0, worldUpdates = 0;
  const lookup = normalized.getObjectByName, updateWorld = normalized.updateMatrixWorld;
  normalized.getObjectByName = function (...args) { lookupCalls++; return lookup.apply(this, args); };
  normalized.updateMatrixWorld = function (...args) { worldUpdates++; return updateWorld.apply(this, args); };
  for (let frame = 0; frame < 120; frame++) showcase.update(1 / 60);
  assert.equal(lookupCalls, 0, '静止帽盖不重复搜索模型树');
  assert.equal(worldUpdates, 0, '静止帽盖不重复刷新整棵模型矩阵');
  assert(showcase.toggleDetail()); showcase.update(0, true);
  assert(normalized.getObjectByName('pig-hat-diamond-ring').visible, '帽盖交互继续显示戒指');
  assert(!pig.getObjectByName('pig-hat-diamond-ring').visible, '不影响原展品');
  for (let frame = 0; frame < 180; frame++) showcase.update(1 / 60);
  lookupCalls = worldUpdates = 0;
  for (let frame = 0; frame < 120; frame++) showcase.update(1 / 60);
  assert.equal(lookupCalls + worldUpdates, 0, '帽盖打开后重新进入静止状态');
  showcase.close(); showcase.update(0, true);

  const book = new THREE.Group();
  book.userData.inspectAction = 'book-open'; book.userData.schopenhauerBook = true;
  const bookBody = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.02, 0.55), base.material);
  bookBody.position.x = 0.2; book.add(bookBody);
  const hinge = new THREE.Group(); hinge.name = 'schopenhauer-front-hinge';
  const cover = bookBody.clone(); cover.position.y = 0.015; hinge.add(cover); book.add(hinge);
  assert(showcase.open(book, '要么孤独，要么庸俗')); showcase.update(0, true);
  const bookDetail = pivot.children[0], bookContent = bookDetail.children[0];
  let meshScans = 0, bookWorldUpdates = 0;
  const scan = bookContent.traverse, bookUpdate = bookContent.updateWorldMatrix;
  bookContent.traverse = function (...args) { meshScans++; return scan.apply(this, args); };
  bookContent.updateWorldMatrix = function (...args) { bookWorldUpdates++; return bookUpdate.apply(this, args); };
  const bookPivot = showcase.root.position.clone();
  assert(showcase.toggleDetail());
  for (let frame = 0; frame < 180; frame++) {
    showcase.update(1 / 60); showcase.rotate(2, 0);
    assert(showcase.root.position.equals(bookPivot), '书本开合与拖动保持相机中心的旋转轴');
  }
  assert.equal(bookDetail.userData.bookOpen, 1, '书本完全展开，不在终点附近反复形变');
  assert.equal(hinge.rotation.z, 0, '详情开合不改变原场景书本');
  assert.equal(meshScans, 0, '书本开合复用已缓存网格，不每帧重新搜集模型树');
  bookWorldUpdates = 0;
  for (let frame = 0; frame < 120; frame++) showcase.update(1 / 60);
  assert.equal(bookWorldUpdates, 0, '展开后不重复计算书本包围体和矩阵');
  assert(showcase.toggleDetail()); showcase.update(0, true);
  assert.equal(bookDetail.userData.bookOpen, 0, '减少动效下仍可即时合书');
  showcase.dispose();
  console.log('详情静止帧零材质/帽盖/书本冗余更新、完整淡入淡出、隐藏部件与开合旋转缩放通过。');
})().catch(error => { console.error(error); process.exitCode = 1; });
