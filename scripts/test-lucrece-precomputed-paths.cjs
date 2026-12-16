const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { createSceneLoader } = require('./scene-test-loader.cjs');

const modelFile = 'src/lib/scene/props/LucreceNecklace.ts';
const expectedSnapshot = '21b8a6d94959a66900f1108123049222ea6998b0c75ffd63809cb0d5a1c20f25';
const plain = value => JSON.parse(JSON.stringify(value));

// 仅测试加载时暴露私有轮廓；对照工厂恢复修改前的原26轮求解，磁盘源码保持不变。
async function loadVariant(originalSolver) {
  const loader = await createSceneLoader();
  const read = fs.readFileSync;
  fs.readFileSync = function (file, ...args) {
    let source = read.call(this, file, ...args);
    if (!String(file).endsWith(`/${modelFile}`) || typeof source !== 'string') return source;
    source += '\nexport { profiles as auditProfiles };\n';
    if (originalSolver) {
      const current = `  for (const { side, startY, endY } of LUCRECE_PEARL_PATHS) {\n    const path = new PearlPath(side, startY, endY); paths.push(path);`;
      const original = `  const centerPathLength = 24 * 0.0066;
  for (const [side, startY] of [[-1, 0.068], [1, 0.078]] as const) {
    let lo = 0.13, hi = 0.21;
    for (let i = 0; i < 26; i++) {
      const mid = (lo + hi) / 2, candidate = new PearlPath(side, startY, mid);
      if (candidate.getLength() < centerPathLength) lo = mid; else hi = mid;
    }
    const path = new PearlPath(side, startY, (lo + hi) / 2); paths.push(path);`;
      assert(source.includes(current), '对照加载必须命中实际生产珠链代码');
      source = source.replace(current, original);
    }
    return source;
  };
  try { return { ...loader, api: loader.load(modelFile) }; }
  finally { fs.readFileSync = read; }
}

// 独立保留原曲面反查、法线及弧长求解。读取当前轮廓/珠径，避免更新模型后悄悄用旧端点。
function solveOriginalEndpoints(THREE, profiles, pearlDiameter) {
  const profile = new THREE.CatmullRomCurve3(profiles.map(([y, x, z]) => new THREE.Vector3(x, y, z)), false, 'catmullrom', 0.25);
  function section(y) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2;
      if (profile.getPoint(mid).y < y) lo = mid; else hi = mid;
    }
    return profile.getPoint((lo + hi) / 2);
  }
  class OriginalPath extends THREE.Curve {
    constructor(side, startY, endY) {
      super(); this.side = side; this.startY = startY; this.endY = endY; this.arcLengthDivisions = 512;
    }
    getPoint(t, result = new THREE.Vector3()) {
      const y = this.startY + (this.endY - this.startY) * Math.sin(t * Math.PI / 2);
      const s = section(y), theta = this.side * (0.205 + 2.42 * t);
      const radius = pearlDiameter / 2;
      const below = section(y - 0.00005), above = section(y + 0.00005);
      const dx = (above.x - below.x) / 0.0001, dz = (above.z - below.z) / 0.0001;
      const circumferential = new THREE.Vector3(s.x * Math.cos(theta), 0, -s.z * Math.sin(theta));
      const vertical = new THREE.Vector3(dx * Math.sin(theta), 1, dz * Math.cos(theta));
      const normal = circumferential.cross(vertical).normalize();
      return result.set(s.x * Math.sin(theta), y, s.z * Math.cos(theta)).addScaledVector(normal, radius + 0.00015);
    }
  }
  return [[-1, 0.068], [1, 0.078]].map(([side, startY]) => {
    let lo = 0.13, hi = 0.21;
    for (let i = 0; i < 26; i++) {
      const mid = (lo + hi) / 2;
      if (new OriginalPath(side, startY, mid).getLength() < 24 * 0.0066) lo = mid; else hi = mid;
    }
    return { side, startY, endY: (lo + hi) / 2 };
  });
}

