const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

/** 审计真实场景、真实行走碰撞和真实物件顶点，避免用另一个简化房间替代。 */
(async () => {
  const { load, THREE } = await createSceneLoader();
  const room = load('src/lib/scene/interior.ts').createInterior({
    loadAssets: false,
  });
  await room.readyPromise;
  room.root.visible = true;
  // 相片由真实 PhotoWall 生成，纹理只替代照片文件读取。
  room.wall.setPhotos(
    Array.from({ length: 24 }, (_, i) => ({
      record: {
        id: `layout-photo-${i}`,
        name: `回忆 ${i + 1}`,
        src: '',
        example: true,
        story: '我们一起度过的冬天。',
      },
      texture: new THREE.Texture(),
    })),
  );
  room.root.updateMatrixWorld(true);
  const object = name => {
    const found = room.root.getObjectByName(name);
    assert(found, `${name} 已真正接入室内`);
    return found;
  };
  const box = value => new THREE.Box3().setFromObject(value, true);
  const center = value => box(value).getCenter(new THREE.Vector3());
  const front = value =>
    new THREE.Vector3(0, 0, 1).applyQuaternion(
      value.getWorldQuaternion(new THREE.Quaternion()),
    );
  const desk = object('arc-memory-desk');
  const cabinet = object('glass-memory-display-cabinet');
  const sofa = object('sofa');
  const table = object('coffee-table');
  const kitchen = object('sage-oak-family-kitchen');
  const memoryNest = object('memory-floor-nest');
  const chaise = object('lazy-chaise');
  const layoutIssues = [];
  const photoBounds = box(room.wall.root);
  const deskBounds = box(desk);
  const wallSurface = box(object('upper-back-wall')).max.z;
  assert(photoBounds.min.z > wallSurface, '照片及木框在后墙室内侧');
  assert(photoBounds.max.z - wallSurface < 0.19, '照片墙贴墙，深度不过度浮出');
  assert(
    photoBounds.min.y > box(object('arc-continuous-desktop')).max.y + 0.3,
    '照片墙高于环桌桌面',
  );
  assert(
    Math.abs(photoBounds.getCenter(new THREE.Vector3()).x - center(desk).x) <
      0.15,
    '照片墙与书桌中心对齐',
  );
  assert(
    deskBounds.min.z - photoBounds.max.z > 0.85 &&
      deskBounds.min.z - photoBounds.max.z < 1.15,
    '环桌与照片墙之间保留约一米后部空间',
  );
  assert.equal(room.wall.root.userData.memoryCount, 24);
  assert.equal(room.wall.root.userData.printCount, 24);

  assert(front(cabinet).x < -0.99, '玻璃柜正面朝室内 -X');
  assert(front(kitchen).z < -0.99, '厨房正面朝室内 -Z');
  assert(front(desk).z > 0.99, '环桌开口朝起居区 +Z');
  assert(front(memoryNest).z < -0.99, '回忆区软座朝照片墙 -Z');
  assert(front(sofa).z < -0.99, '沙发正面朝炉火 -Z');
  const hearth = box(room.fireplace.root);
  const coffee = box(table);
  const sofaBounds = box(sofa);
  assert(
    sofaBounds.min.z - coffee.max.z > 0.5,
    '宽深软沙发与矮茶几间保留活动空间',
  );
  assert(coffee.min.z - hearth.max.z > 0.8, '茶几与炉口间留出安全通道');
  // 用户附件已使用导入双人沙发；从真实座面量测，不要求退回旧程序三坐垫。
  const sofaModel = sofa.getObjectByName('imported-furniture-model');
  assert(sofaModel, '真实导入沙发接入布局');
  assert.equal(sofa.userData.importedFurniture.source, 'soft-loveseat.glb');
  assert(Math.abs(box(sofaModel).getSize(new THREE.Vector3()).x - 2.55) < 1e-6,
    '导入沙发保持附件2.55米宽度');
  const seatRay = new THREE.Raycaster();
  for (const x of [-.65, 0, .65]) for (const z of [.12, .2, .28]) {
    seatRay.set(sofa.localToWorld(new THREE.Vector3(x, 2, z)), new THREE.Vector3(0, -1, 0));
    const hit = seatRay.intersectObject(sofaModel, true)[0];
    assert(hit, '横向三处、前后九个样本均命中实际座面');
    const height = sofa.worldToLocal(hit.point.clone()).y;
    assert(height > .53 && height < .56, '导入沙发的实际座面约54厘米');
  }
  // 原始附件的圆桌本体约52.8cm，原蜡烛约22.7cm；按各自实物高度验收低矮尺度。
  const tableModelBounds = box(table.getObjectByName('imported-furniture-model'));
  assert(tableModelBounds.getSize(new THREE.Vector3()).y < .55, '导入茶几本体保持55cm以内');
  for (const [name, maximumHeight] of [
    ['table-album', .05], ['table-candle', .23], ['table-hot-drink', .151], ['snacks-plate', .10],
  ]) {
    const prop = table.getObjectByName(name);
    assert(prop, `${name}仍在真实圆桌上`);
    const bounds = box(prop);
    assert(Math.abs(bounds.min.y - tableModelBounds.max.y) < 1e-5, `${name}底部贴合真实桌面`);
    assert(bounds.getSize(new THREE.Vector3()).y <= maximumHeight, `${name}保持原摆件高度预算`);
  }
  for (const name of [
    'memory-desk',
    'four-seat-family-dining-set',
    'memory-desk-chair',
    'reading-lamp',
    'living-pendant',
  ])
    assert(!room.root.getObjectByName(name), `${name} 已移除`);

  const colliders = desk.children.filter(o => o.userData.collisionOnly);
  assert.equal(colliders.length, 5, 'U 形桌采用五段碰撞，不封闭开口');
  assert.equal(desk.userData.walkObstacle, false);
  for (const collider of colliders)
    assert(collider.userData.walkObstacle, '五段碰撞均接入行走');
  const desktop = object('arc-continuous-desktop');
  assert(
    desktop.geometry.type === 'ExtrudeGeometry' &&
      desktop.userData.curveSegments >= 64,
    '环桌为连续平滑圆弧实体',
  );

  const deskLight = object('memory-desk-light');
  const wash = object('memory-photo-wall-wash');
  const lightPosition = wash.getWorldPosition(new THREE.Vector3());
  const target = wash.target.getWorldPosition(new THREE.Vector3());
  const lightDirection = target.clone().sub(lightPosition).normalize();
  assert(
    wash.intensity >= 12 &&
      deskLight.intensity > 0 &&
      deskLight.intensity <= 0.35,
    '回忆主光与少量同灯溢出光层次明确',
  );
  const lampHead = object('arc-lamp-swivel-head');
  const bulb = object('arc-lamp-real-bulb');
  assert(
    lightPosition.distanceTo(bulb.getWorldPosition(new THREE.Vector3())) <
      0.00001,
    '光源与实际灯泡同位',
  );
  assert(
    front(lampHead).dot(lightDirection) > 0.99999,
    '实际灯口朝向与照片洗光方向一致',
  );
  assert(
    deskLight.getWorldPosition(new THREE.Vector3()).distanceTo(lightPosition) <
      0.00001,
    '桌面溢出光来自同一灯头',
  );
  assert(
    wash.color.r > wash.color.g && wash.color.g > wash.color.b,
    '台灯使用暖黄光',
  );
  assert(target.z < lightPosition.z, '台灯洗光朝向照片墙');
  assert(
    target.x > photoBounds.min.x &&
      target.x < photoBounds.max.x &&
      target.y > photoBounds.min.y &&
      target.y < photoBounds.max.y,
    '洗光中心落在真实照片墙内',
  );
  const ray = new THREE.Raycaster(
    lightPosition,
    lightDirection,
    0.01,
    wash.distance,
  );
  const hit = ray.intersectObject(room.root, true)[0];
  assert(hit, '暖灯到照片墙的光路命中实际几何');
  let hitParent = hit.object;
  while (hitParent && hitParent !== room.wall.root)
    hitParent = hitParent.parent;
  assert(hitParent, '台灯到回忆墙之间没有其他家具遮挡');
  let litPhotos = 0;
  let prints = 0;
  room.wall.root.traverse(o => {
    if (o.name !== 'polaroid-picture') return;
    const instance = new THREE.Matrix4();
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, instance);
      const p = new THREE.Vector3().setFromMatrixPosition(
        new THREE.Matrix4().multiplyMatrices(o.matrixWorld, instance),
      );
      const direction = p.clone().sub(lightPosition);
      if (
        direction.length() < wash.distance &&
        direction.normalize().dot(lightDirection) > Math.cos(wash.angle)
      )
        litPhotos++;
      prints++;
    }
  });
  assert(
    prints === 24 && litPhotos === prints,
    '全部拍立得在真实灯头暖黄光锥内',
  );
  const activeLights = [];
  room.root.traverse(o => {
    if (o.isLight && o.visible && o.intensity > 0) activeLights.push(o);
  });
  // 原始交接 ZIP 的 EntrySconce.ts 已含这盏玄关灯；核对完整名单，避免只放宽数量。
  const expectedLightNames = [
    '', 'entry-accessories-local-warm-light', 'sofa-pillow-warm-light',
    'memory-photo-wall-wash', 'memory-desk-light',
    ...Array.from({ length: 3 }, (_, shelf) =>
      [0, 1].map(side => `display-cabinet-shelf-${shelf}-light-${side}`)).flat(),
    'display-cabinet-light', 'display-cabinet-light-right', 'kitchen-prep-task-light',
  ];
  assert.deepEqual(activeLights.map(light => light.name).sort(), expectedLightNames.sort(),
    '原附件的十四盏实际灯具完整保留，没有未登记光源');
  const entryLight = object('entry-accessories-local-warm-light');
  assert(entryLight.isSpotLight && !entryLight.castShadow && entryLight.intensity === 8 &&
    entryLight.parent.name === 'entry-warm-reading-lamp', '玄关光源保留原吊灯来源与强度');
  assert(
    activeLights.includes(room.fireplace.light) &&
      room.fireplace.light.intensity >= 10,
    '壁炉保留可见暖光',
  );
  assert(
    activeLights.includes(wash) &&
      activeLights.includes(deskLight) &&
      activeLights.includes(object('display-cabinet-light')),
  );
  for (const name of ['display-cabinet-light', 'display-cabinet-light-right']) {
    const light = object(name);
    const diffuser = object(light.userData.fixtureName);
    const source = light.getWorldPosition(new THREE.Vector3());
    const fixtureBounds = box(diffuser);
    assert(
      light.isSpotLight && !light.castShadow,
      '柜内柔光朝向层板且不增加阴影贴图',
    );
    assert(
      Math.abs(source.y - fixtureBounds.min.y) < 0.002,
      '光源位于真实柔光罩底面',
    );
    assert(
      source.y > light.target.getWorldPosition(new THREE.Vector3()).y,
      '灯带光锥朝下',
    );
    const viewer = new THREE.Vector3(3.15, 1.55, source.z);
    const viewRay = new THREE.Raycaster(
      viewer,
      source.clone().sub(viewer).normalize(),
    );
    const hits = viewRay
      .intersectObject(cabinet, true)
      .filter(hit => !hit.object.material.transparent);
    assert.equal(
      hits[0]?.object,
      diffuser,
      '从柜前可以直接看到发光罩，未藏在框条后',
    );
  }
  const shelfLights = activeLights.filter(light =>
    light.name.startsWith('display-cabinet-'),
  );
  assert.equal(shelfLights.length, 8, '四层左右陈列区各有一段实际光源');
  for (const light of shelfLights) {
    const diffuser = object(light.userData.fixtureName);
    const source = light.getWorldPosition(new THREE.Vector3());
    assert(
      Math.abs(source.y - box(diffuser).min.y) < 0.002,
      '每层光源贴合实际发光罩',
    );
    assert(
      !light.castShadow && light.distance < 0.7,
      '陈列光局限在柜内且不增加阴影贴图',
    );
  }
  const receivesLight = (point, light) => {
    const source = light.getWorldPosition(new THREE.Vector3());
    const direction = light.target
      .getWorldPosition(new THREE.Vector3())
      .sub(source)
      .normalize();
    const toPoint = point.clone().sub(source);
    return (
      toPoint.length() < light.distance &&
      direction.angleTo(toPoint.normalize()) < light.angle * 0.95
    );
  };
  const kitchenTask = object('kitchen-prep-task-light');
  const taskStrip = object(kitchenTask.userData.fixtureName);
  const unlitTaskStrip = object('kitchen-warm-cabinet-task-strip-right');
  const taskSource = kitchenTask.getWorldPosition(new THREE.Vector3());
  const taskFixtureBounds = box(taskStrip);
  assert(
    kitchenTask.isSpotLight &&
      !kitchenTask.castShadow &&
      kitchenTask.intensity > 0 &&
      kitchenTask.intensity <= 0.6 &&
      kitchenTask.distance <= 2.1,
    '厨房只增加低强度、有限范围且无阴影的工作光',
  );
  assert(
    taskSource.x > taskFixtureBounds.min.x &&
      taskSource.x < taskFixtureBounds.max.x &&
      taskSource.z > taskFixtureBounds.min.z &&
      taskSource.z < taskFixtureBounds.max.z &&
      Math.abs(taskSource.y - taskFixtureBounds.min.y) < 0.002,
    '工作光贴合实际左段柜下灯条底面',
  );
  assert(
    taskStrip.material.emissiveIntensity > 0 &&
      taskStrip.material.emissiveIntensity <= 0.3 &&
      unlitTaskStrip.material.emissiveIntensity === 0,
    '只有对应真实工作光的左段灯条低亮发光',
  );
  assert(
    kitchenTask.color.r > kitchenTask.color.g &&
      kitchenTask.color.g > kitchenTask.color.b,
    '厨房工作光维持暖黄层次',
  );
  for (const [name, point] of [
    ['真实砧板', center(object('kitchen-oak-chopping-board'))],
    ['水槽近侧台沿', kitchen.localToWorld(new THREE.Vector3(-0.28, 0.918, 0))],
  ])
    assert(receivesLight(point, kitchenTask), `${name} 位于实际工作光锥内`);
  const boardBounds = box(object('kitchen-chopping-board'));
  const boardTopCorners = [boardBounds.min.x, boardBounds.max.x].flatMap(x =>
    [boardBounds.min.z, boardBounds.max.z].map(z => new THREE.Vector3(x, boardBounds.max.y, z)));
  for (const point of boardTopCorners)
    assert(receivesLight(point, kitchenTask), '砧板真实顶面四角均位于工作光锥内部');
  const oldTaskDirection = kitchen.localToWorld(new THREE.Vector3(-.45, .93, .06))
    .sub(taskSource).normalize();
  assert(boardTopCorners.some(point => point.clone().sub(taskSource).angleTo(oldTaskDirection) >= kitchenTask.angle),
    '原附件朝向负例确实漏照砧板，不能只验证目标数值');
  assert.equal(
    activeLights.filter(light => light.name.startsWith('kitchen-')).length,
    1,
    '厨房仅有一处有源任务光',
  );
  assert.equal(
    activeLights.filter(light => light.castShadow).length,
    1,
    '仅照片墙主光保留阴影，厨房不增加阴影贴图',
  );
  for (const collectible of cabinet.children.filter(
    item => item.userData.supportSurface,
  ))
    assert(
      shelfLights.some(light => receivesLight(center(collectible), light)),
      `${collectible.name} 位于实际柜灯光锥内`,
    );
  const sofaLight = object('sofa-pillow-warm-light');
  for (const name of ['sofa-pig-plush-keepsake', 'sofa-dog-plush-keepsake'])
    assert(
      receivesLight(center(object(name)), sofaLight),
      `${name} 接受沙发旁台灯的局部暖光`,
    );

  const frontWall = room.root.children.find(o => {
    if (!o.isMesh || o.position.z < room.door.root.position.z) return false;
    const size = box(o).getSize(new THREE.Vector3());
    return size.x > 4 && size.y > 3;
  });
  assert(frontWall, '实际入口两侧前墙已建模');
  const interiorWalls = {
    minX: box(object('upper-left-wall')).max.x,
    maxX: box(object('upper-right-back-wall')).min.x,
    minZ: wallSurface,
    maxZ: box(frontWall).min.z,
  };
  const walls = [
    object('upper-back-wall'),
    object('upper-left-wall'),
    object('upper-right-back-wall'),
    object('upper-right-front-wall'),
    object('upper-basement-lintel'),
  ];
  for (const o of room.root.children.filter(
    o => o.isMesh && Math.abs(o.position.z - frontWall.position.z) < 0.001,
  ))
    walls.push(o);
  assert(walls.length === 8, '覆盖四面主体墙、地下门过梁与正门两侧/上方墙');
  const unifiedWall = walls[0].material;
  assert(
    unifiedWall.name === 'unified-warm-oak-wall' && unifiedWall.map,
    '统一墙面保留暖木纹',
  );
  for (const wall of walls)
    assert.equal(wall.material, unifiedWall, '所有主体墙使用同一真实材质实例');
  let furniture = 0;
  room.root.traverse(o => {
    if (!o.userData.walkObstacle) return;
    const b = box(o);
    assert(
      b.min.x >= interiorWalls.minX - 0.002 &&
        b.max.x <= interiorWalls.maxX + 0.002 &&
        b.min.z >= interiorWalls.minZ - 0.002 &&
        b.max.z <= interiorWalls.maxZ + 0.002,
      `${o.name || '边几'} 不穿外墙`,
    );
    furniture++;
  });
  assert(furniture >= 14, '审计覆盖主要家具、玄关和窗边陈列');

  const furnishings = [
    desk,
    cabinet,
    sofa,
    table,
    kitchen,
    memoryNest,
    chaise,
    object('bookshelf'),
    object('window-reading-chair'),
    object('floor-cushion-pair'),
    object('floor-pouf'),
    object('memory-sideboard'),
    object('window-plant'),
    object('entry-left-storage'),
    object('sofa-modern-floor-lamp'),
  ];
  for (let i = 0; i < furnishings.length; i++)
    for (let j = i + 1; j < furnishings.length; j++) {
      // 软座置于 U 桌实际开口；根 AABB 会把合法凹角当成实心桌体。
      const left = furnishings[i] === desk ? colliders : [furnishings[i]];
      const right = furnishings[j] === desk ? colliders : [furnishings[j]];
      if (left.some(a => right.some(b => box(a).intersectsBox(box(b)))))
        layoutIssues.push(
          `${furnishings[i].name} 与 ${furnishings[j].name} 包围盒相交`,
        );
    }

  let supported = 0;
  room.root.traverse(o => {
    const surface = o.userData.supportSurface;
    if (!surface) return;
    const expected = o.parent.localToWorld(
      new THREE.Vector3(0, surface.y, 0),
    ).y;
    assert(
      Math.abs(box(o).min.y - expected) < 0.0015,
      `${o.name} 落在实际承托面`,
    );
    supported++;
  });
  assert(supported >= 11, '承托覆盖真实环桌台灯、叠书、茶杯、茶壶与玻璃柜陈列');
  const slots = cabinet.userData.shelfSlots;
  assert(slots.length === 12, '玻璃柜提供 12 个分层收藏位');
  assert(
    slots.filter(slot => !slot.occupied).length >= 2,
    '玻璃柜保留扩展空间',
  );

  // 从真实 engine AST 读取相同边界与进屋落点，调用真实行走类创建碰撞箱。
  const engineAst = ts.createSourceFile(
    'engine.ts',
    fs.readFileSync('src/lib/scene/engine.ts', 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const constant = name => {
    let initializer;
    engineAst.forEachChild(node => {
      if (!ts.isVariableStatement(node)) return;
      for (const declaration of node.declarationList.declarations)
        if (declaration.name.getText(engineAst) === name)
          initializer = declaration.initializer.getText(engineAst);
    });
    assert(initializer, `真实 engine 保留 ${name}`);
    return vm.runInNewContext(`(${initializer})`, { THREE });
  };
  const bounds = constant('UPPER_BOUNDS');
  const entry = constant('UPPER_REST_POSITION');
  const engineClass = engineAst.statements.find(
    node => ts.isClassDeclaration(node) && node.name?.text === 'ChristmasScene',
  );
  const updateMethod = engineClass.members.find(
    node =>
      ts.isMethodDeclaration(node) && node.name.getText(engineAst) === 'update',
  );
  const environment = updateMethod.body.statements.find(
    node =>
      ts.isExpressionStatement(node) &&
      node.expression
        .getText(engineAst)
        .startsWith('this.scene.environmentIntensity ='),
  );
  const indoorLight = updateMethod.body.statements.find(
    node =>
      ts.isIfStatement(node) &&
      node.expression.getText(engineAst) === 'this.inside',
  );
  assert(environment && indoorLight, '实际 engine 存在室内低环境光分支');
  const applyIndoor = vm.runInNewContext(
    `(function () { ${environment.getText(engineAst)} ${indoorLight.getText(engineAst)} })`,
    { THREE },
  );
  const lightingMethod = engineClass.members.find(
    node =>
      ts.isMethodDeclaration(node) &&
      node.name.getText(engineAst) === 'applyInteriorLighting',
  );
  assert(lightingMethod, '共用室内光照方法来自真实 engine');
  const darkRoom = {
    inside: true,
    underground: false,
    scene: new THREE.Scene(),
    ambient: new THREE.HemisphereLight(),
    keyLight: new THREE.DirectionalLight(),
    renderer: { shadowMap: {} },
    bloom: {},
    applyInteriorLighting: vm.runInNewContext(
      `(function () ${lightingMethod.body.getText(engineAst)})`,
      { THREE },
    ),
  };
  applyIndoor.call(darkRoom);
  assert(
    darkRoom.scene.environmentIntensity === 0.11 &&
      darkRoom.ambient.intensity === 0.23,
    '保留原始附件客厅间接光强度',
  );
  const upperIndirect=[darkRoom.ambient.intensity,darkRoom.scene.environmentIntensity];
  darkRoom.underground=true;darkRoom.applyInteriorLighting();
  assert(darkRoom.ambient.intensity>upperIndirect[0] && darkRoom.ambient.intensity===.27 &&
    darkRoom.scene.environmentIntensity>upperIndirect[1] && darkRoom.scene.environmentIntensity===.12,
    '保留原始附件地下室间接反射');
  assert(darkRoom.keyLight.visible && darkRoom.keyLight.castShadow && darkRoom.keyLight.intensity===.28,
    '原附件地下室窗侧光强度与硬件阴影保持');
  darkRoom.underground=false;darkRoom.applyInteriorLighting();

  assert(
    darkRoom.keyLight.intensity === .48 && darkRoom.keyLight.visible && darkRoom.keyLight.castShadow,
    '原附件客厅窗侧光强度与硬件阴影保持',
  );
  darkRoom.softwareRendering = true;
  darkRoom.applyInteriorLighting();
  assert(!darkRoom.keyLight.castShadow && darkRoom.keyLight.intensity === .48,
    '软件渲染保留原窗侧光并关闭阴影');
  const { WalkControls, canWalkAt } = load('src/lib/scene/WalkControls.ts');
  const walker = {};
  WalkControls.prototype.setInteriorObstacles.call(walker, room.root, bounds);
  const can = (x, z) => canWalkAt(x, z, true, walker.obstacles, bounds);
  assert(can(entry.x, entry.z), '进屋动画落点没有进入家具');
  assert(can(0, 3.2) && can(-0.65, 3.2) && can(0.65, 3.2), '玄关中央通路连续');
  const step = 0.08;
  const width = Math.floor((bounds.maxX - bounds.minX) / step) + 1;
  const height = Math.floor((bounds.maxZ - bounds.minZ) / step) + 1;
  const xy = index => [
    bounds.minX + (index % width) * step,
    bounds.minZ + Math.floor(index / width) * step,
  ];
  const indexOf = (x, z) =>
    Math.round((z - bounds.minZ) / step) * width +
    Math.round((x - bounds.minX) / step);
  const distances = new Int32Array(width * height).fill(-1);
  const start = indexOf(entry.x, entry.z);
  const queue = [start];
  distances[start] = 0;
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const at = queue[cursor];
    const x = at % width;
    const z = Math.floor(at / width);
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx;
      const nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
      const next = nz * width + nx;
      if (distances[next] >= 0 || !can(...xy(next))) continue;
      distances[next] = distances[at] + 1;
      queue.push(next);
    }
  }
  const basementDoor = load(
    'src/lib/scene/Basement.ts',
  ).BASEMENT_ACCESS_POSITION;
  const doorArea = room.root.userData.basementClearArea;
  assert(
    doorArea &&
      doorArea.maxX - doorArea.minX >= 1.2 &&
      doorArea.maxZ - doorArea.minZ >= 2.5,
    '地下门前保留完整宽深区域',
  );
  for (const obstacle of walker.obstacles)
    if (
      obstacle.minX < doorArea.maxX &&
      obstacle.maxX > doorArea.minX &&
      obstacle.minZ < doorArea.maxZ &&
      obstacle.maxZ > doorArea.minZ
    )
      layoutIssues.push('家具碰撞侵入地下门前完整预留区域');
  let doorSamples = 0;
  const doorSampleMaxX = Math.min(doorArea.maxX, bounds.maxX);
  const doorSampleMinX = Math.max(doorArea.minX, bounds.minX);
  const doorSampleMaxZ = Math.min(doorArea.maxZ, bounds.maxZ);
  const doorSampleMinZ = Math.max(doorArea.minZ, bounds.minZ);
  const samplesIncludingEdges = (min, max) => {
    const samples = [];
    for (let value = min; value < max - 0.0001; value += step)
      samples.push(value);
    samples.push(max);
    return samples;
  };
  for (const x of samplesIncludingEdges(doorSampleMinX, doorSampleMaxX))
    for (const z of samplesIncludingEdges(doorSampleMinZ, doorSampleMaxZ)) {
      assert(can(x, z), '地下门前完整区域的每个采样点均有行走净空');
      assert(
        distances[indexOf(x, z)] >= 0,
        '地下门前完整区域的每个采样点均可从入口连续抵达',
      );
      doorSamples++;
    }
  assert(
    doorSamples > 400,
    '地下门前以二维区域审计，包含完整门宽及两侧停留空间',
  );
  const routes = [
    ['客厅', center(sofa).x, sofaBounds.max.z + 0.5],
    ['炉前', center(room.fireplace.root).x, hearth.max.z + 0.45],
    ['环桌开口', center(desk).x, box(memoryNest).max.z + 0.35],
    ['回忆墙后部', center(desk).x, deskBounds.min.z - 0.4],
    ['玻璃展示柜', box(cabinet).min.x - 0.6, center(cabinet).z],
    ['躺椅', center(chaise).x, box(chaise).max.z + 0.5],
    ['厨房', center(kitchen).x, box(kitchen).min.z - 0.4],
    ['地下室门', bounds.maxX - 0.2, basementDoor.z],
  ];
  const routeLengths = {};
  for (const [name, x, z] of routes) {
    assert(can(x, z), `${name} 的停留点具有 0.2 米人物半径净空`);
    // 狭窄间隙中的合法停留点可能恰好落在栅格边缘；验证附近格点与
    // 实际停留点之间的连续轴向移动，不能把四舍五入后的障碍格当作终点。
    let length = Number.POSITIVE_INFINITY;
    const nominal = indexOf(x, z);
    for (const dx of [-1, 0, 1])
      for (const dz of [-1, 0, 1]) {
        const candidate = nominal + dx + dz * width;
        if (
          candidate < 0 ||
          candidate >= distances.length ||
          distances[candidate] < 0
        )
          continue;
        const [cx, cz] = xy(candidate);
        let clear = true;
        for (let i = 0; i <= 8; i++) {
          const t = i / 8;
          clear =
            clear && can(cx + (x - cx) * t, cz) && can(x, cz + (z - cz) * t);
        }
        if (clear)
          length = Math.min(
            length,
            distances[candidate] * step + Math.abs(cx - x) + Math.abs(cz - z),
          );
      }
    assert(Number.isFinite(length), `入口可以连续走到${name}`);
    routeLengths[name] = Number(length.toFixed(2));
  }
  assert(
    Math.hypot(bounds.maxX - 0.2 - basementDoor.x, 0) < 0.7,
    '可达停留点足以接近地下门进行互动',
  );
  console.log(
    JSON.stringify(
      {
        result: layoutIssues.length
          ? '慵懒家居布局审计发现问题'
          : '慵懒家居布局审计通过',
        furniture,
        supported,
        photos: prints,
        photoWashCoverage: litPhotos,
        collectibleSlots: slots.length,
        reachableFloorSamples: queue.length,
        doorAreaSamples: doorSamples,
        unifiedWalls: walls.length,
        actualLampAxisAlignment: front(lampHead).dot(lightDirection),
        ambient: {
          environment: darkRoom.scene.environmentIntensity,
          hemisphere: darkRoom.ambient.intensity,
          directional: darkRoom.keyLight.intensity,
        },
        layoutIssues,
        routeLengths,
        method: '真实模型顶点 / 真实 WalkControls / 8 cm 栅格四向连续路径',
      },
      null,
      2,
    ),
  );
  assert.deepEqual(layoutIssues, [], '家具相交和门前区域问题必须全部解决');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
