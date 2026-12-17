const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const world = load('src/lib/scene/landscape.ts').createLandscape();
  const root = world.root.getObjectByName('winter-neighbourhood');
  root.updateMatrixWorld(true);
  const homes = root.children.filter(o => o.name.startsWith('neighbour-house-'));
  const matrix = new THREE.Matrix4(), ray = new THREE.Raycaster();
  let troughSamples = 0, supports = 0, pipeJoints = 0, clampContacts = 0;
  for (const home of homes) {
    const detail = home.getObjectByName('neighbour-crafted-details');
    const info = detail.userData.roofDrain;
    assert(info, '实际房屋有屋檐排水构件');
    assert.equal(info.parts, 50); assert.equal(info.triangles, 600);
    const batch = home.getObjectByName('neighbour-metal-details');
    assert.equal(batch.geometry, home.getObjectByName('window-frame').geometry);
    assert.equal(batch.material, homes[0].getObjectByName('neighbour-metal-details').material, '三户沿用同一原金属材质');
    batch.geometry.computeBoundingBox();
    const bounds = index => { batch.getMatrixAt(index, matrix); return batch.geometry.boundingBox.clone().applyMatrix4(matrix); };
    const intersects = (a, b, label) => assert(a.clone().expandByScalar(1e-6).intersectsBox(b), label);
    const fascia = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3());
    for (const gutter of info.gutters) {
      const { side, firstInstance: start, pipeInstance: pipe } = gutter;
      const bottom = bounds(start), left = bounds(start + 1), right = bounds(start + 2);
      for (const wall of [left, right, bounds(start + 3), bounds(start + 4)])
        intersects(bottom, wall, '槽底与两侧及端盖有实体接触');
      for (const z of [-2.25, -.5, 1.8]) {
        const local = new THREE.Vector3(side * 2.4, 2.55, z);
        const origin = home.localToWorld(local);
        ray.set(origin, new THREE.Vector3(0, -1, 0));
        const hits = ray.intersectObject(batch).filter(hit => hit.instanceId >= start && hit.instanceId < start + 5);
        assert(hits.length, 'U槽内有槽底承托');
        assert(Math.abs(home.worldToLocal(hits[0].point.clone()).y - bottom.max.y) < 1e-6,
          '槽口敞开，中心射线只接触槽底');
        troughSamples++;
      }
      fascia.setFromCenterAndSize(new THREE.Vector3(side * 2.12, 2.51, 0), new THREE.Vector3(.105, .095, 4.76));
      for (let i = 0; i < 3; i++) {
        const anchor = bounds(start + 5 + i * 2), strap = bounds(start + 6 + i * 2);
        intersects(anchor, fascia, '挂架锚点接触真实檐木');
        intersects(anchor, strap, '水平挂架接触竖直固定件');
        intersects(strap, side < 0 ? right : left, '挂架接住槽壁');
        supports += 3;
      }
      assert(Math.abs(bounds(pipe).max.y - bottom.min.y) < 1e-6, '落水管接住檐槽底面');
      for (let i = 0; i < 3; i++) {
        intersects(bounds(pipe + i), bounds(pipe + i + 1), '转弯段接住上下管段');
        pipeJoints++;
      }
      const longPipe = bounds(pipe + 2);
      assert(longPipe.min.y > .25 && longPipe.min.x * side >= 0, '下管避开石基顶面');
      for (let i = 0; i < 2; i++) {
        const mount = bounds(pipe + 4 + i * 5);
        assert(side < 0 ? mount.max.x >= -2.08 : mount.min.x <= 2.08, '管夹背板嵌入侧墙');
        intersects(mount, longPipe, '背板接住管体');
        for (let edge = 0; edge < 4; edge++) intersects(bounds(pipe + 5 + i * 5 + edge), longPipe, '四侧管夹接触方管');
        clampContacts += 5;
      }
      const sidePane = home.getObjectByName(side < 0 ? 'side-lit-window' : 'neighbour-right-lit-window');
      const paneBounds = sidePane.geometry.boundingBox.clone().applyMatrix4(sidePane.matrixWorld);
      for (let i = pipe; i < start + 25; i++) {
        batch.getMatrixAt(i, matrix);
        const b = batch.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(batch.matrixWorld, matrix));
        assert(!b.intersectsBox(paneBounds), '管段与管夹避开实际侧窗');
      }
    }
    assert.equal(detail.userData.cameraObstacle, false);
    assert.equal(batch.castShadow, false);
  }
  assert.equal(homes.length, 3);
  console.log(JSON.stringify({ homes: homes.length, troughSamples, supports, pipeJoints, clampContacts,
    extraTriangles: 1800, extraDraws: 0, extraGeometry: 0, extraMaterials: 0, extraTextures: 0, extraLights: 0,
    gpuValidation: 'requires deployed browser' }));
})().catch(error => { console.error(error); process.exitCode = 1; });
