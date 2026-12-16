const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const {
    CINEMATIC_DURATION, CINEMATIC_FPS, CINEMATIC_SHOTS, sampleCinematicTour,
  } = load('src/lib/scene/CinematicTour.ts');
  assert.equal(CINEMATIC_DURATION, 60, '一分钟成片按用户要求控制片长');
  assert.equal(CINEMATIC_FPS, 60);
  assert.equal(CINEMATIC_SHOTS.length, 20, '只保留关键空间与纪念物展示');
  assert.equal(new Set(CINEMATIC_SHOTS.map(shot => shot.id)).size, CINEMATIC_SHOTS.length);

  const room = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false });
  await room.readyPromise;
  const basement = load('src/lib/scene/Basement.ts').createBasement();
  const landscape = load('src/lib/scene/landscape.ts').createLandscape();
  const { cameraObstacleBoxes } = load('src/lib/scene/CameraCollision.ts');
  // 室内结构已在模型内部合批。与 engine 相同，人物实体组作为全高度碰撞，
  // 不把合并后的四面墙外包盒误作一个填满整个房间的实体。
  const roomBoxes = root => {
    root.updateWorldMatrix(true, true);
    const boxes = [];
    root.traverse(object => {
      if (!object.userData.walkObstacle) return;
      const bounds = new THREE.Box3().setFromObject(object);
      boxes.push(new THREE.Box3(
        new THREE.Vector3(bounds.min.x, -0.1, bounds.min.z),
        new THREE.Vector3(bounds.max.x, 4.6, bounds.max.z),
      ));
    });
    return boxes;
  };
  const collision = {
    interior: roomBoxes(room.root),
    basement: roomBoxes(basement.root),
    exterior: cameraObstacleBoxes(landscape.root),
  };
  const roots = { interior: room.root, basement: basement.root };
  const expectedDetails = ['snacks-plate', 'pooh-crystal-keepsake',
    'pig-ice-cream-keepsake', 'lucrece-necklace', 'entry-pastel-scarf'];
  for (const name of expectedDetails)
    assert(CINEMATIC_SHOTS.some(shot => shot.inspect === name), `${name}保留独立详情镜头`);
  for (const action of ['album', 'achievements'])
    assert(CINEMATIC_SHOTS.some(shot => shot.uiAction === action), `${action}保留实际界面镜头`);
  let expectedStart = 0;
  for (const shot of CINEMATIC_SHOTS) {
    assert.equal(shot.start, expectedStart, '分镜时间连续且由实际片长推导');
    expectedStart += shot.duration;
    assert(shot.duration >= 2.5 && shot.duration <= 5, '每件物品留足正常观看时间');
    if (shot.inspect) {
      const item = roots[shot.zone]?.getObjectByName(shot.inspect);
      assert(item && (item.userData.inspectable || item.userData.book), `${shot.inspect}为实际可交互物品`);
      const first = sampleCinematicTour(shot.start);
      const middle = sampleCinematicTour(shot.start + shot.duration / 2);
      const last = sampleCinematicTour(shot.start + shot.duration - 1 / CINEMATIC_FPS);
      assert.equal(first.inspect, middle.inspect);
      assert.equal(last.inspect, middle.inspect, '同镜详情不在中途硬切关闭');
      assert(Math.abs(middle.inspectYaw) < 1e-10, '中点恢复正面可读角度');
    }
  }
  assert.equal(expectedStart, CINEMATIC_DURATION);
  const obstructions = new Map();
  const measured = new Map();
  let previous;
  for (let i = 0; i <= CINEMATIC_DURATION * CINEMATIC_FPS; i++) {
    const time = i / CINEMATIC_FPS;
    const frame = sampleCinematicTour(time);
    const point = new THREE.Vector3(...frame.position);
    const target = new THREE.Vector3(...frame.target);
    assert([...frame.position, ...frame.target, frame.fov, frame.fade].every(Number.isFinite));
    assert(frame.fade >= 0 && frame.fade <= 1);
    assert(frame.fov >= 35 && frame.fov <= 68);
    assert(point.distanceTo(target) > 0.8, `${frame.shotId}观察中心不贴近镜头`);
    const obstructed = collision[frame.zone].find(box =>
      point.x > box.min.x - 0.2 && point.x < box.max.x + 0.2 &&
      point.y > box.min.y - 0.2 && point.y < box.max.y + 0.2 &&
      point.z > box.min.z - 0.2 && point.z < box.max.z + 0.2);
    if (obstructed && !obstructions.has(frame.shotId))
      obstructions.set(frame.shotId, { time, bounds: { min: obstructed.min.toArray(), max: obstructed.max.toArray() } });
    if (frame.zone === 'exterior') {
      assert(point.y > landscape.groundHeight(point.x, point.z) + 0.6, '外景运镜保持雪地净空');
    } else {
      const bounds = frame.zone === 'basement' ? basement.bounds :
        { minX: -5.65, maxX: 5.65, minZ: -4.27, maxZ: 5.12 };
      assert(point.x >= bounds.minX && point.x <= bounds.maxX);
      assert(point.z >= bounds.minZ && point.z <= bounds.maxZ);
    }
    if (previous?.shotId === frame.shotId) {
      const delta = point.distanceTo(new THREE.Vector3(...previous.position));
      assert(delta <= 0.06, `${frame.shotId}单帧位移过大`);
      const lookDelta = target.distanceTo(new THREE.Vector3(...previous.target));
      assert(lookDelta <= 0.055, `${frame.shotId}观察中心突跳`);
      measured.set(frame.shotId, Math.max(measured.get(frame.shotId) || 0, delta));
    } else if (previous) {
      assert(previous.fade > 0.96 && frame.fade === 1, '空间跳转在黑场中完成');
    }
    assert.deepEqual(frame, sampleCinematicTour(time), '固定时间可重现同一画面');
    previous = frame;
  }
  assert.deepEqual(Object.fromEntries(obstructions), {}, '所有运镜离实际模型保持20cm净空');
  for (const shot of CINEMATIC_SHOTS) {
    assert.equal(sampleCinematicTour(shot.start).fade, 1);
    assert.equal(sampleCinematicTour(shot.start + shot.duration / 2).fade, 0);
  }
  assert.deepEqual(sampleCinematicTour(-1), sampleCinematicTour(0));
  assert.deepEqual(sampleCinematicTour(NaN), sampleCinematicTour(0));
  assert.deepEqual(sampleCinematicTour(CINEMATIC_DURATION + 1), sampleCinematicTour(CINEMATIC_DURATION));
  console.log(JSON.stringify({ result: '完整分区60fps确定性运镜、真实实体净空与黑场切镜通过', duration: CINEMATIC_DURATION, shots: CINEMATIC_SHOTS.length, sampledFrames: CINEMATIC_DURATION * CINEMATIC_FPS + 1,
    maxFrameTravel: Object.fromEntries(measured) }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
