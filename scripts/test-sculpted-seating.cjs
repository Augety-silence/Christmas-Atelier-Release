const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

// 保留程序软座工厂的真实轮廓、压陷和承托回归；当前导入家具由 modern-furniture 等专项覆盖。
(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createLazySofa, createFloorNest, createLazyChaise } = load('src/lib/scene/home/SoftSeating.ts');
  const { refineFamilySofa, refineReadingSofa } = load('src/lib/scene/home/SculptedSeating.ts');
  const { restOnFloor } = load('src/lib/scene/home/FurniturePlacement.ts');
  const room = { root: new THREE.Group() };
  const familyFactory = createLazySofa('family');
  familyFactory.position.set(-2.6, .033, .75);
  familyFactory.rotation.y = Math.PI;
  room.root.add(familyFactory);
  refineFamilySofa(familyFactory, .033, { minX: -4.9, maxX: -.3, minZ: -2.7, maxZ: .7, surfaceY: .068 });
  load('src/lib/scene/home/SofaKeepsakes.ts').addSofaKeepsakes(familyFactory);
  room.root.add(createFloorNest('window-reading-chair'), createFloorNest('memory-floor-nest'), createLazyChaise());
  const basement = load('src/lib/scene/Basement.ts').createBasement();
  const readingFactory = createLazySofa('reading');
  readingFactory.name = 'reading-sofa-factory';
  refineReadingSofa(readingFactory);
  room.root.add(readingFactory);
  restOnFloor(room.root, readingFactory, .026);
  room.root.updateWorldMatrix(true, true);
  basement.root.updateWorldMatrix(true, true);
  const get = (root, name) => {
    const object = root.getObjectByName(name);
    assert(object, `${name}接入对应工厂或地下室检查范围`);
    return object;
  };
  const box = object => new THREE.Box3().setFromObject(object, true);
  const localBox = (object, frame) => {
    const bounds = new THREE.Box3();
    const inverse = frame.matrixWorld.clone().invert();
    object.traverse(part => {
      if (!part.isMesh) return;
      const position = part.geometry.attributes.position;
      const transform = inverse.clone().multiply(part.matrixWorld);
      for (let i = 0; i < position.count; i++) bounds.expandByPoint(
        new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(transform));
    });
    return bounds;
  };
  const upper = get(room.root, 'sofa');
  const familyFrame = get(upper, 'family-sofa-walnut-support-frame');
  const familyBase = upper.children.find(part => part.userData.dimensions?.[0] === 3.48);
  const familyBody = get(familyBase, 'cushion-soft-body');
  assert(Math.abs(box(familyBody).min.y - box(familyFrame).max.y) < 1e-5,
    '主沙发软基座真实下表面贴住木框顶面');
  const familyFeet = upper.children.filter(part => part.name === 'sofa-low-support-foot');
  assert.equal(familyFeet.length, 4, '四脚独立承托主沙发');
  let rugFeet = 0;
  for (const foot of familyFeet) {
    const bounds = box(foot), center = bounds.getCenter(new THREE.Vector3());
    const onRug = center.x >= -4.9 && center.x <= -.3 && center.z >= -2.7 && center.z <= .7;
    const supportY = onRug ? .068 : .033;
    if (onRug) rugFeet++;
    assert(Math.abs(bounds.min.y - supportY) < 1e-5, '每只脚底贴合各自真实地板或地毯，不穿毯或悬空');
    assert(bounds.max.y >= box(familyFrame).min.y && bounds.max.y <= box(familyFrame).min.y + .006,
      '木脚顶端连入木框5mm，不存在承托断层');
    assert.equal(foot.userData.supportSurface.y, supportY);
  }
  assert.equal(rugFeet, 2, '主沙发跨过原地毯边缘，不能用四脚同高度冒充接地');
  const chair = get(room.root, 'window-reading-chair');
  const memory = get(room.root, 'memory-floor-nest');
  const chaise = get(room.root, 'lazy-chaise');
  assert.equal(upper.children.filter(part => part.name === 'sofa-rolled-arm').length, 2);
  assert.equal(upper.children.filter(part => part.userData.dimensions?.[0] === 1.065).length, 3,
    '主沙发保留三座宽深坐垫');
  assert(get(upper, 'sofa-pig-plush-keepsake') && get(upper, 'sofa-dog-plush-keepsake'),
    '毛绒纪念物留在原沙发');
  const shell = get(chair, 'hug-chair-continuous-soft-shell');
  const heightAt = z => {
    const origin = shell.localToWorld(new THREE.Vector3(0, 2, z));
    const hit = new THREE.Raycaster(origin, new THREE.Vector3(0, -1, 0)).intersectObject(shell)[0];
    assert(hit, '窝式软壳实际曲面可见且闭合');
    return shell.worldToLocal(hit.point.clone()).y;
  };
  // 坐坑取中点；前后靠沿在实际深度的78%半径处，避免把后靠内坡误作后沿。
  const rimZ = chair.userData.dimensions[2] / 2 * 0.78;
  const center = heightAt(0), rear = heightAt(-rimZ), front = heightAt(rimZ);
  assert(rear > center + 0.18 && rear > front + 0.18, '后靠高于座坑与前口，是一体窝式轮廓');
  assert.equal(memory.children.filter(part => part.name === 'memory-chair-soft-side-wing').length, 2);
  assert(!memory.getObjectByName('hug-chair-continuous-soft-shell'), '记忆软座有独立地椅结构');
  const chaiseSize = box(chaise).getSize(new THREE.Vector3());
  assert(chaiseSize.z > chaiseSize.x * 1.5, '卧榻保持长向躺卧比例');
  const chaiseArm = get(chaise, 'chaise-left-relaxing-arm');
  const chaisePillow = chaise.children.find(part => part.userData.dimensions?.[0] === 0.46);
  assert(localBox(chaiseArm, chaise).max.x < localBox(chaisePillow, chaise).min.x - 0.01,
    '卧榻单侧扶手与靠枕保有真实净空');
  const chaiseBlanket = chaise.children.find(part => part.userData.conformedToSoftSeat);
  assert(localBox(chaiseArm, chaise).max.x < localBox(chaiseBlanket, chaise).min.x - 0.01,
    '单侧扶手避开铺面与垂落毛毯');
  const reading = readingFactory;
  assert(!reading.getObjectByName('sofa-rolled-arm'), '阅读沙发使用独立低扶手');
  assert.equal(reading.children.filter(part => part.name === 'reading-sofa-low-soft-arm').length, 2);
  const platform = get(reading, 'reading-sofa-oak-support-platform');
  const base = reading.children.find(part => part.userData.dimensions?.[0] === 3.48);
  const baseBody = get(base, 'cushion-soft-body');
  assert(Math.abs(box(baseBody).min.y - box(platform).max.y) < 0.00001,
    '沙发布座真实底面落在木平台顶面');
  for (const name of ['basement-reading-sofa', 'basement-reading-table', 'basement-floor-lamp']) {
    const gap = box(get(basement.root, name)).min.y - 0.022;
    assert(gap >= 0 && gap <= 0.005, `${name}实体底部接地，不只根节点放地面`);
  }
  const stats = [];
  for (const object of [upper, chair, memory, chaise, reading]) {
    let triangles = 0, meshes = 0, lights = 0;
    object.traverse(part => {
      if (part.isLight) lights++;
      if (!part.isMesh) return;
      meshes++;
      const positions = part.geometry.attributes.position;
      assert(positions && part.geometry.attributes.normal);
      for (const value of positions.array) assert(Number.isFinite(value), '软体轮廓所有顶点有限');
      triangles += (part.geometry.index?.count ?? positions.count) / 3 * (part.isInstancedMesh ? part.count : 1);
    });
    assert.equal(lights, 0, '软座细化不增实时灯');
    if (object === chair) assert(triangles < 8000 && meshes === 2, '窝式椅保持独立小预算');
    stats.push({ name: object.name, triangles, meshes, lights });
  }
  console.log(JSON.stringify({ result: '保留的程序软座工厂轮廓、坐压和承托通过',
    scope: '程序软座工厂专项；地下室三件现有家具仅检查接地，不冒充当前导入家具形态验证',
    hug: { center, rear, front }, stats }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
