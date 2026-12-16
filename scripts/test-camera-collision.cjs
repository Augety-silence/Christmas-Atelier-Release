const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { THREE, load } = await createSceneLoader();
  const { constrainCameraMove, cameraObstacleBoxes } = load('src/lib/scene/CameraCollision.ts');
  const wall = new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1));
  const point = (x, y, z) => new THREE.Vector3(x, y, z);
  const crossed = constrainCameraMove(point(-4, 1, 0), point(4, 1, 0), [wall]);
  assert(crossed.x <= -1.23, '高速缩放不能从薄墙另一边穿过去');
  const boundary = constrainCameraMove(point(-1.23, 1, 0), point(0, 1, 0), [wall]);
  assert(boundary.x <= -1.23, '精确边界向内移动也拦截');
  const away = constrainCameraMove(point(-1.23, 1, 0), point(-3, 1, 0), [wall]);
  assert(away.distanceTo(point(-3, 1, 0)) < 1e-8, '边界向外离开不被粘住');
  const diagonal = constrainCameraMove(point(-3, 1, -.5), point(0, 1, 2), [wall]);
  assert(diagonal.x <= -1.23 && diagonal.z > 1.5, '斜向移动沿墙滑动');
  const overlapping = constrainCameraMove(point(-.95, 1, 0), point(0, 1, 0), [wall]);
  assert(overlapping.x < -1.23, '起始穿入先脱离最近面，不继续向内贯穿');
  const top = constrainCameraMove(point(0, 4, 0), point(0, .5, 0), [wall]);
  assert(top.y >= 2.23, '从屋顶上方下降拦截');
  const corner=[new THREE.Box3(point(-1,0,-3),point(1,3,3)),new THREE.Box3(point(-3,0,-1),point(3,3,1))];
  const cornerStop=constrainCameraMove(point(-3,1,-3),point(2,1,2),corner);
  assert(cornerStop.x<=-1.23&&cornerStop.z<=-1.23,'两堵相交墙的角落不能跨过去');
  const cornerStart=constrainCameraMove(point(-1.1,1,-1.1),point(0,1,0),corner);
  assert(cornerStart.x<=-1.23&&cornerStart.z<=-1.23,'多个重叠盒中的起点向最近外部脱离');
  const room = new THREE.Group();
  const piece = new THREE.Mesh(new THREE.BoxGeometry(2, 2, .08), new THREE.MeshStandardMaterial());
  piece.rotation.y = Math.PI / 4; room.add(piece);
  const path = new THREE.Mesh(new THREE.PlaneGeometry(20, 2), new THREE.MeshStandardMaterial());
  path.userData.cameraObstacle = false; room.add(path);
  const instanced = new THREE.InstancedMesh(new THREE.BoxGeometry(.2, 1, .2), new THREE.MeshStandardMaterial(), 2);
  instanced.setMatrixAt(0, new THREE.Matrix4().makeTranslation(3, 0, 0));
  instanced.setMatrixAt(1, new THREE.Matrix4().makeTranslation(-3, 0, 0)); room.add(instanced);
  const boxes = cameraObstacleBoxes(room);
  assert.equal(boxes.length, 3, '旋转实体与实例分别采集，薄光池排除');
  assert(boxes[0].max.x > .7, '使用实际旋转后的包围盒');
  const exterior = load('src/lib/scene/landscape.ts').createLandscape();
  const realBoxes = cameraObstacleBoxes(exterior.root);
  assert(realBoxes.length > 50 && realBoxes.length < 1000, `森林/栏杆/主屋实际实体有界采集 ${realBoxes.length}`);
  assert.equal(exterior.root.getObjectByName('neighbour-snow-footpath').userData.cameraObstacle, false);
  const gift = new THREE.Group();gift.userData.giftId='test';
  for(let i=0;i<70;i++){const m=new THREE.Mesh(new THREE.BoxGeometry(.1,.1,.1),new THREE.MeshStandardMaterial());m.position.x=i*.01;gift.add(m);}
  assert.equal(cameraObstacleBoxes(gift).length,1,'礼物细节只采一个整体体积，避免高密模型重复碰撞');
  const door = exterior.chalet.door;
  door.leaf.userData.cameraObstacle = false;
  const fixedDoorBoxes = cameraObstacleBoxes(exterior.root);
  const dynamicDoor = new THREE.Box3().setFromObject(door.leaf);
  fixedDoorBoxes.push(dynamicDoor);
  for (const openness of [0, .35, .7, 1]) {
    door.setOpen(openness); door.update(1, true);
    exterior.root.updateWorldMatrix(true, true); dynamicDoor.setFromObject(door.leaf);
    const desired = door.leaf.localToWorld(point(.83, .6, 0));
    const from = door.root.localToWorld(point(-.35, .66, 4));
    const guarded = constrainCameraMove(from, desired, fixedDoorBoxes, .23);
    assert(!dynamicDoor.containsPoint(guarded), '四个门扇角度下不能穿进实际旋开的实体');
    const stationary = constrainCameraMove(desired, desired, fixedDoorBoxes, .23);
    assert(!dynamicDoor.containsPoint(stationary), '门扇转入静止机位时也要脱离实体');
  }
  const gifts = new (load('src/lib/scene/GiftBoxes.ts').GiftBoxes)({ loadAssets: false });
  const giftBoxes = gifts.items.map(item => new THREE.Box3());
  for (const openness of [0, .4, .7, 1]) {
    gifts.items.forEach(item => { item.progress = 0; item.open = true; });
    gifts.update(openness === 1 ? 1 : -Math.log(1 - openness) / 4.2, openness === 1);
    gifts.root.updateWorldMatrix(true, true);
    gifts.items.forEach((item, index) => giftBoxes[index].setFromObject(item.root));
    for (const item of gifts.items) {
      const lid = new THREE.Box3().setFromObject(item.lid), target = lid.getCenter(new THREE.Vector3());
      const from = target.clone().add(point(0, 0, 2));
      const guarded = constrainCameraMove(from, target, giftBoxes, .23);
      assert(!lid.containsPoint(guarded), '五个礼盒四种开合下不能穿入实际抬起的盖');
      const still = constrainCameraMove(target, target, giftBoxes, .23);
      assert(!giftBoxes.some(box => box.clone().expandByScalar(.23).containsPoint(still)),
        '详情恢复的静止位置脱离全部相邻礼盒净空，不在重叠盒之间互相推回');
    }
  }
  gifts.items.forEach(item => { item.progress = 0; item.open = true; }); gifts.update(-Math.log(.6)/4.2, false);
  gifts.root.updateWorldMatrix(true, true); gifts.items.forEach((item,index)=>giftBoxes[index].setFromObject(item.root));
  const overlapPoint = point(-.231092118, .911870538, 2.982531611);
  const overlapExit = constrainCameraMove(overlapPoint, overlapPoint, giftBoxes, .23);
  assert(!giftBoxes.some(box=>box.clone().expandByScalar(.23).containsPoint(overlapExit)),
    '独立审阅复现的40%开盒重叠点必须脱离所有扩展盒');
  console.log(JSON.stringify({ tests: 61, realWorldBoxes: realBoxes.length, dynamicDoorSamples: 4, giftSamples: 40,
    boundary: boundary.toArray(), slide: diagonal.toArray() }));
})().catch(error => { console.error(error); process.exitCode = 1; });
