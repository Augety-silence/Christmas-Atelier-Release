const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

const f = Math.fround;
const circularDistance = (a, b) => Math.abs((((a - b + 0.5) % 1) + 1) % 1 - 0.5);

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createCoffeeCup } = load('src/lib/scene/props/CoffeeCup.ts');
  const { addHotDrinkSteam } = load('src/lib/scene/home/HotDrinkSteam.ts');
  const room = new THREE.Group();
  const cup = createCoffeeCup(), holder = new THREE.Group(), second = createCoffeeCup();
  holder.position.set(1, 0.76, -0.5); holder.rotation.y = 0.7; holder.scale.setScalar(0.8);
  holder.add(second); room.add(cup, holder);
  const steam = addHotDrinkSteam(room), { mesh } = steam;
  const uniforms = mesh.material.uniforms, geometry = mesh.geometry, material = mesh.material;
  assert.equal(mesh.userData.cups, 2); assert.equal(mesh.userData.puffsPerCup, 5);
  assert.equal(mesh.userData.triangles, 20); assert.equal(mesh.userData.newDraws, 1);
  assert.equal(mesh.userData.newTextures, 0); assert.equal(mesh.userData.newLights, 0);
  assert(mesh.userData.heightMetres <= 0.2 && mesh.userData.perFrameBufferUploads === 0);
  assert.equal(mesh.material.depthWrite, false); assert.equal(mesh.renderOrder, 3);
  assert.match(material.vertexShader, /float age = fract\(vapourCycle \+ phase\)/,
    '实际 Shader 只接收有界周期，保持原相位叠加和短散轨迹');
  assert(!/\btime\s*\*/.test(material.vertexShader), 'Shader 不再乘长期增长的秒数');
  const versions = Object.fromEntries(Object.entries(geometry.attributes).map(([name, attribute]) => [name, attribute.version]));
  const arrays = Object.fromEntries(Object.entries(geometry.attributes).map(([name, attribute]) => [name, attribute.array.slice()]));
  const index = geometry.index, indices = index.array.slice(), indexVersion = index.version;
  const bounds = geometry.boundingBox.clone(), sphere = geometry.boundingSphere.clone();
  const uniformObjects = { ...uniforms };
  const phases = Array.from(geometry.attributes.phase.array).filter((_, i) => i % 4 === 0);
  const shaderAge = phase => f(f(uniforms.vapourCycle.value) + phase) % 1;

  for (const time of [0, -10, NaN, Infinity, -Infinity, Number.MAX_VALUE, 14.7, 25200, 604800]) {
    steam.update(time);
    const safe = Number.isFinite(time) ? Math.max(0, time) : 0;
    assert.equal(uniforms.time.value, safe, '保留原时间字段的有限值/非负兼容语义');
    assert(Number.isFinite(uniforms.vapourCycle.value) && uniforms.vapourCycle.value >= 0 && uniforms.vapourCycle.value < 1);
    assert(mesh.visible);
    if (safe === 0) assert.equal(uniforms.vapourCycle.value, 0);
  }
  steam.update(25200.123);
  const restored = phases.map(shaderAge), restoredCycle = uniforms.vapourCycle.value;
  steam.update(86400, true); assert(!mesh.visible);
  steam.update(1.2, true); assert(!mesh.visible);
  steam.update(25200.123, false);
  assert(mesh.visible); assert.equal(uniforms.vapourCycle.value, restoredCycle);
  assert.deepEqual(phases.map(shaderAge), restored, '恢复和摄影 seek 直接回到绝对时间的相同相位');
  for (const time of [5.23, 604800.2, 5.23, 0.12, 25200.123]) steam.update(time);
  assert.deepEqual(phases.map(shaderAge), restored, '倒放/跳转不依赖历史更新次序');

  const numeric = [];
  // 模拟 highp Float32 的真实 uniform/乘法/加法舍入，比较独立的双精度绝对时间参考。
  // 此测试度量数值误差，不能代替浏览器 GPU 验收或证明帧率提升。
  for (const baseSeconds of [0, 25200, 86400, 604800]) {
    let originalMaxAgeError = 0, boundedMaxAgeError = 0, originalMaxFrameStepError = 0, boundedMaxFrameStepError = 0;
    for (const phase of phases) {
      let previousOld, previousNew;
      for (let frame = 0; frame < 600; frame++) {
        const time = baseSeconds + frame / 60;
        steam.update(time);
        const reference = (time * 0.23 + phase) % 1;
        const old = f(f(f(time) * f(0.23)) + phase) % 1;
        const current = shaderAge(phase);
        originalMaxAgeError = Math.max(originalMaxAgeError, circularDistance(old, reference));
        boundedMaxAgeError = Math.max(boundedMaxAgeError, circularDistance(current, reference));
        if (frame) {
          originalMaxFrameStepError = Math.max(originalMaxFrameStepError, circularDistance(old, previousOld + 0.23 / 60));
          boundedMaxFrameStepError = Math.max(boundedMaxFrameStepError, circularDistance(current, previousNew + 0.23 / 60));
        }
        previousOld = old; previousNew = current;
      }
    }
    assert(boundedMaxAgeError < 1.5e-7, '有界周期在一周运行时间后仍保留 Float32 小数精度');
    assert(boundedMaxFrameStepError < 1.5e-7, '帧步长误差不随会话长度增长');
    if (baseSeconds >= 25200) assert(originalMaxAgeError > boundedMaxAgeError * 1000,
      '负例：原大秒数在同一 Float32 算术下出现明显量化');
    numeric.push({ baseSeconds, frames: 600, phases: phases.length, originalMaxAgeError, boundedMaxAgeError,
      originalMaxFrameStepError, boundedMaxFrameStepError });
  }
  assert.equal(mesh.geometry, geometry); assert.equal(mesh.material, material);
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    assert.equal(attribute.version, versions[name]); assert.deepEqual(attribute.array, arrays[name]);
  }
  assert.equal(geometry.index, index); assert.equal(index.version, indexVersion); assert.deepEqual(index.array, indices);
  assert(geometry.boundingBox.equals(bounds)); assert(geometry.boundingSphere.equals(sphere));
  for (const [name, uniform] of Object.entries(uniformObjects)) assert.equal(uniforms[name], uniform, '更新复用原 uniform 对象');
  const empty = addHotDrinkSteam(new THREE.Group());
  for (const reduced of [true, false]) { empty.update(25200, reduced); assert(!empty.mesh.visible); }
  assert.equal(empty.mesh.userData.newDraws, 0);
  const hits = []; mesh.raycast(new THREE.Raycaster(), hits); assert.equal(hits.length, 0);
  console.log(JSON.stringify({ ok: true, numeric, reducedMotion: true, seekRestore: true,
    unchangedGeometry: true, unchangedDraws: mesh.userData.newDraws, newTextures: 0, newLights: 0 }));
})().catch(error => { console.error(error); process.exitCode = 1; });
