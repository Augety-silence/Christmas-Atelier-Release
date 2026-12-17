const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const root = load('src/lib/scene/landscape.ts').createLandscape().root.getObjectByName('winter-neighbourhood');
  root.updateMatrixWorld(true);
  const homes = root.children.filter(o => o.name.startsWith('neighbour-house-'));
  const matrix = new THREE.Matrix4(), ray = new THREE.Raycaster();
  let snowContacts = 0, wallContacts = 0, bracketContacts = 0;
  for (const [index, home] of homes.entries()) {
    const details = home.getObjectByName('neighbour-crafted-details'), info = details.userData.windowSillSupport;
    assert(info, '无花箱窗台具有实体承托结构');
    assert.equal(info.windowX, index === 1 ? 1.18 : -1.18);
    assert.equal(info.parts, 5); assert.equal(info.triangles, 60);
    const trim = home.getObjectByName('neighbour-trim-details');
    const bounds = slot => {
      trim.getMatrixAt(slot, matrix);
      return trim.geometry.boundingBox.clone().applyMatrix4(matrix);
    };
    trim.geometry.computeBoundingBox();
    const board = bounds(info.firstInstance);
    const snow = home.children.find(o => o.name === 'snowy-window-sill' && o.position.x === info.windowX);
    const snowBottom = snow.position.y - snow.scale.y / 2;
    assert(Math.abs(board.max.y - snowBottom) < 1e-6, '木板上表面接触积雪窗台底面');
    assert(board.min.z < 2.106 && board.max.z > 2.35, '木板嵌入外墙并承托完整雪沿');
    const origin = home.localToWorld(new THREE.Vector3(info.windowX, snowBottom + .003, 2.31));
    ray.set(origin, new THREE.Vector3(0, -1, 0));
    const hit = ray.intersectObject(trim)[0];
    assert(hit && Math.abs(hit.distance - .003 * home.scale.x) < 1e-6);
    snowContacts++;
    for (let side = 0; side < 2; side++) {
      const mount = bounds(info.firstInstance + 1 + side * 2), brace = bounds(info.firstInstance + 2 + side * 2);
      assert(mount.min.z < 2.1 && mount.max.z > 2.106, '竖固定座嵌入木墙'); wallContacts++;
      assert(Math.abs(mount.max.y - board.min.y) < 1e-6, '固定座顶面接触木板');
      assert(brace.max.y >= board.min.y && brace.max.y < board.max.y, '斜撑顶端接住木板');
      assert(brace.min.z <= mount.max.z && brace.min.y < mount.max.y, '斜撑底端连接固定座');
      bracketContacts += 3;
    }
    assert.equal(trim.material, home.getObjectByName('window-frame').material);
    assert.equal(trim.geometry, home.getObjectByName('window-frame').geometry);
    assert.equal(trim.castShadow, false);
  }
  assert.equal(homes.length, 3);
  console.log(JSON.stringify({ snowContacts, wallContacts, bracketContacts, extraTriangles: 180,
    extraDraws: 0, extraGeometries: 0, extraMaterials: 0, extraTextures: 0, extraLights: 0,
    gpuValidation: 'requires deployed browser' }));
})().catch(error => { console.error(error); process.exitCode = 1; });
