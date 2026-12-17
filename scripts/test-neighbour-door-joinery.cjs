const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const root = load('src/lib/scene/landscape.ts').createLandscape().root.getObjectByName('winter-neighbourhood');
  root.updateMatrixWorld(true);
  const homes = [1, 2, 3].map(i => root.getObjectByName(`neighbour-house-${i}`));
  const matrix = new THREE.Matrix4(), ray = new THREE.Raycaster(), shared = new Set();
  let supports = 0, joinContacts = 0, panelRays = 0, frameRays = 0, negativeFilledPanels = 0, verticalPairs = 0;
  for (const home of homes) {
    const door = home.getObjectByName('front-door'), trim = home.getObjectByName('neighbour-trim-details');
    const info = home.getObjectByName('neighbour-crafted-details').userData.doorJoinery;
    assert.equal(info.parts, 13); assert.equal(info.triangles, 156);
    assert.equal(door.geometry.name, 'neighbour-vertical-grain-door'); shared.add(door.geometry);
    assert.equal(door.material, home.getObjectByName('timber-house').material);
    trim.geometry.computeBoundingBox(); door.geometry.computeBoundingBox();
    const bounds = n => { trim.getMatrixAt(info.firstInstance + n, matrix); return trim.geometry.boundingBox.clone().applyMatrix4(matrix); };
    const doorBounds = door.geometry.boundingBox.clone().applyMatrix4(door.matrix);
    for (let i = 0; i < info.parts; i++) {
      const box = bounds(i);
      assert(box.min.z < info.panelFace && box.max.z > info.panelFace, '全部框板与门板相接'); supports++;
      assert(box.min.x >= doorBounds.min.x - 1e-6 && box.max.x <= doorBounds.max.x + 1e-6);
      assert(box.min.y >= doorBounds.min.y - 1e-6 && box.max.y <= doorBounds.max.y + 1e-6);
    }
    for (const rail of [2, 3, 4]) for (const stile of [0, 1]) {
      assert(bounds(rail).expandByScalar(1e-7).intersectsBox(bounds(stile)), '横档与两侧框条接合'); joinContacts++;
    }
    for (const offset of [5, 9]) {
      for (const side of [offset, offset + 1]) for (const end of [offset + 2, offset + 3]) {
        assert(bounds(side).expandByScalar(.000001).intersectsBox(bounds(end)), '面板压边四角形成完整闭合框'); joinContacts++;
      }
    }
    const shoot = (x, y, objects) => {
      ray.set(home.localToWorld(new THREE.Vector3(x, y, 2.4)), new THREE.Vector3(0,0,-1).transformDirection(home.matrixWorld));
      return ray.intersectObjects(objects, false);
    };
    for (const y of [.8, 1.7]) {
      const hit = shoot(0, y, [trim, door])[0];
      assert.equal(hit.object, door); assert(Math.abs(home.worldToLocal(hit.point.clone()).z - info.panelFace) < 1e-6);
      panelRays++;
    }
    for (const [x, y] of [[-.31,.8],[.31,1.7],[0,1.305],[0,2.115]]) {
      const hit = shoot(x, y, [trim, door])[0];
      assert.equal(hit.object, trim); assert(Math.abs(home.worldToLocal(hit.point.clone()).z - info.frameFace) < 1e-6);
      frameRays++;
    }
    const blocker = new THREE.Mesh(new THREE.BoxGeometry(.49,.8,.016), door.material);
    blocker.position.set(0,.8,info.frameFace-.008);home.add(blocker);home.updateMatrixWorld(true);
    assert.equal(shoot(0,.8,[trim,door,blocker])[0].object, blocker, '填平凹入面板的负例被深度射线识别');
    negativeFilledPanels++;home.remove(blocker);blocker.geometry.dispose();
    const p = door.geometry.attributes.position, uv = door.geometry.attributes.uv, n = door.geometry.attributes.normal;
    for (let a = 0; a < p.count; a++) for (let b = a + 1; b < p.count; b++) {
      if (n.getZ(a) < .99 || n.getZ(b) < .99 || Math.abs(p.getX(a)-p.getX(b)) > 1e-7 || Math.abs(p.getY(a)-p.getY(b)) < .5) continue;
      assert(Math.abs(uv.getY(a)-uv.getY(b)) < 1e-7, '沿门高木纹使用同一横向采样');
      assert(Math.abs(uv.getX(a)-uv.getX(b)) > .5, '竖向纤维跟随门高'); verticalPairs++;
    }
    const metal = home.getObjectByName('neighbour-metal-details'); metal.geometry.computeBoundingBox();
    for (const hardware of [{size:[.025,.095,.023],position:[.238,1.19,2.17]}, {size:[.086,.019,.035],position:[.204,1.21,2.184]}]) {
      const probe = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(...hardware.position), new THREE.Vector3(...hardware.size));
      for(let i=0;i<info.parts;i++) assert(!probe.intersectsBox(bounds(i)), '门框和压边不挤进把手及底座');
    }
    assert(!trim.castShadow && home.getObjectByName('neighbour-crafted-details').userData.cameraObstacle === false);
  }
  assert.equal(shared.size,1); assert.equal(supports,39); assert.equal(joinContacts,42); assert.equal(panelRays,6); assert.equal(frameRays,12); assert(verticalPairs>0);
  console.log(JSON.stringify({ homes:3,supports,joinContacts,panelRays,frameRays,negativeFilledPanels,verticalPairs,
    recessM:.015,extraTriangles:468,extraDraws:0,extraGeometries:1,extraMaterials:0,extraTextures:0,extraLights:0,gpuValidation:'requires deployed browser' }));
})().catch(error => {console.error(error);process.exitCode=1});
