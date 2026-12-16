const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

// 创建真实两层家具，验收完成面的净空和支撑；不把整件AABB误作低处踢脚碰撞。
(async () => {
  const { load, THREE } = await createSceneLoader();
  const room = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false });
  await room.readyPromise;
  const basement = load('src/lib/scene/Basement.ts').createBasement();
  room.root.updateWorldMatrix(true, true);
  basement.root.updateWorldMatrix(true, true);
  const get = (root, name) => {
    const value = root.getObjectByName(name);
    assert(value, `${name}存在于实际场景`);
    return value;
  };
  const box = object => new THREE.Box3().setFromObject(object, true);
  const fits = [
    [room.root, 'window-reading-chair', 'x', 'min', -5.805, 0.025],
    [room.root, 'memory-sideboard', 'x', 'min', -5.805, 0.025],
    [room.root, 'sage-oak-family-kitchen', 'z', 'max', 5.44, 0.02],
    [basement.root, 'basement-wardrobe', 'x', 'min', -6.8925, 0.035],
    [basement.root, 'basement-reading-shelf', 'x', 'max', 4.9975, 0.035],
    [basement.root, 'basement-low-library', 'x', 'min', -6.8925, 0.035],
    [basement.root, 'basement-writing-desk', 'x', 'max', 5.0275, 0.005],
  ];
  const measured = fits.map(([root, name, axis, side, edge, expected]) => {
    const object = get(root, name);
    const gap = side === 'min' ? box(object).min[axis] - edge : edge - box(object).max[axis];
    assert(Math.abs(gap - expected) < 0.00005, `${name}按实际完成面收口，净空${gap}`);
    assert(object.userData.walkObstacle, `${name}原碰撞保留`);
    return { name, gap };
  });
  for (const [root, name, axis, edge, side, skirtingTop] of [
    [room.root, 'memory-sideboard', 'x', -5.805, 'min', 0.22],
    [room.root, 'sage-oak-family-kitchen', 'z', 5.33, 'max', 0.22],
    [basement.root, 'basement-writing-desk', 'x', 4.9975, 'max', 0.15],
  ]) {
    const object = get(root, name);
    let tested = 0;
    object.traverse(part => {
      if (!part.isMesh) return;
      const positions = part.geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        const point = part.localToWorld(new THREE.Vector3().fromBufferAttribute(positions, i));
        if (point.y > skirtingTop) continue;
        tested++;
        assert(side === 'min' ? point[axis] >= edge - 0.0001 : point[axis] <= edge + 0.0001,
          `${name}低处真实顶点不穿踢脚线`);
      }
    });
    assert(tested > 10, `${name}覆盖低处支撑真实顶点`);
  }
  const grounded = [];
  for (const [root, floor, names] of [
    [room.root, 0.033, ['memory-sideboard', 'coffee-table', 'sofa', 'reading-leather-ottoman', 'sofa-modern-floor-lamp']],
    [basement.root, 0.022, ['basement-wardrobe', 'basement-reading-shelf', 'basement-low-library',
      'basement-writing-desk', 'basement-writing-chair']],
  ]) {
    for (const name of names) {
      const gap = box(get(root, name)).min.y - floor;
      assert(gap >= -0.0001 && gap <= 0.005, `${name}实体底面贴地，不悬空或入地`);
      grounded.push({ name, gap });
    }
  }
  const platter = get(room.root, 'snacks-plate');
  const table = get(room.root, 'coffee-table');
  assert.equal(platter.parent, table, '甜点拼盘归属真实茶几');
  const tabletop = get(table, 'imported-furniture-model');
  assert(table.userData.importedFurniture, '使用现成圆形茶几原模型');
  assert(Math.abs(box(platter).min.y - box(tabletop).max.y) < 0.00001, '甜点盘随现成茶几实际顶面贴合');
  const sofa = get(room.root, 'sofa');
  assert(sofa.userData.importedFurniture, '沙发保留现成模型的支撑与布艺结构');
  assert.equal(sofa.userData.importedFurniture.triangles, 19322);
  assert(Math.abs(box(sofa).getSize(new THREE.Vector3()).x - 2.55) < .001,
    '沙发保持2.55米真实尺寸，原轮廓均匀缩放');
  const desk = get(basement.root, 'basement-writing-desk');
  const chair = get(basement.root, 'basement-writing-chair');
  assert(Math.abs(desk.position.x - chair.position.x - 0.99) < 0.00001, '书桌贴墙后椅子一同移动');
  const { WalkControls, canWalkAt } = load('src/lib/scene/WalkControls.ts');
  for (const [root, bounds, points] of [
    [room.root, { minX: -5.65, maxX: 5.65, minZ: -4.27, maxZ: 5.12 },
      [[0, 4.4], [0, 3.6], [0, 2.8], [2.2, -2.56], [3.4, -.3]]],
    [basement.root, basement.bounds,
      [[0, 3.35], [0, 2.7], [0, 1.6], [-1.65, -3.45],
        [desk.userData.roomFocus.position.x, desk.userData.roomFocus.position.z]]],
  ]) {
    const walker = {};
    WalkControls.prototype.setInteriorObstacles.call(walker, root, bounds);
    for (const [x, z] of points)
      assert(canWalkAt(x, z, true, walker.obstacles, bounds), `实际人物落点(${x},${z})保持可达`);
  }
  const screen = get(basement.root, 'bedroom-zootopia-projection');
  const center = screen.getWorldPosition(new THREE.Vector3());
  assert(center.distanceTo(new THREE.Vector3(-3.75, 2.65, 5.949)) < 0.00001,
    '投影保留原墙中心');
  assert(Math.abs(screen.geometry.parameters.width - 4.8) < 0.00001);
  assert(Math.abs(screen.geometry.parameters.height - 2.7) < 0.00001);
  console.log(JSON.stringify({ result: '家具实际收口、踢脚净空、落地和通路通过', measured, grounded }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
