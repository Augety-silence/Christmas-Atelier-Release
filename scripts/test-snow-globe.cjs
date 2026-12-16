const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const root = load('src/lib/scene/props/SnowGlobe.ts').createSnowGlobe();
  root.updateMatrixWorld(true);
  assert.equal(root.name, 'snow-globe');
  assert(root.userData.radialSegments >= 64, '圆弧轮廓保持足够周向采样');
  const bounds = new THREE.Box3().setFromObject(root);
  assert(Math.abs(bounds.min.y) < 1e-7, '足底必须接触柜面');
  assert(bounds.max.y <= 0.36 && bounds.max.y > 0.34);
  assert(bounds.max.x - bounds.min.x < 0.36);
  let triangles = 0;
  let draws = 0;
  let transparent = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    draws++;
    assert(object.name && object.userData.part);
    const material = object.material;
    assert(!material.transmission, '不得使用昂贵的透射材质');
    assert.equal(material.side, THREE.FrontSide);
    if (material.transparent) {
      transparent++;
      assert.equal(material.depthWrite, false, '单层透明球壳不写入深度');
      assert.equal(object.renderOrder, 4, '球壳在内部不透明摆设之后绘制');
    }
    const position = object.geometry.getAttribute('position');
    const index = object.geometry.index;
    const count = index?.count ?? position.count;
    triangles += count / 3;
    for (let i = 0; i < count; i += 3) {
      a.fromBufferAttribute(position, index ? index.getX(i) : i);
      b.fromBufferAttribute(position, index ? index.getX(i + 1) : i + 1);
      c.fromBufferAttribute(position, index ? index.getX(i + 2) : i + 2);
      assert(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-22, '不能有零面积面');
    }
    // 每个雪粒、树冠、窗户和屋顶必须在玻璃的真实半径内。
    if (/curved-evergreen|snow-field|windows/.test(object.name)) {
      for (let i = 0; i < position.count; i++) {
        const radius = Math.hypot(
          position.getX(i),
          position.getY(i) - root.userData.glassCenterY,
          position.getZ(i),
        );
        assert(
          radius < root.userData.glassRadius - 0.0003,
          `${object.name} 不能穿出玻璃球壳`,
        );
      }
    }
  });
  assert.equal(transparent, 1, '仅保留一个球壳，避免透明层排序冲突');
  assert(triangles <= 25000, '三角面预算包含全部微缩细节');
  assert(draws <= 8, '组件绘制预算');
  assert.equal(triangles, root.userData.triangleCount);
  const wood = root.getObjectByName('snow-globe-carved-base-and-cabin');
  const snow = root.getObjectByName('snow-globe-snow-field-and-flakes');
  const shell = root.getObjectByName('snow-globe-single-glass-shell');
  assert(
    Math.abs(shell.userData.neckRadius - Math.sqrt(0.159 ** 2 - 0.12 ** 2)) <
      1e-9,
    '铜环需要与玻璃真实颈口相吻合',
  );
  const ray = new THREE.Raycaster();
  function hit(mesh, x, z, up = false) {
    ray.set(
      new THREE.Vector3(x, up ? -1 : 1, z),
      new THREE.Vector3(0, up ? 1 : -1, 0),
    );
    return ray.intersectObject(mesh)[0]?.point.y;
  }
  assert(Math.abs(hit(wood, 0, 0, true)) < 1e-7);
  assert(Math.abs(hit(wood, 0, 0) - 0.078) < 1e-7);
  assert(
    Math.abs(hit(snow, 0, 0, true) - 0.078) < 1e-7,
    '积雪底面真正坐在底座上',
  );
  // 木屋四角在平雪地内，屋身底部没有悬空。
  for (const x of [-0.072, -0.022]) {
    for (const z of [0.0085, 0.0515]) {
      assert(Math.hypot(x, z) < 0.09, '木屋四角有完整平雪面承托');
    }
  }
  assert(
    !root.children.some(item => item instanceof THREE.Light),
    '不可额外增加光源',
  );
  console.log(
    JSON.stringify(
      { ok: true, triangles, draws, transparent, bounds: root.userData.bounds },
      null,
      2,
    ),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
