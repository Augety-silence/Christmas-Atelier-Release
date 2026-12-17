const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const world = load('src/lib/scene/landscape.ts').createLandscape();
  world.root.updateMatrixWorld(true);
  const { cameraObstacleBoxes, constrainCameraMove } = load('src/lib/scene/CameraCollision.ts');
  const { roofCollisionBounds } = load('src/lib/scene/exterior/RoofCollisionBounds.ts');
  const hash = geometry => crypto.createHash('sha256').update(Buffer.from(geometry.attributes.position.array.buffer))
    .update(Buffer.from(geometry.attributes.normal.array.buffer)).update(geometry.index ? Buffer.from(geometry.index.array.buffer) : Buffer.alloc(0)).digest('hex');
  const coverage = []; let triangleSamples = 0;
  for (let id = 1; id <= 3; id++) for (const name of ['neighbour-roof', 'neighbour-roof-snow']) {
    const home = world.root.getObjectByName(`neighbour-house-${id}`), mesh = home.getObjectByName(name);
    const geometry = mesh.geometry, before = hash(geometry), boxes = roofCollisionBounds(geometry);
    assert.equal(hash(geometry), before, '碰撞条带不修改几何位置、法线或拓扑');
    assert(boxes.length > 1 && boxes.length <= 12, '每块屋顶最多12条紧致盒');
    const union = boxes.reduce((bounds, box) => bounds.union(box), new THREE.Box3());
    assert(union.min.distanceTo(geometry.boundingBox.min) < 1e-8);
    assert(union.max.distanceTo(geometry.boundingBox.max) < 1e-8);
    const p = geometry.attributes.position, indices = geometry.index;
    const vertexCount = indices?.count ?? p.count;
    for (let triangle = 0; triangle < vertexCount; triangle += 3) {
      const vertices = [0, 1, 2].map(offset => new THREE.Vector3().fromBufferAttribute(p, indices ? indices.getX(triangle + offset) : triangle + offset));
      const samples = [...vertices, vertices[0].clone().add(vertices[1]).multiplyScalar(.5),
        vertices[1].clone().add(vertices[2]).multiplyScalar(.5), vertices[2].clone().add(vertices[0]).multiplyScalar(.5),
        vertices[0].clone().add(vertices[1]).add(vertices[2]).multiplyScalar(1/3)];
      for (const sample of samples) {
        assert(boxes.some(box => box.clone().expandByScalar(1e-7).containsPoint(sample)), '每个真实三角的顶点、边中点、重心必须被紧致盒保守覆盖');
        triangleSamples++;
      }
    }
    const tight = cameraObstacleBoxes(mesh), whole = new THREE.Box3().setFromObject(mesh);
    const v = box => { const size = box.getSize(new THREE.Vector3()); return size.x * size.y * size.z; };
    const emptyVolumeRatio = boxes.reduce((total, box) => total + v(box), 0) / v(geometry.boundingBox);
    assert(emptyVolumeRatio < .6, '紧致条带减少倾斜屋頂上下方虚假实心体积');
    const from = home.localToWorld(new THREE.Vector3(0, 5, 0)), desired = home.localToWorld(new THREE.Vector3(0, 3.5, 0));
    const stopped = constrainCameraMove(from, desired, tight, .23);
    assert(stopped.distanceTo(desired) > .3, '从上方穿入真实屋顶仍被拦截');
    coverage.push({ id, name, boxes: tight.length, triangles: vertexCount/3, emptyVolumeRatio,
      realRoofEntryCorrection: stopped.distanceTo(desired), visualGeometryUnchanged: true });
  }
  const second = world.root.getObjectByName('neighbour-house-2'), snow = second.getObjectByName('neighbour-roof-snow');
  const from = new THREE.Vector3(20.996965408325195, 3.9696775758606337, -22.45417594909668);
  const desired = new THREE.Vector3(20.810171127319336, 3.9800280604372036, -22.102214813232422);
  const whole = new THREE.Box3().setFromObject(snow);
  const historicalError = constrainCameraMove(from, desired, [whole], .23).distanceTo(desired);
  assert(Math.abs(historicalError - .03463444662776283) < 1e-10, '保留a128583精确同值的历史失败负例');
  const corrected = constrainCameraMove(from, desired, cameraObstacleBoxes(world.root), .23).distanceTo(desired);
  assert(corrected < 1e-8, '真实旋转屋顶外的空中回程不再被整个世界AABB阻挡');
  const localFrom = second.worldToLocal(from.clone()), localDesired = second.worldToLocal(desired.clone());
  assert(localFrom.z > 3.6 && localDesired.z > 3.9 && snow.geometry.boundingBox.max.z <= 2.500001,
    '失败机位处于真实屋顶边界外超过一米，不以移屋或缩短屋檐修复');
  const report = { baselineCommit: 'a128583', historicalError, correctedError: corrected,
    historicalBox: { min: whole.min.toArray(), max: whole.max.toArray() },
    localFrom: localFrom.toArray(), localDesired: localDesired.toArray(), triangleSamples, coverage,
    noVisualGeometryMaterialsLayoutChanges: true, noRoofCollisionDisabled: true };
  fs.mkdirSync('docs/iterations/2026-12-17/cloud-integration', { recursive: true });
  fs.writeFileSync('docs/iterations/2026-12-17/cloud-integration/neighbour-roof-collision.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
})().catch(cause => { console.error(cause); process.exitCode = 1; });
