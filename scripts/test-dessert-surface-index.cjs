const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { createSceneLoader } = require('./scene-test-loader.cjs');

const baselinePath = '/tmp/atelier-dessert-surface-baseline.json';
// 优化前真实生产构造器的完整快照（9 网格、全部实例及承托数据），不依赖 /tmp 文件留存。
const originalStateHash = 'fec3163e6b930a9785455ded4acf69f62d16a286ebfbb04826be015cfbc60c85';
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const digest = value => crypto.createHash('sha256').update(Buffer.from(value.buffer, value.byteOffset, value.byteLength)).digest('hex');
function snapshot(root) {
  const meshes = [];
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    meshes.push({ name: mesh.name, count: mesh.count ?? 1, attributes: Object.fromEntries(
      Object.entries(mesh.geometry.attributes).map(([name, attribute]) => [name, digest(attribute.array)])),
      index: mesh.geometry.index ? digest(mesh.geometry.index.array) : null,
      matrices: mesh.instanceMatrix ? digest(mesh.instanceMatrix.array) : null,
      colors: mesh.instanceColor ? digest(mesh.instanceColor.array) : null });
  });
  return { meshes, food: JSON.parse(JSON.stringify(root.userData.food)) };
}

(async () => {
  const { load, THREE } = await createSceneLoader();
  const create = load('src/lib/scene/props/DessertPlatter.ts').createHomeDessertPlatter;
  const original = THREE.Raycaster.prototype.intersectObject;
  const phases = new Map(), indexPhases = new Map(), runs = [];
  let recording = false;
  const recordIndex = (name, start) => {
    if (!recording) return;
    const phase = indexPhases.get(name) ?? { calls: 0, ms: 0 };
    phase.calls++; phase.ms += performance.now() - start; indexPhases.set(name, phase);
  };
  let indexModule, OriginalIndex, originalFirstPoint;
  if (!process.argv.includes('--baseline')) {
    indexModule = load('src/lib/scene/props/DessertSurfaceIndex.ts');
    OriginalIndex = indexModule.DessertSurfaceIndex;
    originalFirstPoint = OriginalIndex.prototype.firstPoint;
    indexModule.DessertSurfaceIndex = class extends OriginalIndex {
      constructor(mesh, direction) {
        const start = performance.now(); super(mesh, direction);
        recordIndex(`${mesh.name}:build`, start);
      }
    };
    OriginalIndex.prototype.firstPoint = function (...args) {
      const start = performance.now(), point = originalFirstPoint.apply(this, args);
      recordIndex(`${this.mesh.name}:query`, start); return point;
    };
  }
  THREE.Raycaster.prototype.intersectObject = function (object, ...args) {
    if (!recording) return original.call(this, object, ...args);
    const start = performance.now(), result = original.call(this, object, ...args);
    const phase = phases.get(object.name) ?? { calls: 0, ms: 0 };
    phase.calls++; phase.ms += performance.now() - start; phases.set(object.name, phase);
    return result;
  };
  let root;
  try {
    create(); // 同一真实生产构造器预热 JIT，转译与模块载入不计入造模 CPU。
    recording = true;
    for (let i = 0; i < 5; i++) {
      const start = performance.now(); root = create(); runs.push(performance.now() - start);
    }
  } finally {
    THREE.Raycaster.prototype.intersectObject = original;
    if (OriginalIndex) { indexModule.DessertSurfaceIndex = OriginalIndex; OriginalIndex.prototype.firstPoint = originalFirstPoint; }
  }
  const timing = { runsMs: runs, medianMs: median(runs), raycastPhases: Object.fromEntries(
    [...phases].map(([name, value]) => [name, { callsPerRun: value.calls / runs.length, meanMsPerRun: value.ms / runs.length }])),
    surfaceIndexPhases: Object.fromEntries([...indexPhases].map(([name, value]) => [name,
      { callsPerRun: value.calls / runs.length, meanMsPerRun: value.ms / runs.length }])) };
  const state = snapshot(root);
  if (process.argv.includes('--baseline')) {
    fs.writeFileSync(baselinePath, JSON.stringify({ timing, state }));
    console.log(JSON.stringify({ baseline: baselinePath, timing })); return;
  }
  const baseline = fs.existsSync(baselinePath) ? JSON.parse(fs.readFileSync(baselinePath, 'utf8')) : null;
  assert.equal(crypto.createHash('sha256').update(JSON.stringify(state)).digest('hex'), originalStateHash,
    '真实几何、拓扑、UV、颜色、全部实例矩阵和承托审计须与优化前逐字节一致');
  if (baseline) assert.deepEqual(state, baseline.state);
  const { DessertSurfaceIndex } = load('src/lib/scene/props/DessertSurfaceIndex.ts');
  let comparisons = 0, misses = 0, maximumError = 0;
  const compare = (mesh, index, origin, direction) => {
    const expected = new THREE.Raycaster(origin, direction).intersectObject(mesh, false)[0]?.point;
    const actual = index.firstPoint(origin, new THREE.Vector3()); comparisons++;
    assert.equal(!!actual, !!expected, `${mesh.name} 命中一致: ${origin.toArray()}`);
    if (!actual) { misses++; return; }
    const error = actual.distanceTo(expected); maximumError = Math.max(maximumError, error);
    assert(error <= 1e-12, `${mesh.name} 实际三角形首命中误差 ${error}`);
  };
  const down = new THREE.Vector3(0, -1, 0);
  for (const name of ['dessert-six-mini-cheesecake-black-crumb-tops', 'dessert-whole-and-half-cocoa-mochi-shells']) {
    const mesh = root.getObjectByName(name), index = new DessertSurfaceIndex(mesh, down);
    const bounds = mesh.geometry.boundingBox, p = mesh.geometry.attributes.position;
    // 全覆盖网格含食物之间的空隙、边界外点及不同高度遮挡。
    for (let i = 0; i <= 40; i++) for (let j = 0; j <= 30; j++) {
      const x = bounds.min.x - 0.002 + (bounds.max.x - bounds.min.x + 0.004) * i / 40;
      const z = bounds.min.z - 0.002 + (bounds.max.z - bounds.min.z + 0.004) * j / 30;
      compare(mesh, index, new THREE.Vector3(x, i % 3 === 0 ? 0.0541 : 0.2, z), down);
    }
    // 实际 Float32 顶点和其两侧微偏移，比名义圆形采样更能检验格边、咬口和封口。
    for (let i = 0; i < p.count; i += 29) for (const offset of [-1e-10, 0, 1e-10])
      compare(mesh, index, new THREE.Vector3(p.getX(i) + offset, 0.2, p.getZ(i) - offset), down);
    const supports = name.includes('cheesecake') ? root.userData.food.crumbSupports : root.userData.food.cocoaSupports;
    for (const [x, , z] of supports) compare(mesh, index, new THREE.Vector3(x, 0.2, z), down);
  }
  const core = root.getObjectByName('dessert-half-mochi-closed-green-pistachio-core');
  const outward = new THREE.Vector3(...root.userData.food.cutNormal), inward = outward.clone().negate();
  const coreIndex = new DessertSurfaceIndex(core, inward), half = root.userData.food.half;
  for (let i = 0; i <= 45; i++) for (let j = 0; j <= 25; j++) {
    const x = -0.04 + i / 45 * 0.08, y = 0.009 + j / 25 * 0.06;
    const origin = new THREE.Vector3(half.x + x * Math.cos(half.yaw), y, half.z - x * Math.sin(half.yaw)).addScaledVector(outward, 0.02);
    compare(core, coreIndex, origin, inward);
  }
  const p = core.geometry.attributes.position;
  for (let i = 0; i < p.count; i += 7) compare(core, coreIndex,
    new THREE.Vector3().fromBufferAttribute(p, i).addScaledVector(outward, 0.08), inward);
  for (const point of root.userData.food.grainSupports) compare(core, coreIndex,
    new THREE.Vector3(...point).addScaledVector(outward, 0.02), inward);
  // 实际几何在非均匀缩放/旋转后的静态坐标，并分别验证三种材质面向；索引不修改共享几何。
  const tops = root.getObjectByName('dessert-six-mini-cheesecake-black-crumb-tops');
  for (const side of [THREE.FrontSide, THREE.BackSide, THREE.DoubleSide]) {
    const transformed = new THREE.Mesh(tops.geometry, tops.material.clone());
    transformed.material.side = side;
    transformed.position.set(0.3, 0.7, -0.2); transformed.rotation.set(0.17, 0.43, -0.09);
    transformed.scale.set(1.3, 0.72, 1.15); transformed.updateMatrixWorld(true);
    const direction = down.clone().transformDirection(transformed.matrixWorld);
    const index = new DessertSurfaceIndex(transformed, direction);
    for (const [x, , z] of root.userData.food.crumbSupports.slice(0, 96)) compare(transformed, index,
      new THREE.Vector3(x, 0.2, z).applyMatrix4(transformed.matrixWorld), direction);
    transformed.material.dispose();
  }
  console.log(JSON.stringify({ ok: true, baselineTiming: baseline?.timing ?? null, timing,
    cpuSpeedup: baseline ? baseline.timing.medianMs / timing.medianMs : null,
    comparisons, misses, maximumError, byteIdenticalMeshes: state.meshes.length, audit: state.food.audit }));
})().catch(error => { console.error(error); process.exitCode = 1; });
