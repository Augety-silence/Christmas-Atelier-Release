const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const food = load('src/lib/scene/props/HomeFood.ts');
  const cake = food.createHomeCheesecakePlate(), dish = food.createHomeSweetSourEggs();
  const bounds = object => new THREE.Box3().setFromObject(object, true);
  const exactBounds = object => {
    const box = new THREE.Box3(); object.updateMatrixWorld(true);
    object.traverse(part => { if (!part.isMesh) return;
      const p = part.geometry.attributes.position, count = part.isInstancedMesh ? part.count : 1;
      for (let k = 0; k < count; k++) {
        const instance = new THREE.Matrix4(); if (part.isInstancedMesh) part.getMatrixAt(k, instance);
        const matrix = part.matrixWorld.clone().multiply(instance);
        for (let i = 0; i < p.count; i++) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(matrix));
      }
    }); return box;
  };
  const down = new THREE.Vector3(0, -1, 0);
  const ray = (object, x, z, y = 1) => new THREE.Raycaster(new THREE.Vector3(x, y, z), down)
    .intersectObject(object, false);
  const statistics = [];
  for (const root of [cake, dish]) {
    root.updateMatrixWorld(true); let meshes = 0, triangles = 0, lights = 0;
    root.traverse(object => {
      if (object.isLight) lights++;
      if (!object.isMesh) return;
      meshes++; triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3 *
        (object.isInstancedMesh ? object.count : 1);
      for (const value of object.geometry.attributes.position.array) assert(Number.isFinite(value));
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        assert(!material.transparent && !material.transmission, '食物使用真实不透明表面，避免透明排序频闪');
        assert(material.roughness >= 0.20, '酱汁与釉面均保留柔和响应');
      }
    });
    assert.equal(lights, 0, '小食不新增实时灯');
    assert(meshes <= 12 && triangles < (root === cake ? 40000 : 18000), '食物细节合批且守住独立预算');
    assert(Math.abs(exactBounds(root).min.y) < 0.000001, `实际底面接台面，不靠假设的原点 ${root.name}`);
    statistics.push({ name: root.name, meshes, triangles });
  }
  const whites = dish.getObjectByName('fried-eggs-four-batched-crisp-whites');
  const yolks = dish.getObjectByName('fried-eggs-four-batched-domed-yolks');
  const sauce = dish.getObjectByName('fried-eggs-thin-sweet-sour-sauce');
  assert.notEqual(sauce.material, yolks.material, '酱汁与蛋黄分别控制反射');
  assert(sauce.material.envMapIntensity <= 0.08 && sauce.material.roughness >= 0.50,
    '薄糖醋汁降低蓝色环境镜面反射并保留红棕色');
  assert.equal(dish.userData.food.eggCount, 4);
  assert(bounds(sauce).max.y - bounds(sauce).min.y <= 0.002001, '糖醋汁为2毫米薄层');
  assert(Math.abs(bounds(whites).min.y - bounds(sauce).max.y) < 0.000001, '煎蛋实际底面落在薄汁面');
  const whitePoints = whites.geometry.attributes.position, whiteBoxes = [];
  for (let egg = 0; egg < 4; egg++) {
    const box = new THREE.Box3();
    for (let i = egg * whitePoints.count / 4; i < (egg + 1) * whitePoints.count / 4; i++)
      box.expandByPoint(new THREE.Vector3().fromBufferAttribute(whitePoints, i));
    whiteBoxes.push(box);
  }
  const proportions = whiteBoxes.map(box => (box.max.x - box.min.x) / (box.max.z - box.min.z));
  assert(Math.max(...proportions) - Math.min(...proportions) > 0.10, '实际煎蛋宽长各异');
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
    const a = whiteBoxes[i], b = whiteBoxes[j];
    assert(Math.min(a.max.x, b.max.x) <= Math.max(a.min.x, b.min.x) ||
      Math.min(a.max.z, b.max.z) <= Math.max(a.min.z, b.min.z), '四个实际蛋边不实体互穿');
  }
  const yolkPoints = yolks.geometry.attributes.position; let supportedYolkPoints = 0, greatestYolkGap = 0;
  for (let i = 0; i < yolkPoints.count; i++) if (yolkPoints.getY(i) < 0.0215) {
    const hits = ray(whites, yolkPoints.getX(i), yolkPoints.getZ(i));
    assert(hits.length, '每个蛋黄底点有实际煎蛋表面承托');
    const gap = yolkPoints.getY(i) - hits[0].point.y;
    assert(gap >= -0.00005 && gap < 0.0012, '蛋黄贴真实不规则蛋白，不浮空或穿透');
    greatestYolkGap = Math.max(greatestYolkGap, gap); supportedYolkPoints++;
  }
  assert(supportedYolkPoints > 100);
  const room = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false }); await room.readyPromise;
  room.root.updateWorldMatrix(true, true);
  const table = room.root.getObjectByName('coffee-table'), kitchen = room.root.getObjectByName('sage-oak-family-kitchen');
  const actualCake = table.getObjectByName('snacks-plate');
  assert.equal(table.getObjectByName('coffee-table-quail-snacks'), undefined, '桌上不再保留鹌鹑蛋及纸袋');
  const actualDish = kitchen.getObjectByName('kitchen-sweet-sour-fried-eggs');
  assert(actualCake && actualDish, '指定拼盘与原厨房菜肴均接入实际一层场景');
  assert.equal(actualCake.userData.detailProp, 'oreo-cheesecake-mochi', '运行场景用指定两类甜点拼盘');
  for (const name of ['coffee-cup', 'cup-saucer', 'tea-tray', 'teapot'])
    assert.equal(table.getObjectByName(name), undefined, '茶几右侧多余餐具已经移除');
  assert(actualCake.userData.inspectable && actualCake.userData.inspectFullRotation && actualCake.userData.roomFocus,
    '实际拼盘接入拿起与完整旋转，不只有装饰性展示标记');
  const localBounds = (object, parent) => {
    const points = new THREE.Box3(), inverse = parent.matrixWorld.clone().invert();
    object.traverse(part => { if (!part.isMesh) return;
      const p = part.geometry.attributes.position, count = part.isInstancedMesh ? part.count : 1;
      for (let k = 0; k < count; k++) {
        const instance = new THREE.Matrix4(); if (part.isInstancedMesh) part.getMatrixAt(k, instance);
        const matrix = inverse.clone().multiply(part.matrixWorld).multiply(instance);
        for (let i = 0; i < p.count; i++) points.expandByPoint(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(matrix));
      }
    }); return points;
  };
  for (const object of [actualCake]) {
    const box = localBounds(object, table);
    assert(Math.abs(box.min.y - table.userData.tableTop) < 0.000001, '小食实际贴合新桌面的承托高度');
    for (const x of [box.min.x, box.max.x]) for (const z of [box.min.z, box.max.z])
      assert(Math.hypot(x, z) < table.userData.tableRadius, '小食真实包围盒全部位于圆形桌面内');
  }
  const dishBox = localBounds(actualDish, kitchen);
  assert(Math.abs(dishBox.min.y - 0.910) < 0.000001 && dishBox.min.x > -1.45 && dishBox.max.x < -0.38 &&
    dishBox.min.z > -0.30 && dishBox.max.z < 0.30, '菜盘实际落左侧完整台面并避水槽');
  const boardBox = localBounds(kitchen.getObjectByName('kitchen-oak-chopping-board'), kitchen);
  assert(boardBox.max.x < dishBox.min.x, '既有砧板移开菜盘，不实体互穿');
  const cakeBox = localBounds(actualCake, table);
  for (const name of ['table-album', 'coffee-cup', 'table-candle', 'tea-tray']) {
    const object = table.getObjectByName(name); if (!object) continue;
    const objectBox = localBounds(object, table);
    assert(!objectBox.intersectsBox(cakeBox), '小食避开原相册、杯、烛台与茶盘');
  }
  const geometries = new Map(), textures = new Map();
  room.root.traverse(object => { if (!object.isMesh) return; geometries.set(object, object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material])
      for (const texture of [material.map, material.bumpMap, material.roughnessMap])
        if (texture && /^(home-food-|dessert-)/.test(texture.name)) textures.set(texture, texture.version);
  });
  const firstDish = actualDish; food.addHomeFood(room.root);
  assert.equal(kitchen.getObjectByName(firstDish.name), firstDish);
  for (const time of [1, 1.5, 2, 3]) room.update(time);
  for (const [object, geometry] of geometries) assert.equal(object.geometry, geometry, '更新不重建食物');
  assert(textures.size <= 2, '食物纹理复用并保持小型静态资源预算');
  for (const [texture, version] of textures) assert.equal(texture.version, version, '静止食物纹理不逐帧上传');
  console.log(JSON.stringify({ result: '指定两类甜点拼盘、煎蛋接触、茶几边界/旧物净空与静态预算通过',
    statistics, supportedYolkPoints, greatestYolkGap, staticTextures: textures.size }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
