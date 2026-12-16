const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const basement = load('src/lib/scene/Basement.ts').createBasement();
  const chair = basement.root.getObjectByName('basement-writing-chair');
  assert(chair, '实际房间保留书桌椅');
  basement.root.updateWorldMatrix(true, true);
  const localBounds = object => {
    const result = new THREE.Box3(), point = new THREE.Vector3();
    const inverse = chair.matrixWorld.clone().invert();
    object.traverse(part => {
      if (!part.isMesh) return;
      const transform = inverse.clone().multiply(part.matrixWorld);
      const positions = part.geometry.attributes.position;
      for (let i = 0; i < positions.count; i++)
        result.expandByPoint(point.fromBufferAttribute(positions, i).applyMatrix4(transform));
    });
    return result;
  };
  const seat = chair.getObjectByName('basement-writing-chair-soft-seat');
  const deck = chair.getObjectByName('basement-writing-chair-seat-deck');
  const back = chair.getObjectByName('basement-writing-chair-soft-back');
  const frame = chair.getObjectByName('basement-writing-chair-oak-back');
  assert(seat && deck && back && frame, '软座、软靠背和实际木支撑均接入场景');
  const seatBounds = localBounds(seat), deckBounds = localBounds(deck);
  const backBounds = localBounds(back), frameBounds = localBounds(frame);
  assert(Math.abs(seatBounds.min.y - deckBounds.max.y) < 0.00001,
    '座垫底面与实际木承托板完成面接触');
  assert(deckBounds.min.x > seatBounds.min.x && deckBounds.max.x < seatBounds.max.x &&
    deckBounds.min.z > seatBounds.min.z && deckBounds.max.z < seatBounds.max.z,
    '木承托板藏于软座下方，保留软座边缘');
  assert(backBounds.min.x > frameBounds.min.x && backBounds.max.x < frameBounds.max.x &&
    backBounds.min.y > seatBounds.max.y && backBounds.max.y < frameBounds.max.y,
    '靠垫完整留在木靠背内，不穿入座面或突出上缘');
  const ray = new THREE.Raycaster();
  let samples = 0, smallestGap = Infinity, largestGap = -Infinity;
  for (const x of [-0.14, 0, 0.14]) for (const y of [0.64, 0.76, 0.88]) {
    const from = chair.localToWorld(new THREE.Vector3(x, y, 0.1));
    const direction = new THREE.Vector3(0, 0, -1).transformDirection(chair.matrixWorld);
    ray.set(from, direction);
    const cushionHit = ray.intersectObject(back, true)[0];
    const frameHit = ray.intersectObject(frame, false)[0];
    assert(cushionHit && frameHit, '靠背受力区同时命中软垫与实际弯木框');
    assert(cushionHit.distance < frameHit.distance, '软垫位于椅框正面');
    const gap = frameHit.distance - cushionHit.distance;
    assert(gap >= .025 && gap <= .085, '软垫厚度和框前净空保持小尺度');
    smallestGap = Math.min(smallestGap, gap);largestGap = Math.max(largestGap, gap);samples++;
  }
  const unpadded = new THREE.Box3();
  for (const child of chair.children) if (child !== back && child !== seat)
    unpadded.union(localBounds(child));
  assert(backBounds.min.x >= unpadded.min.x && backBounds.max.x <= unpadded.max.x &&
    backBounds.min.z >= unpadded.min.z && backBounds.max.z <= unpadded.max.z,
    '新增靠垫不扩大椅子原木框脚印');
  const { canWalkAt } = load('src/lib/scene/WalkControls.ts');
  const focus = chair.userData.roomFocus.position;
  assert(canWalkAt(focus.x, focus.z, true, basement.obstacles, basement.bounds),
    '办公角原交互接近点保持人物净空');
  let lights = 0, triangles = 0, meshes = 0;
  chair.traverse(part => {
    if (part.isLight) lights++;
    if (part.isMesh) { meshes++;triangles += (part.geometry.index?.count ?? part.geometry.attributes.position.count) / 3; }
  });
  assert.equal(lights, 0, '软装不增加灯光');
  assert(meshes <= 7 && triangles < 13000, '完整软垫书桌椅维持小预算');
  console.log(JSON.stringify({ result: '书桌椅暖色软垫与实际支撑、靠背净空及脚印通过',
    seatBottom: seatBounds.min.y, deckTop: deckBounds.max.y,
    backSize: backBounds.getSize(new THREE.Vector3()).toArray(),
    backFrameSamples: samples, backFrameGap: [smallestGap, largestGap], meshes, triangles }, null, 2));
})().catch(error => { console.error(error);process.exitCode = 1; });