function snapshot(root) {
  const hash = crypto.createHash('sha256');
  const appendArray = array => hash.update(Buffer.from(array.buffer, array.byteOffset, array.byteLength));
  root.traverse(object => {
    hash.update(object.name);
    hash.update(JSON.stringify(object.matrix.toArray()));
    if (!object.isMesh) return;
    for (const [name, attribute] of Object.entries(object.geometry.attributes)) {
      hash.update(name); appendArray(attribute.array);
    }
    if (object.geometry.index) appendArray(object.geometry.index.array);
    if (object.instanceMatrix) appendArray(object.instanceMatrix.array);
  });
  return hash.digest('hex');
}

function summarize(values) {
  const sorted = [...values].sort((a, b) => a - b), middle = sorted.length / 2;
  return { samplesMs: values, minMs: sorted[0], medianMs: (sorted[middle - 1] + sorted[middle]) / 2, maxMs: sorted.at(-1) };
}

(async () => {
  const current = await loadVariant(false);
  const { api, THREE } = current;
  const recomputed = solveOriginalEndpoints(THREE, api.auditProfiles, api.LUCRECE_SPEC.pearlDiameter);
  if (process.argv.includes('--recompute')) {
    console.log(JSON.stringify({ 说明: '原26轮求解的精确结果；轮廓或规格变更后更新常量并复跑完整回归。', pearlPaths: recomputed }, null, 2));
    return;
  }
  assert.equal(api.LUCRECE_SPEC.pearlCount, 50, '珠数变化需要重新生成珠链规格与端点');
  assert.equal(api.LUCRECE_SPEC.pearlDiameter, 0.006, '珠径变化需要复算端点');
  assert.equal(api.LUCRECE_SPEC.necklaceLength, 0.44, '链长规格变化需要重新审核珠链');
  assert.deepEqual(plain(api.LUCRECE_PEARL_PATHS), recomputed, '轮廓或珠链参数变化必须按原求解器复算端点');
  assert(Object.isFrozen(api.LUCRECE_PEARL_PATHS) && api.LUCRECE_PEARL_PATHS.every(Object.isFrozen), '预计算规格不可被运行时修改');
  const original = await loadVariant(true);
  const before = original.api.createLucreceNecklaceDisplay();
  const after = api.createLucreceNecklaceDisplay();
  assert.equal(snapshot(before), expectedSnapshot, '原完整模型几何、UV、法线、索引及对象/实例矩阵快照');
  assert.equal(snapshot(after), expectedSnapshot, '预计算后完整模型逐字节保持原快照');
  const beforePearls = before.getObjectByName('lucrece-50-glass-pearls');
  const afterPearls = after.getObjectByName('lucrece-50-glass-pearls');
  assert.deepEqual(plain(afterPearls.userData.centers), plain(beforePearls.userData.centers), '50颗珍珠的精确双精度中心不变');
  assert.deepEqual(plain(after.getObjectByName('lucrece-necklace').userData.chainAudit),
    plain(before.getObjectByName('lucrece-necklace').userData.chainAudit), '前珠链、后扣链和延长链审计精确不变');
  const result = { pearlPaths: recomputed, snapshot: expectedSnapshot, pearlCenters: afterPearls.count, equalChainAudit: true };
  if (process.argv.includes('--benchmark')) {
    // 同进程交替计真实生产工厂的同步创建CPU，避免独立进程热度或顺序偏差；不设易波动的耗时断言。
    const factories = [
      ['necklace', () => original.api.createLucreceNecklaceDisplay(), () => api.createLucreceNecklaceDisplay()],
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
      result.cpu[name] = { original: summarize(samples[0]), precomputed: summarize(samples[1]) };
    }
    result.environment = 'Node sandbox同步建模CPU；不含加载、渲染和本机GPU帧率；每工厂warmup2、交替重复6';
  }
  console.log(JSON.stringify(result, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
