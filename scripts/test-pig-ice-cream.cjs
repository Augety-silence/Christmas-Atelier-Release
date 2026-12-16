const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createPigIceCream, setPigHatOpen } = load(
    'src/lib/scene/props/PigIceCream.ts',
  );
  const root = createPigIceCream();
  const closed = new THREE.Box3().setFromObject(root);
  assert(Math.abs(closed.min.y) < 1e-6, '甜筒底部必须接触承托面');
  assert(
    closed.max.y <= 0.33 && closed.max.y >= 0.32,
    '加高甜筒且帽子贴合后，默认模型高度保持在33cm以内',
  );
  assert(closed.max.x - closed.min.x <= 0.24, '真实手持玩偶尺度');
  assert(closed.max.z - closed.min.z <= 0.21, '柜内有前后净空');
  assert(root.userData.triangleCount < 130000, '静态精细模型仍需控制面数');
  assert(root.userData.drawCalls <= 32, '绒毛、刺绣和镶钻不能各自增加绘制调用');
  let lights = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  root.traverse(object => {
    if (object instanceof THREE.Light) lights++;
    if (!(object instanceof THREE.Mesh)) return;
    const positions = object.geometry.getAttribute('position');
    const normals = object.geometry.getAttribute('normal');
    for (let i = 0; i < positions.count; i++) {
      assert(
        Number.isFinite(
          positions.getX(i) + positions.getY(i) + positions.getZ(i),
        ),
        `${object.name} 顶点有效`,
      );
      const norm = Math.hypot(
        normals.getX(i),
        normals.getY(i),
        normals.getZ(i),
      );
      assert(
        Number.isFinite(norm) && norm > 0.5,
        `${object.name} 法线可正确接受柜灯照明`,
      );
    }
    const index = object.geometry.index;
    const count = index ? index.count : positions.count;
    for (let i = 0; i < count; i += 3) {
      a.fromBufferAttribute(positions, index ? index.getX(i) : i);
      b.fromBufferAttribute(positions, index ? index.getX(i + 1) : i + 1);
      c.fromBufferAttribute(positions, index ? index.getX(i + 2) : i + 2);
      assert(
        b.sub(a).cross(c.sub(a)).lengthSq() > 1e-24,
        `${object.name} 不能有退化或非法三角面`,
      );
    }
  });
  assert.equal(lights, 0);
  const plushBody = root.getObjectByName('pig-pink-soft-plush-body');
  const bodyBounds = new THREE.Box3().setFromObject(plushBody);
  const bodySize = bodyBounds.getSize(new THREE.Vector3());
  const snout = root.getObjectByName('pig-embroidered-oval-snout');
  const snoutBounds = new THREE.Box3().setFromObject(snout, true);
  assert(snoutBounds.max.z - snoutBounds.min.z > 0.02, '鼻吻侧面具有真实软体厚度');
  const snoutCenter = snoutBounds.getCenter(new THREE.Vector3());
  const profileRay = new THREE.Raycaster(
    new THREE.Vector3(snoutCenter.x, snoutCenter.y, 1),
    new THREE.Vector3(0, 0, -1),
  );
  const faceHit = profileRay.intersectObject(plushBody)[0];
  const noseHit = profileRay.intersectObject(snout)[0];
  assert(faceHit && noseHit, '鼻吻后方有连续头部承接');
  assert(snoutBounds.min.z < faceHit.point.z - 0.006, '鼻吻根部嵌入绒团，避免悬浮鼻片');
  assert(noseHit.point.z - faceHit.point.z > 0.005 && noseHit.point.z - faceHit.point.z < 0.012, '侧面软颊吻自然过渡到鼻头');
  assert(bodySize.y / bodySize.x > 0.81, '绒团高宽比饱满而非扁平饼状');
  assert(bodySize.z / bodySize.x > 0.87, '前后体积也接近圆润绒团');
  const fuzz = root
    .getObjectByName('pig-soft-silhouette-fibres')
    .geometry.getAttribute('position');
  const radius = plushBody.userData.softVolume.radius;
  const centerY = plushBody.userData.softVolume.centerY;
  const point = new THREE.Vector3();
  const opposite = new THREE.Vector3();
  let checkedFibres = 0;
  for (let i = 0; i < fuzz.count; i += 9 * 59) {
    point.fromBufferAttribute(fuzz, i);
    opposite.fromBufferAttribute(fuzz, i + 1);
    point.add(opposite).multiplyScalar(0.5);
    const normalizedRadius = Math.hypot(
      point.x / radius[0],
      (point.y - centerY) / radius[1],
      point.z / radius[2],
    );
    assert(
      normalizedRadius > 0.992 && normalizedRadius < 1.007,
      '毛绒起点随增厚后的真实椭球表面贴合',
    );
    const direction = point
      .clone()
      .sub(new THREE.Vector3(0, centerY, 0))
      .normalize();
    root.getObjectByName('pig-soft-silhouette-fibres').localToWorld(point);
    const cast = new THREE.Raycaster(
      point.clone().addScaledVector(direction, 0.015),
      direction.negate(),
    );
    const hit = cast.intersectObject(plushBody, false)[0];
    assert(
      hit && Math.abs(hit.distance - 0.015) < 0.0006,
      '真实三角面与毛绒根部相距小于0.6mm',
    );
    checkedFibres++;
  }

  const cone = root.getObjectByName('pig-waffle-cone-soft-shell');
  const coneBounds = new THREE.Box3().setFromObject(cone, true);
  assert(
    Math.abs(coneBounds.max.y - 0.078 * 1.15) < 1e-7,
    '默认甜筒比原来加高15%',
  );
  assert(Math.abs(bodySize.x - 0.216) < 0.000001, '猪脸宽度不扩大');
  const brim = root.getObjectByName('pig-cream-broad-hat-brim');
  const seatGaps = [];
  for (const [x, z] of [
    [-0.05, 0],
    [0.05, 0],
    [0, -0.044],
    [0, 0.044],
  ]) {
    const bodyRay = new THREE.Raycaster(
      new THREE.Vector3(x, 1, z),
      new THREE.Vector3(0, -1, 0),
    );
    const brimRay = new THREE.Raycaster(
      new THREE.Vector3(x, 0, z),
      new THREE.Vector3(0, 1, 0),
    );
    const bodyHit = bodyRay.intersectObject(plushBody)[0],
      brimHit = brimRay.intersectObject(brim)[0];
    assert(bodyHit && brimHit, '帽檐和头部均有真实承接面');
    const gap = brimHit.point.y - bodyHit.point.y;
    assert(gap > -0.003 && gap < 0.001, '帽檐与绒团轻触，接缝不能悬空');
    seatGaps.push(gap);
  }
  const display = createPigIceCream({ coneHeightScale: 2 });
  display.scale.setScalar(0.75);
  display.updateMatrixWorld(true);
  const displayClosed = new THREE.Box3().setFromObject(display, true);
  const displayCone = new THREE.Box3().setFromObject(
    display.getObjectByName('pig-waffle-cone-soft-shell'),
    true,
  );
  assert(
    Math.abs(displayCone.max.y - 0.078 * 2 * 1.15 * 0.75) < 1e-7,
    '展柜参数下同样增加15%甜筒高度',
  );
  assert(displayClosed.max.y < 0.32, '既有0.75展示比例仍适配32cm展位');
  setPigHatOpen(display, 1);
  const displayOpen = new THREE.Box3().setFromObject(display, true);
  assert(
    displayOpen.max.y < 0.39 && displayOpen.min.z > -0.22,
    '展柜中开盖保持层板及后板净空',
  );
  const ring = root.getObjectByName('pig-hat-diamond-ring');
  assert.equal(ring.visible, false, '帽盖闭合时隐藏戒指以避免穿模');
  const pivot = root.getObjectByName('pig-hat-lid-pivot');
  assert.equal(pivot.userData.inspectAction, 'pig-hat');
  const brimMatrix = root
    .getObjectByName('pig-cream-broad-hat-brim')
    .matrixWorld.clone();
  setPigHatOpen(root, 1);
  const open = new THREE.Box3().setFromObject(root);
  assert.equal(ring.visible, true);
  assert(open.max.y < 0.39, '开盖也不穿过39cm层间净空');
  assert(open.min.z > -0.22 && open.max.z < 0.21, '开盖仍不撞前后柜板');
  assert(pivot.rotation.x < -1.6, '帽前缘向上并向后掀开');
  assert(
    root
      .getObjectByName('pig-cream-broad-hat-brim')
      .matrixWorld.equals(brimMatrix),
    '帽檐和戒指盒基座留在原位',
  );
  const ringBounds = new THREE.Box3().setFromObject(ring);
  assert(
    ringBounds.min.y <
      new THREE.Box3().setFromObject(
        root.getObjectByName('pig-white-velvet-ring-cushion'),
      ).max.y && ringBounds.max.y < closed.max.y,
    '戒指放入白绒垫且不穿过闭合帽顶',
  );
  const cast = new THREE.Raycaster(
    new THREE.Vector3(0, 0.4, 0.004),
    new THREE.Vector3(0, -1, 0),
  );
  const topHit = cast
    .intersectObject(root, true)
    .find(hit => hit.object.visible && !hit.object.name.includes('fibres'));
  assert(
    topHit && topHit.object.name.startsWith('pig-ring'),
    '打开后从上方可直接看见戒指，帽盖没有挡住内容',
  );
  assert.equal(
    root.getObjectByName('pig-ring-eight-inset-diamonds').userData.diamondCount,
    8,
  );
  const clone = root.clone(true);
  setPigHatOpen(clone, 0);
  assert.equal(clone.getObjectByName('pig-hat-lid-pivot').rotation.x, 0);
  assert.equal(clone.getObjectByName('pig-hat-diamond-ring').visible, false);
  setPigHatOpen(clone, 1);
  assert.equal(
    clone.getObjectByName('pig-hat-diamond-ring').visible,
    true,
    '详情克隆模型仍可再次打开',
  );
  console.log(
    JSON.stringify(
      {
        ok: true,
        triangles: root.userData.triangleCount,
        draws: root.userData.drawCalls,
        plushBody: bodySize.toArray(),
        checkedFibres,
        coneHeight: coneBounds.max.y,
        hatSeatGaps: seatGaps,
        displayClosed: displayClosed.getSize(new THREE.Vector3()).toArray(),
        displayOpen: displayOpen.getSize(new THREE.Vector3()).toArray(),
        closed: { min: closed.min.toArray(), max: closed.max.toArray() },
        open: { min: open.min.toArray(), max: open.max.toArray() },
      },
      null,
      2,
    ),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
