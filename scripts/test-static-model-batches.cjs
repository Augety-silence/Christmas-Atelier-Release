const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { installStaticModelBatches } = load('src/lib/scene/StaticRenderBatches.ts');
  const { renderWithVisibleMatrices } = load('src/lib/scene/VisibleSceneMatrices.ts');
  const imported = load('src/lib/scene/home/ImportedFurniture.ts');
  const rooms = new THREE.Group();
  const roots = [imported.createModernSofa('sofa', false), imported.createModernLounge('lazy-chaise', .94, false),
    imported.createModernArmchair('armchair', .86, false), imported.createModernCoffeeTable(false),
    imported.createModernSideboard(false), imported.createModernOttoman(false), imported.createModernFloorLamp(false)];
  roots.forEach((root, i) => { root.position.set(i * 2, 0, i * -.4); root.rotation.y = i * .17; rooms.add(root); });
  await Promise.all(roots.map(root => root.ready));
  const meshes = root => { const result = []; root.traverse(n => { if (n.isMesh) result.push(n); }); return result; };
  const bounds = () => roots.map(root => new THREE.Box3().setFromObject(root, true));
  const triangles = root => meshes(root).reduce((sum, mesh) => sum + (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3, 0);
  const allOriginal = meshes(rooms), beforeTriangles = triangles(rooms), beforeBounds = bounds();
  const nodes = []; rooms.traverse(n => nodes.push([n, [...n.children], n.matrixAutoUpdate]));
  const geometryBytes = new Map(allOriginal.map(mesh => [mesh.geometry, Object.fromEntries(Object.entries(mesh.geometry.attributes).map(([name, attr]) => [name, Buffer.from(attr.array.buffer).toString('base64')]))]));
  const materials = new Set(allOriginal.map(mesh => mesh.material));
  const rig = installStaticModelBatches([rooms]);
  assert.equal(rig.stats.models, 7);
  assert(rig.stats.meshesAfter < rig.stats.meshesBefore, '真实七款家具必须减少绘制网格');
  assert.equal(triangles(rooms), beforeTriangles, '合批没有删减原家具任何三角形');
  for (const mesh of meshes(rooms)) assert(materials.has(mesh.material), '继续共享原材质纹理');
  beforeBounds.forEach((box, i) => {
    const after = new THREE.Box3().setFromObject(roots[i], true);
    assert(box.min.distanceTo(after.min) < 3e-6 && box.max.distanceTo(after.max) < 3e-6, '模型比例与落地边界不变');
  });
  for (const [geometry, attrs] of geometryBytes) for (const [name, bytes] of Object.entries(attrs))
    assert.equal(Buffer.from(geometry.attributes[name].array.buffer).toString('base64'), bytes, '原共享几何属性逐字节不变');
  const rays = [];
  const caster = new THREE.Raycaster(), target = new THREE.Vector3();
  for (let i = 0; i < roots.length; i++) for (let s = 0; s < 5; s++) {
    beforeBounds[i].getCenter(target);
    const origin = target.clone().add(new THREE.Vector3((s - 2) * .13, 4, 0));
    caster.set(origin, new THREE.Vector3(0, -1, 0));
    const after = caster.intersectObject(roots[i], true)[0]?.point;
    rays.push({ i, origin, after });
  }
  const scene = new THREE.Scene(); scene.add(rooms);
  for (let i = 0; i < 80; i++) {
    renderWithVisibleMatrices(scene, () => {});
  }
  assert(rig.stats.matrixSkips > 500, '静止时不逐帧重乘家具的静态子树');
  const child = roots[0].getObjectByName('imported-furniture-model').children[0];
  child.position.x += .02; renderWithVisibleMatrices(scene,()=>{});
  const movedChildWorld=child.matrixWorld.toArray();scene.updateMatrixWorld(true);
  assert.deepEqual(child.matrixWorld.toArray(),movedChildWorld,'后续子节点正常位置修改也立即生效');
  child.position.x -= .02;renderWithVisibleMatrices(scene,()=>{});
  const priorUpdates = rig.stats.matrixUpdates;
  rooms.position.x = 1.5; rooms.rotation.y = .12;
  renderWithVisibleMatrices(scene, () => {});
  assert.equal(rig.stats.matrixUpdates - priorUpdates, 7, '父组移动后七款家具立即更新');
  const actualWorld = meshes(rooms).map(m => m.matrixWorld.toArray());
  scene.updateMatrixWorld(true);
  assert.deepEqual(meshes(rooms).map(m => m.matrixWorld.toArray()), actualWorld, '与Three公开世界矩阵更新一致');
  rooms.position.set(0, 0, 0); rooms.rotation.set(0, 0, 0); scene.updateMatrixWorld(true);
  const statistics = { ...rig.stats };
  rig.restore(); rig.restore();
  for (const [node, children, auto] of nodes) { assert.deepEqual(node.children, children); assert.equal(node.matrixAutoUpdate, auto); }
  rooms.updateMatrixWorld(true);
  for (const { i, origin, after } of rays) {
    caster.set(origin, new THREE.Vector3(0, -1, 0));
    const before = caster.intersectObject(roots[i], true)[0]?.point;
    assert.equal(!!after, !!before); if (after) assert(before.distanceTo(after) < 3e-6, '真实模型支撑射线命中不变');
  }
  const second = installStaticModelBatches([rooms]);
  assert.equal(second.stats.meshesAfter, statistics.meshesAfter, '安装、还原、再安装结果一致');
  const actualModel = roots[0].getObjectByName('imported-furniture-model');
  const injected = new THREE.Mesh(new THREE.BoxGeometry(.12,.12,.12),new THREE.MeshBasicMaterial());
  injected.position.set(.2,.3,.4); actualModel.add(injected);
  renderWithVisibleMatrices(scene,()=>{});
  const injectedWorld=injected.matrixWorld.toArray();scene.updateMatrixWorld(true);
  assert.deepEqual(injected.matrixWorld.toArray(),injectedWorld,'新增内容自动退出静态缓存，首次渲染矩阵正确');
  second.restore(); assert.equal(injected.parent,actualModel,'还原保留后续编辑加入的节点');
  actualModel.remove(injected);

  // 安全边界：不同图层、透明材质、负缩放、动态/LOD子树均保留原件。
  const safety = new THREE.Group(); safety.userData.importedFurniture = {}; const model = new THREE.Group(); model.name = 'imported-furniture-model'; safety.add(model);
  const solid = new THREE.MeshStandardMaterial(), transparent = new THREE.MeshStandardMaterial({ transparent: true });
  for (let i = 0; i < 4; i++) { const mesh = new THREE.Mesh(new THREE.BoxGeometry(.2, .2, .2), solid); mesh.position.x = i * .2; model.add(mesh); }
  const glass = new THREE.Mesh(new THREE.BoxGeometry(), transparent), negative = new THREE.Mesh(new THREE.BoxGeometry(), solid), layered = new THREE.Mesh(new THREE.BoxGeometry(), solid);
  negative.scale.x = -1; layered.layers.set(1); model.add(glass, negative, layered);
  const safeRig = installStaticModelBatches([safety]);
  assert.equal(safeRig.stats.meshesBefore, 7); assert.equal(safeRig.stats.meshesAfter, 4);
  assert.equal(glass.parent, model); assert.equal(negative.parent, model); assert.equal(layered.parent, model);
  safeRig.restore(); model.userData.dynamic = true;
  assert.equal(installStaticModelBatches([safety]).stats.models, 0);
  model.userData.dynamic = false; const lod = new THREE.LOD(); model.add(lod);
  assert.equal(installStaticModelBatches([safety]).stats.models, 0);
  console.log(JSON.stringify({ ok: true, sevenActualFurnitureModels: statistics, preservedTriangles: beforeTriangles,
    rays: rays.length, originalGeometryBytesUnchanged: true, originalMaterialsShared: true,
    cameraAndParentMovementUpdates: true, laterChildPoseUpdates: true, restoreTwiceAndReinstall: true, addedContentFallsBack: true,
    note: '网格减少属于主通道提交上限估计，尚不代表GPU帧率。' }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
