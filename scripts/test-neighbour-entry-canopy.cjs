const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader(), world = load('src/lib/scene/landscape.ts').createLandscape(); world.root.updateMatrixWorld(true);
  const homes = world.root.getObjectByName('winter-neighbourhood').children.filter(o => o.name.startsWith('neighbour-house-'));
  assert.equal(homes.filter(h => h.getObjectByName('neighbour-entry-canopy')).length, 1, '三户保留不同入口轮廓');
  const home = homes[1], canopy = home.getObjectByName('neighbour-entry-canopy'), frame = canopy.getObjectByName('entry-canopy-timber-frame'), snow = canopy.getObjectByName('entry-canopy-closed-snow');
  assert(canopy.userData.cameraObstacle === false); assert.equal(frame.count, 12); assert.equal(snow.count, 2);
  assert.equal(frame.geometry, snow.geometry); assert.equal(frame.material, home.getObjectByName('neighbour-roof').material);
  assert.equal(snow.material, home.getObjectByName('neighbour-roof-snow').material);
  const localBounds = (mesh, matrix) => mesh.geometry.boundingBox.clone().applyMatrix4(matrix);
  frame.geometry.computeBoundingBox(); const m = new THREE.Matrix4(), step = home.getObjectByName('doorstep');
  const top = step.position.y + step.scale.y / 2; let contactSamples = 0;
  for (let i = 0; i < 2; i++) {
    frame.getMatrixAt(i, m); const b = localBounds(frame, m);
    assert(Math.abs(b.min.y - top) < 1e-7, '两根立柱实际落在石踏步顶面');
    assert(b.min.x > -.61 && b.max.x < .61 && b.min.z > 2.03 && b.max.z < 2.75, '柱脚完整落在踏步上'); contactSamples++;
  }
  const door = home.getObjectByName('front-door'); const doorTop = door.position.y + door.scale.y / 2;
  const slope = Math.atan2(.2, .6); const points = [-.48,-.38,-.18]; let roofContacts = 0;
  for (let side = 0; side < 2; side++) {
    snow.getMatrixAt(side, m); const cap = localBounds(snow, m);
    assert(cap.min.y > doorTop + .1, '雪棚不挡门扇上沿'); assert(cap.min.z > 2.09 && cap.max.x < .64 && cap.min.x > -.64, '檐口避开前窗和墙面');
    const probe = new THREE.Mesh(snow.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); probe.matrixAutoUpdate = false; probe.matrix.copy(m); probe.updateMatrixWorld(true);
    frame.getMatrixAt(side === 0 ? 6 : 8, m); const rafter = new THREE.Mesh(frame.geometry, probe.material); rafter.matrixAutoUpdate = false; rafter.matrix.copy(m); rafter.updateMatrixWorld(true);
    for (const x of points) {
      const sign = side === 0 ? 1 : -1, ray = new THREE.Raycaster(new THREE.Vector3(x * sign, 3, 2.16), new THREE.Vector3(0,-1,0));
      const capHits = ray.intersectObject(probe), timberHits = ray.intersectObject(rafter);
      assert.equal(capHits.length, 2); assert.equal(timberHits.length, 2);
      assert(Math.abs(capHits[1].point.y - timberHits[0].point.y) < 1e-6, '雪板底面沿斜坡接触真实椽条'); roofContacts++;
    }
  }
  assert(frame.material.transparent === false && snow.material.transparent === false);
  canopy.traverse(o => { assert(!o.isLight); if (o.isMesh) assert(!o.castShadow); });
  console.log(JSON.stringify({ housesWithCanopy: 1, meshes: 2, triangles: 168, sharedGeometries: 1, newMaterials: 0, realtimeLights: 0, postContacts: contactSamples, snowRafterContacts: roofContacts }));
})().catch(error => { console.error(error); process.exitCode = 1; });
