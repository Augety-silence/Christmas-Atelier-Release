const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createCushion, createBlanket } = load(
    'src/lib/scene/props/Textiles.ts',
  );
  function budget(root, ceiling, draws) {
    let triangles = 0;
    let meshes = 0;
    root.traverse(o => {
      if (!o.isMesh) return;
      meshes++;
      const g = o.geometry;
      triangles += (g.index?.count ?? g.attributes.position.count) / 3;
      assert(g.attributes.normal && g.attributes.uv && g.attributes.color);
      assert(!o.material.flatShading);
      const positions = g.attributes.position;
      for (let i = 0; i < positions.count; i++)
        assert(
          Number.isFinite(
            positions.getX(i) + positions.getY(i) + positions.getZ(i),
          ),
        );
    });
    assert(triangles <= ceiling, `三角形预算 ${triangles} / ${ceiling}`);
    assert(meshes <= draws, `提交预算 ${meshes} / ${draws}`);
    return { triangles, meshes };
  }
  function closed(g) {
    const edges = new Map();
    const position = g.attributes.position;
    const indices = g.index;
    assert(indices);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    // UV布片边界允许复制顶点；按微米精度焊接实体位置，真实孔洞仍会留下单侧边。
    const welded = new Map();
    const weldIds = [];
    for (let i = 0; i < position.count; i++) {
      const key = [position.getX(i), position.getY(i), position.getZ(i)]
        .map(value => Math.round(value * 1e6)).join(':');
      if (!welded.has(key)) welded.set(key, welded.size);
      weldIds.push(welded.get(key));
    }
    let volume = 0;
    for (let i = 0; i < indices.count; i += 3) {
      const ia = indices.getX(i);
      const ib = indices.getX(i + 1);
      const ic = indices.getX(i + 2);
      a.fromBufferAttribute(position, ia);
      b.fromBufferAttribute(position, ib);
      c.fromBufferAttribute(position, ic);
      assert(
        b.clone().sub(a).cross(c.clone().sub(a)).length() > 1e-12,
        '无零面积三角形',
      );
      volume += a.dot(b.clone().cross(c)) / 6;
      for (const [x, y] of [
        [ia, ib],
        [ib, ic],
        [ic, ia],
      ]) {
        const wx = weldIds[x], wy = weldIds[y];
        assert.notEqual(wx, wy, '微米焊接不吞掉真实几何边');
        const key = wx < wy ? `${wx}:${wy}` : `${wy}:${wx}`;
        const value = edges.get(key) ?? { n: 0, winding: 0 };
        value.n++;
        value.winding += wx < wy ? 1 : -1;
        edges.set(key, value);
      }
    }
    assert(
      [...edges.values()].every(e => e.n === 2 && e.winding === 0),
      '软体织物边界连续闭合',
    );
    assert(volume > 0, '法线朝外且有正体积');
  }
  const cushions = [];
  for (const dimensions of [
    [0.47, 0.5, 0.14],
    [0.49, 0.47, 0.15],
    [0.6, 0.6, 0.2],
  ]) {
    const [width, height, depth] = dimensions;
    const root = createCushion({ width, height, depth, color: '#627b65' });
    cushions.push(root);
    const body = root.getObjectByName('cushion-soft-body');
    const seam = root.getObjectByName('cushion-piped-seam');
    closed(body.geometry);
    const punctured = body.geometry.clone();
    punctured.setIndex(Array.from(punctured.index.array).slice(3));
    assert.throws(() => closed(punctured), /软体织物边界连续闭合/, '删除真实三角形仍被闭合检查检出');
    punctured.dispose();
    const bounds = new THREE.Box3().setFromObject(root);
    assert(Math.abs(bounds.max.z - depth / 2) < 1e-6);
    assert(Math.abs(bounds.min.z + depth / 2) < 1e-6);
    assert(
      bounds.max.x <= width / 2 + 0.0025 && bounds.max.y <= height / 2 + 0.0025,
    );
    assert(
      bounds.min.x >= -width / 2 - 0.0025 &&
        bounds.min.y >= -height / 2 - 0.0025,
    );
    const ray = new THREE.Raycaster(
      new THREE.Vector3(width * 0.28, 0, depth),
      new THREE.Vector3(0, 0, -1),
    );
    const hit = ray.intersectObject(body)[0];
    assert(
      hit && hit.point.z < depth / 2 && hit.point.z > depth * 0.35,
      '抱枕面由中心连续鼓起至边缘',
    );
    const p = seam.geometry.attributes.position;
    const radius = root.userData.seamRadius;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) / (width / 2);
      const y = p.getY(i) / (height / 2);
      const surface = Math.abs(x) ** (2 / 0.36) + Math.abs(y) ** (2 / 0.36);
      assert(Math.abs(surface - 1) < 0.09, '包边贴合软体周边');
      assert(Math.abs(p.getZ(i)) <= radius * 1.001);
    }
    budget(root, 10000, 3);
  }
  assert.equal(
    cushions[0].children[0].material,
    cushions[1].children[0].material,
    '多抱枕共享织纹与材质',
  );
  const blanket = createBlanket();
  const cloth = blanket.getObjectByName('blanket-folded-cloth');
  const seam = blanket.getObjectByName('blanket-stitched-border');
  const fringe = blanket.getObjectByName('blanket-fringe');
  assert(cloth && seam && fringe);
  closed(cloth.geometry);
  const p = cloth.geometry.attributes.position;
  const layer = p.count / 2;
  let minSupport = Infinity;
  let maxSupport = -Infinity;
  let minFront = Infinity;
  for (let i = 0; i < layer; i++) {
    assert(
      Math.abs(p.getY(i) - p.getY(i + layer) - 0.008) < 1e-7,
      '双层毯面厚度8mm',
    );
    if (p.getZ(i) <= 0.2898) {
      minSupport = Math.min(minSupport, p.getY(i + layer));
      maxSupport = Math.max(maxSupport, p.getY(i + layer));
      assert(p.getY(i + layer) >= -1e-8, '座面范围不穿入支撑');
    }
    if (p.getZ(i) > 0.4) minFront = Math.min(minFront, p.getY(i));
  }
  assert(minSupport < 0.0001 && maxSupport > 0.01, '毯子有实际接触且保留柔褶');
  assert(minFront < -0.14, '前沿自然垂下');
  const bounds = new THREE.Box3().setFromObject(blanket);
  assert(bounds.min.y > -0.2 && bounds.min.y < -0.185);
  assert(
    bounds.max.y <= 0.021 && bounds.max.x < 0.313 && bounds.min.x > -0.313,
  );
  assert(
    new Set(
      Array.from(cloth.geometry.attributes.color.array).map(v => v.toFixed(3)),
    ).size >= 8,
    '毯面具有酒红与织边色彩层次',
  );
  const stats = budget(blanket, 12000, 3);
  console.log(
    JSON.stringify({
      cushion: budget(cushions[0], 10000, 3),
      blanket: stats,
      blanketBounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
    }),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
