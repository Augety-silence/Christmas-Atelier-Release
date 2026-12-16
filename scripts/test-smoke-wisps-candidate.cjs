const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const { loadRound19BaselineChalet } = require('./round19-baseline-factories.cjs');
const plain = value => JSON.parse(JSON.stringify(value));
const hash = data => crypto.createHash('sha256').update(data).digest('hex');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const api = load('src/lib/scene/exterior/SmokeWispsCandidate.ts');
  const trajectory = load('src/lib/scene/exterior/SmokeWindTrajectory.ts').sampleSmokeWindTrajectory;
  const createChalet = loadRound19BaselineChalet(load).createChalet;
  const data = api.createSmokeWispTextureData();
  assert.equal(data.width, 128); assert.equal(data.data.length, 128 * 128 * 4);
  assert.equal(hash(data.data), hash(api.createSmokeWispTextureData().data));
  assert.notEqual(hash(data.data), hash(api.createSmokeWispTextureData({ seed: 71 }).data));
  for (const options of [{ textureSize: 63 }, { textureSize: 96 }, { textureSize: 512 }, { seed: -1 }, { seed: Infinity }, { seed: .5 }])
    assert.throws(() => api.createSmokeWispTextureData(options));
  let maximumAlpha = 0, totalAlpha = 0, momentX = 0, momentY = 0, opaquePixels = 0, asymmetry = 0;
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const i = (y * 128 + x) * 4, alpha = data.data[i + 3];
    assert.equal(data.data[i], 255); assert.equal(data.data[i + 1], 255); assert.equal(data.data[i + 2], 255);
    if (x === 0 || y === 0 || x === 127 || y === 127) assert.equal(alpha, 0, '四边必须透明，mipmap无矩形边');
    maximumAlpha = Math.max(maximumAlpha, alpha); totalAlpha += alpha;
    momentX += alpha * (x - 63.5) ** 2; momentY += alpha * (y - 63.5) ** 2;
    if (alpha > 32) opaquePixels++;
    asymmetry += Math.abs(alpha - data.data[(y * 128 + 127 - x) * 4 + 3]);
  }
  assert(maximumAlpha > 140 && maximumAlpha < 240, '烟缕核心有密度且保留稀薄余量');
  assert(momentY / momentX > 1.5, '烟缕内部密度纵向展开，不是原圆球alpha');
  assert(asymmetry > 10000, '纹理必须含确定性团块变化');
  fs.writeFileSync('/tmp/smoke-wisps-alpha.rgba', data.data);
  const texture = api.createSmokeWispTexture();
  assert.equal(texture.generateMipmaps, true); assert.equal(texture.minFilter, THREE.LinearMipmapLinearFilter);
  assert.equal(texture.magFilter, THREE.LinearFilter); assert.equal(texture.colorSpace, THREE.NoColorSpace);
  assert.equal(texture.version, 1); texture.dispose();

  let shapeCases = 0, minimumWidth = Infinity, maximumWidth = 0, minimumHeight = Infinity, maximumHeight = 0, maximumAreaFactor = 0;
  for (let k = 0; k < 1000; k++) for (let index = 0; index < 9; index++) {
    const time = k * .071031, shape = api.sampleSmokeWispShape(time, index), base = trajectory(time, index, -1.7);
    assert.equal(shape.phase, base.phase); assert.equal(shape.scaleZ, base.scale);
    assert(Object.values(shape).every(Number.isFinite));
    assert(shape.widthFactor >= .615 && shape.widthFactor <= .815);
    assert(shape.heightFactor >= 1.285 && shape.heightFactor <= 1.475);
    assert(Math.abs(shape.rotationOffset) <= .0900000001);
    minimumWidth = Math.min(minimumWidth, shape.widthFactor); maximumWidth = Math.max(maximumWidth, shape.widthFactor);
    minimumHeight = Math.min(minimumHeight, shape.heightFactor); maximumHeight = Math.max(maximumHeight, shape.heightFactor);
    maximumAreaFactor = Math.max(maximumAreaFactor, shape.widthFactor * shape.heightFactor); shapeCases++;
  }
  assert(maximumAreaFactor < 1.17, '无新增draw仍需限制烟缕矩形覆盖面积');
  // 独立忽略两路正弦的相关性，取最坏上包络；再用导数界覆盖格点间隙。
  let upperEnvelopeMaximum = 0;
  for (let i = 0; i <= 10000; i++) {
    const p = i / 10000, s = p * p * (3 - 2 * p), e = Math.sin(Math.PI * p);
    upperEnvelopeMaximum = Math.max(upperEnvelopeMaximum, (.64 + .15 * s + .025 * e) * (1.32 + .12 * s + .035 * e));
  }
  const areaLipschitzBound = (.15 * 1.5 + .025 * Math.PI) * 1.475 + .815 * (.12 * 1.5 + .035 * Math.PI);
  const globalBillboardAreaUpperBound = upperEnvelopeMaximum + areaLipschitzBound / 10000;
  assert(globalBillboardAreaUpperBound < 1.17, '全部相位、全部索引的覆盖面积上界应有余量');
  for (const time of [-1, NaN, Infinity]) assert.throws(() => api.sampleSmokeWispShape(time, 0));
  for (const index of [-1, 9, .5, Infinity]) assert.throws(() => api.sampleSmokeWispShape(1, index));
  for (let cycle = 1; cycle < 20; cycle++) for (let i = 0; i < 9; i++) {
    const birth = (cycle - i / 9) / .15, h = 1e-7;
    assert(trajectory(birth - h, i, -1.7).opacity < 1e-7 && trajectory(birth + h, i, -1.7).opacity < 1e-7,
      '缩放回收跳变仍由原近零alpha包络遮蔽');
  }

  function fixture(nested = false) {
    const chalet = createChalet(); let updateCalls = 0, seekCalls = 0, chaletCalls = 0;
    const captured = chalet.update;
    const world = { chalet,
      update(time) { assert.equal(this, world, '必须保留原world receiver'); updateCalls++; if (nested) this.seek(time); else { chaletCalls++; captured.call(chalet, time); } },
      seek(time) { assert.equal(this, world, 'seek必须保留原world receiver'); seekCalls++; chaletCalls++; captured.call(chalet, time); },
    };
    const smoke = chalet.root.getObjectByName('chalet-chimney-smoke'), puffs = [...smoke.children];
    const snap = () => plain(puffs.map(puff => ({ position: puff.position.toArray(), scale: puff.scale.toArray(), opacity: puff.material.opacity,
      rotation: puff.material.rotation, materialVersion: puff.material.version, map: puff.material.map.uuid,
      color: puff.material.color.toArray(), transparent: puff.material.transparent, depthWrite: puff.material.depthWrite })));
    return { chalet, world, smoke, puffs, snap, counts: () => ({ updateCalls, seekCalls, chaletCalls }) };
  }
  const f = fixture(); f.world.seek(16);
  const before = f.snap(), originals = { update: f.world.update, seek: f.world.seek, chaletUpdate: f.chalet.update };
  const originalMaterials = f.puffs.map(p => p.material), originalMaps = f.puffs.map(p => p.material.map), originalGeometry = f.puffs.map(p => p.geometry);
  const hooks = f.puffs.map(p => p.material.onBeforeCompile);
  const candidate = api.installSmokeWispsCandidate(f.world);
  assert.equal(new Set(f.puffs.map(p => p.material.map)).size, 1);
  assert.throws(() => api.installSmokeWispsCandidate(f.world), /已有接管/);
  assert.throws(() => api.installSmokeWispsCandidate({ ...f.world }), /已有接管/, '共享同烟root也不能重叠');
  let disposedTextures = 0; candidate.texture.addEventListener('dispose', () => disposedTextures++);
  const deterministic = new Map(), frames = [], initialVersion = candidate.texture.version;
  for (const time of [0, 3, 8, 16, 1 / 60, 180, 36000, 12, 3, 12, 0]) {
    const callsBefore = f.counts(); f.world.seek(time);
    assert.equal(f.counts().chaletCalls - callsBefore.chaletCalls, 1, '候选不得再调用一次chalet/world更新');
    const current = f.snap();
    f.puffs.forEach((puff, i) => {
      const base = trajectory(time, i, -1.7), shape = api.sampleSmokeWispShape(time, i);
      assert.deepEqual(puff.position.toArray(), [base.x, base.y, base.z]); assert.equal(puff.material.opacity, base.opacity);
      assert.deepEqual(puff.scale.toArray(), [shape.scaleX, shape.scaleY, base.scale]);
      assert.equal(puff.material, originalMaterials[i]); assert.equal(puff.geometry, originalGeometry[i]);
      assert.equal(puff.material.onBeforeCompile, hooks[i]); assert.equal(puff.material.version, before[i].materialVersion);
      assert.deepEqual(puff.material.color.toArray(), before[i].color);
    });
    if (deterministic.has(time)) assert.deepEqual(current, deterministic.get(time), '乱序同时间逐项可重复'); else deterministic.set(time, current);
    const once = f.snap(); candidate.apply(time); assert.deepEqual(f.snap(), once, '重复apply不得累积scale');
    assert.equal(candidate.texture.version, initialVersion, '逐帧无纹理needsUpdate/上传');
    frames.push({ time, spriteCount: f.smoke.children.length, positionAndOpacityPreserved: true });
  }
  f.chalet.setBurning(false); assert.equal(f.smoke.visible, false); f.world.update(12); assert.equal(f.smoke.visible, false);
  f.chalet.setBurning(true); assert.equal(f.smoke.visible, true);
  const valid = f.snap(), callsBeforeInvalid = f.counts(); assert.throws(() => f.world.update(NaN));
  assert.deepEqual(f.snap(), valid); assert.deepEqual(f.counts(), callsBeforeInvalid, '非法时间在原update之前拒绝');
  const stats = plain(candidate.stats()), disposal = plain(candidate.dispose()); candidate.dispose();
  assert.equal(disposal.restored, true); assert.equal(disposedTextures, 1);
  assert.equal(f.world.update, originals.update); assert.equal(f.world.seek, originals.seek); assert.equal(f.chalet.update, originals.chaletUpdate);
  assert(f.puffs.every((p, i) => p.material.map === originalMaps[i]));
  assert(f.puffs.every((p, i) => p.scale.toArray().every((v, j) => v === before[i].scale[j]) && p.material.rotation === before[i].rotation));
  assert.throws(() => candidate.apply(1), /已释放/);

  const nested = fixture(true), nestedCandidate = api.installSmokeWispsCandidate(nested.world);
  nested.world.update(8); assert.deepEqual(nested.counts(), { updateCalls: 1, seekCalls: 1, chaletCalls: 1 });
  assert.equal(nestedCandidate.stats().applicationCount, 1, '嵌套公开seek只在外层应用一次'); assert.equal(nestedCandidate.dispose().restored, true);
  const exceptional = fixture(), exceptionOriginal = exceptional.world.update;
  exceptional.world.update = function(time) { exceptionOriginal.call(this, time); throw new Error('injected-world-update'); };
  const exceptionCandidate = api.installSmokeWispsCandidate(exceptional.world);
  try { assert.throws(() => exceptional.world.update(8), /injected/); assert.equal(exceptionCandidate.stats().applicationCount, 0); }
  finally { exceptionCandidate.dispose(); }
  assert(exceptional.puffs.every(p => p.material.map !== exceptionCandidate.texture));
  const thirdParty = fixture(), externalCandidate = api.installSmokeWispsCandidate(thirdParty.world); thirdParty.world.seek(3);
  const external = () => 'external'; thirdParty.world.update = external; thirdParty.puffs[0].scale.set(2, 3, 4);
  const externalDisposal = plain(externalCandidate.dispose());
  assert.equal(externalDisposal.restored, false); assert.equal(thirdParty.world.update, external); assert.deepEqual(thirdParty.puffs[0].scale.toArray(), [2, 3, 4]);
  const writable = fixture(); Object.defineProperty(writable.world, 'seek', { value: writable.world.seek, writable: false, configurable: true });
  const originalUpdate = writable.world.update; assert.throws(() => api.installSmokeWispsCandidate(writable.world));
  assert.equal(writable.world.update, originalUpdate); assert.equal(new Set(writable.puffs.map(p => p.material.map)).size, 1);
  assert.equal(Object.getOwnPropertySymbols(writable.world).length, 0, '安装失败必须撤销所有权标记');

  const report = { ok: true, moduleSha256: hash(fs.readFileSync('src/lib/scene/exterior/SmokeWispsCandidate.ts')), texture: {
    size: [128, 128], rgbaSha256: hash(data.data), maximumAlpha, meanAlpha: totalAlpha / (128 * 128), above32Pixels: opaquePixels,
    verticalToHorizontalSecondMomentRatio: momentY / momentX, horizontalMirrorDifference: asymmetry,
    cpuBytes: data.data.byteLength, estimatedGpuMipBytes: stats.estimatedGpuMipBytes,
    original64RgbaMipBytes: 21844, replacementMipByteDelta: stats.estimatedGpuMipBytes - 21844, borderTransparent: true },
    shapeCases, minimumWidth, maximumWidth, minimumHeight, maximumHeight, maximumAreaFactor,
    globalBillboardAreaUpperBound, areaLipschitzBound, frames, candidateStats: stats,
    receiverCorrect: true, noDuplicateWorldOrChaletUpdate: true, nestedPublicSeekOneApplication: true, burningSwitchPreserved: true,
    textureVersionStable: true, noNewMaterialGeometrySprite: true, outOfOrderDeterministic: true, normalDisposal: disposal,
    exceptionFinallyDisposal: true, thirdPartyDisposal: externalDisposal, setupFailureRestored: true,
    baselineFactory: 'docs/exploration/round19-baseline-factories.json',
    scope: 'B__固定接入前完整createChalet工厂与生产轨迹、确定纹理和形态公式的历史候选专项；未执行GPU、原生A/B或当前默认动画验收。' };
  fs.writeFileSync('docs/exploration/smoke-wisps-candidate-qa.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
})().catch(error => { console.error(error); process.exitCode = 1; });
