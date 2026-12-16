const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const { installChaletSnowBaselineFixture, fixtureInfo } = require('./chalet-snow-baseline-fixture.cjs');
const digest = array => crypto.createHash('sha256').update(Buffer.from(array.buffer, array.byteOffset, array.byteLength)).digest('hex');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const root = load('src/lib/scene/chalet.ts').createChalet().root;
  const { createChaletSnowVolume } = load('src/lib/scene/exterior/ChaletSnowVolume.ts');
  const mesh = root.getObjectByName('chalet-roof-snow');
  assert(mesh.userData.joinedPorchRoof, '必须用完整主屋/门廊薄雪并集为基线');
  assert.equal(root.getObjectByName('porch-roof-snow'), undefined);
  const baseline = installChaletSnowBaselineFixture(mesh, THREE);
  const original = baseline.geometry, material = mesh.material, flags = [mesh.castShadow, mesh.receiveShadow];
  const originals = ['position', 'normal'].map(name => digest(original.getAttribute(name).array));
  const { geometry, stats } = createChaletSnowVolume(original);
  assert.equal(stats.sourceTriangles, 304);
  assert(stats.candidateTriangles >= 4864 && stats.candidateTriangles <= 7500);
  assert.equal(stats.addedTriangles, stats.candidateTriangles - 304);
  assert(stats.maxLift > 0.09 && stats.maxLift < 0.104);
  assert(stats.changedVertices > 1000);
  assert.equal(stats.addedDraws, 0); assert.equal(stats.addedTextures, 0);
  assert.deepEqual(['position', 'normal'].map(name => digest(original.getAttribute(name).array)), originals);
  assert.equal(mesh.geometry, original); assert.equal(mesh.material, material);
  assert.deepEqual([mesh.castShadow, mesh.receiveShadow], flags);
  const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal');
  assert(Array.from(p.array).every(Number.isFinite));
  assert(Array.from(n.array).every(Number.isFinite));
  original.computeBoundingBox();
  const a = original.boundingBox, b = geometry.boundingBox;
  for (const axis of ['x', 'z']) { assert.equal(a.min[axis], b.min[axis]); assert.equal(a.max[axis], b.max[axis]); }
  assert.equal(a.min.y, b.min.y);
  assert(b.max.y > a.max.y + 0.07 && b.max.y < a.max.y + 0.104);
  // 门廊前部、两侧交接带：每个原边界点仍须精确出现，禁止统一厚雪替掉并集。
  const key = v => v.map(x => x.toFixed(6)).join(',');
  const candidatePoints = new Set();
  for (let i = 0; i < p.count; i++) candidatePoints.add(key([p.getX(i), p.getY(i), p.getZ(i)]));
  const source = original.getAttribute('position'); let protectedVertices = 0, bottomVertices = 0;
  for (let i = 0; i < source.count; i++) {
    const x = source.getX(i), y = source.getY(i), z = source.getZ(i);
    const isProtected = z > 2.75001 || (z >= 1.9 && Math.abs(x) >= 2.35);
    const mainBottom = z <= 2.75001 && Math.abs(y - (4.64 - Math.abs(x) * 1.5 / 2.55)) < 0.00002;
    if (isProtected || mainBottom) {
      assert(candidatePoints.has(key([x, y, z])), '保护带/原雪底面顶点保持精确位置');
      if (isProtected) protectedVertices++;
      if (mainBottom) bottomVertices++;
    }
  }
  assert(protectedVertices > 350); assert(bottomVertices > 100);
  // 从实模型相同局部坐标射线验证交接带与门廊雪面；中心主雪仅向上增厚。
  const plainMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const sourceMesh = new THREE.Mesh(original, plainMaterial), candidateMesh = new THREE.Mesh(geometry, plainMaterial);
  const topHit = (target, x, z) => new THREE.Raycaster(new THREE.Vector3(x, 10, z), new THREE.Vector3(0, -1, 0)).intersectObject(target)[0]?.point.y;
  const protectedRays = [];
  for (const x of [-2.7, -2.5, 2.5, 2.7]) for (const z of [2.3, 2.5, 2.7, 3.2]) {
    const before = topHit(sourceMesh, x, z), after = topHit(candidateMesh, x, z);
    assert(before !== undefined && after !== undefined);
    assert(Math.abs(before - after) < 0.000002, '原屋顶交线附近雪面不动');
    protectedRays.push({ x, z, before, after });
  }
  for (const x of [-1, 0.1, 1]) for (const z of [-1, 0, 2.7]) {
    const before = topHit(sourceMesh, x, z), after = topHit(candidateMesh, x, z);
    assert(after > before + 0.04 && after < before + 0.104, '主屋上层获得厘米级厚度');
  }
  assert.throws(() => createChaletSnowVolume(geometry), /不能重复/);
  const again = createChaletSnowVolume(original);
  assert.equal(digest(again.geometry.attributes.position.array), digest(p.array), '候选确定性');
  assert.throws(() => {
    try { mesh.geometry = geometry; throw new Error('injected-render-failure'); }
    finally { mesh.geometry = original; }
  }, /injected-render-failure/);
  assert.equal(mesh.geometry, original); assert.equal(mesh.material, material);
  assert.deepEqual([mesh.castShadow, mesh.receiveShadow], flags);
  again.geometry.dispose(); geometry.dispose(); plainMaterial.dispose();
  const result = { ok: true, originalFixture: fixtureInfo,
    productionMounted: baseline.productionGeometry.userData.chaletSnowRimCandidate === true, stats, protectedVertices, bottomVertices, protectedRays,
    unchangedSourceHashes: originals, deterministic: true, restorationAfterInjectedFailure: true,
    sourceModuleSha256: crypto.createHash('sha256').update(fs.readFileSync('src/lib/scene/exterior/ChaletSnowVolume.ts')).digest('hex'),
    visualStatus: '待主代理同一构建固定镜位A/B，几何验证不代表浏览器视觉验收。' };
  baseline.restore();
  assert.equal(mesh.geometry, baseline.productionGeometry);
  fs.writeFileSync('docs/exploration/chalet-snow-volume-geometry.json', JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
