const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const source = 'src/lib/scene/VisibleSceneMatrices.ts';
  assert(require('node:fs').existsSync(source), '可见场景矩阵更新尚未接入');
  const { renderWithVisibleMatrices } = load(source);
  const scene = new THREE.Scene(), room = new THREE.Group(), nested = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const manual = mesh.clone(); manual.matrixAutoUpdate = false; manual.matrix.makeTranslation(2, 4, 6);
  const camera = new THREE.PerspectiveCamera(); camera.position.set(2, 3, 4);
  const skin = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  skin.bindMode = 'attached';
  nested.add(mesh, manual, camera, skin); room.add(nested); scene.add(room);
  const custom = new THREE.Group(); let customUpdates = 0;
  custom.updateMatrixWorld = function (force) { customUpdates++; THREE.Object3D.prototype.updateMatrixWorld.call(this, force); };
  scene.add(custom);
  const reference = () => { scene.updateMatrixWorld(true); const arrays = []; scene.traverseVisible(o => arrays.push([o.uuid, o.matrixWorld.toArray()])); return arrays; };
  const read = () => { const arrays = []; scene.traverseVisible(o => arrays.push([o.uuid, o.matrixWorld.toArray()])); return arrays; };
  let comparisons = 0, hiddenUpdates = 0;
  const update = mesh.updateMatrix;
  mesh.updateMatrix = function () { hiddenUpdates++; return update.call(this); };
  for (let frame = 0; frame < 80; frame++) {
    scene.position.set(frame * .07, frame * -.013, 0); room.rotation.y = frame * .013;
    nested.scale.set(1 + frame * .001, .7, 1.2); mesh.position.set(frame, -.2 * frame, .1);
    room.visible = frame % 4 !== 0; nested.visible = frame % 7 !== 0;
    const before = hiddenUpdates;
    renderWithVisibleMatrices(scene, () => {
      assert.equal(scene.matrixWorldAutoUpdate, false, '只在实际渲染期间屏蔽渲染器的重复全树更新');
      if (!room.visible || !nested.visible) assert.equal(hiddenUpdates, before, '隐藏房间不逐帧重算子模型');
    });
    const actual = read(), expected = reference(); assert.deepEqual(actual, expected); comparisons += actual.length;
    assert.equal(scene.matrixWorldAutoUpdate, true);
    assert.deepEqual(camera.matrixWorldInverse.toArray(), camera.matrixWorld.clone().invert().toArray(), '保留Camera原有逆矩阵更新');
    if (room.visible && nested.visible) assert.deepEqual(skin.bindMatrixInverse.toArray(), skin.matrixWorld.clone().invert().toArray(), '保留SkinnedMesh原有绑定矩阵更新');
  }
  assert(customUpdates >= 160, '自定义更新方法继续使用原实现');
  room.visible = false; renderWithVisibleMatrices(scene, () => {}); mesh.position.set(100, 20, 30);
  const worldPoint = mesh.getWorldPosition(new THREE.Vector3());
  scene.updateMatrixWorld(true); assert.deepEqual(worldPoint.toArray(), mesh.getWorldPosition(new THREE.Vector3()).toArray(), '隐藏对象显式空间查询仍使用原公开方法');
  const added = mesh.clone(); nested.add(added); room.visible = nested.visible = true;
  renderWithVisibleMatrices(scene, () => {}); assert.deepEqual(read(), reference(), '隐藏期间新增节点首次显现立即正确');
  assert.throws(() => renderWithVisibleMatrices(scene, () => { throw Error('submit failed'); }), /submit failed/);
  assert.equal(scene.matrixWorldAutoUpdate, true, '异常立即恢复原渲染器更新设置');
  renderWithVisibleMatrices(scene, () => renderWithVisibleMatrices(scene, () => assert.equal(scene.matrixWorldAutoUpdate, false)));
  assert.equal(scene.matrixWorldAutoUpdate, true, '嵌套调用保持外层设置');
  scene.matrixWorldAutoUpdate = false;
  assert.equal(renderWithVisibleMatrices(scene, () => 37), 37); assert.equal(scene.matrixWorldAutoUpdate, false, '原手动矩阵模式保持');
  scene.matrixWorldAutoUpdate = true;
  const actual = load('src/lib/scene/landscape.ts').createLandscape().root;
  const upper = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false }); await upper.readyPromise;
  const basement = load('src/lib/scene/Basement.ts').createBasement().root;
  scene.add(actual, upper.root, basement);
  let modelComparisons = 0;
  for (let frame = 0; frame < 12; frame++) {
    [actual, upper.root, basement].forEach((root, i) => { root.visible = frame % 3 === i; root.position.x += .01; });
    renderWithVisibleMatrices(scene, () => {}); const a = read(); assert.deepEqual(a, reference()); modelComparisons += a.length;
  }
  const ts = require('typescript'), vm = require('node:vm');
  const parsed = ts.createSourceFile('engine.ts', require('node:fs').readFileSync('src/lib/scene/engine.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const engine = parsed.statements.find(node => ts.isClassDeclaration(node));
  const method = engine.members.find(node => node.name?.getText(parsed) === 'renderScene');
  const out = {}; vm.runInNewContext(ts.transpileModule('class Engine {' + method.getText(parsed) + '} exports.renderScene = Engine.prototype.renderScene;', {compilerOptions: { target: ts.ScriptTarget.ES2022 }}).outputText, { exports: out, renderWithVisibleMatrices });
  let layers = 0, submits = 0;
  const holder = { scene, camera: { layers: { set(value) { layers = value; } } }, treeSphereLod: null, renderer: { domElement: {height: 1080}, autoClear: true, clearDepth() {}, render() { assert.equal(scene.matrixWorldAutoUpdate, false); submits++; } }, settings: {}, defocus: { setActive() {} }, showcase: {active: true}, composer: {render() {assert.equal(scene.matrixWorldAutoUpdate, false);submits++;}}, warmup: {start() {} } };
  out.renderScene.call(holder); assert.equal(submits, 2); assert.equal(layers, 0); assert.equal(scene.matrixWorldAutoUpdate, true);
  holder.renderer.render = () => { throw Error('detail failed'); };
  assert.throws(() => out.renderScene.call(holder), /detail failed/); assert.equal(scene.matrixWorldAutoUpdate, true); assert.equal(layers, 0); assert.equal(holder.renderer.autoClear, true);
  holder.composer.render = () => { throw Error('composer failed'); };
  assert.throws(() => out.renderScene.call(holder), /composer failed/); assert.equal(scene.matrixWorldAutoUpdate, true);
  console.log(JSON.stringify({ comparisons, frames: 80, originalCustomUpdates: customUpdates, cameraAndSkin: true, hiddenExplicitQuery: true, newChild: true, exceptionRestore: true, nesting: true, modelComparisons, actualThreeRooms: true, actualEngineNormalAndTwoFailures: true }));
})().catch(e => { console.error(e); process.exitCode = 1; });
