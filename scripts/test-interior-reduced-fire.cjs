const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const room = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false });
  await room.readyPromise;
  const fireplace = room.fireplace;
  const sparks = fireplace.root.getObjectByName('firebox-sparks');
  const fire = fireplace.root.getObjectByName('firebox-flames');
  const flame = fire.children[0];
  const steam = room.root.getObjectByName('hot-drink-steam');
  const candles = [];
  room.root.traverse(object => { if (object.userData.candle) candles.push(object); });
  assert(candles.length >= 3, '真实房间包含独立蜡烛与壁炉蜡烛');
  const candleState = () => candles.map(root => {
    const pivot = root.getObjectByName('candle-flame-pivot');
    const material = root.getObjectByName('candle-flame').material;
    return { scale: pivot.scale.toArray(), rotation: pivot.rotation.toArray(), glow: material.uniforms.glow.value };
  });
  const counts = () => {
    const result = { meshes: 0, lights: 0, points: 0 };
    room.root.traverse(object => { result.meshes += Number(!!object.isMesh); result.lights += Number(!!object.isLight); result.points += Number(!!object.isPoints); });
    return result;
  };
  const originalCounts = counts(), geometry = sparks.geometry, material = sparks.material;
  const positions = geometry.getAttribute('position'), positionsArray = positions.array;
  const shader = { vertexShader: THREE.ShaderLib.points.vertexShader, fragmentShader: THREE.ShaderLib.points.fragmentShader, uniforms: {} };
  material.onBeforeCompile(shader, {});
  room.update(13.2, false);
  const normalPositions = positionsArray.slice(), normalCandles = candleState();
  const normalLight = fireplace.light.intensity, positionVersion = positions.version;
  assert(sparks.visible && steam.visible && fire.visible);
  room.update(50, true);
  const reducedCandles = candleState(), reducedLight = fireplace.light.intensity;
  for (const time of [80, 200, 2]) {
    room.update(time, true);
    assert.deepEqual(candleState(), reducedCandles, '独立与壁炉烛焰均固定相位');
    assert.equal(flame.material.uniforms.time.value, 0, '真实火焰Shader时间冻结');
    assert.equal(shader.uniforms.fireSparkTime.value, 0, '真实火星Shader时间冻结');
    assert.equal(fireplace.light.intensity, reducedLight, '静态暖光不再闪烁');
    assert(fireplace.light.visible && reducedLight > 0 && fire.visible, '点火时保留暖光和静态火焰');
    assert(!sparks.visible && !steam.visible, '飞火星和热气停用');
    assert.equal(positions.version, positionVersion, '减少动态效果不上传火星缓冲');
    assert.deepEqual(positionsArray, normalPositions, '减少动态效果不改写位置');
  }
  assert.notDeepEqual(reducedCandles, normalCandles, '真实房间更新已透传减少动态效果');
  fireplace.setBurning(false);
  assert(!fire.visible && !sparks.visible && !fireplace.light.visible);
  room.update(90, true);
  assert.equal(positions.version, positionVersion);
  fireplace.setBurning(true);
  assert(fire.visible && fireplace.light.visible && !sparks.visible, '静态模式重新点火不会闪出飞火星');
  room.update(100, true);
  assert.equal(positions.version, positionVersion);
  room.update(13.2, false);
  assert(sparks.visible && steam.visible && fire.visible);
  assert.equal(flame.material.uniforms.time.value, 13.2);
  assert.equal(shader.uniforms.fireSparkTime.value, 13.2);
  assert.deepEqual(positionsArray, normalPositions, '恢复普通设置直接使用绝对时间原轨迹');
  assert.deepEqual(candleState(), normalCandles, '恢复烛焰不依赖冻结期间历史');
  assert.equal(fireplace.light.intensity, normalLight);
  assert.equal(geometry, sparks.geometry); assert.equal(material, sparks.material); assert.equal(positionsArray, positions.array);
  assert.deepEqual(counts(), originalCounts, '减少动态效果不改变网格、灯光及批次数');
  console.log(JSON.stringify({ ok: true, candles: candles.length, reducedPositionUploads: 0, reducedWarmLight: reducedLight, restoredPhase: flame.material.uniforms.time.value, counts: originalCounts }));
})().catch(error => { console.error(error); process.exitCode = 1; });
