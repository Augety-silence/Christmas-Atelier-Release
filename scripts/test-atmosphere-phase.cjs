const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { AtmosphereParticles } = load('src/lib/scene/AtmosphereParticles.ts');
  const make = () => new AtmosphereParticles(new THREE.Scene(), new THREE.Group(), new THREE.Group());
  const layers = particles => [particles.exterior, particles.interior, particles.basement];
  const mod = (value, period) => value - period * Math.floor(value / period);
  // 读取实际缓冲与uniform，使用顶点shader的解析轨迹检查画面位置；不冒充GPU像素验证。
  function positions(points) {
    const p = points.geometry.attributes.position, seed = points.geometry.attributes.seed;
    const t = points.material.uniforms.time.value, snowy = points.material.uniforms.snow.value > .5;
    assert(points.material.vertexShader.includes('float t = time;'), 'shader必须使用提交的视觉相位');
    return Array.from({ length: p.count }, (_, i) => snowy ? [
      mod(p.getX(i) + 16 + t * .18 + (.16 / .23) * (1 - Math.cos(t * .23)) +
        Math.sin(t * .7 + seed.getX(i) * 6.28) * .12, 32) - 16,
      mod(p.getY(i) - t * (.32 + seed.getY(i) * .82), 16),
      mod(p.getZ(i) + 16 + (.06 / .19) * (1 - Math.cos(t * .19)), 32) - 16,
    ] : [
      p.getX(i) + Math.sin(t * .17 + seed.getX(i) * 6.28) * .24,
      p.getY(i) + Math.sin(t * .21 + seed.getY(i) * 6.28) * .16,
      p.getZ(i) + Math.cos(t * .15 + seed.getZ(i) * 6.28) * .20,
    ]);
  }
  const snapshot = particles => layers(particles).map(positions);
  function maximumDistance(before, after, periodic = false) {
    return Math.max(...before.map((p, i) => Math.hypot(...p.map((value, axis) => {
      const distance = Math.abs(value - after[i][axis]);
      const period = axis === 1 ? 16 : 32;
      return periodic ? Math.min(distance, period - distance) : distance;
    }))));
  }
  const epsilon = 1e-8;
  for (const invalid of [NaN, Infinity, -Infinity]) {
    const withInvalid = make(), clean = make();
    withInvalid.update(invalid, 0, 100, true, true);
    withInvalid.update(120, 0, 100, true, true);
    clean.update(120, 0, 100, true, true);
    assert.equal(withInvalid.visualTime, clean.visualTime,
      '冷启动无效时间不建立伪零基准或改变首个有效减少动态帧');
  }
  const particles = make(), dt = 1 / 60;
  particles.update(120, 0, 100, false, true);
  assert.equal(particles.visualTime, 120);
  const beforeReduce = snapshot(particles);
  particles.update(120 + dt, 0, 100, true, true);
  assert.equal(particles.visualTime, 120, '进入减少动态冻结当下相位');
  assert.deepEqual(snapshot(particles), beforeReduce, '120秒时全部雪点和两层光尘保持原位置，不归零');
  particles.update(125, 1, 100, true, true);
  assert.equal(particles.visualTime, 120, '冻结期间不累加暂停时间');
  assert.deepEqual(snapshot(particles), beforeReduce, '改变楼层仍保留冻结位置');
  particles.update(125 + dt, 1, 100, false, true);
  assert(Math.abs(particles.visualTime - (120 + dt)) < epsilon, '退出减少动态只消费随后一帧');
  const resumed = snapshot(particles);
  const resumedSnowDistance = maximumDistance(beforeReduce[0], resumed[0], true);
  assert(resumedSnowDistance > 0 && resumedSnowDistance < .025, '恢复后雪点只发生一帧自然移动，周期边界按最短位移比较');
  assert(maximumDistance(beforeReduce[1], resumed[1]) < .002, '光尘恢复只有一帧漂移');
  // 旧归零行为的真实解析位置应被同一冻结断言拒绝。
  particles.seek(0, 0, 100, true);
  assert.throws(() => assert.equal(maximumDistance(snapshot(particles)[0], beforeReduce[0]), 0),
    '相位归零负例必须被实际粒子位置比较拒绝');
  particles.update(125 + dt, 1, 100, false, true);
  assert.deepEqual(snapshot(particles), resumed, '同时间update恢复正常画面，不消耗摄影展示时间');

  const frameRatePhases = [], frameRatePositions = [];
  for (const hz of [30, 60, 120]) {
    const candidate = make();
    candidate.update(0, 0, 100, false, true);
    for (let frame = 1; frame <= hz * 4; frame++) {
      // 第一秒正常、随后两秒冻结、最后一秒正常；所有帧率使用相同边界。
      candidate.update(frame / hz, 0, 100, frame > hz && frame <= hz * 3, true);
    }
    assert(Math.abs(candidate.visualTime - 2) < epsilon, '同总时间和冻结区间保持两秒视觉运动');
    frameRatePhases.push(candidate.visualTime); frameRatePositions.push(snapshot(candidate));
  }
  for (let i = 1; i < frameRatePositions.length; i++) for (let layer = 0; layer < 3; layer++)
    assert(maximumDistance(frameRatePositions[0][layer], frameRatePositions[i][layer]) < epsilon,
      '30/60/120Hz同时间轨迹一致');

  const livePhase = particles.visualTime;
  const firstSeek = new Map();
  for (const time of [180, 12, 90, 180, 12]) {
    particles.seek(time, 2, 75, true);
    assert.equal(particles.visualTime, livePhase, '乱序seek不污染live相位');
    assert(particles.basement.visible && !particles.exterior.visible && !particles.interior.visible);
    const frame = snapshot(particles);
    if (firstSeek.has(time)) assert.deepEqual(frame, firstSeek.get(time), '乱序摄影同时间逐点可重复');
    else firstSeek.set(time, frame);
  }
  particles.update(125 + dt, 1, 100, false, true);
  assert.deepEqual(snapshot(particles), resumed, '摄影结束恢复正常层级与全部粒子相位');
  assert(particles.interior.visible && !particles.exterior.visible && !particles.basement.visible);
  particles.update(125 + 2 * dt, 1, 100, false, true);
  assert(Math.abs(particles.visualTime - (120 + 2 * dt)) < epsilon, 'seek亦不改live上一次输入时间');

  const longRun = make();
  const originals = layers(longRun).map(points => ({
    geometry: points.geometry, material: points.material,
    position: points.geometry.attributes.position.array.slice(),
    seed: points.geometry.attributes.seed.array.slice(),
    positionVersion: points.geometry.attributes.position.version,
    seedVersion: points.geometry.attributes.seed.version,
  }));
  for (let time = 0; time <= 36000; time += 60) longRun.update(time, 0, 100, false, true);
  assert.equal(longRun.visualTime, 36000);
  for (const [i, points] of layers(longRun).entries()) {
    assert.equal(points.geometry, originals[i].geometry); assert.equal(points.material, originals[i].material);
    assert.deepEqual(points.geometry.attributes.position.array, originals[i].position, '十小时没有改写顶点');
    assert.deepEqual(points.geometry.attributes.seed.array, originals[i].seed, '十小时随机种子不变');
    assert.equal(points.geometry.attributes.position.version, originals[i].positionVersion, '没有重复位置上传');
    assert.equal(points.geometry.attributes.seed.version, originals[i].seedVersion, '没有重复种子上传');
    assert(positions(points).flat().every(Number.isFinite), '十小时解析轨迹保持有限');
  }
  for (const time of [NaN, Infinity, -Infinity]) {
    longRun.update(time, 0, NaN, false, false);
    assert.equal(longRun.visualTime, 36000, '非有限update不改live相位');
    assert.equal(longRun.exterior.geometry.drawRange.count, 0, '非有限雪量得到有效零绘制范围');
    assert(layers(longRun).every(points => !points.visible), '软件路径隐藏GPU层');
    longRun.seek(time, 0, 100, true);
    assert.equal(longRun.visualTime, 36000, '非有限摄影展示不改live相位');
    assert(layers(longRun).every(points => points.material.uniforms.time.value === 0), '非有限seek展示确定性零相位');
  }
  longRun.update(36000 + dt, 0, 100, false, true);
  assert(Math.abs(longRun.visualTime - (36000 + dt)) < epsilon, '非有限输入不丢失上次有效时间');
  longRun.update(7, 0, 100, false, true);
  assert.equal(longRun.visualTime, 7, '正常环境时间倒退重置为新绝对时间');
  longRun.update(7 + dt, 0, 100, false, true);
  assert(Math.abs(longRun.visualTime - (7 + dt)) < epsilon);
  longRun.update(-5, 0, 100, false, true);
  assert.equal(longRun.visualTime, 0, '负的环境重置时间有界归零');
  longRun.resize(NaN);
  assert(layers(longRun).every(points => points.material.uniforms.viewportHeight.value === 1080));
  longRun.resize(-5);
  assert(layers(longRun).every(points => points.material.uniforms.viewportHeight.value === 1));
  console.log(JSON.stringify({ ok: true, reducedFreezeMaximumDistance: 0, resumedSnowDistance,
    frameRatePhases, repeatedSeekFrames: 2, longRunSeconds: 36000, fixedParticleCount: 3448,
    invalidInputsAndEnvironmentReset: true, phaseZeroNegativeRejected: true }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
