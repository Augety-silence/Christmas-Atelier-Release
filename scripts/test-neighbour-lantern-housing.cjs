const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const { createHash } = require('node:crypto');
const baseline = require('./fixtures/neighbour-lantern-baseline.json');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const root = load('src/lib/scene/landscape.ts').createLandscape().root.getObjectByName('winter-neighbourhood');
  root.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(), matrix = new THREE.Matrix4();
  let wallContacts = 0, frameContacts = 0, roofContacts = 0, armContacts = 0, negatives = 0, clearWindows = 0;
  for (let n = 1; n <= 3; n++) {
    const house = root.getObjectByName(`neighbour-house-${n}`);
    const craft = house.getObjectByName('neighbour-crafted-details'), spec = craft.userData.lanternHousing;
    assert(spec, '门灯实际四角框、雨帽和支架元数据存在');
    const batch = house.getObjectByName('neighbour-metal-details'), wall = house.getObjectByName('timber-house');
    assert.equal(spec.parts, 12);
    assert.equal(spec.extraTriangles, 60);
    const original = baseline[n - 1], data = batch.instanceMatrix.array;
    const sha = a => createHash('sha256').update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)).digest('hex');
    assert.equal(spec.firstInstance, original.first);
    const stringLights = craft.userData.stringLights;
    assert.equal(batch.count, original.count + 5 + (stringLights ? 34 : 0));
    if (stringLights) assert.equal(stringLights.firstMetal, original.count + 5);
    assert.equal(sha(data.subarray(0, spec.firstInstance * 16)), original.before, '原金属门窗五金逐字节保持');
    assert.equal(sha(data.subarray((spec.firstInstance + spec.parts) * 16, (original.count + 5) * 16)), original.after, '原窗撑、雨槽与信箱逐字节保持');
    assert.equal(sha(house.getObjectByName('neighbour-window-details').instanceMatrix.array), original.window, '暖灯芯原位置和大小保持');
    for (const [key, attr] of Object.entries(batch.geometry.attributes)) assert.equal(sha(attr.array), original.geometry[key]);
    const transforms = Array.from({ length: spec.parts }, (_, i) => {
      const m = new THREE.Matrix4(); batch.getMatrixAt(spec.firstInstance + i, m); return m;
    });
    batch.geometry.computeBoundingBox();
    const boxes = transforms.map(m => batch.geometry.boundingBox.clone().applyMatrix4(m));
    const touch = (a, b) => boxes[a].clone().expandByScalar(1e-6).intersectsBox(boxes[b]);
    const front = house.localToWorld(new THREE.Vector3(spec.x, 1.93, boxes[0].max.z));
    const inward = new THREE.Vector3(0, 0, -1).transformDirection(house.matrixWorld);
    ray.set(front, inward); const hit = ray.intersectObject(wall)[0];
    assert(hit && Math.abs(hit.distance / house.scale.x - .032) < 1e-5, '支架背板嵌入真实木墙4mm'); wallContacts++;
    assert(boxes[0].min.z + .05 > 2.1, '离墙5cm的背板不能满足承托'); negatives++;
    assert(touch(0, 1) && touch(1, 8) && touch(8, 11), '墙板、挑架、吊杆和屋脊连续'); armContacts += 3;
    for (const i of [4, 5, 6, 7]) {
      assert(touch(i, 2) && touch(i, 3), '四角立柱都接触上下框'); frameContacts += 2;
      const detached = boxes[i].clone().translate(new THREE.Vector3(0, .05, 0));
      assert(!detached.intersectsBox(boxes[2]), '抬高5cm的立柱离开下框'); negatives++;
    }
    const glass = house.getObjectByName('neighbour-window-details');
    assert.equal(glass.material.name, 'neighbour-lantern-amber-glass');
    assert.equal(glass.material.map, null, '灯芯不使用窗帘颜色图');
    assert.equal(glass.material.emissiveMap, null, '灯芯不使用窗帘发光图');
    assert(!glass.material.transparent && glass.material.depthWrite && glass.material.depthTest, '暖玻璃保留原不透明单次绘制');
    assert.equal(glass.material, root.getObjectByName('neighbour-house-1').getObjectByName('neighbour-window-details').material, '三户只共享一件灯芯材质');
    assert.notEqual(glass.material, house.getObjectByName('neighbour-right-lit-window').material, '侧窗继续使用原帘幕');
    const g = new THREE.Matrix4(); glass.getMatrixAt(0, g);
    assert.equal(g.elements[13], Math.fround(1.744));
    for (const i of [9, 10]) {
      assert(Math.abs(transforms[i].elements[1]) > .02, '雨帽有真实双坡倾斜');
      assert(touch(i, 3) && touch(i, 11), '两坡金属雨帽接合原上框与屋脊'); roofContacts += 2;
      const side = Math.sign(transforms[i].elements[12] - spec.x);
      const edge = new THREE.Vector3(side * .5, -.5, 0).applyMatrix4(transforms[i]);
      const cap = new THREE.Mesh(batch.geometry, batch.material);
      cap.matrixAutoUpdate = false; cap.matrix.copy(transforms[3]); cap.updateMatrixWorld(true);
      ray.set(edge.clone().add(new THREE.Vector3(0, .1, 0)), new THREE.Vector3(0, -1, 0));
      const support = ray.intersectObject(cap)[0];
      assert(support && support.point.y - edge.y > .001 && support.point.y - edge.y < .004, '实际下檐底面搭入原上框1至4mm');
      assert(edge.y + .05 > support.point.y + .04, '抬高5cm下檐不再接合真实上框'); negatives++;
      const detached = boxes[i].clone().translate(new THREE.Vector3(0, .05, 0));
      assert(!detached.intersectsBox(boxes[3]), '抬高5cm雨帽离开上框'); negatives++;
    }
    for (const name of ['window-frame', 'front-door']) for (const pane of house.children.filter(o => o.name === name)) {
      pane.geometry.computeBoundingBox();
      const bounds = pane.geometry.boundingBox.clone().applyMatrix4(pane.matrix);
      for (const b of boxes) assert(!b.intersectsBox(bounds), '灯具完整留开实际门窗'); clearWindows++;
    }
    assert.equal(batch.geometry, house.getObjectByName('neighbour-trim-details').geometry, '沿用原单位盒体');
    assert.equal(batch.material, root.getObjectByName('neighbour-house-1').getObjectByName('neighbour-metal-details').material);
    assert(!batch.castShadow && !craft.userData.cameraObstacle);
  }
  assert.equal(wallContacts, 3); assert.equal(frameContacts, 24); assert.equal(roofContacts, 12);
  console.log(JSON.stringify({ homes: 3, wallContacts, frameContacts, roofContacts, armContacts, negatives, clearWindows,
    extraTriangles: 180, extraDraws: 0, extraGeometries: 0, extraMaterials: 1, extraTextures: 0, extraLights: 0 }));
})().catch(e => { console.error(e); process.exitCode = 1; });
