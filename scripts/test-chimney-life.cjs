const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const { loadRound19BaselineChalet } = require('./round19-baseline-factories.cjs');

const file = 'src/lib/scene/chalet.ts';
const plain = value => JSON.parse(JSON.stringify(value));
const puffsOf = chalet => {
  const puffs = [];
  chalet.root.traverse(object => { if (object.isSprite) puffs.push(object); });
  return puffs;
};
const snapshot = puffs => plain(puffs.map(puff => ({
  position: puff.position.toArray(), scale: puff.scale.toArray(), opacity: puff.material.opacity,
  color: puff.material.color.toArray(), transparent: puff.material.transparent,
  depthWrite: puff.material.depthWrite, blending: puff.material.blending,
  mapName: puff.material.map.name, mapSize: [puff.material.map.image.width, puff.material.map.image.height],
})));

(async () => {
  const { load } = await createSceneLoader();
  const chalet = load(file).createChalet();
  const puffs = puffsOf(chalet);
  assert.equal(puffs.length, 9, '保留原9团烟');
  assert.equal(typeof chalet.setBurning, 'function', '烟囱必须具备即时燃烧开关');
  assert.equal(chalet.burning, true, '默认燃烧');
  const smoke = chalet.root.getObjectByName('chalet-chimney-smoke');
  assert(smoke && puffs.every(puff => puff.parent === smoke), '具名root只拥有原烟团');
  assert.equal(smoke.visible, true);
  assert.equal(new Set(puffs.map(puff => puff.material)).size, 9);
  assert.equal(new Set(puffs.map(puff => puff.material.map)).size, 1, '仍共享原1张纹理');

  // 固定接入前完整工厂；位置/深度scale/opacity与原更新保持，新柔烟形态及纹理明确单独核查。
  const baselineLoader = await createSceneLoader();
  const baseline = loadRound19BaselineChalet(baselineLoader.load).createChalet();
  const baselinePuffs = puffsOf(baseline);
  const preservedParameters = frames => frames.map(frame => ({
    y: frame.position[1], depthScale: frame.scale[2], opacity: frame.opacity,
    color: frame.color, transparent: frame.transparent, depthWrite: frame.depthWrite, blending: frame.blending,
  }));
  baseline.update(0);
  assert.deepEqual(preservedParameters(snapshot(puffs)), preservedParameters(snapshot(baselinePuffs)),
    '构造阶段直接初始化time0；原高度/深度scale/opacity及材质行为保持');
  const map = puffs[0].material.map;
  assert.equal(map.name, 'candidate-static-soft-smoke-wisps');
  assert.deepEqual([map.image.width, map.image.height], [128, 128]);
  assert.equal(crypto.createHash('sha256').update(Buffer.from(map.image.data)).digest('hex'),
    'b13a78d059d34f4cfef3353c5b0e9a1e1bd3d34d41c8616b35597b651ffaa74e', '新柔烟静态RGBA必须匹配已验图像纹理');
  assert(puffs.some(puff => puff.scale.x !== puff.scale.y), '新烟缕必须实际延展，不能回退圆烟');
  // 当前烟团沿出生至今的风场输运；用独立中点积分验证水平位置。
  const wind = load('src/lib/scene/cpuAtmosphere.ts').atmosphereAt;
  const horizontal = (time, index) => {
    const phase = (time * .15 + index / 9) % 1, age = phase / .15;
    const step = age / 2000;
    let dx = 0, dz = 0;
    for (let j = 0; j < 2000; j++) {
      const at = time - age + (j + .5) * step;
      const field = at < 0 ? { windX: .18, windZ: 0 } : wind(at);
      dx += field.windX * step; dz += field.windZ * step;
    }
    return [-1.7 + dx * .45 + Math.sin(phase * 2 + index) * .08, -.7 + phase * .2 + dz * .45];
  };

  let visible = smoke.visible, writes = 0;
  Object.defineProperty(smoke, 'visible', {
    configurable: true, get() { return visible; }, set(value) { writes++; visible = value; },
  });
  const before = snapshot(puffs);
  chalet.setBurning(false);
  assert.equal(chalet.burning, false); assert.equal(smoke.visible, false, '关闭后无需RAF立即隐藏');
  assert.deepEqual(snapshot(puffs), before, '开关不修改原烟团属性');
  const firstWrites = writes;
  for (let i = 0; i < 30; i++) chalet.setBurning(false);
  assert.equal(writes, firstWrites, '重复关闭幂等');
  chalet.update(12);
  assert.equal(smoke.visible, false, 'update不能抢先重新显示已关闭烟源');
  const offFrame = snapshot(puffs);
  chalet.setBurning(true);
  assert.equal(chalet.burning, true); assert.equal(smoke.visible, true, '重新点火即时稳定显示');
  assert.deepEqual(snapshot(puffs), offFrame, '重新点火不归零相位');
  const onWrites = writes;
  for (let i = 0; i < 30; i++) chalet.setBurning(true);
  assert.equal(writes, onWrites, '重复点火幂等');

  const frames = new Map();
  for (const time of [0, 1 / 60, 12, 180, 90, 12, 36000, 180, 0]) {
    chalet.update(time); baseline.update(time);
    const current = snapshot(puffs);
    assert.deepEqual(preservedParameters(current), preservedParameters(snapshot(baselinePuffs)),
      `原高度/深度大小/透明度和材质行为保持：${time}`);
    assert(puffs.every(puff => Math.abs(puff.material.rotation) <= .0851 && puff.scale.x > 0 &&
      puff.scale.y > puff.scale.x && puff.material.map === map), '新烟缕正宽度、延展、有限偏转和共享纹理保持');
    current.forEach((frame, index) => {
      const [x, z] = horizontal(time, index);
      assert(Math.abs(frame.position[0] - x) < 4e-8 && Math.abs(frame.position[2] - z) < 4e-8,
        `当前真实工厂的水平轨迹与出生积分一致：${time}/${index}`);
    });
    if (frames.has(time)) assert.deepEqual(current, frames.get(time), '乱序同时间烟团逐项可重复');
    else frames.set(time, current);
    assert(current.every(frame => frame.position.every(Number.isFinite) && frame.scale.every(Number.isFinite) &&
      frame.opacity >= 0 && frame.opacity <= 0.13), '有效时间输入维持有界烟团');
  }
  assert.notDeepEqual(frames.get(12), frames.get(180), '时间定位必须真正改变烟团而非冻结更新');
  const currentGeometry = puffs.map(puff => puff.geometry);
  const currentMaterials = puffs.map(puff => puff.material), currentMaps = puffs.map(puff => puff.material.map);
  for (let i = 0; i < 20; i++) {
    chalet.setBurning(false); assert.equal(smoke.visible, false);
    chalet.update(12 + i / 60); assert.equal(smoke.visible, false);
    chalet.setBurning(true); assert.equal(smoke.visible, true);
  }
  assert(puffs.every((puff, i) => puff.geometry === currentGeometry[i] && puff.material === currentMaterials[i] &&
    puff.material.map === currentMaps[i]), '反复切换不得重建几何/材质/贴图');
  console.log(JSON.stringify({ ok: true, puffCount: 9, materials: 9, textures: 1,
    immediateVisibilityWithoutRAF: true, idempotentOnAndOff: true, repeatedToggleCycles: 20,
    preservedParameterFramesCompared: 9, independentHorizontalIntegration: true,
    outOfOrderDeterministic: true, longRunSeconds: 36000,
    timeChangesRealPuffs: true, geometryMaterialAndTextureIdentityPreserved: true,
    browserFullWorldOrPlush: false }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
