const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
const { createChalet } = load('src/lib/scene/chalet.ts');
const chalet = createChalet();
const root = chalet.root || chalet;
root.updateMatrixWorld(true);
const wood = root.getObjectByName('porch-roof-timber');
const snow = root.getObjectByName('chalet-roof-snow');
assert(snow.userData.joinedPorchRoof, '主屋顶与门廊积雪属于同一连续实体');
assert(!root.getObjectByName('snow-valley-joint'), '不保留浮起的局部盖片');
assert(!root.getObjectByName('porch-roof-snow'), '不保留相交的第二张雪面');
const normal = new THREE.Vector3(0, 1, 0).applyQuaternion(wood.quaternion);
function projectedExtent(mesh) {
  const p = mesh.geometry.getAttribute('position');
  const values = [];
  for (let i = 0; i < p.count; i++)
    values.push(
      new THREE.Vector3()
        .fromBufferAttribute(p, i)
        .applyMatrix4(mesh.matrixWorld)
        .dot(normal),
    );
  return { min: Math.min(...values), max: Math.max(...values) };
}
const woodExtent = projectedExtent(wood);
const underside = new THREE.Raycaster(
  new THREE.Vector3(0, 2.87, 3.1).addScaledVector(normal, -1),
  normal,
);
const lowerHit = underside.intersectObject(snow)[0];
assert(lowerHit, '门廊雪顶有实体底面');
assert(
  Math.abs(lowerHit.point.dot(normal) - woodExtent.max + 0.003) < 1e-6,
  '门廊雪底沿法线接触木顶',
);
function checkClosed(mesh) {
  const p = mesh.geometry.getAttribute('position');
  const keys = Array.from({ length: p.count }, (_, i) =>
    [p.getX(i), p.getY(i), p.getZ(i)].map(v => Math.round(v * 1e5)).join(','),
  );
  const index = mesh.geometry.index;
  const edges = new Map();
  for (let i = 0; i < (index ? index.count : p.count); i += 3) {
    const vertices = [0, 1, 2].map(
      j => keys[index ? index.getX(i + j) : i + j],
    );
    for (let j = 0; j < 3; j++) {
      const edge = [vertices[j], vertices[(j + 1) % 3]].sort().join('|');
      edges.set(edge, (edges.get(edge) || 0) + 1);
    }
  }
  assert(
    [...edges.values()].every(count => count >= 2 && count % 2 === 0),
    `${mesh.name}必须闭合无裸边`,
  );
}
for (const name of [
  'chalet-roof-timber',
  'chalet-roof-snow',
  'porch-roof-timber',
])
  checkClosed(root.getObjectByName(name));
const bounds = snow.userData.porchSnowBounds;
const gableRay = new THREE.Raycaster(
  new THREE.Vector3(0, 3.5, 3.1),
  new THREE.Vector3(0, 0, -1),
);
assert.equal(
  gableRay.intersectObject(snow).length,
  0,
  '中心山墙前3.5米高空间不允许填成雪实体',
);
const gable = root.children.find(
  o =>
    o.geometry?.type === 'ExtrudeGeometry' &&
    Math.abs(o.position.z - 2.13) < 1e-6,
);
const architecture = [];
root.traverse(object => {
  if (object.isMesh) architecture.push(object);
});
const gableHit = gableRay.intersectObjects(architecture, false)[0];
assert(gableHit && gableHit.object === gable, '正面中心应看见原木山墙');
for (const x of [-0.6, 0, 0.6])
  for (const y of [3.4, 3.7, 4]) {
    const ray = new THREE.Raycaster(
      new THREE.Vector3(x, y, 2.8),
      new THREE.Vector3(0, 0, -1),
    );
    ray.far = 0.5;
    assert.equal(
      ray.intersectObject(snow).length,
      0,
      '相隔的两张薄雪层之间保留木山墙空间',
    );
  }
for (const sign of [-1, 1]) {
  const ray = new THREE.Raycaster(
    new THREE.Vector3(sign * 3.6, 3.0576, 2.315),
    new THREE.Vector3(-sign, 0, 0),
  );
  const hit = ray.intersectObjects(architecture, false)[0];
  assert(
    hit && hit.object === snow,
    '截图楔边位置从外侧先命中雪檐包口，不露暗木侧面',
  );
  assert(Math.abs(hit.point.x) > 2.89, '雪檐实体包过门廊木顶外侧');
}
let seamSamples = 0;
for (const sign of [-1, 1])
  for (let z = 2.26; z < 2.78; z += 0.025)
    for (let absX = 2.5; absX < 2.91; absX += 0.025) {
      const x = sign * absX;
      const main = 4.72 - absX * (1.5 / 2.55);
      const porch =
        2.87 -
        (z - 2.87) * (0.28 / 1.04) +
        0.092 / Math.cos(Math.atan(0.28 / 1.04));
      const inLip =
        absX >= 2.825 && absX <= 2.895 && z >= bounds.min.z && z <= 2.75;
      const inPorch =
        (x > bounds.min.x && x < bounds.max.x && z > bounds.min.z) || inLip;
      const expected =
        z > 2.75 ? porch : inPorch ? Math.max(main, porch) : main;
      if (z > 2.75 && !inPorch) continue;
      const ray = new THREE.Raycaster(
        new THREE.Vector3(x, 6, z),
        new THREE.Vector3(0, -1, 0),
      );
      const hit = ray.intersectObject(snow)[0];
      assert(
        hit && Math.abs(hit.point.y - expected) < 1e-6,
        '接合顶部严格在真实屋面上，无抬高片或开口',
      );
      seamSamples++;
    }

console.log(`屋顶闭合、门廊雪底接触、${seamSamples}个接合采样无浮片或开口；照片由 test-natural-photo-wall 检查36/50张原生比例与受控叠放。`);
})().catch(error => { console.error(error); process.exitCode = 1; });
