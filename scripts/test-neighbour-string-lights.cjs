const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const { createHash } = require('node:crypto');
const baseline = require('./fixtures/neighbour-string-lights-baseline.json');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const root = load('src/lib/scene/landscape.ts').createLandscape().root.getObjectByName('winter-neighbourhood');
  root.updateMatrixWorld(true);
  const bulbs = root.getObjectByName('neighbour-eave-light-bulbs');
  assert(bulbs?.isInstancedMesh, '三户檐下小灯泡使用一个实例批次');
  assert.equal(bulbs.count, 72);
  assert.equal(bulbs.material.type, 'MeshBasicMaterial');
  assert(!bulbs.material.transparent && !bulbs.castShadow && !bulbs.userData.cameraObstacle);
  assert(!bulbs.material.map, '小灯泡不增加贴图');
  const sphere = bulbs.geometry, p = sphere.attributes.position;
  assert.equal(sphere.parameters.radius, .017);
  assert.equal(sphere.index.count / 3, 48);
  assert(Array.from(p.array).every(Number.isFinite));
  const matrix = new THREE.Matrix4(), ray = new THREE.Raycaster();
  let supportContacts = 0, socketContacts = 0, wireContacts = 0, cableJoins = 0, detachedNegatives = 0, clearWindows = 0;
  const double = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  for (let n = 1; n <= 3; n++) {
    const house = root.getObjectByName(`neighbour-house-${n}`), craft = house.getObjectByName('neighbour-crafted-details');
    const info = craft.userData.stringLights;
    assert(info && info.bulbs.length === 24 && info.pins.length === 5);
    const trim = house.getObjectByName('neighbour-trim-details'), metal = house.getObjectByName('neighbour-metal-details');
    for (const [kind, batch] of [['trim', trim], ['metal', metal]]) {
      const before = baseline[n - 1][kind], data = batch.instanceMatrix.array.subarray(0, before.count * 16);
      assert.equal(createHash('sha256').update(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)).digest('hex'), before.matrixSHA, '原全部窗套/五金/门灯实例逐字节保持');
      assert.equal(info[kind === 'trim' ? 'firstTrim' : 'firstMetal'], before.count);
      assert.equal(batch.count, before.count + (kind === 'trim' ? 32 : 34));
    }
    const fascia = [6, 7].map(i => {
      const mesh = new THREE.Mesh(trim.geometry, trim.material), m = new THREE.Matrix4(); trim.getMatrixAt(i, m);
      mesh.matrixAutoUpdate = false; mesh.matrix.copy(house.matrixWorld).multiply(m); mesh.updateMatrixWorld(true); return mesh;
    });
    const cables = Array.from({ length: 32 }, (_, i) => {
      const mesh = new THREE.Mesh(trim.geometry, double), m = new THREE.Matrix4(); trim.getMatrixAt(info.firstTrim + i, m);
      mesh.matrixAutoUpdate = false; mesh.matrix.copy(m); mesh.updateMatrixWorld(true); return mesh;
    });
    for (let i = 0; i < cables.length - 1; i++) {
      const a = new THREE.Vector3(.5, 0, 0).applyMatrix4(cables[i].matrix), b = new THREE.Vector3(-.5, 0, 0).applyMatrix4(cables[i + 1].matrix);
      assert(a.distanceTo(b) < .00201, '所有线缆端部以2mm搭接保持连续'); cableJoins++;
    }
    for (const pin of info.pins) {
      const point = house.localToWorld(new THREE.Vector3(pin[0], pin[1] + .084, 2.547));
      const direction = new THREE.Vector3(0, 0, -1).transformDirection(house.matrixWorld);
      ray.set(point, direction); const hit = ray.intersectObjects(fascia)[0];
      assert(hit && Math.abs(hit.distance / house.scale.x - .0075) < 1e-5, '挂钩顶端嵌入真实斜檐前面'); supportContacts++;
      ray.set(point.clone().add(new THREE.Vector3(0, -.05 * house.scale.x, 0)), direction);
      assert.equal(ray.intersectObjects(fascia).length, 0, '向下脱离5cm的挂钩无法承托'); detachedNegatives++;
    }
    for (let i = 0; i < info.bulbs.length; i++) {
      const local = new THREE.Vector3(...info.bulbs[i]), index = (n - 1) * 24 + i;
      bulbs.getMatrixAt(index, matrix);
      const actual = new THREE.Vector3().setFromMatrixPosition(matrix);
      assert(actual.distanceTo(house.localToWorld(local.clone())) < 1e-5, '实际灯泡实例与三户旋转缩放一致');
      const m = new THREE.Matrix4(); metal.getMatrixAt(info.firstSocket + i, m); metal.geometry.computeBoundingBox();
      const socket = metal.geometry.boundingBox.clone().applyMatrix4(m);
      assert(socket.containsPoint(local.clone().add(new THREE.Vector3(0, .017, 0))), '灯泡顶端嵌入灯座'); socketContacts++;
      ray.set(new THREE.Vector3(local.x, local.y + .131, local.z), new THREE.Vector3(0, -1, 0));
      const wires = ray.intersectObjects(cables);
      assert(wires.length >= 2 && wires[0].point.y >= socket.min.y && wires[wires.length - 1].point.y <= socket.max.y, '实际线缆前后表面接触灯座顶部'); wireContacts++;
      assert(!socket.containsPoint(local.clone().add(new THREE.Vector3(0, .017 - .05, 0))), '下移5cm灯泡离开灯座'); detachedNegatives++;
      for (const name of ['lit-window','unlit-window','attic-window','front-door']) for (const window of house.children.filter(o => o.name === name)) {
        window.geometry.computeBoundingBox(); const b = window.geometry.boundingBox.clone().applyMatrix4(window.matrix);
        assert(!b.intersectsSphere(new THREE.Sphere(local, .017)), '灯泡留开实际门窗'); clearWindows++;
      }
    }
    assert.equal(info.extraFrameTriangles, 792);
  }
  assert.equal(supportContacts, 15); assert.equal(socketContacts, 72);
  assert(!root.children.some(o => o.isLight));
  assert.equal(wireContacts, 72); double.dispose();
  console.log(JSON.stringify({ houses: 3, bulbs: 72, supportContacts, socketContacts, wireContacts, cableJoins, detachedNegatives, clearWindows,
    extraTriangles: 5832, extraDraws: 1, extraGeometries: 1, extraMaterials: 1, extraTextures: 0, extraLights: 0 }));
})().catch(e => { console.error(e); process.exitCode = 1; });
