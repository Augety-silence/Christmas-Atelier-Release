const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const root = load('src/lib/scene/landscape.ts').createLandscape().root.getObjectByName('winter-neighbourhood');
  root.updateMatrixWorld(true);
  const mesh = root.getObjectByName('neighbour-door-evergreen');
  assert(mesh?.isInstancedMesh); assert.equal(mesh.count, 3);
  assert.equal(mesh.material, root.getObjectByName('neighbour-pine-details').material);
  assert.equal(mesh.castShadow, false); assert.equal(mesh.userData.cameraObstacle, false);
  assert.equal(mesh.userData.branches, 5); assert.equal(mesh.userData.needles, 40);
  assert.equal(mesh.userData.trianglesPerHome, 408);
  assert(mesh.instanceColor && Array.from(mesh.instanceColor.array).every(Number.isFinite));
  const colors = new Set();
  for (let i = 0; i < mesh.count; i++) {
    const tint = new THREE.Color(); mesh.getColorAt(i, tint);
    tint.multiply(mesh.material.color); colors.add(tint.getHexString());
  }
  assert.deepEqual([...colors], ['526d55', '5a7358', '536950']);
  const homes = root.children.filter(o => o.name.startsWith('neighbour-house-'));
  const ray = new THREE.Raycaster(), matrix = new THREE.Matrix4();
  let supportSamples = 0;
  for (const [index, home] of homes.entries()) {
    mesh.getMatrixAt(index, matrix);
    const local = home.matrixWorld.clone().invert().multiply(mesh.matrixWorld).multiply(matrix);
    const back = new THREE.Vector3(0, .05, -.0475).applyMatrix4(local);
    assert(Math.abs(back.z - 2.1525) < 1e-6, '固定片后表面接触真实门面');
    const box = mesh.geometry.boundingBox.clone().applyMatrix4(local);
    assert(box.min.x > -.32 && box.max.x < .32 && box.min.y > 1.45 && box.max.y < 2.1,
      '完整枝束在门面内，避开把手和踏步');
    const origin = home.localToWorld(back.clone().add(new THREE.Vector3(0, 0, .1)));
    const direction = new THREE.Vector3(0, 0, -1).transformDirection(home.matrixWorld);
    ray.set(origin, direction);
    const hit = ray.intersectObject(home.getObjectByName('front-door'))[0];
    assert(hit && Math.abs(hit.distance - .1 * home.scale.x) < 1e-6);
    supportSamples++;
  }
  const p = mesh.geometry.attributes.position, n = mesh.geometry.attributes.normal;
  assert(Array.from(p.array).every(Number.isFinite)); assert(Array.from(n.array).every(Number.isFinite));
  const edges = new Map(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const key = i => [p.getX(i), p.getY(i), p.getZ(i)].map(x => (Math.abs(x) < 1e-8 ? 0 : x).toFixed(8)).join(',');
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    assert(b.sub(a).cross(c.sub(a)).length() > 1e-9, '针叶和固定件没有退化三角');
    // 每个闭合实体独立核对；挑片与钩头的接触边允许精确重合。
    const component = i < 45 * 24 ? Math.floor(i / 24) : 45 + Math.floor((i - 45 * 24) / 36);
    for (let side = 0; side < 3; side++) {
      const edge = component + ':' + [key(i + side), key(i + (side + 1) % 3)].sort().join('|');
      edges.set(edge, (edges.get(edge) || 0) + 1);
    }
  }
  const openEdges = [...edges.entries()].filter(([, value]) => value !== 2);
  assert.equal(openEdges.length, 0, '所有针叶枝干和固定件封闭: ' + JSON.stringify(openEdges.slice(0, 8)));
  console.log(JSON.stringify({ homes: mesh.count, supportSamples, branchesPerHome: 5,
    needlesPerHome: 40, extraTriangles: 1224, extraDraws: 1, extraMaterials: 0,
    extraTextures: 0, extraLights: 0, gpuValidation: 'requires deployed browser' }));
})().catch(error => { console.error(error); process.exitCode = 1; });
