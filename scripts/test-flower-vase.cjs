const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const vase = load('src/lib/scene/props/FlowerVase.ts').createFlowerVase();
  vase.updateMatrixWorld(true);
  const shell = vase.getObjectByName('vase-thick-ceramic-shell');
  const stems = vase.getObjectByName('vase-connected-curved-stems');
  const leaves = vase.getObjectByName('vase-thin-eucalyptus-leaves');
  const berries = vase.getObjectByName('vase-burgundy-berries');
  assert(shell && stems && leaves && berries, '各个细化构件可单独审计');
  let triangles = 0;
  const p = new THREE.Vector3();
  const q = new THREE.Vector3();
  const r = new THREE.Vector3();
  for (const mesh of [shell, stems, leaves]) {
    const geometry = mesh.geometry;
    const positions = geometry.getAttribute('position');
    const index = geometry.index;
    const edges = new Map();
    for (let i = 0; i < index.count; i += 3) {
      const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      p.fromBufferAttribute(positions, ids[0]);
      q.fromBufferAttribute(positions, ids[1]);
      r.fromBufferAttribute(positions, ids[2]);
      assert(
        q.sub(p).cross(r.sub(p)).lengthSq() > 1e-22,
        `${mesh.name} 无退化三角形`,
      );
      for (let j = 0; j < 3; j++) {
        const a = ids[j];
        const b = ids[(j + 1) % 3];
        const key = a < b ? `${a}:${b}` : `${b}:${a}`;
        edges.set(key, (edges.get(key) || 0) + 1);
      }
    }
    assert(
      [...edges.values()].every(n => n === 2),
      `${mesh.name} 为闭合网格`,
    );
    assert.equal(mesh.material.side, THREE.FrontSide, '闭合实体只渲染正面');
    const colors = geometry.getAttribute('color');
    assert(
      colors && colors.count === positions.count,
      '拉坯和叶面颜色保留到合批',
    );
    triangles += index.count / 3;
  }
  triangles += (berries.geometry.index.count / 3) * berries.count;
  const bounds = new THREE.Box3().setFromObject(vase);
  const size = bounds.getSize(new THREE.Vector3());
  assert(Math.abs(bounds.min.y) < 1e-8, '足圈实际贴合支撑面');
  assert(bounds.max.y <= 0.53 && bounds.max.y >= 0.49, '保持小陈列比例');
  assert(size.x <= 0.28 && size.z <= 0.28, '花枝在柜面范围内');
  assert(triangles <= 25000 && vase.children.length <= 8, '几何和绘制预算有界');
  assert.equal(triangles, vase.userData.triangleCount);
  const ray = new THREE.Raycaster();
  ray.set(new THREE.Vector3(0, 0.4, 0), new THREE.Vector3(0, -1, 0));
  const floor = ray.intersectObject(shell);
  assert(
    floor.length > 0 && Math.abs(floor[0].point.y - 0.022) < 1e-6,
    '瓶口真正通向内底',
  );
  ray.set(new THREE.Vector3(1, 0.1, 0), new THREE.Vector3(-1, 0, 0));
  const front = ray.intersectObject(shell);
  assert(
    front[0].point.x > 0.085 && front[0].face.normal.x > 0,
    '外壳法线朝外',
  );
  shell.material.side = THREE.DoubleSide;
  const hits = ray
    .intersectObject(shell)
    .filter(
      (hit, i, all) => i === 0 || hit.point.distanceTo(all[i - 1].point) > 1e-6,
    );
  assert.equal(hits.length, 4, '水平截面穿过两侧外内壁');
  assert(hits[0].point.x - hits[1].point.x >= 0.009, '陶壁有真实厚度');
  shell.material.side = THREE.FrontSide;
  assert(shell.userData.radialSegments >= 64, '瓶身圆弧平滑');
  const contacts = stems.userData.contacts;
  assert.equal(contacts.length, 3, '三支真实花茎');
  const stemPositions = stems.geometry.getAttribute('position');
  const shellCheck = new THREE.Raycaster();
  shell.material.side = THREE.DoubleSide;
  for (let i = 0; i < stemPositions.count; i++) {
    const y = stemPositions.getY(i);
    if (y < 0.024 || y > 0.279) continue;
    shellCheck.set(new THREE.Vector3(0, y, 0), new THREE.Vector3(1, 0, 0));
    const radius = shellCheck.intersectObject(shell)[0]?.point.x;
    assert(
      radius > Math.hypot(stemPositions.getX(i), stemPositions.getZ(i)),
      '瓶内花茎通过真实开口，无穿壁',
    );
  }
  shell.material.side = THREE.FrontSide;
  for (const branch of contacts) {
    assert(Math.abs(branch.bottom[1] - 0.022) < 1e-8, '花茎底端有瓶内支撑');
    for (const leaf of branch.leaves) {
      const base = new THREE.Vector3(...leaf.base);
      const anchor = new THREE.Vector3(...leaf.anchor);
      assert(
        Math.abs(base.distanceTo(anchor) - 0.011) < 1e-8,
        '叶柄与叶片连接',
      );
      assert(base.y > 0.3, '叶片在口外展开');
    }
  }
  assert.equal(leaves.userData.leafCount, 9);
  assert.equal(berries.count, 9);
  console.log(
    JSON.stringify(
      {
        ok: true,
        triangles,
        draws: vase.children.length,
        bounds: vase.userData.bounds,
        leaves: 9,
        berries: 9,
      },
      null,
      2,
    ),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
