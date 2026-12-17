const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const tree = load('src/lib/scene/tree.ts').createTree(false);
  const { OrnamentInstances } = load('src/lib/scene/OrnamentInstances.ts');
  const { TreeSphereLod } = load('src/lib/scene/TreeSphereLod.ts');
  const ornaments = new OrnamentInstances(tree.root, tree.ornaments);
  const sphere = tree.ornaments[0].object.children[0].geometry, bulb = tree.bulbs.geometry;
  const orbBatches = tree.root.children.filter(mesh => mesh.geometry === sphere);
  assert.equal(orbBatches.reduce((sum, mesh) => sum + mesh.count, 0), 95);
  assert.equal(tree.bulbs.count, 240);
  const unrelated = new THREE.Mesh(sphere.clone(), tree.ornaments[0].object.children[0].material);
  unrelated.position.y = 2; tree.root.add(unrelated);
  const unrelatedGeometry = unrelated.geometry;
  const meshes = []; tree.root.traverse(object => { if (object.isMesh) meshes.push(object); });
  const sources = tree.ornaments.flatMap(item => [item.object, ...item.object.children]);
  const transforms = () => sources.map(object => ({ position: object.position.toArray(),
    quaternion: object.quaternion.toArray(), scale: object.scale.toArray(), matrix: object.matrix.toArray() }));
  const sourceTransforms = transforms();
  const bytes = attribute => Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength);
  const hash = geometry => {
    const digest = crypto.createHash('sha256');
    for (const attribute of [...Object.values(geometry.attributes), geometry.index]) if (attribute) digest.update(bytes(attribute));
    return digest.digest('hex');
  };
  const originalGeometry = new Map(meshes.map(mesh => [mesh, mesh.geometry]));
  const geometryHashes = new Map([...new Set(meshes.map(mesh => mesh.geometry))].map(g => [g, hash(g)]));
  const geometryBuffers = new Map([...geometryHashes.keys()].map(g => [g,
    [...Object.values(g.attributes), g.index].filter(Boolean).map(attribute => attribute.array)]));
  const materials = new Map(meshes.map(mesh => [mesh, mesh.material]));
  const instances = new Map(meshes.filter(mesh => mesh.isInstancedMesh).map(mesh => [mesh,
    { attribute: mesh.instanceMatrix, array: mesh.instanceMatrix.array, version: mesh.instanceMatrix.version,
      hash: crypto.createHash('sha256').update(bytes(mesh.instanceMatrix)).digest('hex') }]));
  const lod = new TreeSphereLod(tree);
  assert.equal(lod.ornamentInstances, 95); assert.equal(lod.bulbInstances, 240);
  const camera = new THREE.PerspectiveCamera(65, 1470 / 693, .1, 2000);
  const pose = (z, targetX = 0) => { camera.position.set(0, 3, z); camera.lookAt(targetX, 3, 0);
    camera.updateMatrixWorld(true); camera.updateProjectionMatrix(); };
  pose(7); assert.equal(lod.update(camera, 693), false); assert(!lod.isLowDetail);
  pose(120); assert(lod.update(camera, 693)); assert(lod.isLowDetail);
  const lowSphere = orbBatches[0].geometry, lowBulb = tree.bulbs.geometry;
  assert.deepEqual([lowSphere.parameters.widthSegments, lowSphere.parameters.heightSegments], [16, 12]);
  assert.deepEqual([lowBulb.parameters.widthSegments, lowBulb.parameters.heightSegments], [8, 6]);
  assert.equal(lowSphere.parameters.radius, 1); assert.equal(lowBulb.parameters.radius, .028);
  assert(orbBatches.every(mesh => mesh.geometry === lowSphere), '三种材质球饰只共享一个低几何');
  assert.equal(unrelated.geometry, unrelatedGeometry, '同参数但不同引用的球体不被接管');
  assert(tree.ornaments.every(item => item.object.children[0].geometry === sphere), 'source子对象持续保留高几何');
  assert.equal(lod.update(camera, 693), false, '稳定低档不重复切换');
  const nearError = []; const frameCases = [[1470, 693], [390, 844], [320, 568], [844, 390]];
  for (const [width, height] of frameCases) for (const fov of [35, 65, 90]) {
    camera.aspect = width / height; camera.fov = fov; camera.zoom = 1; pose(300);
    lod.update(camera, height, true); lod.update(camera, height);
    assert(lod.isLowDetail && lod.estimatedErrorPixels <= .25, '远景不同FOV和实际渲染画幅满足进入阈值');
    nearError.push(lod.estimatedErrorPixels);
  }
  camera.aspect = 16 / 9; camera.fov = 65; pose(120); lod.update(camera, 600, true); lod.update(camera, 600);
  const baseError = lod.estimatedErrorPixels;
  camera.zoom = 2; camera.updateProjectionMatrix(); lod.update(camera, 600);
  assert(lod.estimatedErrorPixels > baseError, 'getEffectiveFOV包含相机zoom');
  camera.zoom = 1; camera.updateProjectionMatrix(); lod.update(camera, 1200);
  assert(Math.abs(lod.estimatedErrorPixels - baseError * 2) < 1e-9, '实际render像素高度直接影响误差');
  camera.aspect = .4; camera.updateProjectionMatrix(); lod.update(camera, 600); const narrow = lod.estimatedErrorPixels;
  camera.aspect = 3; camera.updateProjectionMatrix(); lod.update(camera, 600);
  assert(Math.abs(narrow - lod.estimatedErrorPixels) < 1e-9, '相同像素高度/FOV下横向像素密度不随aspect改变');
  camera.aspect = 16 / 9;
  function distanceForError(target) {
    let near = 5, far = 500;
    for (let i = 0; i < 60; i++) { const middle = (near + far) / 2;
      pose(middle); lod.update(camera, 800);
      if (lod.estimatedErrorPixels > target) near = middle; else far = middle; }
    return (near + far) / 2;
  }
  const enter = distanceForError(.249), stay = distanceForError(.30), exit = distanceForError(.351);
  pose(enter); lod.update(camera, 800, true); lod.update(camera, 800); assert(lod.isLowDetail);
  pose(stay); assert.equal(lod.update(camera, 800), false); assert(lod.isLowDetail, '低档在0.25–0.35滞回带保持');
  const releaseDetail = lod.holdHighDetail();
  assert(!lod.isLowDetail && orbBatches.every(mesh => mesh.geometry === sphere), '摄影开始使用完整原几何');
  releaseDetail(); releaseDetail();
  assert(lod.isLowDetail, '摄影释放恢复滞回带中的原低档，且释放幂等');
  // 执行真实engine保存及渲染方法；几何门控使用上面同一个真实LOD实例。
  const engine = ts.createSourceFile('engine.ts', fs.readFileSync('src/lib/scene/engine.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const definition = engine.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'ChristmasScene');
  const members = definition.members.filter(node => node.name && ['capture', 'renderScene', 'updateAtmosphereCenter'].includes(node.name.getText(engine)));
  assert.equal(members.length, 3, '保存夹具保留真实雪场中心方法');
  const api = {};
  vm.runInNewContext(ts.transpileModule(`export class Probe { ${members.map(node => node.getText(engine)).join('\n')} }`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: api, THREE,
    renderWithVisibleMatrices: load('src/lib/scene/VisibleSceneMatrices.ts').renderWithVisibleMatrices,
    holdCaptureAntialias: load('src/lib/scene/CaptureAntialias.ts').holdCaptureAntialias,
    stillFrameSize: load('src/lib/scene/renderBudget.ts').stillFrameSize });
  const probe = new api.Probe(); let failRender = false, captured = 0;
  Object.assign(probe, { treeSphereLod: lod, camera, scene: new THREE.Scene(), disposed: false, filmCaptureActive: false,
    atmosphereCenter: new THREE.Vector3(1.25, 0, -4.75), atmosphereCenterTarget: new THREE.Vector3(),
    atmosphereCenterReady: true,
    settings: { scattered: false }, scattering: false,
    journey: { busy: false }, floorJourney: { busy: false }, showcase: { active: false },
    host: { clientWidth: 800, clientHeight: 600 },
    renderer: { getContext: () => ({}), setPixelRatio() {}, setSize(width, height) { this.domElement.height = height; },
      domElement: { height: 800, toBlob(callback) { captured++; callback(new Blob(['high-detail'])); } } },
    resize() { this.renderer.domElement.height = 800; }, atmosphere: { resize() {} },
    defocus: { setActive() {}, resize() {} }, warmup: { start() {} }, pendingRoomRender: false,
    composer: { setPixelRatio() {}, setSize() {}, render() { assert(!lod.isLowDetail && orbBatches.every(mesh => mesh.geometry === sphere), '保存真正提交完整原几何');
      if (failRender) throw new Error('render-failure'); } } });
  const savedCenter = probe.atmosphereCenter.clone(), centerIdentity = probe.atmosphereCenter;
  await probe.capture(); assert.equal(captured, 1); assert(lod.isLowDetail, '真实capture在无RAF时恢复原滞回档位');
  assert.equal(probe.atmosphereCenter, centerIdentity);
  assert(probe.atmosphereCenter.equals(savedCenter) && probe.atmosphereCenterReady, '保存完整原树球细节保持live滞后center');
  failRender = true;
  await assert.rejects(probe.capture(), /render-failure/);
  assert(lod.isLowDetail, '真实capture提交失败也释放高细分占用');
  assert(probe.atmosphereCenter.equals(savedCenter) && probe.atmosphereCenterReady, '树细分提交失败仍保留雪场center');
  pose(exit); assert(lod.update(camera, 800)); assert(!lod.isLowDetail);
  pose(stay); assert.equal(lod.update(camera, 800), false); assert(!lod.isLowDetail, '高档不在滞回带提前进入低');
  pose(300); lod.update(camera, 600); assert(lod.isLowDetail);
  lod.update(camera, 600, true); assert(!lod.isLowDetail, '散落/动画/摄影由调用方forceHigh强制高');
  assert(orbBatches.every(mesh => mesh.geometry === sphere)); assert.equal(tree.bulbs.geometry, bulb);
  for (const invalid of [NaN, Infinity, -1, 0]) { pose(300); lod.update(camera, 600); lod.update(camera, invalid);
    assert(!lod.isLowDetail, '无效像素高度保持高档'); }
  pose(300); lod.update(camera, 600); camera.fov = 0; lod.update(camera, 600); assert(!lod.isLowDetail);
  camera.fov = 65; pose(300); lod.update(camera, 600); camera.aspect = 0; lod.update(camera, 600); assert(!lod.isLowDetail);
  camera.aspect = 16 / 9; pose(300); lod.update(camera, 600); camera.near = 400; lod.update(camera, 600);
  assert(!lod.isLowDetail, '包围盒跨近裁面不采用远景误差'); camera.near = .1;
  pose(0); lod.update(camera, 600); assert(!lod.isLowDetail, '镜头在树包围盒中保持高档');
  pose(300); camera.lookAt(0, 3, 600); lod.update(camera, 600); assert(!lod.isLowDetail, '树在镜头后方保持高档');
  pose(120); lod.update(camera, 600); const centeredError = lod.estimatedErrorPixels;
  pose(120, -55); lod.update(camera, 600); const edgeError = lod.estimatedErrorPixels;
  assert(edgeError > centeredError, '旋转镜头到画面边缘使用真实视深及横向范围');
  pose(300); lod.update(camera, 600); const originalScaleError = lod.estimatedErrorPixels;
  tree.root.scale.set(2, 1, 3); tree.root.rotation.y = .6; lod.update(camera, 600);
  assert(lod.estimatedErrorPixels > originalScaleError, '未来root非均匀缩放/旋转提高保守误差上界');
  tree.root.scale.set(1, 1, 1); tree.root.rotation.y = 0;
  // 真实低几何三角面重心对理想球面的投影偏差，应落在保守轮廓上界内。
  pose(160, -55); lod.update(camera, 693, true); lod.update(camera, 693); assert(lod.isLowDetail);
  tree.root.updateMatrixWorld(true); const matrix = new THREE.Matrix4(), world = new THREE.Matrix4();
  orbBatches[0].getMatrixAt(0, matrix); world.multiplyMatrices(orbBatches[0].matrixWorld, matrix);
  const p = lowSphere.attributes.position, index = lowSphere.index;
  const point = new THREE.Vector3(), ideal = new THREE.Vector3(), part = new THREE.Vector3(); let sampledError = 0;
  for (let i = 0; i < index.count; i += 3) {
    point.set(0, 0, 0); for (let j = 0; j < 3; j++) { const k = index.getX(i + j);
      point.add(part.fromBufferAttribute(p, k)); } point.multiplyScalar(1 / 3);
    ideal.copy(point).normalize().applyMatrix4(world).project(camera); point.applyMatrix4(world).project(camera);
    sampledError = Math.max(sampledError, Math.hypot((point.x - ideal.x) * 693 * camera.aspect / 2,
      (point.y - ideal.y) * 693 / 2));
  }
  assert(sampledError <= lod.estimatedErrorPixels, '实际三角面投影采样不突破理论误差上界');
  let lowSphereDisposals = 0, lowBulbDisposals = 0, highDisposals = 0;
  lowSphere.addEventListener('dispose', () => { lowSphereDisposals++; assert(orbBatches.every(mesh => mesh.geometry === sphere)); });
  lowBulb.addEventListener('dispose', () => { lowBulbDisposals++; assert.equal(tree.bulbs.geometry, bulb); });
  sphere.addEventListener('dispose', () => highDisposals++); bulb.addEventListener('dispose', () => highDisposals++);
  lod.dispose(); lod.dispose();
  assert.equal(lowSphereDisposals, 1); assert.equal(lowBulbDisposals, 1); assert.equal(highDisposals, 0);
  assert.equal(lod.update(camera, 1), false); assert(!lod.isLowDetail);
  for (const mesh of meshes) { assert.equal(mesh.geometry, originalGeometry.get(mesh)); assert.equal(mesh.material, materials.get(mesh)); }
  for (const [geometry, expected] of geometryHashes) {
    assert.equal(hash(geometry), expected, '全部原geometry/index字节保持');
    [...Object.values(geometry.attributes), geometry.index].filter(Boolean).forEach((attribute, index) =>
      assert.equal(attribute.array, geometryBuffers.get(geometry)[index], '全部原顶点/索引buffer引用保持'));
  }
  for (const [mesh, before] of instances) { assert.equal(mesh.instanceMatrix, before.attribute);
    assert.equal(mesh.instanceMatrix.array, before.array); assert.equal(mesh.instanceMatrix.version, before.version);
    assert.equal(crypto.createHash('sha256').update(bytes(mesh.instanceMatrix)).digest('hex'), before.hash); }
  assert.deepEqual(transforms(), sourceTransforms, 'source动画骨架、局部矩阵和变换保持');
  assert.equal(ornaments.update(false), false, 'LOD不触发OrnamentInstances重复上传');
  const highTriangles = sphere.index.count / 3 * 95 + bulb.index.count / 3 * 240;
  const lowTriangles = lowSphere.index.count / 3 * 95 + lowBulb.index.count / 3 * 240;
  console.log(JSON.stringify({ ok: true, ornaments: 95, bulbs: 240, sharedLowGeometries: 2,
    highTriangles, lowTriangles, theoreticalTriangleReduction: highTriangles - lowTriangles,
    enteringErrorPixels: .25, retainedLowErrorLimitPixels: .35,
    centeredError, edgeError, sampledError, frameCases: frameCases.length * 3,
    sourceAndInstanceBuffersPreserved: true, ownDisposals: [lowSphereDisposals, lowBulbDisposals],
    liveAtmosphereCenterPreservedOnCaptureAndFailure: true,
    performanceClaim: '理论轮廓与三角数量，不代表真实帧率或高光一致性' }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
