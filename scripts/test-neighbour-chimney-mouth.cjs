const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const world = load('src/lib/scene/landscape.ts').createLandscape();
  world.root.updateMatrixWorld(true);
  const neighbourhood = world.root.getObjectByName('winter-neighbourhood');
  const homes = neighbourhood.children.filter(o => o.name.startsWith('neighbour-house-'));
  const ray = new THREE.Raycaster();
  let apertureSamples = 0, supportSamples = 0, triangles = 0, meshes = 0, lights = 0, decorationTriangles = 0;
  const geometries = new Set(), materials = new Set(), originalMaterials = new Set();
  for (const home of homes) {
    const cap = home.getObjectByName('chimney-cap'), snow = home.getObjectByName('chimney-snow');
    // 穿过顶盖中央，第一接触应在烟道内，不能是封死烟囱的积雪块。
    for (const [x, z] of [[0, 0], [-.07, -.07], [.07, -.07], [-.07, .07], [.07, .07]]) {
      const point = home.localToWorld(new THREE.Vector3(-1.2 + x, 5, -.5 + z));
      ray.set(point, new THREE.Vector3(0, -1, 0));
      assert.equal(ray.intersectObject(cap).length, 0, '顶盖保留真实烟道开口');
      assert.equal(ray.intersectObject(snow).length, 0, '积雪不封死排烟口');
      const hit = ray.intersectObjects(home.children, true)[0];
      assert(hit && home.worldToLocal(hit.point.clone()).y < 4.3, '烟道有至少约20cm的实体深度');
      apertureSamples++;
    }
    const mouth = home.getObjectByName('chimney-mouth');
    assert(mouth, '顶盖有连续空心砖口承托');
    const base = home.getObjectByName('chimney');
    const bounds = o => { o.geometry.computeBoundingBox(); return o.geometry.boundingBox.clone().applyMatrix4(o.matrix); };
    const b = bounds(base), m = bounds(mouth), c = bounds(cap), s = bounds(snow);
    assert(Math.abs(b.max.y - m.min.y) < 1e-6, '烟口底沿接触砖柱');
    assert(m.max.y > c.min.y && m.max.y - c.min.y < .015, '顶盖落在空心砖口');
    assert(s.min.y <= c.max.y && c.max.y - s.min.y < .005, '薄雪底沿接触顶盖');
    assert.equal(mouth.geometry, cap.geometry); assert.equal(cap.geometry, snow.geometry);
    assert.equal(mouth.material, base.material, '空心砖口复用石基材质');
    assert.equal(cap.material, home.getObjectByName('neighbour-roof').material, '顶盖复用木檐材质');
    const position = cap.geometry.attributes.position;
    // 每条边恰有两个面，环形几何封闭且法线有限。
    const edges = new Map(), key = i => [position.getX(i), position.getY(i), position.getZ(i)].map(x => x.toFixed(6)).join(',');
    const indices = cap.geometry.index?.array ?? Array.from({ length: position.count }, (_, i) => i);
    for (let i = 0; i < indices.length; i += 3) for (let side = 0; side < 3; side++) {
      const a = key(indices[i + side]), b = key(indices[i + (side + 1) % 3]);
      const edge = [a, b].sort().join('|'); edges.set(edge, (edges.get(edge) || 0) + 1);
    }
    assert([...edges.values()].every(count => count === 2), '环形砖口与雪沿均为闭合实体');
    assert(Array.from(cap.geometry.attributes.normal.array).every(Number.isFinite));
    supportSamples += 3;
  }
  neighbourhood.traverse(o => {
    if (o.isLight) lights++;
    if (!o.isMesh) return;
    meshes++; geometries.add(o.geometry); materials.add(o.material);
    if (!['neighbour-chimney-wisps', 'neighbour-timber-details', 'unlit-window', 'neighbour-door-evergreen', 'neighbour-chimney-flashing'].includes(o.name)) originalMaterials.add(o.material);
    triangles += (o.geometry.index?.count || o.geometry.attributes.position.count) / 3
      * (o.geometry.instanceCount || (o.isInstancedMesh ? o.count : 1));
    if (o.name === 'neighbour-door-evergreen') decorationTriangles += o.geometry.attributes.position.count / 3 * o.count;
  });
  assert.equal(homes.length, 3); assert.equal(lights, 0);
  assert.equal(decorationTriangles, 1224);
  const sillTriangles = homes.reduce((sum, home) => sum + home.getObjectByName('neighbour-crafted-details').userData.windowSillSupport.triangles, 0);
  assert.equal(sillTriangles, 180);
  const drainTriangles = homes.reduce((sum, home) => sum + home.getObjectByName('neighbour-crafted-details').userData.roofDrain.triangles, 0);
  assert.equal(drainTriangles, 1800);
  const flashingTriangles = homes.reduce((sum, home) => sum + home.getObjectByName('neighbour-crafted-details').userData.chimneyFlashing.triangles, 0);
  assert.equal(flashingTriangles, 288);
  const postboxTriangles = homes.reduce((sum, home) => sum + home.getObjectByName('neighbour-crafted-details').userData.postbox.triangles, 0);
  assert.equal(postboxTriangles, 324);
  assert(triangles - decorationTriangles - sillTriangles - drainTriangles - flashingTriangles - postboxTriangles < 20000 && meshes <= 113, '保持原邻居预算，枝束1224三角一批和窗台180三角与屋檐排水1800三角独立验证');
  assert.equal(originalMaterials.size, 15, '烟道、原墙体与门窗保持原15材质');
  assert(materials.size <= 20, '薄烟、三户合批木构和共享暗窗材质独立有界');
  console.log(JSON.stringify({ homes: homes.length, apertureSamples, supportSamples, triangles, meshes,
    geometries: geometries.size, materials: materials.size, lights }));
})().catch(error => { console.error(error); process.exitCode = 1; });
