const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

// 执行实际构造器、resize、switchRoom、resetView；仅替代 WebGL 与无关状态。
class Events {
  listeners = new Map();
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(listener);
  }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
}

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js');
  const syntax = ts.createSourceFile('engine.ts', fs.readFileSync('src/lib/scene/engine.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const scene = syntax.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'ChristmasScene');
  const sceneConstructor = scene.members.find(ts.isConstructorDeclaration);
  const members = ['camera', 'restingCamera', 'restingTarget'].map(name => {
    const node = scene.members.find(node => ts.isPropertyDeclaration(node) && node.name.getText(syntax) === name);
    assert(node?.initializer, `实际 ${name} 初始化存在`);
    return node.getText(syntax);
  });
  const methods = ['resize', 'resetView', 'switchRoom', 'clearPointerGesture'].map(name => {
    const node = scene.members.find(node => ts.isMethodDeclaration(node) && node.name.getText(syntax) === name);
    assert(node, `实际 ${name} 方法存在`);
    return node.getText(syntax);
  });
  const compactDefinition = sceneConstructor.body.statements.find(node => ts.isVariableStatement(node) &&
    node.declarationList.declarations.some(declaration => declaration.name.getText(syntax) === 'compact'));
  const compactSetup = sceneConstructor.body.statements.find(node => ts.isIfStatement(node) &&
    node.expression.getText(syntax) === 'compact' && node.thenStatement.getText(syntax).includes('this.restingCamera'));
  const start = sceneConstructor.body.statements.findIndex(node => node.getText(syntax).startsWith('this.camera.position.copy(this.restingCamera)'));
  const end = sceneConstructor.body.statements.findIndex((node, index) => index > start && !node.getText(syntax).startsWith('this.controls'));
  assert(compactDefinition && compactSetup && start >= 0 && end > start, '实际 compact 条件与连续控制器设置存在');
  const setup = [compactDefinition.getText(syntax), compactSetup.getText(syntax),
    ...sceneConstructor.body.statements.slice(start, end).map(node => node.getText(syntax))].join('\n');
  const restConstants = syntax.statements.filter(node => ts.isVariableStatement(node) &&
    node.declarationList.declarations.some(declaration => /^UPPER_(MOBILE_)?REST_(POSITION|TARGET)$/.test(declaration.name.getText(syntax))))
    .map(node => node.getText(syntax)).join('\n');
  assert.equal(restConstants.match(/const UPPER_(MOBILE_)?REST_/g)?.length, 4, '进房重置使用实际桌面与竖屏一楼预设');
  const noop = () => {};
  const { pixelBudget } = load('src/lib/scene/renderBudget.ts');

  function createProbe(width, height, legacy = false) {
    const document = new Events();
    const element = new Events();
    element.style = {}; element.clientWidth = width; element.clientHeight = height;
    element.getRootNode = () => document;
    element.getBoundingClientRect = () => ({ left: 0, top: 0, width, height });
    element.setPointerCapture = element.releasePointerCapture = noop;
    const exports = {};
    let methodSource = methods.join('\n');
    if (legacy) {
      assert.equal((methodSource.match(/this.controls.maxDistance = value \? 11 : 34;/g) || []).length, 1,
        '负例仅将本轮被拒绝的外景距离限制还原为26米');
      methodSource = methodSource.replace('this.controls.maxDistance = value ? 11 : 34;',
        'this.controls.maxDistance = value ? 11 : 26;');
    }
    const code = `${restConstants}\nexport class Probe { ${members.join('\n')}\n${methodSource}\nsetup() { const host = this.host; ${setup} } }`;
    vm.runInNewContext(ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
      { exports, THREE, OrbitControls, window: { devicePixelRatio: 1 }, pixelBudget });
    const probe = new exports.Probe();
    const clearable = () => ({ clear: noop, busy: false });
    Object.assign(probe, {
      host: { clientWidth: width, clientHeight: height, dataset: {} },
      renderer: { domElement: element, shadowMap: {}, setPixelRatio: noop, setSize: noop },
      composer: { setPixelRatio: noop, setSize: noop, readBuffer: { width, height } },
      defocus: { resize: noop }, atmosphere: { resize: noop }, budget: { quality: 1 }, softwareRendering: false,
      showcase: { resize: noop, active: false }, presentation: { blocked: false },
      journey: { busy: false }, floorJourney: { busy: false },
      exhibitFocus: clearable(), basementFocus: clearable(), roomLook: clearable(), walking: clearable(),
      cancelInteraction: noop, update: noop, settings: {},
      scene: new THREE.Scene(), world: { root: new THREE.Group() }, tree: { root: new THREE.Group() },
      interior: { root: new THREE.Group() }, basement: { root: new THREE.Group(),
        spawnPosition: new THREE.Vector3(0, 2, 4), spawnTarget: new THREE.Vector3(0, 1.5, -2) },
      basementAccess: { userData: {} }, sky: new THREE.Group(), rim: new THREE.Group(),
      inside: false, underground: false, pendingGift: '', filmCaptureActive: false,
      previewTouches: new Map(), previewPinch: 0, activePointer: -1, pointerGestureVersion: 0,
    });
    probe.setup(); probe.resize(); probe.controls.update();
    return probe;
  }

  const world = load('src/lib/scene/landscape.ts').createLandscape();
  world.root.updateMatrixWorld(true);
  const trees = new Map([false, true].map(compact => {
    const tree = load('src/lib/scene/tree.ts').createTree(compact);
    tree.root.updateMatrixWorld(true);
    return [compact, tree];
  }));
  const forest = ['landscape-frosted-firs', 'landscape-fir-trunks'].map(name => world.root.getObjectByName(name));
  assert(forest.every(mesh => mesh?.isInstancedMesh && mesh.count === 58), '使用全部58棵真实森林几何与实例变换');

  // 每个实体顶点均投影，包含全部针叶实例、装饰和木屋门廊；烟雾Sprite不属于实体建筑边界。
  function vertices(root) {
    const meshes = [];
    root.traverseVisible(object => { if (object.isMesh && object.geometry?.attributes.position) meshes.push(object); });
    let count = 0;
    for (const mesh of meshes) count += mesh.geometry.attributes.position.count * (mesh.isInstancedMesh ? mesh.count : 1);
    const values = new Float32Array(count * 3);
    const point = new THREE.Vector3();
    const transform = new THREE.Matrix4();
    const instance = new THREE.Matrix4();
    let index = 0;
    for (const mesh of meshes) {
      const positions = mesh.geometry.attributes.position;
      for (let i = 0; i < (mesh.isInstancedMesh ? mesh.count : 1); i++) {
        transform.copy(mesh.matrixWorld);
        if (mesh.isInstancedMesh) { mesh.getMatrixAt(i, instance); transform.multiply(instance); }
        for (let j = 0; j < positions.count; j++) {
          point.fromBufferAttribute(positions, j).applyMatrix4(transform);
          values[index++] = point.x; values[index++] = point.y; values[index++] = point.z;
        }
      }
    }
    return { values, meshes: meshes.length, count };
  }
  const chaletVertices = vertices(world.chalet.root);
  const treeVertices = new Map([...trees].map(([compact, tree]) => [compact, vertices(tree.root)]));
  function projectedBounds(geometry, camera, width, height) {
    const projection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const point = new THREE.Vector3();
    const min = new THREE.Vector3(Infinity, Infinity, Infinity);
    const max = min.clone().negate();
    for (let i = 0; i < geometry.values.length; i += 3) {
      point.fromArray(geometry.values, i).applyMatrix4(projection); min.min(point); max.max(point);
    }
    const ndc = { min: min.toArray(), max: max.toArray() };
    return { vertices: geometry.count, ndc,
      pixels: { left: (min.x + 1) * width / 2, right: (max.x + 1) * width / 2,
        top: (1 - max.y) * height / 2, bottom: (1 - min.y) * height / 2 },
      fits: min.x >= -1 && max.x <= 1 && min.y >= -1 && max.y <= 1 && min.z >= -1 && max.z <= 1 };
  }

  // 在实体投影包络内以13×13网格射向实际实体表面，再检查表面之前的所有森林实例。
  // alphaTest松枝卡片只计潜在遮挡；本检查不以画布替身推断纹理透明像素。
  function forestSamples(root, bounds, camera) {
    const subject = [];
    root.traverseVisible(object => {
      if (object.isMesh && object.geometry?.attributes.position &&
        (!object.isInstancedMesh || object.count < 500)) subject.push(object);
    });
    const raycaster = new THREE.Raycaster();
    const screen = new THREE.Vector2();
    let surfaces = 0;
    let foliage = 0;
    let trunks = 0;
    const blockers = new Set();
    for (let x = 0; x < 13; x++) for (let y = 0; y < 13; y++) {
      screen.set(THREE.MathUtils.lerp(bounds.ndc.min[0], bounds.ndc.max[0], (x + .5) / 13),
        THREE.MathUtils.lerp(bounds.ndc.min[1], bounds.ndc.max[1], (y + .5) / 13));
      raycaster.far = camera.far; raycaster.setFromCamera(screen, camera);
      const surface = raycaster.intersectObjects(subject, false)[0];
      if (!surface) continue;
      surfaces++; raycaster.far = Math.max(0, surface.distance - .01);
      const hits = raycaster.intersectObjects(forest, false);
      const leaf = hits.find(hit => hit.object === forest[0]);
      const trunk = hits.find(hit => hit.object === forest[1]);
      if (leaf) { foliage++; blockers.add(`松枝:${leaf.instanceId}`); }
      if (trunk) { trunks++; blockers.add(`树干:${trunk.instanceId}`); }
    }
    assert(surfaces >= 20, '多点射线实际命中足够实体表面');
    return { grid: '13×13', surfaces, opaqueTrunkBlocked: trunks, potentialAlphaCardBlocked: foliage, blockers: [...blockers] };
  }

  const reports = [];
  const errors = [];
  for (const [width, height] of [[1470, 693], [390, 844], [320, 568], [844, 390]]) {
    const probe = createProbe(width, height);
    const compact = width < 700;
    const initialFov = probe.camera.fov;
    const exactExterior = stage => {
      assert(probe.camera.position.distanceTo(probe.restingCamera) < 1e-9, `${width}×${height} ${stage}实际OrbitControls不夹回位置`);
      assert(probe.controls.target.distanceTo(probe.restingTarget) < 1e-9, `${width}×${height} ${stage}观察点保持`);
      assert(probe.camera.position.distanceTo(probe.controls.target) <= probe.controls.maxDistance, `${stage}距离限制容纳预设`);
      probe.camera.updateMatrixWorld(true);
    };
    exactExterior('初始化');
    const initialTree = projectedBounds(treeVertices.get(compact), probe.camera, width, height);
    const initialChalet = projectedBounds(chaletVertices, probe.camera, width, height);
    if (!initialTree.fits || !initialChalet.fits) errors.push(`${width}×${height}初始化实体边界出框`);
    probe.camera.position.add(new THREE.Vector3(2, .5, -1)); probe.resetView(); exactExterior('室外重置');
    probe.switchRoom(true); probe.resetView();
    assert.equal(probe.inside, true); assert.equal(probe.controls.maxDistance, 11);
    assert.equal(probe.camera.fov, compact ? 82 : 65, '真实进房视角使用已验证的室内构图');
    assert.equal(probe.world.root.visible, false); assert.equal(probe.interior.root.visible, true);
    probe.switchRoom(false); probe.resetView(); exactExterior('进房、出房后重置');
    assert.equal(probe.camera.fov, initialFov, '出房恢复与初始化一致的实际外景FOV');
    assert.equal(probe.world.root.visible, true); assert.equal(probe.interior.root.visible, false);
    probe.controls.update(); exactExterior('后续控制器更新');
    const tree = projectedBounds(treeVertices.get(compact), probe.camera, width, height);
    const chalet = projectedBounds(chaletVertices, probe.camera, width, height);
    const visibility = { tree: forestSamples(trees.get(compact).root, tree, probe.camera),
      chalet: forestSamples(world.chalet.root, chalet, probe.camera) };
    reports.push({ viewport: [width, height], compact, fov: probe.camera.fov, camera: probe.camera.position.toArray(),
      target: probe.controls.target.toArray(), maxDistance: probe.controls.maxDistance, tree, chalet, forest: visibility });
    for (const [name, bounds] of [['圣诞树', tree], ['木屋', chalet]]) {
      if (!bounds.fits) errors.push(`${width}×${height} ${name}实体边界出框：${JSON.stringify(bounds.pixels)}`);
    }
    for (const [name, samples] of Object.entries(visibility)) {
      if (samples.opaqueTrunkBlocked) errors.push(`${width}×${height} ${name}被真实森林树干遮挡${samples.opaqueTrunkBlocked}/${samples.surfaces}采样点`);
      if (samples.potentialAlphaCardBlocked) errors.push(`${width}×${height} ${name}存在松枝卡片潜在遮挡${samples.potentialAlphaCardBlocked}/${samples.surfaces}采样点`);
    }
    probe.controls.dispose();
  }

  // 固定保留被拒绝远景的实际compact pose及26米外景限制，不从当前参数推导负例。
  const negative = createProbe(390, 844, true);
  negative.restingCamera.set(-1.8, 6.6, 28.5); negative.restingTarget.set(-1.8, 2, -2);
  negative.camera.fov = 43; negative.camera.updateProjectionMatrix();
  negative.resetView();
  const initialLegacyShift = negative.camera.position.distanceTo(negative.restingCamera);
  assert(initialLegacyShift < 1e-9, '被拒绝远景在构造器34米限制下初始化可成立');
  negative.switchRoom(true); negative.resetView(); negative.switchRoom(false);
  negative.camera.fov = 43; negative.camera.updateProjectionMatrix(); negative.resetView();
  const legacyShift = negative.camera.position.distanceTo(negative.restingCamera);
  assert(legacyShift > 4.84 && legacyShift < 4.85, '真实旧switchRoom限制使compact远景重置夹回约4.8449米，负例不能失效');
  assert.equal(negative.controls.maxDistance, 26);
  negative.controls.dispose();

  const farDesktop = createProbe(1470, 693);
  farDesktop.restingCamera.set(-2.4, 6.2, 23.8); farDesktop.restingTarget.set(-1.8, 2, -2);
  farDesktop.camera.fov = 43; farDesktop.camera.updateProjectionMatrix();
  farDesktop.resetView(); farDesktop.camera.updateMatrixWorld(true);
  const farTree = projectedBounds(treeVertices.get(false), farDesktop.camera, 1470, 693);
  const farChalet = projectedBounds(chaletVertices, farDesktop.camera, 1470, 693);
  const farForest = { tree: forestSamples(trees.get(false).root, farTree, farDesktop.camera),
    chalet: forestSamples(world.chalet.root, farChalet, farDesktop.camera) };
  assert(Object.values(farForest).some(samples => samples.opaqueTrunkBlocked + samples.potentialAlphaCardBlocked > 0),
    '被拒绝的真实桌面远景必须仍能检出森林遮挡负例');
  farDesktop.controls.dispose();
  console.log(JSON.stringify({ ok: errors.length === 0, rejectedDesktop: { camera: [-2.4, 6.2, 23.8], target: [-1.8, 2, -2],
    fov: 43, forest: farForest }, legacyNegative: { camera: [-1.8, 6.6, 28.5], target: [-1.8, 2, -2],
    initialMaxDistance: 34, afterExitMaxDistance: 26, initialShift: initialLegacyShift, resetShift: legacyShift },
    reports, errors }, null, 2));
  assert.equal(errors.length, 0, errors.join('\n'));
})().catch(error => { console.error(error); process.exitCode = 1; });
