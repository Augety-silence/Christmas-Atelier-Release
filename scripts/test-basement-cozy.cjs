const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const basement = load('src/lib/scene/Basement.ts').createBasement();
  const { canWalkAt } = load('src/lib/scene/WalkControls.ts');
  const root = basement.root;
  root.updateWorldMatrix(true, true);
  const free = (x, z) =>
    canWalkAt(x, z, true, basement.obstacles, basement.bounds);
  const furniture = root.children.filter(
    object => object.userData.walkObstacle && object !== basement.entrance,
  );
  const boxes = furniture.map(object => ({
    object,
    bounds: new THREE.Box3().setFromObject(object, true),
  }));
  // 各岛独立占地；茶几、椅子、书架与座椅不可重叠。
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const overlapX =
        Math.min(a.bounds.max.x, b.bounds.max.x) -
        Math.max(a.bounds.min.x, b.bounds.min.x);
      const overlapZ =
        Math.min(a.bounds.max.z, b.bounds.max.z) -
        Math.max(a.bounds.min.z, b.bounds.min.z);
      assert(
        overlapX <= 0 || overlapZ <= 0,
        `${a.object.name} 和 ${b.object.name} 不发生占地穿模`,
      );
    }
  // 办公桌和办公椅共享同一接近点；逐热点检查连续路径。
  const focuses = Array.from(
    new Map(
      furniture
        .map(object => object.userData.roomFocus)
        .filter(Boolean)
        .map(focus => [focus.id, focus]),
    ).values(),
  );
  assert.equal(focuses.length, 4, '床、卧榻、沙发、办公角都有就近接近点');
  for (const focus of focuses) {
    assert(
      free(focus.position.x, focus.position.z),
      `${focus.id} 人物净空合法`,
    );
    assert(focus.position.y >= 1.4 && focus.position.y <= 1.7);
    assert(focus.target.distanceTo(focus.position) > 0.5);
  }
  // 用实际 canWalkAt 检验入口到热点的连续路径，而非仅检查端点。
  const step = 0.15;
  const spawn = basement.spawnPosition;
  const encode = (x, z) => `${x}:${z}`;
  const queue = [[0, 0]];
  const visited = new Set([encode(0, 0)]);
  const connected = new Set();
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const [ix, iz] = queue[cursor];
    const x = spawn.x + ix * step;
    const z = spawn.z + iz * step;
    for (const focus of focuses) {
      const dx = focus.position.x - x;
      const dz = focus.position.z - z;
      if (Math.hypot(dx, dz) >= step * 1.5) continue;
      let legal = true;
      for (let sample = 0; sample <= 8; sample++)
        legal &&= free(x + (dx * sample) / 8, z + (dz * sample) / 8);
      if (legal) connected.add(focus.id);
    }
    if (connected.size === focuses.length) break;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = ix + dx;
      const nz = iz + dz;
      const key = encode(nx, nz);
      if (visited.has(key)) continue;
      visited.add(key);
      let legal = true;
      for (let sample = 1; sample <= 6; sample++)
        legal &&= free(
          x + (dx * step * sample) / 6,
          z + (dz * step * sample) / 6,
        );
      if (legal) queue.push([nx, nz]);
    }
  }
  assert.equal(
    connected.size,
    focuses.length,
    '全部热点通过20厘米半径连续动线连接入口',
  );
  const projectionBeam = root.getObjectByName('bedroom-projection-beam');
  const bed = root.getObjectByName('basement-bed');
  const bedBounds = new THREE.Box3().setFromObject(bed, true);
  assert(bedBounds.max.x - bedBounds.min.x > 2.6, '恢复宽大的双人卧床');
  assert.equal(
    root.getObjectByName('bedroom-projection-wall'),
    undefined,
    '没有新增隔断墙',
  );
  const headWallRay = new THREE.Raycaster(
    new THREE.Vector3(bedBounds.getCenter(new THREE.Vector3()).x, 1.3, bedBounds.min.z),
    new THREE.Vector3(0, 0, -1),
  );
  const northWall = headWallRay.intersectObjects(root.children.filter(o => o.isMesh), false)[0];
  assert(northWall && northWall.distance >= 0.12,
    '收紧北墙后床头仍有真实净空，床尾通路由连续路径检查');
  const origin = projectionBeam.userData.origin;
  const corners = projectionBeam.userData.corners;
  const ray = new THREE.Raycaster();
  for (const corner of corners) {
    const direction = corner.clone().sub(origin);
    ray.set(origin, direction.clone().normalize());
    ray.far = direction.length();
    assert.equal(
      ray.intersectObject(bed, true).length,
      0,
      '真实床体和织物不截断投影光线',
    );
  }
  const sofa = root.getObjectByName('basement-reading-sofa');
  const chaise = root.getObjectByName('basement-lazy-chaise');
  const sofaModel = sofa.getObjectByName('imported-furniture-model');
  assert(sofaModel, '沙发保留实际导入模型');
  const sofaSeatHeights = [-.68, 0, .68].map(x => {
    const origin = sofa.localToWorld(new THREE.Vector3(x, 1.2, .23));
    const hit = new THREE.Raycaster(origin, new THREE.Vector3(0, -1, 0))
      .intersectObject(sofaModel, true)[0];
    assert(hit, '宽座面存在真实软体支撑');
    return sofa.worldToLocal(hit.point.clone()).y;
  });
  assert(sofaSeatHeights.every(height => height >= .35 && height <= .55),
    '现成软沙发以实际座面测量保留合理座高');
  for (const softSeat of [chaise, root.getObjectByName('basement-floor-nest')]) {
    assert.equal(softSeat.userData.importedFurniture.source, 'soft-papasan.glb',
      '坐卧区使用带真实厚垫的现成藤编软座');
    let softMeshes = 0;
    softSeat.traverse(part => {
      if (!part.isMesh) return;
      softMeshes++;
      assert(part.material.roughness >= .9 && part.material.metalness === 0,
        '现成软座保留低反光织物与暖色藤编，不使用冷亮金属');
    });
    assert(softMeshes > 0, '现成软座保留实际几何');
  }
  assert(
    root.getObjectByName('basement-low-library'),
    '卧室与坐卧区由低书柜分隔',
  );
  const desk = root.getObjectByName('basement-writing-desk');
  assert.equal(
    desk.userData.laptopSlot.supportY,
    0.8075,
    '笔记本与真实桌面高度一致',
  );
  const laptop = desk.getObjectByName('mac-laptop');
  assert(laptop?.userData.inspectable, 'Mac 二次点击可独立3D查看');
  const laptopFocus = laptop.userData.roomFocus;
  const deskFocus = desk.userData.roomFocus;
  assert.notEqual(laptopFocus, deskFocus, '笔记本独立近身观察点');
  assert.equal(root.getObjectByName('basement-writing-chair').userData.roomFocus, deskFocus,
    '桌椅继续共享办公观察点');
  assert.notEqual(laptopFocus.target, deskFocus.target);
  assert.deepEqual(laptopFocus.target.toArray(), deskFocus.target.toArray(), '目标坐标保持一致');
  assert(Math.abs(laptopFocus.position.x - deskFocus.position.x - 0.08) < 1e-10);
  assert.equal(laptopFocus.position.y, deskFocus.position.y);
  assert.equal(laptopFocus.position.z, deskFocus.position.z);
  assert(free(laptopFocus.position.x, laptopFocus.position.z), '笔记本近身观察点净空合法');
  assert.equal(laptop.userData.openAngle, 112);
  const direction = new THREE.Vector3(0, 0, 1).applyQuaternion(
    laptop.getWorldQuaternion(new THREE.Quaternion()),
  );
  assert(direction.x < -0.99, '键盘正面朝向办公椅和安全接近点');
  const laptopLocalBounds = new THREE.Box3().setFromObject(laptop, true);
  laptopLocalBounds.applyMatrix4(desk.matrixWorld.clone().invert());
  assert(Math.abs(laptopLocalBounds.min.y - 0.8075) < 1e-5);
  assert(
    laptopLocalBounds.min.x > -1.15 &&
      laptopLocalBounds.max.x < 1.15 &&
      laptopLocalBounds.min.z > -0.43 &&
      laptopLocalBounds.max.z < 0.43,
    'Mac 全部实物构件位于桌面内部',
  );
  for (const object of desk.children) {
    if (object === laptop || object.isLight) continue;
    const bounds = new THREE.Box3().setFromObject(object, true);
    bounds.applyMatrix4(desk.matrixWorld.clone().invert());
    const overlap = ['x', 'y', 'z'].map(
      axis =>
        Math.min(laptopLocalBounds.max[axis], bounds.max[axis]) -
        Math.max(laptopLocalBounds.min[axis], bounds.min[axis]),
    );
    assert(
      overlap.some(distance => distance <= 0.00001),
      `Mac 避开桌面上的 ${object.name || '文具/桌板'}`,
    );
  }
  assert(laptop.getObjectByName('mac-screen').material.emissiveIntensity > 0);
  assert(
    laptop.getObjectByName('mac-apple-logo').material.emissiveIntensity > 0,
  );
  assert(laptop.getObjectByName('basement-mac-screen-light').intensity <= 0.03);
  const supported = [];
  let meshes = 0;
  let triangles = 0;
  let batchedParts = 0;
  root.traverse(object => {
    if (object.isPointLight) {
      if(object.parent?.parent?.name==='basement-floor-lamp'){
        assert(object.intensity > 0 && object.intensity <= 1.1,'现有阅读落地灯提供有限任务光');
        assert.equal(object.distance,3.25,'阅读光保留原有限范围');
        assert.equal(object.castShadow,false,'阅读光不增加阴影');
      }else assert(object.intensity <= 1.2, `${object.name} 保持有来源的有限局部光`);
      if (object.name.startsWith('basement-off-')) {
        assert.equal(object.intensity, 0);
        assert.equal(object.visible, false, '关闭的灯不占用实时着色灯光名额');
      }
    }
    if (object.isMesh) {
      meshes++;
      const geometry = object.geometry;
      triangles +=
        ((geometry.index?.count ?? geometry.attributes.position.count) / 3) *
        (object.isInstancedMesh ? object.count : 1);
      const positions = geometry.attributes.position.array;
      for (const value of positions)
        assert(Number.isFinite(value), '几何无 NaN');
      batchedParts += object.userData.batchedParts ?? 0;
    }
    if (object.userData.supportSurfaceY !== undefined) {
      const local = new THREE.Box3().setFromObject(object, true);
      local.applyMatrix4(object.parent.matrixWorld.clone().invert());
      assert(
        Math.abs(local.min.y - object.userData.supportSurfaceY) < 1e-5,
        `${object.name} 真实底面贴合支撑面`,
      );
      supported.push(object);
    }
  });
  assert(supported.length >= 11, '织物与生活陈列均通过支撑面放置');
  assert(batchedParts >= 70, '静态构件合批减少 draw calls');
  let laptopMeshes = 0;
  let laptopTriangles = 0;
  laptop.traverse(object => {
    if (!object.isMesh) return;
    laptopMeshes++;
    laptopTriangles +=
      ((object.geometry.index?.count ??
        object.geometry.attributes.position.count) /
        3) *
      (object.isInstancedMesh ? object.count : 1);
  });
  assert(laptopMeshes <= 14 && laptopTriangles < 30_000, '精细Mac独立预算受控');
  assert(
    meshes - laptopMeshes < 220,
    `地下室基础网格预算 ${meshes - laptopMeshes}`,
  );
  assert(triangles < 550_000, `平滑曲面三角形预算 ${Math.round(triangles)}`);
  console.log(
    `地下室紧凑布局、4 个热点连续路径、无家具交叠、${supported.length} 件真实支撑、局部暗光和合批验证通过（${meshes} meshes / ${Math.round(triangles)} triangles；Mac ${laptopMeshes} meshes / ${Math.round(laptopTriangles)} triangles）`,
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
