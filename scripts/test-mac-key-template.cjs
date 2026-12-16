const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { createSceneLoader } = require('./scene-test-loader.cjs');

const baselinePath = '/tmp/atelier-mac-key-template-baseline.json';
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const digest = array => hash(Buffer.from(array.buffer, array.byteOffset, array.byteLength));
// 优化前生产工厂的完整属性/拓扑/变换/材料快照，使回归测试不依赖临时文件。
const expectedHashes = {
  '95': '353288dec80e84aac76dc1f5718b0d328d5148b2959f1028991038af5814f326',
  '112': 'f32b269159dda8c756fdc886cba5a281790a6b21ea4664171e1db5b1fbfdbc2f',
  '140': 'ad50494d536cc49159051728d1d60c04bb6ef0fa7c9c4a9f6480928397fe1c0f',
  provided: '1746ee4ad11b3f37cedaaf43323b58b56e843add999828e4686a6b440196847b',
};
function snapshot(root) {
  const parts = [];
  root.traverse(object => {
    const part = { name: object.name, type: object.type, matrix: object.matrix.toArray(),
      matrixWorld: object.matrixWorld.toArray(), data: object.userData };
    if (object.isMesh) {
      part.attributes = Object.fromEntries(Object.entries(object.geometry.attributes).map(([name, attribute]) => [name,
        { count: attribute.count, itemSize: attribute.itemSize, normalized: attribute.normalized, bytes: digest(attribute.array) }]));
      part.index = object.geometry.index ? digest(object.geometry.index.array) : null;
      part.groups = object.geometry.groups; part.geometryData = object.geometry.userData;
      part.instances = object.isInstancedMesh ? { count: object.count, matrices: digest(object.instanceMatrix.array) } : null;
      const material = object.material;
      const texture = value => value ? { name: value.name, colorSpace: value.colorSpace, width: value.image?.width ?? null,
        height: value.image?.height ?? null, anisotropy: value.anisotropy } : null;
      part.material = { name: material.name, color: material.color.toArray(), emissive: material.emissive.toArray(),
        roughness: material.roughness, metalness: material.metalness, envMapIntensity: material.envMapIntensity,
        emissiveIntensity: material.emissiveIntensity, transparent: material.transparent, alphaTest: material.alphaTest,
        depthTest: material.depthTest, depthWrite: material.depthWrite, side: material.side,
        map: texture(material.map), emissiveMap: texture(material.emissiveMap) };
    }
    parts.push(part);
  });
  return JSON.parse(JSON.stringify(parts));
}

(async () => {
  const { load, THREE } = await createSceneLoader();
  const create = load('src/lib/scene/props/MacLaptop.ts').createMacLaptop;
  const originalExtrude = THREE.ExtrudeGeometry, originalClone = THREE.BufferGeometry.prototype.clone;
  const timings = [], constructionRuns = [], clones = [], templates = new Map();
  let recording = false, keycapExtrudes = 0;
  THREE.ExtrudeGeometry = class extends originalExtrude {
    constructor(shape, options) {
      super(shape, options);
      if (recording && options?.depth === 0.00065) keycapExtrudes++;
    }
  };
  THREE.BufferGeometry.prototype.clone = function (...args) {
    const result = originalClone.apply(this, args);
    if (recording) {
      if (!templates.has(this)) {
        const state = { geometry: this, disposed: 0 };
        this.addEventListener('dispose', () => state.disposed++); templates.set(this, state);
      }
      const state = { geometry: result, disposed: 0 };
      result.addEventListener('dispose', () => state.disposed++); clones.push(state);
    }
    return result;
  };
  let root;
  try {
    create(); recording = true;
    for (let run = 0; run < 7; run++) {
      const priorExtrudes = keycapExtrudes, priorTemplates = templates.size, priorClones = clones.length;
      const start = performance.now(); root = create(); timings.push(performance.now() - start);
      constructionRuns.push({ extrudes: keycapExtrudes - priorExtrudes, templates: templates.size - priorTemplates,
        clones: clones.length - priorClones });
    }
  } finally { THREE.ExtrudeGeometry = originalExtrude; THREE.BufferGeometry.prototype.clone = originalClone; }
  const timing = { runsMs: timings, medianMs: median(timings), constructionRuns };
  const states = {};
  for (const openAngle of [95, 112, 140]) states[String(openAngle)] = snapshot(create({ openAngle, screenGlow: 0.42, logoGlow: 0.7 }));
  const provided = new THREE.Texture(); provided.name = 'mac-test-provided-screen';
  const providedRoot = create({ screenTexture: provided }); states.provided = snapshot(providedRoot);
  assert.equal(providedRoot.getObjectByName('mac-screen').material.map, provided);
  const hashes = Object.fromEntries(Object.entries(states).map(([mode, state]) => [mode, hash(JSON.stringify(state))]));
  if (process.argv.includes('--baseline')) {
    fs.writeFileSync(baselinePath, JSON.stringify({ timing, states, hashes }));
    console.log(JSON.stringify({ baseline: baselinePath, timing, hashes })); return;
  }
  const baseline = fs.existsSync(baselinePath) ? JSON.parse(fs.readFileSync(baselinePath, 'utf8')) : null;
  assert.deepEqual(hashes, expectedHashes, '按键顺序、实际属性字节、拓扑、UV、实例矩阵、材料与三种开盖角全部保持');
  if (baseline) assert.deepEqual(states, baseline.states);
  const sizes = new Set(root.userData.keyboard.map(key => `${key.width}:${key.depth}`));
  assert.equal(root.userData.keyboard.length, 75); assert.equal(sizes.size, 10);
  for (const run of constructionRuns) assert.deepEqual(run, { extrudes: 10, templates: 10, clones: 75 },
    '每次工厂仅复用本次10种键帽模板，保留75键，不能跨工厂持有模板');
  for (const state of [...templates.values(), ...clones]) assert.equal(state.disposed, 1, '模板与变换副本均只释放一次');
  root.traverse(object => { if (object.isMesh) {
    assert(!templates.has(object.geometry)); assert(!clones.some(clone => clone.geometry === object.geometry));
  } });
  const second = create();
  assert.deepEqual(snapshot(second), snapshot(root), '连续创建没有被之前的键帽变换或释放污染');
  root.traverse(object => { if (object.isMesh) assert.notEqual(object.geometry, second.getObjectByName(object.name).geometry,
    '不同电脑不共享可被独立释放的最终网格'); });
  console.log(JSON.stringify({ ok: true, baselineTiming: baseline?.timing ?? null, timing,
    speedup: baseline ? baseline.timing.medianMs / timing.medianMs : null, hashes,
    keys: 75, uniqueSizes: 10, templatesDisposed: templates.size, clonesDisposed: clones.length, independentFactories: true }));
})().catch(error => { console.error(error); process.exitCode = 1; });
