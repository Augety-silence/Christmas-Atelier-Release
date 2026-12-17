const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const file = path.resolve('src/lib/scene/props/SofaPlushSurface.ts');
const hash = geometry => {
  const h = crypto.createHash('sha256');
  for (const [name, attr] of [...Object.entries(geometry.attributes), ['index', geometry.index]]) if (attr) {
    h.update(name); h.update(Buffer.from(attr.array.buffer, attr.array.byteOffset, attr.array.byteLength));
  }
  h.update(JSON.stringify(geometry.drawRange)); return h.digest('hex');
};
async function factory(old) {
  const loader = await createSceneLoader(), original = fs.readFileSync;
  try {
    if (old) fs.readFileSync = (name, ...args) => path.resolve(String(name)) === file
      ? cp.execFileSync('git', ['show', 'e442be4:src/lib/scene/props/SofaPlushSurface.ts'], { encoding: 'utf8' })
      : original(name, ...args);
    const field = loader.load(file), plush = loader.load('src/lib/scene/props/SofaPlushKeepsakes.ts');
    return { ...loader, field, plush };
  } finally { fs.readFileSync = original; }
}
(async () => {
  const old = await factory(true), current = await factory(false), results = [];
  for (const method of ['createSofaPigPlush', 'createSofaDogPlush']) {
    const rows = [];
    for (const h of [old, current]) {
      let calls = 0, ms = 0;
      const surface = h.field.createPlushSurface;
      h.field.createPlushSurface = (field, resolution) => {
        const value = field.value;
        field.value = (...args) => { calls++; return value(...args); };
        const start = performance.now();
        try { return surface(field, resolution); }
        finally { ms = performance.now() - start; field.value = value; }
      };
      let root;
      try { root = h.plush[method](); } finally { h.field.createPlushSurface = surface; }
      const meshes = []; root.traverse(o => { if (o.isMesh) meshes.push({ name: o.name, geometry: hash(o.geometry), matrix: o.matrix.toArray() }); });
      rows.push({ calls, ms, meshes });
    }
    assert.deepEqual(rows[1].meshes, rows[0].meshes, '全部布面/法线/UV/索引与附属零件逐字节一致');
    assert.equal(rows[0].calls, 76 ** 3); assert(rows[1].calls < rows[0].calls);
    results.push({ method, originalCalls: rows[0].calls, calls: rows[1].calls,
      originalMs: rows[0].ms, ms: rows[1].ms, meshes: rows[1].meshes.length, byteEquivalent: true });
  }
  const cases = [
    [{ radius: [.08,.06,.12], at: [0,0,0], turn: [.2,.8,-.4] }],
    [{ radius: [.002,.2,.004], at: [0,0,0], turn: [.9,.4,-.3] }, { radius: [.1,.05,.03], at: [.015,0,0] }],
    [{ radius: [.09,.05,.08], at: [-.08,0,0] }, { radius: [.09,.05,.08], at: [.08,0,0] }],
  ];
  for (const parts of cases) for (const resolution of [28, 42]) {
    const field = current.field.createPlushField(parts, .014);
    const boxes = field.surfaceSamplingBounds(); assert(boxes?.length === parts.length);
    // 包络之外的独立网格探针必须保持正值。
    for (let i = 0; i < 1000; i++) {
      const p = new current.THREE.Vector3(Math.sin(i*1.27)*.4,Math.cos(i*.91)*.35,Math.sin(i*2.37)*.4);
      if (!boxes.some(b => b.containsPoint(p))) assert(field.value(p.x,p.y,p.z) > 0);
    }
    assert.equal(hash(current.field.createPlushSurface(field, resolution)),
      hash(old.field.createPlushSurface(old.field.createPlushField(parts,.014), resolution)), '旋转/细长/相切体及两种分辨率保持几何字节');
  }
  for (const radius of [[1e12,1e12,1e12], [1e-150,.1,.1]])
    assert.equal(current.field.createPlushField([{ radius, at:[0,0,0] }], .014).surfaceSamplingBounds(), null);
  const mutable = [{ radius:[.1,.1,.1], at:[0,0,0] }], field = current.field.createPlushField(mutable,.014);
  mutable[0].radius[0] = .2; mutable[0].at[0] = .3;
  assert(field.surfaceSamplingBounds()[0].containsPoint(new current.THREE.Vector3(.49,0,0)), '当前半径与中心参与包络');
  console.log(JSON.stringify({ results, geometryCases: 6, outsideProbes: 6000,
    scope: 'CPU/执行环境夹具，完整几何逐字节一致；实际Mac启动仍待测' }));
})().catch(error => { console.error(error); process.exitCode = 1; });
