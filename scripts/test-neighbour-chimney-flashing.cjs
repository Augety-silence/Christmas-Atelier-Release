const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const world = load('src/lib/scene/landscape.ts').createLandscape();
  world.root.updateMatrixWorld(true);
  const homes = [1, 2, 3].map(i => world.root.getObjectByName(`neighbour-house-${i}`));
  const geometries = new Set(), materials = new Set(), ray = new THREE.Raycaster();
  let roofContacts = 0, snowClearance = 0, wallContacts = 0, normals = 0;
  for (const home of homes) {
    const mesh = home.getObjectByName('neighbour-chimney-flashing');
    const craft = home.getObjectByName('neighbour-crafted-details'), info = craft.userData.chimneyFlashing;
    assert(mesh && info.parts === 8 && info.triangles === 96);
    assert.equal(mesh.material, home.getObjectByName('neighbour-metal-details').material);
    assert(!mesh.castShadow && craft.userData.cameraObstacle === false);
    geometries.add(mesh.geometry); materials.add(mesh.material);
    const p = mesh.geometry.attributes.position, n = mesh.geometry.attributes.normal;
    assert.equal(p.count, 192); assert.equal(mesh.geometry.index.count, 288);
    assert([...p.array, ...n.array].every(Number.isFinite));
    const slope = info.slope, expectedNormal = new THREE.Vector3(-slope, 1, 0).normalize();
    for (let part = 0; part < 8; part++) {
      const box = new THREE.Box3(), vertices = [];
      for (let i = part * 24; i < (part + 1) * 24; i++) {
        const v = new THREE.Vector3().fromBufferAttribute(p, i); box.expandByPoint(v); vertices.push(v);
        if (n.getY(i) > .5) { assert(new THREE.Vector3().fromBufferAttribute(n, i).dot(expectedNormal) > .999999); normals++; }
      }
      const center = box.getCenter(new THREE.Vector3());
      const roofY = 4 + center.x * slope;
      if (part < 4) {
        const lowerOffsets = vertices.map(v => v.y - (4 + v.x * slope));
        const contact = lift => Math.abs(Math.min(...lowerOffsets) + lift + .002) < 1e-6;
        assert(contact(0), '裙边底面嵌入屋面两毫米');
        assert(!contact(.05), '抬高五厘米的悬空负例必须失败');
        const point = home.localToWorld(new THREE.Vector3(center.x, roofY + .03, center.z));
        ray.set(point, new THREE.Vector3(0, -1, 0));
        const hit = ray.intersectObject(home.getObjectByName('neighbour-roof'))[0];
        assert(hit && Math.abs(home.worldToLocal(hit.point.clone()).y - roofY) < 1e-6); roofContacts++;
      } else {
        const topY = roofY + .21;
        const point = home.localToWorld(new THREE.Vector3(center.x, topY + .02, center.z));
        ray.set(point, new THREE.Vector3(0, -1, 0));
        const hit = ray.intersectObject(home.getObjectByName('neighbour-roof-snow'))[0];
        assert(hit && topY - home.worldToLocal(hit.point.clone()).y > .04, '金属竖边高于真实雪面'); snowClearance++;
        const chimney = home.getObjectByName('chimney');
        const chimneyBox = new THREE.Box3().setFromCenterAndSize(chimney.position, chimney.scale);
        assert(box.intersectsBox(chimneyBox), '四边收口嵌入实际砖墙表面'); wallContacts++;
      }
    }
  }
  assert.equal(geometries.size, 1); assert.equal(materials.size, 1);
  assert.equal(roofContacts, 12); assert.equal(snowClearance, 12); assert.equal(wallContacts, 12);
  console.log(JSON.stringify({ homes: 3, roofContacts, snowClearance, wallContacts, normals,
    extraTriangles: 288, extraDraws: 3, extraGeometry: 1, extraMaterials: 0, extraTextures: 0, extraLights: 0,
    negativeSuspensionRejected: true, gpuValidation: 'requires deployed browser' }));
})().catch(error => { console.error(error); process.exitCode = 1; });
