const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const exported = load('src/lib/scene/Basement.ts');
  const basement = exported.createBasement();
  assert.equal(basement.root.visible, false, '地下室默认不渲染');
  assert(basement.entrance.userData.basementExit);
  assert(basement.obstacles.length >= 10);
  basement.root.updateWorldMatrix(true, true);
  assert.equal(basement.ceilingHeight, 4.8);
  const ceilingBounds = new THREE.Box3().setFromObject(
    basement.root.getObjectByName('basement-ceiling'),
  );
  assert(Math.abs(ceilingBounds.min.y - 4.8) < 1e-6, '天花板底部提供4.8米净高');
  const lintel = new THREE.Box3().setFromObject(
    basement.root.getObjectByName('basement-exit-lintel'),
  );
  assert(
    Math.abs(lintel.max.y - ceilingBounds.min.y) < 1e-6,
    '楼梯门上部封墙接到天花板',
  );
  const pendants = basement.root.children.filter(
    o => o.name === 'basement-pendant',
  );
  assert.equal(pendants.length, 2);
  for (const fixture of pendants) {
    const bounds = new THREE.Box3().setFromObject(fixture);
    assert(
      Math.abs(bounds.max.y - ceilingBounds.min.y) < 1e-6,
      '吊灯支撑连接天花板',
    );
  }
  const shelf = basement.root.getObjectByName('basement-reading-shelf');
  const books = shelf.children.filter(o => o.name === 'basement-shelf-book');
  assert.equal(books.length, 40);
  for (const book of books) {
    book.geometry.computeBoundingBox();
    book.updateMatrix();
    const local = book.geometry.boundingBox.clone().applyMatrix4(book.matrix);
    assert(
      Math.abs(local.min.y - book.userData.supportY) < 0.00001,
      '地下书籍支撑于实际层板',
    );
    assert(local.min.x > -1.335 && local.max.x < 1.335, '地下书籍避开两侧柜板');
    assert(
      local.min.z > -0.205 && local.max.z < 0.27,
      '地下书籍避开柜背并保持书脊朝外',
    );
  }
  const floor = basement.root.getObjectByName('basement-floor');
  assert(
    floor.geometry.parameters.width > 14 &&
      floor.geometry.parameters.depth > 12,
  );
  const furniture = basement.root.children.filter(
    o => o.userData.walkObstacle && o !== basement.entrance,
  );
  for (const item of furniture) {
    const bounds = new THREE.Box3().setFromObject(item);
    assert(
      bounds.min.x > -6.97 && bounds.max.x < 6.97,
      `${item.name} 不穿左右墙`,
    );
    assert(
      bounds.min.z > -5.98 && bounds.max.z < 5.98,
      `${item.name} 不穿前后墙`,
    );
    assert(
      bounds.min.y < 0.08 && bounds.min.y >= 0.02,
      `${item.name} 具有落地支撑`,
    );
  }
  // 中央通路必须连续；穿过房间中心时不被床、桌子或书柜阻挡。
  for (let z = -5; z <= 3.8; z += 0.2) {
    const blocked = basement.obstacles.some(
      b =>
        0 > b.minX - 0.2 &&
        0 < b.maxX + 0.2 &&
        z > b.minZ - 0.2 &&
        z < b.maxZ + 0.2,
    );
    assert(!blocked, `中央通路在 z=${z} 保留至少40cm人物占地`);
  }
  const spawn = basement.spawnPosition;
  assert(
    !basement.obstacles.some(
      b =>
        spawn.x > b.minX - 0.2 &&
        spawn.x < b.maxX + 0.2 &&
        spawn.z > b.minZ - 0.2 &&
        spawn.z < b.maxZ + 0.2,
    ),
    '入场位置不在家具内',
  );
  const front = object =>
    new THREE.Vector3(0, 0, 1).applyQuaternion(object.quaternion);
  assert(
    front(basement.root.getObjectByName('basement-reading-shelf')).x < -0.99,
    '右墙书架正面朝房间',
  );
  assert(
    front(basement.root.getObjectByName('basement-wardrobe')).x > 0.99,
    '左墙衣柜正面朝房间',
  );
  assert(
    front(basement.root.getObjectByName('basement-writing-chair')).x > 0.99,
    '写字椅正面朝桌子',
  );
  const access = exported.createBasementAccess();
  assert(access.userData.basementEnter);
  const downstairsMark = access.getObjectByName('downstairs-mark');
  assert(downstairsMark?.children.length >= 5, '地下门保留无字下行浮雕');
  assert(front(access).x < -0.99, '上层入口门正面朝室内');
  assert.equal(access.position.x, 5.83);
  assert.equal(access.position.z, 3);
  const leaf = access.getObjectByName('basement-door-leaf');
  const control = access.userData.basementDoor;
  assert(control && typeof control.setHover === 'function');
  assert(
    Math.abs(THREE.MathUtils.radToDeg(-leaf.rotation.y) - 15) < 1e-6,
    '常态门半开15度',
  );
  control.setHover(true);
  for (let i = 0; i < 100; i++) control.update(0.04);
  assert(
    Math.abs(THREE.MathUtils.radToDeg(-leaf.rotation.y) - 45) < 0.1,
    '悬停缓缓开至45度',
  );
  control.setHover(false);
  for (let i = 0; i < 100; i++) control.update(0.04);
  assert(
    Math.abs(THREE.MathUtils.radToDeg(-leaf.rotation.y) - 15) < 0.1,
    '离开回到半开状态',
  );
  control.setTravelling(true);
  control.update(0.016, true);
  assert(
    Math.abs(THREE.MathUtils.radToDeg(-leaf.rotation.y) - 75) < 1e-6,
    '下楼旅程将门打开75度，减少动态效果即时设置',
  );
  control.setTravelling(false);
  control.setHover(true);
  control.update(0.016, true);
  assert(
    Math.abs(THREE.MathUtils.radToDeg(-leaf.rotation.y) - 45) < 1e-6,
    '旅程结束恢复悬停目标',
  );
  let hinges = 0;
  let handles = 0;
  access.traverse(o => {
    if (o.name === 'basement-door-hinge') hinges++;
    if (o.name === 'basement-door-handle') handles++;
  });
  assert.equal(hinges, 3);
  assert.equal(handles, 2);
  const steps = access.getObjectByName('descending-steps');
  const stepTransform = new THREE.Matrix4();
  let previousTop = 0;
  for (let i = 0; i < steps.count; i++) {
    steps.getMatrixAt(i, stepTransform);
    const p = new THREE.Vector3().setFromMatrixPosition(stepTransform);
    const top = p.y + 0.06;
    assert(top < previousTop, '门后的台阶沿深处逐级降低');
    assert(p.z < -0.4);
    previousTop = top;
  }
  access.updateWorldMatrix(true, true);
  const leafTip = leaf.localToWorld(new THREE.Vector3(1.1, 1, 0));
  assert(leafTip.x < access.position.x, '门向室内旋开，门后楼梯露出');
  const door = basement.entrance.getObjectByName('upstairs-door');
  const bounds = new THREE.Box3().setFromObject(door);
  assert(
    bounds.max.y < 4.8 && bounds.min.y > 0.8,
    '上层出口门落在楼梯平台并避开天花板',
  );
  let meshes = 0;
  basement.root.traverse(o => {
    if (o.isMesh) meshes++;
  });
  assert(meshes < 260, `地下室网格预算受控：${meshes}`);
  console.log(
    `地下室14×12×4.8结构、吊灯/出口接合、半开门互动、家具方向/落地、中央动线与预算验证通过（${meshes} meshes，${basement.obstacles.length} obstacles）`,
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
