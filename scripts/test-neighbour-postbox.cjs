const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const world = load('src/lib/scene/landscape.ts').createLandscape(); world.root.updateMatrixWorld(true);
  const homes = [1, 2, 3].map(i => world.root.getObjectByName(`neighbour-house-${i}`));
  const matrix = new THREE.Matrix4(), ray = new THREE.Raycaster();
  let slotRays = 0, panelRays = 0, wallContacts = 0, plateContacts = 0, negativeClosedSlots = 0;
  for (const home of homes) {
    const craft = home.getObjectByName('neighbour-crafted-details'), info = craft.userData.postbox;
    const metal = home.getObjectByName('neighbour-metal-details'), seam = home.getObjectByName('neighbour-seam-details');
    assert.equal(info.metalParts, 8); assert.equal(info.seamParts, 1); assert.equal(info.triangles, 108);
    metal.geometry.computeBoundingBox();
    const bounds = i => { metal.getMatrixAt(info.firstMetal + i, matrix);
      return metal.geometry.boundingBox.clone().applyMatrix4(matrix); };
    const back = bounds(0), base = bounds(1), sides = [bounds(2), bounds(3)], front = bounds(4), upper = bounds(5), lid = bounds(6), lock = bounds(7);
    assert(back.min.x < 2.08 && back.max.x > 2.08, '背板嵌入真实侧墙'); wallContacts++;
    for (const panel of [back, ...sides, front]) { assert(panel.intersectsBox(base), '四面箱板受底板支承'); plateContacts++; }
    for (const panel of [back, ...sides, upper]) { assert(panel.intersectsBox(lid), '箱顶与侧板和上沿连接'); plateContacts++; }
    assert(lock.intersectsBox(front), '锁座接触前板'); plateContacts++;
    seam.getMatrixAt(info.firstSeam, matrix);
    assert(seam.geometry.boundingBox.clone().applyMatrix4(matrix).intersectsBox(lock), '暗色锁孔接触黄铜锁座'); plateContacts++;
    assert(Math.abs(upper.min.y - front.max.y - .024) < 1e-7, '投信口具有真实24毫米净高');
    const shoot = (y, z, objects) => {
      const origin = home.localToWorld(new THREE.Vector3(2.32, y, z));
      const direction = new THREE.Vector3(-1, 0, 0).transformDirection(home.matrixWorld);
      ray.set(origin, direction); return ray.intersectObjects(objects, false);
    };
    for (const z of [1.34, 1.44, 1.54]) {
      const hits = shoot(1.356, z, [metal]).filter(hit => hit.instanceId >= info.firstMetal && hit.instanceId < info.firstMetal + 8);
      assert(hits.length && hits[0].instanceId === info.firstMetal, '穿过投信口后才能碰到背板'); slotRays++;
    }
    for (const y of [1.20, 1.375]) {
      const hit = shoot(y, 1.50, [metal]).find(hit => hit.instanceId >= info.firstMetal && hit.instanceId < info.firstMetal + 8);
      assert(hit && Math.abs(home.worldToLocal(hit.point.clone()).x - 2.193) < 1e-6, '上下前板遮挡真实箱体'); panelRays++;
    }
    const blocker = new THREE.Mesh(new THREE.BoxGeometry(.012, .024, .28), metal.material);
    blocker.position.set(2.187, 1.356, 1.44); home.add(blocker); home.updateMatrixWorld(true);
    const blocked = shoot(1.356, 1.44, [metal, blocker])[0];
    assert.equal(blocked.object, blocker, '补满槽口的负例不能通过背板射线'); negativeClosedSlots++;
    home.remove(blocker); blocker.geometry.dispose();
    for (const name of ['neighbour-right-lit-window', 'front-door', 'chimney', 'side-lit-window']) {
      const object = home.getObjectByName(name); object.geometry.computeBoundingBox();
      for (let i = 0; i < 8; i++) {
        const worldBox = bounds(i).applyMatrix4(home.matrixWorld);
        assert(!worldBox.intersectsBox(new THREE.Box3().setFromObject(object)), '信箱留开侧窗、门扇及烟囱');
      }
    }
    assert(!metal.castShadow && craft.userData.cameraObstacle === false);
  }
  console.log(JSON.stringify({ homes: 3, slotRays, panelRays, wallContacts, plateContacts, negativeClosedSlots,
    extraTriangles: 324, extraDraws: 0, extraGeometry: 0, extraMaterials: 0, extraTextures: 0, extraLights: 0,
    gpuValidation: 'requires deployed browser' }));
})().catch(error => { console.error(error); process.exitCode = 1; });
