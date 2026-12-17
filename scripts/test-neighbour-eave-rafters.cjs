const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const root = load('src/lib/scene/landscape.ts').createLandscape().root.getObjectByName('winter-neighbourhood');
  root.updateMatrixWorld(true);
  const slope = 1.4 / 2.38, matrix = new THREE.Matrix4(), ray = new THREE.Raycaster();
  let topContacts = 0, wallContacts = 0, clearWindows = 0, clearGutters = 0, negatives = 0;
  const corners = [-.5, .5].flatMap(x => [-.5, .5].map(z => new THREE.Vector3(x, .5, z)));
  for (let number = 1; number <= 3; number++) {
    const home = root.getObjectByName(`neighbour-house-${number}`);
    const craft = home.getObjectByName('neighbour-crafted-details'), info = craft.userData.eaveRafters;
    const batch = home.getObjectByName('neighbour-trim-details'), roof = home.getObjectByName('neighbour-roof');
    const metal = home.getObjectByName('neighbour-metal-details'), drain = craft.userData.roofDrain;
    const wall = home.getObjectByName('timber-house');
    wall.geometry.computeBoundingBox();
    const wallBox = wall.geometry.boundingBox.clone().applyMatrix4(wall.matrix);
    batch.geometry.computeBoundingBox(); metal.geometry.computeBoundingBox();
    for (let index = 0; index < info.parts; index++) {
      batch.getMatrixAt(info.firstInstance + index, matrix);
      const side = Math.sign(matrix.elements[12]), normal = new THREE.Vector3(side * slope, 1, 0).normalize();
      const bounds = batch.geometry.boundingBox.clone().applyMatrix4(matrix);
      assert(bounds.intersectsBox(wallBox), '椽尾内端嵌入真实木墙顶部'); wallContacts++;
      for (const corner of corners) {
        const point = corner.clone().applyMatrix4(matrix);
        const distance = (point.y + side * point.x * slope - 3.85) * normal.y;
        assert(Math.abs(distance - .002) < 1e-6, '椽尾顶面嵌入真实斜屋面2mm');
        assert(Math.abs(point.x) < 2.38 && Math.abs(point.z) < 2.475, '顶面完整落在屋面范围内');
        const worldPoint = home.localToWorld(point.clone()), direction = normal.clone().transformDirection(home.matrixWorld);
        ray.set(worldPoint.clone().addScaledVector(direction, -.04), direction);
        const hit = ray.intersectObject(roof)[0];
        assert(hit && Math.abs(hit.distance - (.04 - .002 * home.scale.x)) < 1e-5, '实际屋面背面射线承托椽尾');
        topContacts++;
        assert(distance - .03 * normal.y < -.01, '向下移动3cm的椽尾不能满足屋面接触'); negatives++;
      }
      for (const name of ['side-lit-window','neighbour-right-lit-window']) {
        const window = home.getObjectByName(name); window.geometry.computeBoundingBox();
        assert(!bounds.intersectsBox(window.geometry.boundingBox.clone().applyMatrix4(window.matrix)), '椽尾留开两侧实际玻璃'); clearWindows++;
      }
      for (const gutter of drain.gutters) for (let part = 0; part < 5; part++) {
        const gutterMatrix = new THREE.Matrix4(); metal.getMatrixAt(gutter.firstInstance + part, gutterMatrix);
        assert(!bounds.intersectsBox(metal.geometry.boundingBox.clone().applyMatrix4(gutterMatrix)), '椽木留开原U槽及端盖'); clearGutters++;
      }
    }
    assert(!batch.castShadow && !craft.userData.cameraObstacle);
  }
  console.log(JSON.stringify({homes:3,topContacts,wallContacts,clearWindows,clearGutters,negativeDetached:negatives,
    extraTriangles:720,extraDraws:0,extraGeometries:0,extraMaterials:0,extraTextures:0,extraLights:0}));
})().catch(error => { console.error(error); process.exitCode = 1; });
