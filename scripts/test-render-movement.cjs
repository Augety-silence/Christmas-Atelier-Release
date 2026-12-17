const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
const THREE = require('three');
(async () => {
  const utils = await import('three/examples/jsm/utils/BufferGeometryUtils.js');
  const handlers = new Map();
  const documentHandlers = new Map();
  const document = {
    hidden: false,
    activeElement: null,
    querySelector: () => null,
    addEventListener: (name, handler) => documentHandlers.set(name, handler),
    removeEventListener: name => documentHandlers.delete(name),
  };
  const window = {
    addEventListener: (name, handler) => handlers.set(name, handler),
    removeEventListener() {},
  };
  function load(file) {
    const exports = {};
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    vm.runInNewContext(code, {
      exports,
      require: name => (name.includes('BufferGeometryUtils') ? utils : THREE),
      window,
      document,
    });
    return exports;
  }
  const { WalkControls, walkDelta, canWalkAt } = load(
    'src/lib/scene/WalkControls.ts',
  );
  const forward = new THREE.Vector3(0, 0, -1);
  const straight = walkDelta(forward, 0, 1, 2);
  const diagonal = walkDelta(forward, 1, 1, 2);
  assert.equal(straight.length(), 2);
  assert(Math.abs(diagonal.length() - 2) < 1e-6, '斜向移动不加速');
  assert(diagonal.x > 0 && diagonal.z < 0);
  assert(!canWalkAt(4.1, 1, true, []), '不能穿出室内右墙');
  assert(
    !canWalkAt(0, 1, true, [{ minX: -0.5, maxX: 0.5, minZ: 0.8, maxZ: 1.2 }]),
    '家具占地阻挡相机',
  );
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 1.68, 3);
  camera.lookAt(0, 1.68, -3);
  const controls = { target: new THREE.Vector3(0, 1.68, -3), autoRotate: true };
  let blocked = false;
  const walking = new WalkControls(
    camera,
    controls,
    () => true,
    () => blocked,
  );
  const separation = camera.position.clone().sub(controls.target);
  const key = code => ({
    code,
    preventDefault() {},
    metaKey: false,
    ctrlKey: false,
    altKey: false,
  });
  handlers.get('keydown')(key('KeyW'));
  walking.update(0.05);
  assert(camera.position.z < 3, 'W向视线方向前进');
  assert(
    camera.position.clone().sub(controls.target).distanceTo(separation) < 1e-6,
    '相机和观察中心平移一致',
  );
  const before = camera.position.clone();
  blocked = true;
  walking.update(0.05);
  blocked = false;
  walking.update(0.05);
  assert(
    camera.position.distanceTo(before) < 1e-6,
    '旅程期间清除按键，解除后不漂移',
  );
  document.querySelector = () => ({});
  handlers.get('keydown')(key('KeyA'));
  walking.update(0.05);
  assert(camera.position.distanceTo(before) < 1e-6, '相册打开时禁止移动');
  document.querySelector = () => null;
  document.activeElement = { matches: () => true };
  handlers.get('keydown')(key('KeyS'));
  walking.update(0.05);
  assert(camera.position.distanceTo(before) < 1e-6, '文本输入焦点不截获WASD');
  document.activeElement = null;
  handlers.get('keydown')(key('KeyD'));
  handlers.get('blur')();
  walking.update(0.05);
  assert(camera.position.distanceTo(before) < 1e-6, '窗口失焦清除按键');
  camera.position.set(0,2.05,3);controls.target.set(0,1.55,-3);camera.lookAt(controls.target);
  const elevatedSeparation=camera.position.clone().sub(controls.target);
  handlers.get('keydown')(key('KeyW'));
  walking.update(.04);
  assert.equal(camera.position.y,2.05,
    '从较高观察位置开始行走保持当前高度，不自动下降');
  for(let frame=0;frame<60;frame++)walking.update(1/60);
  assert.equal(camera.position.y,2.05,'持续走动保持高度，停止前不发生缓慢下漂');
  assert(camera.position.clone().sub(controls.target).distanceTo(elevatedSeparation)<1e-6,
    '平移保持原视线方向与俯仰角');
  handlers.get('keyup')(key('KeyW'));
  function resetWalk() {
    walking.clear();
    camera.position.set(0, 1.68, 3);
    controls.target.set(0, 1.68, -3);
    camera.lookAt(controls.target);
  }
  resetWalk();
  walking.setIntent('forward', true);
  walking.update(0.05);
  const virtualStep = 3 - camera.position.z;
  assert(Math.abs(virtualStep - 0.11) < 1e-6,
    '触屏按住前进沿当前视角移动，速度与W一致');
  walking.setIntent('forward', false);
  const released = camera.position.clone();
  walking.update(0.05);
  assert(camera.position.equals(released), '松开虚拟按钮立即停止');
  resetWalk();
  walking.setIntent('forward', true);
  for (let frame = 0; frame < 60; frame++) walking.update(0.05);
  assert(camera.position.z >= 1.77 && camera.position.z < 1.9,
    '持续按住触屏行走仍被实际家具占地挡住');
  resetWalk();
  handlers.get('keydown')(key('KeyW'));
  walking.setIntent('forward', true);
  walking.update(0.05);
  assert(Math.abs(3 - camera.position.z - virtualStep) < 1e-6,
    '同向真实/虚拟按键不叠加速度');
  walking.setIntent('forward', false);
  const stillWalking = camera.position.clone();
  walking.update(0.05);
  assert(camera.position.z < stillWalking.z,
    '虚拟释放保留仍按住的实体W');
  walking.setIntent('backward', true);
  const opposed = camera.position.clone();
  walking.update(0.05);
  assert(camera.position.equals(opposed), '相反真实/虚拟方向抵消');
  handlers.get('keyup')(key('KeyW'));
  walking.update(0.05);
  assert(camera.position.z > opposed.z, '实体释放后虚拟后退仍有效');
  resetWalk();
  camera.lookAt(controls.target.set(6, 1.68, 3));
  walking.setIntent('forward', true);
  walking.update(0.05);
  assert(camera.position.x > 0 && Math.abs(camera.position.z - 3) < 1e-6,
    '触屏前进随转头方向改变');
  handlers.get('blur')();
  const blurred = camera.position.clone();
  walking.update(0.05);
  assert(camera.position.equals(blurred), '失焦清除虚拟按住状态');
  resetWalk();
  blocked = true;
  walking.setIntent('forward', true);
  blocked = false;
  walking.update(0.05);
  assert.equal(camera.position.z, 3, '旅程/详情期间不能启动触屏行走');
  walking.setIntent('forward', true);
  blocked = true;
  walking.update(0.05);
  blocked = false;
  walking.update(0.05);
  assert.equal(camera.position.z, 3, '进入阻塞状态清除已按住的虚拟方向');
  walking.setIntent('forward', true);
  document.hidden = true;
  documentHandlers.get('visibilitychange')();
  document.hidden = false;
  walking.update(0.05);
  assert.equal(camera.position.z, 3, '切换标签后虚拟方向不残留');
  walking.setIntent('forward', true);
  walking.dispose();
  walking.update(0.05);
  assert.equal(camera.position.z, 3, 'dispose 清空虚拟行走状态');
  assert.equal(documentHandlers.size, 0, '销毁移除可见性监听器');

  const { OrnamentInstances } = load('src/lib/scene/OrnamentInstances.ts');
  const root = new THREE.Group();
  const geometries = [
    new THREE.SphereGeometry(0.1, 8, 6),
    new THREE.CylinderGeometry(0.02, 0.03, 0.04, 8),
    new THREE.TorusGeometry(0.03, 0.005, 4, 8),
  ];
  const colors = [0x883333, 0xaa9955, 0x338855].map(
    color => new THREE.MeshStandardMaterial({ color }),
  );
  const gold = new THREE.MeshStandardMaterial({ color: 0xe8bb77 });
  const ornaments = Array.from({ length: 95 }, (_, i) => {
    const object = new THREE.Group();
    object.position.set(i * 0.01, 2, 0);
    object.add(
      new THREE.Mesh(geometries[0], colors[i % 3]),
      new THREE.Mesh(geometries[1], gold),
      new THREE.Mesh(geometries[2], gold),
    );
    root.add(object);
    return {
      object,
      home: object.position.clone(),
      away: new THREE.Vector3(4, 3, 2),
    };
  });
  const instances = new OrnamentInstances(root, ornaments);
  assert.equal(instances.originalDraws, 285);
  assert.equal(instances.batchedDraws, 5);
  assert.equal(root.children.length, 5);
  ornaments[0].object.position.set(4, 3, 2);
  instances.update();
  const m = new THREE.Matrix4();
  root.children[0].getMatrixAt(0, m);
  const p = new THREE.Vector3().setFromMatrixPosition(m);
  assert(
    p.distanceTo(new THREE.Vector3(4, 3, 2)) < 1e-6,
    '散开后实例矩阵跟随原编排',
  );
  colors[0].color.set(0xabcdef);
  assert.equal(
    root.children[0].material.color.getHex(),
    0xabcdef,
    '主题材质共享引用',
  );

  const { batchStaticGeometry, pixelBudget, RenderBudget, isSoftwareRenderer } =
    load('src/lib/scene/renderBudget.ts');
  const building = new THREE.Group();
  const a = new THREE.MeshStandardMaterial({ color: 0xab8877 });
  const b = new THREE.MeshStandardMaterial({ color: 0xeebb99 });
  for (let i = 0; i < 80; i++) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.3, 0.4),
      i % 2 ? a : b,
    );
    mesh.position.set(i * 0.25, 1, 0);
    building.add(mesh);
  }
  const door = new THREE.Group();
  door.userData.door = true;
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 0.1), a);
  door.add(leaf);
  building.add(door);
  const beforeTriangles = 80 * 12;
  const result = batchStaticGeometry(building);
  assert.equal(result.before, 80);
  assert.equal(result.after, 2);
  assert.equal(door.children[0], leaf, '动态门保留原对象');
  const triangleCount = building.children
    .filter(o => o.name === 'static-detail-batch')
    .reduce(
      (sum, mesh) => sum + (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3,
      0,
    );
  assert.equal(triangleCount, beforeTriangles, '合批保留全部模型三角形');
  assert(
    pixelBudget(3840, 2160, 2, 1) ** 2 * 3840 * 2160 <= 2_400_001,
    '大屏像素总量有预算',
  );
  assert(
    pixelBudget(3840, 2160, 2, 1, true) ** 2 * 3840 * 2160 <= 240_001,
    '软件GPU限制实际像素开销',
  );
  const gpu = name => ({
    getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1 }),
    getParameter: () => name,
  });
  assert(isSoftwareRenderer(gpu('ANGLE (Google, SwiftShader driver)')));
  assert(isSoftwareRenderer(gpu('llvmpipe (LLVM 16)')));
  assert(!isSoftwareRenderer(gpu('ANGLE (Apple M2 Metal)')));
  assert(!isSoftwareRenderer({ getExtension: () => null }));
  assert(
    !isSoftwareRenderer({
      getExtension() {
        throw new Error('blocked');
      },
    }),
  );
  const budget = new RenderBudget();
  budget.sample(55, 2001);
  budget.sample(55, 4002);
  assert(budget.quality < 1, '持续慢帧降低分辨率');
  const quality = budget.quality;
  budget.sample(55, 6003);
  budget.sample(55, 8004);
  assert.equal(budget.quality, quality, '质量切换冷却防抖');
  console.log(
    'WASD方向、碰撞、相册/输入/失焦保护通过；饰物主通道285→5，静态测试80→2，三角形完全保留；像素预算和质量冷却通过。',
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
