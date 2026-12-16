const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { createSceneLoader } = require('./scene-test-loader.cjs');

const modelFile = 'src/lib/scene/props/DjiGiftDrone.ts';
// 最新离线版基线：护桨截面6段，机壳纵向56段、径向40段；标签缓存对照保持相同几何。
const expectedGeometry = '6e53ce7abf007de4712d48e3e35a5a30f6bba1e1d8e0e897190fb32caab7b71d';
const plain = value => JSON.parse(JSON.stringify(value));

// 测试中恢复原每顶点扫描；性能对照不插入计数器，磁盘模型保持生产版本。
async function loadVariant(original, { observe = false, tieFixture = false } = {}) {
  const loader = await createSceneLoader();
  const read = fs.readFileSync;
  fs.readFileSync = function (file, ...args) {
    let source = read.call(this, file, ...args);
    if (!String(file).endsWith(`/${modelFile}`) || typeof source !== 'string') return source;
    if (original) {
      const cache = `    let nearest = rowSurface.get(z);
    if (!nearest) {
      nearest = surface.reduce((best, point) =>
        Math.abs(point.x - z) < Math.abs(best.x - z) ? point : best,
      );
      rowSurface.set(z, nearest);
    }`;
      const scan = `    const nearest = surface.reduce((best, point) =>
      Math.abs(point.x - z) < Math.abs(best.x - z) ? point : best,
    );`;
      assert(source.includes(cache), '对照工厂必须命中实际标签缓存代码');
      source = source.replace(cache, scan);
      source = source.replace('  const rowSurface = new Map<number, THREE.Vector3>();\n', '');
    }
    if (observe) {
      const comparison = 'Math.abs(point.x - z) < Math.abs(best.x - z) ? point : best,';
      assert(source.includes(comparison), '观察原reduce回调的实际比较次数');
      source = source.replace(comparison, '(auditLabelComparisons++, Math.abs(point.x - z) < Math.abs(best.x - z) ? point : best),');
      source += '\nexport let auditLabelComparisons=0;\n';
    }
    if (tieFixture) {
      const surface = 'const surface = hullCurve().getPoints(600);';
      assert(source.includes(surface), '平局夹具使用实际标签贴合路径');
      source = source.replace(surface, 'const surface = [new THREE.Vector3(0,.02,.01),new THREE.Vector3(0,.03,.02),new THREE.Vector3(0,.04,.03)];');
    }
    return source;
  };
  try { return { ...loader, api: loader.load(modelFile) }; }
  finally { fs.readFileSync = read; }
}

function snapshot(root) {
  const geometry = crypto.createHash('sha256');
  const metadata = crypto.createHash('sha256');
  const materials = crypto.createHash('sha256');
  const appendArray = array => geometry.update(Buffer.from(array.buffer, array.byteOffset, array.byteLength));
  root.traverse(object => {
    geometry.update(object.name); geometry.update(JSON.stringify(object.matrix.toArray()));
    metadata.update(JSON.stringify({ name: object.name, type: object.type, userData: object.userData,
      visible: object.visible, castShadow: object.castShadow, receiveShadow: object.receiveShadow, renderOrder: object.renderOrder }));
    if (!object.isMesh) return;
    for (const [name, attribute] of Object.entries(object.geometry.attributes)) { geometry.update(name); appendArray(attribute.array); }
    if (object.geometry.index) appendArray(object.geometry.index.array);
    if (object.instanceMatrix) appendArray(object.instanceMatrix.array);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      const values = { type: material.type, name: material.name };
      for (const key of ['roughness', 'metalness', 'clearcoat', 'clearcoatRoughness', 'emissiveIntensity', 'transparent', 'opacity',
        'depthWrite', 'depthTest', 'side', 'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits']) values[key] = material[key];
      for (const key of ['color', 'emissive']) if (material[key]) values[key] = material[key].toArray();
      if (material.map) values.map = { type: material.map.isCanvasTexture ? 'CanvasTexture' : material.map.type,
        width: material.map.image.width, height: material.map.image.height, colorSpace: material.map.colorSpace,
        anisotropy: material.map.anisotropy, wrapS: material.map.wrapS, wrapT: material.map.wrapT,
        repeat: material.map.repeat.toArray(), offset: material.map.offset.toArray(), flipY: material.map.flipY,
        minFilter: material.map.minFilter, magFilter: material.map.magFilter };
      materials.update(JSON.stringify(values));
    }
  });
  return { geometry: geometry.digest('hex'), metadata: metadata.digest('hex'), materials: materials.digest('hex') };
}

