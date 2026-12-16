const fs = require('node:fs'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const modulePath = 'src/lib/scene/exterior/SnowFootprintContactCandidate.ts';
const fixturePath = 'docs/exploration/fixtures/snow-footprint-contact-v3-source.ts';
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const hashAttribute = a => crypto.createHash('sha256').update(Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength)).digest('hex');
(async () => {
  const program = ts.createProgram([modulePath], { noEmit: true, skipLibCheck: true, target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler });
  const errors = ts.getPreEmitDiagnostics(program).filter(d => d.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, errors.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'));
  const { load, THREE } = await createSceneLoader(), world = load('src/lib/scene/landscape.ts').createLandscape();
  const api = load(modulePath), v3Api = load(fixturePath), group = world.root.getObjectByName('snow-footprints');
  const prints = group.children, ground = world.root.getObjectByName('landscape-snow-ground');
  const main = world.root.getObjectByName('exploration-two-bank-walking-trails');
  const neighbour = world.root.getObjectByName('neighbour-snow-footpath');
  const rocks = world.root.getObjectByName('landscape-snow-side-stones');
  const banks = world.root.children.find(o => o.isInstancedMesh && o.count === 24 && o.geometry.type === 'SphereGeometry');
  world.root.updateMatrixWorld(true);
  const originalGeometry = prints.map(p => p.geometry), originalMaterial = prints[0].material;
  const originalWorld = prints.map(p => Array.from({ length: p.geometry.attributes.position.count }, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(p.geometry.attributes.position, i).applyMatrix4(p.matrixWorld)));
  const geometry = g => ({ attrs: Object.fromEntries(Object.entries(g.attributes).map(([key, a]) => [key, hashAttribute(a)])),
    index: g.index ? hashAttribute(g.index) : null });
  const invariant = () => ({ ground: geometry(ground.geometry), main: geometry(main.geometry), neighbour: geometry(neighbour.geometry),
    banks: { geometry: geometry(banks.geometry), instances: hashAttribute(banks.instanceMatrix) },
    rocks: { geometry: geometry(rocks.geometry), instances: hashAttribute(rocks.instanceMatrix) },
    prints: prints.map(p => ({ geometry: geometry(p.geometry), matrix: p.matrix.toArray(), matrixWorld: p.matrixWorld.toArray() })) });
  const original = invariant();
  const supports = [ground, main, neighbour], heightRay = new THREE.Raycaster();
  const actualHeight = (x, z) => { heightRay.set(new THREE.Vector3(x, 10, z), new THREE.Vector3(0, -1, 0));
    const hit = heightRay.intersectObjects(supports, false)[0]; assert(hit); return { height: hit.point.y, name: hit.object.name, faceIndex: hit.faceIndex }; };
  const surfaces = api.createFootprintSnowSurfaces(world.root, world.terrainHeight);
  let maximumHeightError = 0, heightSamples = 0;
  for (let i = 0; i < surfaces.triangles.length; i += 11) {
    const t = surfaces.triangles[i], q = t.points[0].clone().multiplyScalar(.23).addScaledVector(t.points[1], .31).addScaledVector(t.points[2], .46);
    maximumHeightError = Math.max(maximumHeightError, Math.abs(surfaces.heightAt(q.x, q.z) - actualHeight(q.x, q.z).height)); heightSamples++;
  }
  for (const p of prints) { maximumHeightError = Math.max(maximumHeightError,
    Math.abs(surfaces.heightAt(p.position.x, p.position.z) - actualHeight(p.position.x, p.position.z).height)); heightSamples++; }
  assert(maximumHeightError < 1e-7);
  const camera = new THREE.PerspectiveCamera(43, 1470 / 695, .1, 180); camera.position.set(3.5, 4.5, 4);
  camera.lookAt(3.5, 0, 4); camera.updateMatrixWorld(true);
  const sampleUv = [['center', [.5, .5]], ['toe-center', [.5, .7]], ['heel-center', [.5, .215]],
    ['toe-left', [.25, .65]], ['toe-right', [.75, .65]], ['toe-tip', [.5, .95]], ['heel-tip', [.5, .05]],
    ['neck-left', [.3, .475]], ['neck-right', [.7, .475]]];
  const atUv = (p, uv) => {
    const g = p.geometry, pos = g.attributes.position, tex = g.attributes.uv, index = g.index;
    for (let i = 0; i < index.count; i += 3) {
      const ids = [0, 1, 2].map(k => index.getX(i + k)), q = ids.map(id => new THREE.Vector2().fromBufferAttribute(tex, id));
      const [a, b, c] = q, det = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
      if (Math.abs(det) < 1e-14) continue;
      const u = ((b.y - c.y) * (uv[0] - c.x) + (c.x - b.x) * (uv[1] - c.y)) / det;
      const v = ((c.y - a.y) * (uv[0] - c.x) + (a.x - c.x) * (uv[1] - c.y)) / det;
      if (Math.min(u, v, 1 - u - v) < -1e-9) continue;
      return new THREE.Vector3().addScaledVector(new THREE.Vector3().fromBufferAttribute(pos, ids[0]), u)
        .addScaledVector(new THREE.Vector3().fromBufferAttribute(pos, ids[1]), v)
        .addScaledVector(new THREE.Vector3().fromBufferAttribute(pos, ids[2]), 1 - u - v).applyMatrix4(p.matrixWorld);
    } throw new Error('UV不在原圆印内');
  };
  const photoRays = () => {
    const ray = new THREE.Raycaster(), rows = [];
    for (const printIndex of [18, 19, 22, 23, 24]) for (const [label, nominalUv] of sampleUv) {
      const uv = [nominalUv[0] + .000013, nominalUv[1] + .000017], target = atUv(prints[printIndex], uv), ndc = target.clone().project(camera);
      if (Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) continue;
      ray.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
      const hit = ray.intersectObjects([...prints, ...supports, banks, rocks], false)[0]; assert(hit);
      rows.push({ printIndex, label, uv, pixel: [(ndc.x + 1) * 735, (1 - ndc.y) * 347.5], target: target.toArray(),
        nearest: hit.object === prints[printIndex] ? 'print' : hit.object.name || 'snowbanks', instanceId: hit.instanceId ?? null,
        faceIndex: hit.faceIndex, nearestDistanceMinusTarget: hit.distance - camera.position.distanceTo(target) });
    } return rows;
  };
  const v3 = v3Api.installSnowFootprintContactCandidate(world.root, world.terrainHeight);
  const v3Gap = prints.map((p, index) => ({ index, ...api.measureFootprintGroundGap(p, world.terrainHeight, surfaces) }));
  const v3Rays = photoRays(), v3Stats = v3.stats(), v3Restoration = v3.restore(); assert(v3Restoration.restored); assert.deepEqual(invariant(), original);
  assert(v3Rays.some(r => r.printIndex === 19 && r.nearest === main.name));
  const candidate = api.installSnowFootprintContactCandidate(world.root, world.terrainHeight);
  const stats = candidate.stats(); assert.equal(stats.prints, 36); assert.equal(stats.supportTriangles, 1664);
  assert(stats.minimumInteriorGap >= .003 - 1e-7); assert(stats.maximumVerticalAdjustment <= .08); assert(stats.maximumTerrainGap <= .08);
  const v4Rays = photoRays(); assert(v4Rays.filter(r => r.printIndex === 19).every(r => r.nearest === 'print'));
  assert(v4Rays.every(r => r.nearest === 'print'));
  let maximumXZError = 0, independentMinimumGap = Infinity, independentSamples = 0;
  for (const [pIndex, p] of prints.entries()) {
    assert.equal(p.geometry.index.count, originalGeometry[pIndex].index.count);
    assert.equal(hashAttribute(p.geometry.attributes.uv), hashAttribute(originalGeometry[pIndex].attributes.uv));
    assert.equal(hashAttribute(p.geometry.index), hashAttribute(originalGeometry[pIndex].index));
    const pos = p.geometry.attributes.position, index = p.geometry.index;
    for (let i = 0; i < pos.count; i++) {
      const q = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(p.matrixWorld), old = originalWorld[pIndex][i];
      maximumXZError = Math.max(maximumXZError, Math.hypot(q.x - old.x, q.z - old.z));
    }
    for (const face of [0, 16, 32, 48]) {
      const q = new THREE.Vector3(); for (const [k, w] of [.23, .31, .46].entries())
        q.addScaledVector(new THREE.Vector3().fromBufferAttribute(pos, index.getX(face * 3 + k)), w);
      q.applyMatrix4(p.matrixWorld); independentMinimumGap = Math.min(independentMinimumGap, q.y - actualHeight(q.x, q.z).height); independentSamples++;
    }
  }
  assert(maximumXZError < 1e-7); assert(independentMinimumGap >= .003 - 1e-7);
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  candidate.material.onBeforeCompile(shader, {}); assert(shader.fragmentShader.includes('bootCoverage')); assert(shader.fragmentShader.includes('fwidth(bootDistance)'));
  let materialDisposed = 0, geometriesDisposed = 0;
  candidate.material.addEventListener('dispose', () => materialDisposed++);
  candidate.geometries.forEach(g => g.addEventListener('dispose', () => geometriesDisposed++));
  const restoration = candidate.restore(); candidate.restore(); assert(restoration.restored);
  assert.equal(materialDisposed, 1); assert.equal(geometriesDisposed, 36); assert.deepEqual(invariant(), original);
  const faultCases = [];
  for (const name of ['invalid-height', 'late-height-failure', 'over-8cm']) {
    let calls = 0, clonedMaterials = 0, clonedGeometries = 0, disposedMaterials = 0, disposedGeometries = 0;
    const oldMaterialClone = originalMaterial.clone, oldGeometryClone = originalGeometry[0].clone;
    originalMaterial.clone = function (...args) { const m = oldMaterialClone.apply(this, args); clonedMaterials++;
      m.addEventListener('dispose', () => disposedMaterials++); return m; };
    originalGeometry[0].clone = function (...args) { const g = oldGeometryClone.apply(this, args); clonedGeometries++;
      g.addEventListener('dispose', () => disposedGeometries++); return g; };
    try {
      assert.throws(() => api.installSnowFootprintContactCandidate(world.root, (x, z) => {
        calls++; if (name === 'invalid-height' || name === 'late-height-failure' && calls > 5000) return NaN;
        return world.terrainHeight(x, z) + (name === 'over-8cm' ? .15 : 0);
      }));
      assert.equal(clonedMaterials, disposedMaterials); assert.equal(clonedGeometries, disposedGeometries);
      assert.deepEqual(invariant(), original); assert(prints.every((p, i) => p.material === originalMaterial && p.geometry === originalGeometry[i]));
      faultCases.push({ name, calls, clonedMaterials, disposedMaterials, clonedGeometries, disposedGeometries, restored: true });
    } finally { originalMaterial.clone = oldMaterialClone; originalGeometry[0].clone = oldGeometryClone; }
  }
  const thirdParty = api.installSnowFootprintContactCandidate(world.root, world.terrainHeight);
  const externalMaterial = new THREE.MeshStandardMaterial(), externalGeometry = new THREE.BoxGeometry();
  prints[0].material = externalMaterial; prints[0].geometry = externalGeometry;
  const conflict = thirdParty.restore(); assert(!conflict.restored); assert(conflict.conflicts.includes(0));
  assert.equal(prints[0].material, externalMaterial); assert.equal(prints[0].geometry, externalGeometry);
  assert(prints.slice(1).every((p, i) => p.material === originalMaterial && p.geometry === originalGeometry[i + 1]));
  prints[0].material = originalMaterial; prints[0].geometry = originalGeometry[0]; externalMaterial.dispose(); externalGeometry.dispose(); assert.deepEqual(invariant(), original);
  const crossing = stats.perPrint.filter(p => Object.values(p.perSurface).some(s => s.overlapArea > 1e-8 && s.overlapArea < p.perSurface.terrain.overlapArea - 1e-8));
  const report = { ok: true, version: 4, module: modulePath, moduleSha256: sha(modulePath), bundle: 'dist/qa-snow-footprint-contact.js',
    bundleSha256: sha('dist/qa-snow-footprint-contact.js'), v3Fixture: fixturePath, v3FixtureSha256: sha(fixturePath),
    nativeV3Evidence: 'docs/exploration/snow-footprint-contact-v3-native-static.json', nativeV3EvidenceSha256: sha('docs/exploration/snow-footprint-contact-v3-native-static.json'),
    independentDiagnosis: 'docs/exploration/snow-footprint-occlusion-independent.json', independentDiagnosisSha256: sha('docs/exploration/snow-footprint-occlusion-independent.json'),
    localTypeCheckPassed: true, productionMounted: false, stats,
    heightSamplerIndependentRay: { samples: heightSamples, maximumErrorMetres: maximumHeightError, actualSourceGeometry: true },
    independentInteriorRays: { samples: independentSamples, minimumGapMetres: independentMinimumGap, maximumXZErrorMetres: maximumXZError },
    v3Counterexample: { stats: v3Stats, minimumAllSupportGap: Math.min(...v3Gap.map(p => p.minimum)), perPrintGaps: v3Gap, rays: v3Rays, restoration: v3Restoration },
    v4KeyRays: v4Rays, allSelectedKeyRaysHitPrintFirst: true, keyPrint19AllNineRaysHitPrintFirst: true,
    sourceGeometryUvIndexMatricesRestored: true, sourceTerrainRoadBanksRocksUnchanged: true, restoration, disposal: { materialDisposed, geometriesDisposed },
    faultCases, thirdPartyReplacementPreserved: true, thirdPartyRestorationConflicts: conflict.conflicts,
    floatingRisk: { crossingRoadEdgePrintIndices: crossing.map(p => p.index), maximumRawTerrainGapMetres: stats.maximumTerrainGap,
      maximumVertexHighestSnowSurfaceGapMetres: stats.maximumVertexSnowSurfaceGap,
      interpretation: '地表最大间隙为印面与基础地表真实相交极值；最高雪面最大间隙这里只报告顶点样本，不能称全印精确最大值。跨路边抬印可能悬空，待真实同镜位图。' },
    limits: 'CPU真实createLandscape/原36印/1664雪路三角与原地表；精确线性三角相交极值保证全部承托面3mm净空，独立Three射线仅抽样。不是GPU视觉/FPS/物理凹陷；未默认。' };
  fs.writeFileSync('docs/exploration/snow-footprint-surfaces-cpu.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ok: report.ok, moduleSha256: report.moduleSha256, stats: { ...stats, perPrint: undefined },
    heightSamplerIndependentRay: report.heightSamplerIndependentRay, independentInteriorRays: report.independentInteriorRays,
    v3MinimumAllSupportGap: report.v3Counterexample.minimumAllSupportGap, selectedKeyRayCount: v4Rays.length,
    floatingRisk: report.floatingRisk, faultCases, restoration }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
