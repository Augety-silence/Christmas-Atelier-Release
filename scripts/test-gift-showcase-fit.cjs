const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { GiftShowcase, fitGiftToCamera } = load(
    'src/lib/scene/GiftShowcase.ts',
  );
  const corners = bounds => {
    const result = [];
    for (const x of [bounds.min.x, bounds.max.x])
      for (const y of [bounds.min.y, bounds.max.y])
        for (const z of [bounds.min.z, bounds.max.z])
          result.push(new THREE.Vector3(x, y, z));
    return result;
  };
  const frame = points => {
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    return {
      width: (Math.max(...xs) - Math.min(...xs)) / 2,
      height: (Math.max(...ys) - Math.min(...ys)) / 2,
      centerX: (Math.max(...xs) + Math.min(...xs)) / 2,
      centerY: (Math.max(...ys) + Math.min(...ys)) / 2,
    };
  };
  for (const configuration of [
    [43, 1.7, 1],
    [65, 1.7, 1],
    [65, 2.4, 1],
    [78, 390 / 844, 1],
    [65, 1, 1.2],
  ]) {
    const camera = new THREE.PerspectiveCamera(
      configuration[0],
      configuration[1],
      0.1,
      100,
    );
    camera.zoom = configuration[2];
    camera.updateProjectionMatrix();
    const bounds = new THREE.Box3(
      new THREE.Vector3(-0.5, -0.3, -0.2),
      new THREE.Vector3(0.5, 0.3, 0.2),
    );
    const rotation = new THREE.Euler(0.1, 0, 0);
    const fit = fitGiftToCamera(bounds, rotation, camera);
    const projected = corners(bounds).map(point =>
      point
        .applyEuler(rotation)
        .multiplyScalar(fit.scale)
        .add(new THREE.Vector3(fit.center.x, fit.center.y, -2.35))
        .project(camera),
    );
    const f = frame(projected);
    assert(
      Math.abs(Math.max(f.width, f.height) - 0.73) < 0.001,
      '真实FOV/比例/相机zoom的初始投影约73%',
    );
    assert(
      Math.abs(f.centerX) < 0.001 && Math.abs(f.centerY) < 0.001,
      '模型正面投影居中',
    );
    if (configuration[1] < 0.5) assert(f.width > f.height, '窄屏以宽度约束');
    assert(
      projected.every(point => point.z < 1 && point.z > -1),
      '初始包围体不穿近远裁面',
    );
  }
  // 深长抱枕和竖向水晶球的真实八角点，不能只验证宽扁相机。
  for (const dimensions of [[0.23, 0.185, 0.37], [0.21, 0.294, 0.21]]) {
    const extent = Math.max(...dimensions);
    const bounds = new THREE.Box3(
      new THREE.Vector3(...dimensions.map(v => -v / (2 * extent))),
      new THREE.Vector3(...dimensions.map(v => v / (2 * extent))),
    );
    for (const aspect of [1.2284, 390 / 844, 2.4]) {
      const camera = new THREE.PerspectiveCamera(65, aspect, 0.1, 100);
      for (const degrees of [0, 45, 90, 135, 180, 270]) {
        const rotation = new THREE.Euler(0.1, degrees * Math.PI / 180, 0);
        const fit = fitGiftToCamera(bounds, rotation, camera);
        const points = corners(bounds).map(point => point.applyEuler(rotation)
          .multiplyScalar(fit.scale)
          .add(new THREE.Vector3(fit.center.x, fit.center.y, -2.35))
          .project(camera));
        assert(points.every(p => Math.abs(p.x) <= 0.73001 && Math.abs(p.y) <= 0.73001),
          `深长模型 ${dimensions} / ${aspect} / ${degrees} 全部角点保留观察边距`);
      }
    }
  }
  const material = new THREE.MeshStandardMaterial({ color: '#ac795e' });
  const geometry = new THREE.BoxGeometry(1, 0.6, 0.4);
  let disposed = 0;
  geometry.addEventListener('dispose', () => disposed++);
  const source = new THREE.Group();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(2, 1, 0.5);
  source.add(mesh);
  source.position.set(3, 2, 1);
  source.scale.setScalar(0.75);
  source.userData.frontAxis = '+Z';
  source.updateMatrixWorld(true);
  const original = source.matrixWorld.clone();
  const opacity = material.opacity;
  const showcase = new GiftShowcase();
  const camera = new THREE.PerspectiveCamera(65, 1.7, 0.1, 100);
  const scene = new THREE.Scene();
  scene.add(camera);
  camera.add(showcase.root);
  showcase.resize(camera);
  assert(showcase.open(source, '相机'));
  showcase.update(0, true);
  camera.updateMatrixWorld(true);
  const shape = showcase.root.children[0].children[0].children[0];
  assert(
    shape.getObjectByProperty('isMesh', true).geometry === geometry,
    '几何继续共享原模型',
  );
  assert(
    source.matrixWorld.equals(original) && material.opacity === opacity,
    '展示不移动原展品或改变源材质',
  );
  assert(
    Math.abs(showcase.root.children[0].rotation.y) < 1e-10,
    '声明+Z的正面初始朝向观察者',
  );
  const pivot = showcase.root.children[0];
  const centerBefore = showcase.root.position.clone();
  const scaleBefore = pivot.scale.x;
  for (let step = 0; step < 40; step++) {
    showcase.rotate(36, 19);
    assert(showcase.root.position.equals(centerBefore), '连续拖动保持固定旋转轴');
    assert.equal(pivot.scale.x, scaleBefore, '旋转不自动改变物件大小');
  }
  const baseline = pivot.scale.x;
  showcase.zoom(1.18);
  assert(
    showcase.zoomLevel > 1 && pivot.scale.x > baseline,
    '放大按钮/滚轮倍率改变真实3D尺度',
  );
  const zoomed = showcase.zoomLevel;
  showcase.resize(camera);
  assert.equal(showcase.zoomLevel, zoomed, '尺寸重算保留放大倍数');
  showcase.zoom(1e10);
  assert(showcase.zoomLevel <= 2.2);
  const overBounds = new THREE.Box3().setFromObject(
    showcase.root.children[0],
    true,
  );
  assert(overBounds.max.z < -camera.near, '放大上限不穿过观察者');
  showcase.rotate(160, 50);
  assert(
    pivot.rotation.y > 1 && pivot.rotation.x > 0.1,
    '既有拖动旋转继续可用',
  );
  assert(
    new THREE.Box3().setFromObject(pivot, true).max.z < -camera.near,
    '旋转后仍限制近裁面',
  );
  showcase.zoom(1e-10);
  assert.equal(showcase.zoomLevel, 0.6);
  const beforeInvalid = pivot.scale.x;
  showcase.zoom(NaN);
  showcase.zoom(-1);
  assert.equal(pivot.scale.x, beforeInvalid);
  camera.aspect = 390 / 844;
  camera.fov = 78;
  camera.updateProjectionMatrix();
  showcase.resize(camera);
  assert(Number.isFinite(pivot.scale.x) && pivot.scale.x > 0);
  showcase.close();
  showcase.update(0.03);
  const closing = showcase.openness;
  showcase.open(source, '相机');
  assert.equal(showcase.openness, closing, '快速重开继续现有淡入进度');
  showcase.close();
  showcase.update(0, true);
  assert(!showcase.active);
  assert.equal(disposed, 0);
  const back = source.clone(true);
  back.userData.frontAxis = '-Z';
  assert(showcase.open(back, '背面轴相机'));
  showcase.update(0, true);
  assert(Math.abs(pivot.rotation.y - Math.PI) < 1e-8, '-Z模型朝向正面');
  showcase.dispose();
  assert.equal(disposed, 0, '结束不释放共享几何');

  const { createPigIceCream } = load('src/lib/scene/props/PigIceCream.ts');
  const pig = createPigIceCream();
  const pigView = new GiftShowcase();
  const pigCamera = new THREE.PerspectiveCamera(65, 1.7, 0.1, 100);
  const pigScene = new THREE.Scene();
  pigScene.add(pigCamera);
  pigCamera.add(pigView.root);
  pigView.resize(pigCamera);
  pigView.open(pig, '猪猪冰淇淋');
  pigView.update(0, true);
  pigCamera.updateMatrixWorld(true);
  let hatPoint;
  for (let y = 0.1; y <= 0.75 && !hatPoint; y += 0.025)
    for (let x = -0.25; x <= 0.25 && !hatPoint; x += 0.025) {
      const point = new THREE.Vector2(x, y);
      if (pigView.canActivateDetail(pigCamera, point)) hatPoint = point;
    }
  assert(hatPoint, '变大后的真实帽子仍可被正确射线拾取');
  assert(pigView.activateDetail(pigCamera, hatPoint));
  pigView.update(0, true);
  assert(pigView.detailOpen);
  assert(
    pigView.root.getObjectByName('pig-hat-diamond-ring').visible,
    '点帽子继续显示戒指',
  );
  assert.equal(
    pig.getObjectByName('pig-hat-diamond-ring').visible,
    false,
    '详情不修改展柜猪猪原状态',
  );
  assert(pigView.toggleDetail());
  pigView.update(0, true);
  assert(!pigView.detailOpen);
  pigView.dispose();
  console.log(
    '3D展品FOV/窄屏/相机zoom的73%投影与居中、放大/缩小/近裁面/旋转/resize、中断/源资源、猪帽真实拾取通过。',
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
