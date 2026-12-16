const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createKnittedScarf } = load('src/lib/scene/gifts/KnittedScarf.ts');
  const root = createKnittedScarf();
  assert.equal(root.name, 'knitted-scarf-gift');
  const bounds = new THREE.Box3().setFromObject(root);
  assert(bounds.min.y >= 0.02, '围巾和流苏完整放入礼盒支撑面以上');
  const size = bounds.getSize(new THREE.Vector3());
  assert(size.x >= 0.46 && size.x <= 0.53);
  assert(size.y >= 0.13 && size.y <= 0.22);
  assert(size.z >= 0.34 && size.z <= 0.43);
  const meshes = root.children.filter(o => o.isMesh);
  assert(meshes.length <= 8);
  assert.equal(meshes.length, 3, '布幅、滚边、针脚流苏各合成一个静态批次');
  assert.equal(root.userData.fringeCount, 36);
  assert.equal(root.userData.stitchCount, 54);
  let triangles = 0;
  for (const mesh of meshes) {
    const g = mesh.geometry;
    const p = g.getAttribute('position');
    const normal = g.getAttribute('normal');
    const color = g.getAttribute('color');
    const uv = g.getAttribute('uv');
    const indices = g.getIndex();
    assert(indices && p && normal && color && uv);
    assert.equal(p.count, normal.count);
    assert.equal(p.count, color.count);
    triangles += indices.count / 3;
    assert.equal(mesh.material, meshes[0].material, '静态物件共享针织材质');
    assert(
      mesh.material.map && mesh.material.bumpMap,
      '织纹拥有颜色和微表面起伏',
    );
    assert(
      mesh.material.sheen >= 0.5 && mesh.material.roughness > 0.8,
      '羊毛具有柔软粗糙微光',
    );
    assert(!mesh.material.transparent, '围巾实体无需透明排序');
    const edges = new Map();
    let volume = 0;
    for (let i = 0; i < p.count; i++) {
      assert(
        [
          p.getX(i),
          p.getY(i),
          p.getZ(i),
          normal.getX(i),
          normal.getY(i),
          normal.getZ(i),
          uv.getX(i),
          uv.getY(i),
        ].every(Number.isFinite),
      );
      assert(
        Math.abs(
          new THREE.Vector3().fromBufferAttribute(normal, i).length() - 1,
        ) < 2e-5,
      );
    }
    for (let i = 0; i < indices.count; i += 3) {
      const vertices = [0, 1, 2].map(j =>
        new THREE.Vector3().fromBufferAttribute(p, indices.getX(i + j)),
      );
      const [a, b, c] = vertices;
      assert(
        b.clone().sub(a).cross(c.clone().sub(a)).length() > 1e-12,
        '所有针织细件均无退化面',
      );
      volume += a.dot(b.clone().cross(c)) / 6;
      const keys = vertices.map(v =>
        [v.x, v.y, v.z].map(n => Math.round(n * 1e7)).join(','),
      );
      for (let j = 0; j < 3; j++) {
        const a = keys[j];
        const b = keys[(j + 1) % 3];
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        const edge = edges.get(key) ?? { count: 0, direction: 0 };
        edge.count++;
        edge.direction += a < b ? 1 : -1;
        edges.set(key, edge);
      }
    }
    assert(volume > 0, '布幅与圆纱线均是向外的闭合实体');
    assert(
      [...edges.values()].every(
        edge => edge.count === 2 && edge.direction === 0,
      ),
      `${mesh.name} 完整封边且端面一致`,
    );
  }
  assert(triangles <= 35000, '围巾精细化保留网页三角形预算');
  const body = root.getObjectByName('scarf-continuous-thick-cloth');
  const p = body.geometry.getAttribute('position');
  const colors = body.geometry.getAttribute('color');
  const layer = root.userData.surfaceLayerCount;
  for (let i = 0; i < layer; i += 17) {
    const a = new THREE.Vector3().fromBufferAttribute(p, i);
    const b = new THREE.Vector3().fromBufferAttribute(p, i + layer);
    assert(
      Math.abs(a.distanceTo(b) - 0.008) < 8e-8,
      '弯折处沿法线保留8mm真实厚度',
    );
  }
  assert(colors.getY(0) > colors.getY(20), '端部奶油织带与酒红主体有明确色差');
  const matte = body.material;
  body.material = matte.clone();
  body.material.side = THREE.DoubleSide;
  root.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(
    new THREE.Vector3(0.07, 0.4, 0),
    new THREE.Vector3(0, -1, 0),
  );
  const hits = ray.intersectObject(body);
  const heights = [];
  for (const hit of hits)
    if (!heights.some(y => Math.abs(y - hit.point.y) < 1e-5))
      heights.push(hit.point.y);
  heights.sort((a, b) => a - b);
  assert.equal(heights.length, 6, '实际射线穿过三层连续折返布幅的上下表面');
  for (let i = 0; i < 3; i++) {
    assert(heights[i * 2 + 1] - heights[i * 2] > 0.007, '每层具有可见实体厚度');
    if (i < 2)
      assert(
        heights[(i + 1) * 2] - heights[i * 2 + 1] > 0.02,
        '相邻折层留有柔软空气间隙，不互相穿模',
      );
  }
  body.material.dispose();
  body.material = matte;
  const { batchStaticGeometry } = load('src/lib/scene/renderBudget.ts');
  const originalTriangles = triangles;
  const result = batchStaticGeometry(root);
  triangles = 0;
  root.traverse(o => {
    if (o.isMesh)
      triangles +=
        (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
  });
  assert.equal(triangles, originalTriangles, '合批保留全部曲面与顶点配色');
  assert(result.after <= result.before);
  console.log(
    `连续围巾/8mm厚度/三层真实间隙/弯曲流苏/针脚/封闭法线/材质与合批审计通过；${triangles} 三角，初始3 meshes。`,
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