function summarize(values) {
  const sorted = [...values].sort((a, b) => a - b), middle = sorted.length / 2;
  return { samplesMs: values, minMs: sorted[0], medianMs: (sorted[middle - 1] + sorted[middle]) / 2, maxMs: sorted.at(-1) };
}

(async () => {
  const current = await loadVariant(false), original = await loadVariant(true);
  const before = original.api.createDjiGiftDrone(), after = current.api.createDjiGiftDrone();
  const beforeSnapshot = snapshot(before), afterSnapshot = snapshot(after);
  assert.equal(beforeSnapshot.geometry, expectedGeometry, '原模型完整属性、UV、索引、对象及实例矩阵快照');
  assert.deepEqual(afterSnapshot, beforeSnapshot, '几何、全部对象元数据和材质贴图参数SHA均保持原值');
  assert.deepEqual(plain(after.userData), plain(before.userData), '尺寸、边界、桨片、拾取信息和绘制预算保持原值');
  assert.deepEqual(snapshot(current.api.createDjiGiftDrone()), beforeSnapshot, '缓存局限于每次工厂创建，不污染下一实例');
  const label = after.getObjectByName('drone-top-dji-and-mode-panel');
  const position = label.geometry.getAttribute('position');
  const rows = new Set(Array.from({ length: position.count }, (_, i) => position.getZ(i)));
  assert.equal(position.count, 1649); assert.equal(rows.size, 97);
  const observedOriginal = await loadVariant(true, { observe: true });
  const observedCurrent = await loadVariant(false, { observe: true });
  observedOriginal.api.createDjiGiftDrone(); observedCurrent.api.createDjiGiftDrone();
  assert.equal(observedOriginal.api.auditLabelComparisons, 1649 * 600, '原工厂每顶点进行600次曲面比较');
  assert.equal(observedCurrent.api.auditLabelComparisons, 97 * 600, '实际缓存工厂只对97行扫描');
  const tieOriginal = await loadVariant(true, { tieFixture: true });
  const tieCurrent = await loadVariant(false, { tieFixture: true });
  const tieBefore = tieOriginal.api.createDjiGiftDrone(), tieAfter = tieCurrent.api.createDjiGiftDrone();
  assert.deepEqual(snapshot(tieAfter), snapshot(tieBefore), '等距曲面点保持原遍历顺序和平局选首点规则');
  const tiePositions = tieAfter.getObjectByName('drone-top-dji-and-mode-panel').geometry.getAttribute('position');
  for (let i = 0; i < tiePositions.count; i++) {
    const c = Math.min(1, Math.pow(Math.abs(tiePositions.getX(i)) / .02, 1 / .78));
    const expectedY = Math.fround(.0282 + Math.pow(1 - c * c, .72 / 2) * .01 + .00018);
    assert.equal(tiePositions.getY(i), expectedY, '严格<比较保留第一个等距曲面点');
  }
  const result = { snapshots: afterSnapshot, labelVertices: position.count, rows: rows.size,
    originalComparisons: observedOriginal.api.auditLabelComparisons, cachedComparisons: observedCurrent.api.auditLabelComparisons,
    tieFixture: true, meshes: after.userData.meshCount, triangles: after.userData.triangleCount };
  if (process.argv.includes('--benchmark')) {
    const factories = [
      ['dji', () => original.api.createDjiGiftDrone(), () => current.api.createDjiGiftDrone()],
      ['glass-cabinet', () => original.load('src/lib/scene/home/HomeFurnishings.ts').createGlassDisplayCabinet({ loadExternalAssets: false }),
        () => current.load('src/lib/scene/home/HomeFurnishings.ts').createGlassDisplayCabinet({ loadExternalAssets: false })],
    ];
    result.cpu = {};
    for (const [name, oldFactory, newFactory] of factories) {
      for (let i = 0; i < 2; i++) { await oldFactory().ready; await newFactory().ready; }
      const samples = [[], []];
      for (let i = 0; i < 6; i++) for (const index of (i % 2 ? [1, 0] : [0, 1])) {
        const start = performance.now(), root = [oldFactory, newFactory][index]();
        samples[index].push(performance.now() - start); await root.ready;
      }
      result.cpu[name] = { original: summarize(samples[0]), cached: summarize(samples[1]) };
    }
    result.environment = 'Node sandbox同步建模CPU；不含加载、渲染或本机GPU帧率；不插计数器，每工厂warmup2、交替重复6';
  }
  console.log(JSON.stringify(result, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
