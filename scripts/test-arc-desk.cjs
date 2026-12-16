const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createArcMemoryDesk } = load('src/lib/scene/home/ArcMemoryDesk.ts');
  const root = createArcMemoryDesk();
  root.updateMatrixWorld(true);
  const desktop = root.getObjectByName('arc-continuous-desktop');
  assert(desktop, '完整桌面存在');
  assert.equal(desktop.userData.continuousSurface, true, '一整块连续挤出桌面');
  assert.equal(
    desktop.geometry.parameters.options.curveSegments,
    64,
    '每段圆弧充分细分',
  );
  const shape = desktop.geometry.parameters.shapes;
  const arcs = shape.curves.filter(
    curve => curve instanceof THREE.EllipseCurve,
  );
  assert.equal(arcs.length, 10, '内外边和两端都使用真圆弧');
  assert(
    arcs.every(arc => arc.xRadius === arc.yRadius),
    '每段圆弧半径一致',
  );
  for (let i = 1; i < shape.curves.length; i++)
    assert(
      shape.curves[i - 1].getPoint(1).distanceTo(shape.curves[i].getPoint(0)) <
        1e-7,
      '轮廓各段精确连接',
    );
  const tableBounds = new THREE.Box3().setFromObject(desktop);
  const rootBounds = new THREE.Box3().setFromObject(root);
  assert(Math.abs(rootBounds.min.y) < 1e-6, '桌脚与收纳柜真实落地');
  const joinery = root.getObjectByName('arc-desk-walnut-joinery');
  assert(joinery, '深木承托具有独立稳定节点');
  // 合批还包含嵌入桌厚的装饰线，不能以整体上沿替代四腿与梁的真实接触。
  const verifySupport = () => { for (const [x, z] of [[-1.38, -.54], [1.38, -.54], [-1.9, .47], [1.9, .47], [0, -.58]]) {
    const underside = new THREE.Raycaster(new THREE.Vector3(x, .6, z), new THREE.Vector3(0, 1, 0))
      .intersectObject(desktop)[0];
    const support = new THREE.Raycaster(new THREE.Vector3(x, .75, z), new THREE.Vector3(0, -1, 0))
      .intersectObject(joinery)[0];
    assert(underside && support && Math.abs(underside.point.y - support.point.y) < 1e-6,
      '四条木腿与承托梁在实际落点精确接住桌面底部');
  } };
  verifySupport();
  const originalJoineryY = joinery.position.y;
  try {
    joinery.position.y -= .005; root.updateWorldMatrix(true, true);
    assert.throws(verifySupport, /实际落点/, '真实承托断开5mm仍被射线检查检出');
  } finally { joinery.position.y = originalJoineryY; root.updateWorldMatrix(true, true); }
  assert(Math.abs(tableBounds.max.y - 0.78) < 1e-6, '真实桌面顶高 .78 米');
  assert(
    Math.abs(tableBounds.max.x - tableBounds.min.x - 4.4) < 0.007,
    '桌面宽约4.4米',
  );
  assert(
    Math.abs(tableBounds.max.z - tableBounds.min.z - 1.7) < 0.007,
    '桌面深约1.7米',
  );

  const downward = (x, z, object = desktop) =>
    new THREE.Raycaster(
      new THREE.Vector3(x, 2, z),
      new THREE.Vector3(0, -1, 0),
    ).intersectObject(object, true);
  for (const [x, z] of [
    [-1.4, -0.55],
    [0, -0.55],
    [1.4, -0.55],
    [-1.9, 0.1],
    [1.9, 0.1],
    [-1.55, 0.55],
    [1.55, 0.55],
  ])
    assert(downward(x, z).length > 0, '后板及两翼有真实连续桌面');
  for (const [x, z] of [
    [0, 0],
    [0, 0.7],
    [-1.1, 0.55],
    [1.1, 0.55],
  ])
    assert.equal(downward(x, z).length, 0, '工作位保持真正的2.5米开口');
  assert.equal(root.userData.walkObstacle, false, '根包围盒不封住开口');
  const colliders = root.children.filter(
    object => object.userData.collisionOnly,
  );
  assert.equal(colliders.length, 5, '独立碰撞沿 U 形摆放');
  for (const collider of colliders) {
    const box = new THREE.Box3().setFromObject(collider);
    assert(
      !box.containsPoint(new THREE.Vector3(0, 0.4, 0.3)),
      '碰撞体不占中央工作位',
    );
    assert.equal(collider.visible, false);
    assert.equal(collider.userData.walkObstacle, true);
  }

  let triangles = 0;
  let meshes = 0;
  root.traverse(object => {
    if (object instanceof THREE.Mesh && object.visible) {
      meshes++;
      triangles +=
        (object.geometry.index?.count ??
          object.geometry.getAttribute('position').count) / 3;
      for (const value of object.geometry.getAttribute('position').array)
        assert(Number.isFinite(value), '全部顶点有限');
    }
    if (object.userData.supportSurface) {
      const bounds = new THREE.Box3().setFromObject(object);
      assert(
        Math.abs(bounds.min.y - object.userData.supportSurface.y) < 1e-6,
        `${object.name} 与支撑面贴合`,
      );
      const center = bounds.getCenter(new THREE.Vector3());
      assert(
        downward(center.x, center.z).length > 0,
        `${object.name} 放在真实桌面范围内`,
      );
    }
  });
  assert(triangles < 142000, '桌组11万基础预算加独立Mac模型3.2万预算');
  const realBooks = root.children.filter(object => object.name.startsWith('arc-desk-book-'));
  assert.equal(realBooks.length, 3, '三册指定摆渡人保持完整');
  let realBookMeshes = 0;
  for (const book of realBooks) {
    let draws = 0, bookTriangles = 0;
    book.traverse(object => {
      if (!object.isMesh || !object.visible) return;
      draws++; bookTriangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3;
    });
    assert(draws <= 8 && bookTriangles <= 1000, '真实封面与可阅读双页每册保持独立小预算');
    realBookMeshes += draws;
  }
  assert(meshes - realBookMeshes <= 57, '原60提交预算扣除三本旧单网格书，非书籍部分不扩张');
  assert(meshes <= 81, '保留三册用户补充的真实书籍，不以旧占位书预算删除内容');

  const lamp = root.getObjectByName('arc-desk-adjustable-lamp');
  const head = root.getObjectByName('arc-lamp-swivel-head');
  const bulb = root.getObjectByName('arc-lamp-real-bulb');
  assert.equal(head.userData.dynamic, true, '灯头不会被静态合批');
  const originalLight = root.lightPosition;
  const originalTarget = root.lightTarget;
  for (const target of [
    new THREE.Vector3(0.1, 2.167, -1.82),
    new THREE.Vector3(-0.6, 1.9, -1.4),
    new THREE.Vector3(0.8, 1.4, -0.9),
  ]) {
    root.setAim(target);
    root.updateMatrixWorld(true);
    const direction = new THREE.Vector3(0, 0, 1).applyQuaternion(
      head.quaternion,
    );
    const pivot = lamp.position.clone().add(head.position);
    assert(
      direction.dot(target.clone().sub(pivot).normalize()) > 0.999999,
      '灯口真正朝向目标',
    );
    assert(
      root.lightPosition.distanceTo(
        bulb.getWorldPosition(new THREE.Vector3()),
      ) < 1e-7,
      '光位与真实灯泡同步',
    );
    assert(root.lightTarget.distanceTo(target) < 1e-9, '光照目标同步');
    assert.equal(root.lightPosition, originalLight, '光位向量保持引用稳定');
    assert.equal(root.lightTarget, originalTarget, '目标向量保持引用稳定');
  }
  root.position.set(2.1, 0.033, -2.6);
  root.rotation.y = 0.16;
  root.updateMatrixWorld(true);
  const transformedLight = root.localToWorld(root.lightPosition.clone());
  assert(
    transformedLight.distanceTo(bulb.getWorldPosition(new THREE.Vector3())) <
      1e-7,
    '父级平移旋转后光位转换正确',
  );
  assert.throws(() => root.setAim(new THREE.Vector3(Number.NaN, 0, 0)), /有效/);
  console.log(
    JSON.stringify(
      {
        passed: true,
        triangles,
        visibleMeshes: meshes,
        realBookMeshes,
        tabletop: {
          min: tableBounds.min.toArray(),
          max: tableBounds.max.toArray(),
        },
        curvedEdges: arcs.length,
        independentColliders: colliders.length,
      },
      null,
      2,
    ),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
