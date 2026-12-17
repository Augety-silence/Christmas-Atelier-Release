const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const tree = load('src/lib/scene/tree.ts').createTree();
  assert.equal(tree.ornaments.length, 95);
  const source = fs.readFileSync('src/lib/scene/engine.ts', 'utf8');
  const start = source.indexOf('    const scattered = this.settings.scattered;');
  const end = source.indexOf('    const doorChanged =', start);
  assert(start > 0 && end > start);
  const current = source.slice(start, end);
  const previous = fs.readFileSync('scripts/fixtures/tree-settling-before.ts', 'utf8');
  const compile = body => {
    let calls = 0;
    const math = Object.create(Math); math.exp = value => { calls++; return Math.exp(value); };
    const exports = {};
    vm.runInNewContext(ts.transpileModule(`export function step(animationDt: number) { ${body} }`, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, { exports, Math: math });
    return { step: exports.step, calls: () => calls };
  };
  const state = () => ({
    settings: { scattered: false }, elapsed: 0, scattering: false,
    tree: {
      ornaments: tree.ornaments.map(o => {
        const object = new THREE.Object3D(); object.position.copy(o.object.position);
        return { home: o.home.clone(), away: o.away.clone(), object };
      }),
      needles: { material: new THREE.MeshStandardMaterial() },
      frosted: { material: new THREE.MeshStandardMaterial() },
      foliage: { material: new THREE.MeshStandardMaterial() }, star: new THREE.Object3D(),
    },
    ornamentInstances: { updated: false, update(value) { this.updated = value; } },
  });
  const snapshot = s => ({ positions: s.tree.ornaments.map(o => o.object.position.toArray()),
    rotations: s.tree.ornaments.map(o => o.object.rotation.y), star: s.tree.star.rotation.y,
    surfaces: [s.tree.needles, s.tree.frosted, s.tree.foliage].map(o => ({
      opacity: o.material.opacity, transparent: o.material.transparent, version: o.material.version })),
    moving: s.scattering, instances: s.ornamentInstances.updated });
  const before = compile(previous), after = compile(current), a = state(), b = state();
  const frameTimes = [0, 1 / 240, 1 / 144, 1 / 60, 1 / 30, .04, .16, .5, 1];
  for (let frame = 0; frame < 720; frame++) {
    const dt = frameTimes[frame % frameTimes.length], scattered = frame >= 120 && frame < 360 || frame >= 480 && frame < 540;
    a.settings.scattered = b.settings.scattered = scattered;
    a.elapsed += dt; b.elapsed += dt;
    before.step.call(a, dt); after.step.call(b, dt);
    assert.deepEqual(snapshot(b), snapshot(a), `95真实球饰、透明切换及批次更新在第${frame}帧完整一致`);
  }
  assert.equal(before.calls(), 720 * 96); assert.equal(after.calls(), 720);
  const bad = compile(current.replace('const settling = 1 - Math.exp(-animationDt * 3);',
    'const settling = Math.min(1, animationDt * 3);'));
  const c = state(), d = state(); c.settings.scattered = d.settings.scattered = true;
  after.step.call(c, .16); bad.step.call(d, .16);
  assert.notDeepEqual(snapshot(c), snapshot(d), '错误线性近似被真实轨迹检测拒绝');
  console.log(JSON.stringify({ frames: 720, ornaments: 95, trajectoryDifferences: 0,
    expCallsBefore: before.calls(), expCallsAfter: 720, perFrame: [96, 1],
    frameTimes, linearApproximationRejected: true, gpuChanges: 0 }));
})().catch(error => { console.error(error); process.exitCode = 1; });
