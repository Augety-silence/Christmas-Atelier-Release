const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createSofaPigPlush, createSofaDogPlush } = load(
    'src/lib/scene/props/SofaPlushKeepsakes.ts',
  );
  const report = [];
  for (const [factory, dimensions, name] of [
    [createSofaPigPlush, [0.23, 0.185, 0.37], 'sofa-pig-plush-keepsake'],
    [createSofaDogPlush, [0.22, 0.15, 0.5], 'sofa-dog-plush-keepsake'],
  ]) {
    const root = factory();
    const bounds = new THREE.Box3().setFromObject(root);
    const size = bounds.getSize(new THREE.Vector3());
    assert.equal(root.name, name);
    assert(Math.abs(bounds.min.y) < 1e-7, '真实承托面从底部 y=0 开始');
    size
      .toArray()
      .forEach((value, axis) =>
        assert(
          Math.abs(value - dimensions[axis]) < 1e-6,
          '外轮廓尺寸保持图示比例',
        ),
      );
    assert(
      root.userData.triangleCount < 90000,
      '连续肉感曲面仍必须遵守面数预算',
    );
    assert(root.userData.drawCalls <= 12, '静态绒毛和小细节应合并绘制');
    let triangles = 0;
    let lights = 0;
    let fibres = 0;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    root.traverse(object => {
      if (object instanceof THREE.Light) lights++;
      if (!(object instanceof THREE.Mesh)) return;
      assert(
        object.material.roughness >= 0.6 && object.material.metalness === 0,
        '绒毛与刺绣没有塑料金属质感',
      );
      if (object.userData.fibreStyle) {
        fibres++;
        assert.equal(object.material.vertexColors, true);
        assert.equal(
          object.material.color.getHex(),
          0xffffff,
          '纤维颜色不得再乘重复染色',
        );
        assert(
          object.geometry.getAttribute('position').count > 12000,
          '实体纤维给近景补足绒毛轮廓',
        );
      }
      const positions = object.geometry.getAttribute('position');
      const normals = object.geometry.getAttribute('normal');
      for (let i = 0; i < positions.count; i++) {
        assert(
          Number.isFinite(
            positions.getX(i) + positions.getY(i) + positions.getZ(i),
          ),
        );
        assert(
          Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i)) > 0.5,
          '法线能正确接受室内灯光',
        );
      }
      const index = object.geometry.index;
      const count = index ? index.count : positions.count;
      triangles += count / 3;
      for (let i = 0; i < count; i += 3) {
        a.fromBufferAttribute(positions, index ? index.getX(i) : i);
        b.fromBufferAttribute(positions, index ? index.getX(i + 1) : i + 1);
        c.fromBufferAttribute(positions, index ? index.getX(i + 2) : i + 2);
        assert(
          b.sub(a).cross(c.sub(a)).lengthSq() > 1e-24,
          '没有非法或退化三角面',
        );
      }
    });
    assert.equal(lights, 0);
    assert.equal(fibres, 1, '一只玩偶仅一次纤维绘制');
    assert.equal(triangles, root.userData.triangleCount);
    if (name === 'sofa-pig-plush-keepsake') {
      const nose = root.getObjectByName('pig-pink-oval-snout');
      const noseBounds = new THREE.Box3().setFromObject(nose, true);
      assert(noseBounds.max.z - noseBounds.min.z > 0.02, '侧面鼻吻有饱满厚度');
      const noseCenter = noseBounds.getCenter(new THREE.Vector3());
      const profileRay = new THREE.Raycaster(new THREE.Vector3(noseCenter.x, noseCenter.y, 1), new THREE.Vector3(0, 0, -1));
      const bodyHit = profileRay.intersectObject(root.getObjectByName('pig-soft-pink-cloth-shell'))[0];
      const noseHit = profileRay.intersectObject(nose)[0];
      assert(bodyHit && noseHit && noseBounds.min.z < bodyHit.point.z - 0.003, '软鼻吻根部连续接入猪头');
      assert(noseHit.point.z - bodyHit.point.z > 0.008 && noseHit.point.z - bodyHit.point.z < 0.02, '额头、软颊与鼻头保持自然侧面层次');
      const lids = new THREE.Box3().setFromObject(root.getObjectByName('pig-sleepy-brown-embroidered-eyes'));
      assert(lids.max.y - lids.min.y > 0.008, '闭眼刺绣保持可辨认的睡弧');
      assert(size.y / size.x > 0.78, '抱枕应饱满增厚，不再像扁平椭圆片');
      assert.equal(
        root.userData.referenceDimensions[1],
        0.14,
        '保留原图尺寸，区分用户要求的视觉增厚',
      );
      const positions = root
        .getObjectByName('pig-folded-soft-cloth-ears')
        .geometry.getAttribute('position');
      const earBounds = new THREE.Box3().setFromObject(root.getObjectByName('pig-folded-soft-cloth-ears'), true);
      assert(earBounds.max.y - earBounds.min.y < 0.05, '实际耳高收敛为低矮软耳，避免高直猫耳');
      const verticesPerPart = positions.count / 2;
      for (const [part, side] of [
        [0, -1],
        [1, 1],
      ]) {
        const points = [];
        const center = new THREE.Vector3();
        for (
          let i = part * verticesPerPart;
          i < (part + 1) * verticesPerPart;
          i++
        ) {
          const point = new THREE.Vector3().fromBufferAttribute(positions, i);
          points.push(point);
          center.add(point);
        }
        center.divideScalar(points.length);
        const inverse = new THREE.Quaternion()
          .setFromEuler(new THREE.Euler(0.48, side * 0.22, side * -0.38))
          .invert();
        points.forEach(point => point.sub(center).applyQuaternion(inverse));
        const lower = points.filter(
          point => point.y > -0.01 && point.y < -0.003,
        );
        const upper = points.filter(
          point => point.y > 0.008 && point.y < 0.016,
        );
        const span = items =>
          Math.max(...items.map(point => point.x)) -
          Math.min(...items.map(point => point.x));
        assert(span(lower) > span(upper) * 1.25, '圆润猪耳保持宽耳根与收拢的软耳尖');
        const depth =
          Math.max(...points.map(point => point.z)) -
          Math.min(...points.map(point => point.z));
        assert(depth > 0.018, '宽猪耳为厚闭合软布面，不能退回竖薄片');
        const tip = points.filter(point => point.y > 0.014);
        const middle = points.filter(point => Math.abs(point.y) < 0.002);
        const meanZ = items =>
          items.reduce((sum, point) => sum + point.z, 0) / items.length;
        assert(
          meanZ(tip) > meanZ(middle) + 0.006,
          '耳尖实际向前折出，不是平面三角片',
        );
      }
    }
    if (root.userData.connectionGuides) {
      const body = root.getObjectByName(
        name.includes('pig')
          ? 'pig-soft-pink-cloth-shell'
          : 'dog-curled-cream-cloth-shell',
      );
      const geometry = body.geometry;
      assert(geometry.index, '连续肉感曲面共享真实接缝顶点');
      const count = geometry.getAttribute('position').count;
      const parent = Array.from({ length: count }, (_, i) => i);
      const used = new Set();
      const edges = new Map();
      const find = n => {
        while (parent[n] !== n) {
          parent[n] = parent[parent[n]];
          n = parent[n];
        }
        return n;
      };
      const join = (a, b) => {
        parent[find(a)] = find(b);
      };
      for (let i = 0; i < geometry.index.count; i += 3) {
        const a = geometry.index.getX(i);
        const b = geometry.index.getX(i + 1);
        const c = geometry.index.getX(i + 2);
        used.add(a);
        used.add(b);
        used.add(c);
        join(a, b);
        join(b, c);
        for (const [u, v] of [
          [a, b],
          [b, c],
          [c, a],
        ]) {
          const key = `${Math.min(u, v)}:${Math.max(u, v)}`;
          edges.set(key, (edges.get(key) || 0) + 1);
        }
      }
      assert.equal(
        new Set([...used].map(find)).size,
        1,
        '身躯和四肢是一个实际连通曲面',
      );
      assert(
        [...edges.values()].every(n => n === 2),
        '完整闭合且无裂缝、开放边或叠层内壁',
      );
      const sectionMesh = new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
      );
      sectionMesh.updateMatrixWorld(true);
      assert.equal(root.userData.connectionGuides.length, 4);
      for (const guide of root.userData.connectionGuides) {
        for (let segment = 0; segment < guide.points.length - 1; segment++) {
          const start = new THREE.Vector3(...guide.points[segment]);
          const end = new THREE.Vector3(...guide.points[segment + 1]);
          for (let j = 0; j <= 6; j++) {
            const point = start.clone().lerp(end, j / 6);
            const top = new THREE.Raycaster(
              new THREE.Vector3(point.x, 0.5, point.z),
              new THREE.Vector3(0, -1, 0),
            ).intersectObject(sectionMesh)[0];
            const bottom = new THREE.Raycaster(
              new THREE.Vector3(point.x, -0.5, point.z),
              new THREE.Vector3(0, 1, 0),
            ).intersectObject(sectionMesh)[0];
            assert(
              top &&
                bottom &&
                bottom.point.y < point.y - 0.001 &&
                top.point.y > point.y + 0.001,
              `${guide.name} 从腿根到爪部沿途都有连续实体截面`,
            );
            assert(
              top.point.y - bottom.point.y > 0.022,
              `${guide.name} 接缝保留足够肉感厚度`,
            );
          }
        }
      }
      sectionMesh.material.dispose();
    }
    const clone = root.clone(true);
    const cloneSize = new THREE.Box3()
      .setFromObject(clone)
      .getSize(new THREE.Vector3());
    assert(
      cloneSize.distanceTo(size) < 1e-8,
      '详情页可安全克隆，纯数据不会丢失几何或材质',
    );
    report.push({
      name,
      dimensions: size.toArray(),
      triangles,
      draws: root.userData.drawCalls,
    });
  }
  console.log(JSON.stringify({ ok: true, models: report }, null, 2));
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
