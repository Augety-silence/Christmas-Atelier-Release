const assert = require('node:assert/strict'), fs = require('node:fs'), crypto = require('node:crypto');
const vm = require('node:vm'), ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const { createChaletSnowBaselineFixture, fixtureInfo } = require('./chalet-snow-baseline-fixture.cjs');
const { loadRound19BaselineChalet } = require('./round19-baseline-factories.cjs');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const attributeHash = attribute => hash(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));

(async () => {
  const { load, THREE } = await createSceneLoader();
  const api = load('src/lib/scene/exterior/ChaletSnowDepositionCandidate.ts');
  const root = loadRound19BaselineChalet(load).createChalet().root;
  const roof = root.getObjectByName('chalet-roof-snow'), source = roof.geometry;
  assert(roof.userData.joinedPorchRoof); assert.equal(source.attributes.position.count / 3, 1972);
  const baseline = createChaletSnowBaselineFixture(THREE);
  const verifiedV3 = load('src/lib/scene/exterior/ChaletSnowRimCandidate.ts').createChaletSnowRimCandidate(baseline);
  const sourceHashes = ['position', 'normal'].map(name => attributeHash(source.attributes[name]));
  assert.deepEqual(sourceHashes, ['position', 'normal'].map(name => attributeHash(verifiedV3.geometry.attributes[name])), '真实默认基线与已验v3完全相同');
  const material = roof.material, flags = [roof.castShadow, roof.receiveShadow], children = root.children.slice();
  const sourceAttributes = ['position', 'normal'].map(name => source.attributes[name]);
  const result = api.createChaletSnowDepositionCandidate(source), { geometry, stats } = result;
  assert.equal(stats.candidateVersion, 2);
  assert.equal(stats.sourceTriangles, 1972);
  assert(stats.candidateTriangles >= 3000 && stats.candidateTriangles <= 9000);
  assert.equal(stats.addedTriangles, stats.candidateTriangles - 1972);
  assert(stats.maxLift > .12 && stats.maxLift <= .24);
  assert(stats.changedVertices > 2000);
  assert.equal(stats.badEdges, 0); assert.equal(stats.closedEdgeQuantization, 1e-5);
  assert.equal(stats.addedDraws, 0); assert.equal(stats.addedMaterials, 0); assert.equal(stats.addedTextures, 0);
  assert.equal(roof.geometry, source); assert.equal(roof.material, material);
  assert.deepEqual(root.children, children); assert.deepEqual([roof.castShadow, roof.receiveShadow], flags);
  assert.deepEqual(['position', 'normal'].map(name => attributeHash(source.attributes[name])), sourceHashes);
  const p = geometry.attributes.position, n = geometry.attributes.normal;
  assert(Array.from(p.array).every(Number.isFinite)); assert(Array.from(n.array).every(Number.isFinite));
  let normalError = 0;
  for (let i = 0; i < n.count; i++) normalError = Math.max(normalError, Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1));
  assert(normalError < 1e-6);
  source.computeBoundingBox();
  for (const axis of ['x', 'z']) {
    assert.equal(geometry.boundingBox.min[axis], source.boundingBox.min[axis]);
    assert.equal(geometry.boundingBox.max[axis], source.boundingBox.max[axis]);
  }
  assert.equal(geometry.boundingBox.min.y, source.boundingBox.min.y);
  const plain = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const sourceMesh = new THREE.Mesh(source, plain), candidateMesh = new THREE.Mesh(geometry, plain);
  const roofScriptPath = 'scripts/test-photo-roof-structure.cjs', roofScript = fs.readFileSync(roofScriptPath, 'utf8');
  const ast = ts.createSourceFile(roofScriptPath, roofScript, ts.ScriptTarget.ES2022, true);
  let closedFunction;
  const visit = node => { if (ts.isFunctionDeclaration(node) && node.name?.text === 'checkClosed') closedFunction = node.getText(ast); ts.forEachChild(node, visit); };
  visit(ast); assert(closedFunction);
  const originalClosed = mesh => vm.runInNewContext(closedFunction + '\ncheckClosed(mesh);', { assert, mesh });
  originalClosed(sourceMesh); originalClosed(candidateMesh);
  const key = (x, y, z) => [x, y, z].map(value => value.toFixed(7)).join(',');
  const points = new Set();
  for (let i = 0; i < p.count; i++) points.add(key(p.getX(i), p.getY(i), p.getZ(i)));
  let protectedVertices = 0, bottomVertices = 0, preservedRimVertices = 0;
  const pitch = 1.5 / 2.55, porchSlope = .28 / 1.04, cosine = Math.cos(Math.atan(porchSlope));
  for (let i = 0; i < source.attributes.position.count; i++) {
    const a = source.attributes.position, x = a.getX(i), y = a.getY(i), z = a.getZ(i);
    const mainBottom = z <= 2.75001 && Math.abs(y - (4.64 - Math.abs(x) * pitch)) < .00002;
    const porchBottom = Math.abs(y - (2.87 - (z - 2.87) * porchSlope + .047 / cosine)) < .00002;
    const junction = Math.abs(x) >= 2.35 && z >= 1.9 && z <= 2.8;
    const rim = (z >= 2.7 && z <= 2.75001) || z >= 3.486;
    if (mainBottom || porchBottom || junction || rim) {
      assert(points.has(key(x, y, z)), '原底面、交带与已验v3雪唇顶点精确保留');
      if (mainBottom || porchBottom) bottomVertices++;
      if (junction) protectedVertices++;
      if (rim) preservedRimVertices++;
    }
  }
  assert(bottomVertices > 450); assert(protectedVertices > 200); assert(preservedRimVertices > 1500);
  const hit = (mesh, x, z) => new THREE.Raycaster(new THREE.Vector3(x, 10, z), new THREE.Vector3(0, -1, 0)).intersectObject(mesh)[0]?.point.y;
  const surfaceSamples = [], protectedRays = [];
  let maxSurfaceError = 0, maxRayLift = 0, minRayLift = Infinity;
  for (const x of [-2.9, -2.7, -2.4, -2, -1.3, -.6, -.2, -.06, 0, .06, .2, .6, 1.3, 2, 2.4, 2.7, 2.9])
    for (const z of [-2.6, -2.2, -1.8, -1.2, -.6, 0, .6, 1.2, 1.8, 2.2, 2.6, 2.69, 2.74]) {
      const before = hit(sourceMesh, x, z), after = hit(candidateMesh, x, z);
      assert(before !== undefined && after !== undefined);
      const lift = after - before, expected = api.chaletSnowDepositionLift(x, before, z);
      assert(lift >= -.000002 && lift <= .24, '真实雪面只增积雪，保持明确体积上限');
      maxSurfaceError = Math.max(maxSurfaceError, Math.abs(lift - expected));
      maxRayLift = Math.max(maxRayLift, lift); minRayLift = Math.min(minRayLift, lift);
      surfaceSamples.push({ x, z, lift, expected, error: Math.abs(lift - expected) });
    }
  assert(maxRayLift > .12); assert(maxSurfaceError < .012, '真实共边网格的高度误差小于12mm，避免宽三角硬凸');
  for (const x of [-2.7, -2.5, 2.5, 2.7]) for (const z of [2.3, 2.5, 2.7, 3.2]) {
    const before = hit(sourceMesh, x, z), after = hit(candidateMesh, x, z);
    assert(before !== undefined && after !== undefined); assert(Math.abs(before - after) < .000002);
    protectedRays.push({ x, z, before, after });
  }
  const porchSamples = []; let maxPorchSurfaceError = 0;
  for (const x of [-1.6, -.8, 0, .8, 1.6]) for (const z of [2.8, 2.94, 3.1, 3.25, 3.4, 3.5]) {
    const before = hit(sourceMesh, x, z), after = hit(candidateMesh, x, z);
    assert(before !== undefined && after !== undefined);
    assert(after >= before - .000002 && after <= before + .08);
    const expected = api.chaletSnowDepositionLift(x, before, z);
    maxPorchSurfaceError = Math.max(maxPorchSurfaceError, Math.abs(after - before - expected));
    porchSamples.push({ x, z, lift: after - before, expected, error: Math.abs(after - before - expected) });
  }
  assert(Math.max(...porchSamples.map(sample => sample.lift)) > .04);
  assert(maxPorchSurfaceError < .012, '门廊同样保持12mm解析高度误差标准');
  const bottomSamples = [];
  for (const x of [-2, -1, 0, 1, 2]) for (const z of [-1, 1, 2.74, 3.1, 3.4]) {
    const expected = z <= 2.75 ? 4.64 - Math.abs(x) * pitch : 2.87 - (z - 2.87) * porchSlope + .047 / cosine;
    const bottomHit = mesh => new THREE.Raycaster(new THREE.Vector3(x, expected - .01, z), new THREE.Vector3(0, 1, 0)).intersectObject(mesh)[0]?.point.y;
    const before = bottomHit(sourceMesh), after = bottomHit(candidateMesh);
    assert(before !== undefined && after !== undefined); assert(Math.abs(after - before) < .000002);
    bottomSamples.push({ x, z, before, after });
  }
  const timberClearance = hit(candidateMesh, 0, 2.749999) - (4.55 + .12);
  assert(timberClearance > .018);
  const longitudinal = [-2.2, -1.4, -.6, .2, 1, 1.8, 2.4].map(z => ({ z, lift: hit(candidateMesh, 1.7, z) - hit(sourceMesh, 1.7, z) }));
  const longitudinalVariation = Math.max(...longitudinal.map(sample => sample.lift)) - Math.min(...longitudinal.map(sample => sample.lift));
  assert(longitudinalVariation > .1, '真实屋面具有明显缓慢起伏，不能只得到均匀增厚');
  let maxCurvatureStep = 0;
  for (const x of [-1.5, 0, 1.7]) for (let z = -2; z <= 1.8; z += .1) {
    const height = pz => (4.72 - Math.abs(x) * pitch) + api.chaletSnowDepositionLift(x, 4.72 - Math.abs(x) * pitch, pz);
    maxCurvatureStep = Math.max(maxCurvatureStep, Math.abs(height(z + .1) - 2 * height(z) + height(z - .1)));
  }
  assert(maxCurvatureStep < .012, '低频沉积没有细密规则波纹');
  const scriptErrors = [], scriptLogs = [], scriptProcess = { exitCode: 0 };
  await vm.runInNewContext(roofScript, {
    require: name => name === 'node:assert/strict' ? assert : name === './scene-test-loader.cjs' ? {
      createSceneLoader: async () => ({ THREE, load: file => {
        const original = load(file); if (file !== 'src/lib/scene/chalet.ts') return original;
        return { ...original, createChalet() {
          const chalet = original.createChalet(), snow = chalet.root.getObjectByName('chalet-roof-snow');
          snow.geometry = api.createChaletSnowDepositionCandidate(snow.geometry).geometry; return chalet;
        } };
      } }),
    } : (() => { throw new Error('屋顶脚本未知require: ' + name); })(),
    console: { log: value => scriptLogs.push(String(value)), error: value => scriptErrors.push(String(value)) }, process: scriptProcess,
  }, { filename: roofScriptPath });
  assert.equal(scriptProcess.exitCode, 0, scriptErrors.join('\n')); assert.equal(scriptErrors.length, 0);
  const again = api.createChaletSnowDepositionCandidate(source);
  assert.equal(attributeHash(again.geometry.attributes.position), attributeHash(p));
  assert.equal(attributeHash(again.geometry.attributes.normal), attributeHash(n));
  assert.throws(() => api.createChaletSnowDepositionCandidate(baseline), /已验v3/);
  assert.throws(() => api.createChaletSnowDepositionCandidate(geometry), /重复处理候选/);
  const open = source.clone(); open.setAttribute('position', source.attributes.position.clone());
  open.attributes.position.setX(0, open.attributes.position.getX(0) + .001);
  assert.throws(() => api.createChaletSnowDepositionCandidate(open), /原闭合标准/);
  let sourceDisposed = 0, candidateDisposed = 0;
  source.addEventListener('dispose', () => sourceDisposed++);
  const installed = api.installChaletSnowDepositionCandidate(roof);
  installed.geometry.addEventListener('dispose', () => candidateDisposed++);
  assert.equal(roof.material, material); assert.deepEqual([roof.castShadow, roof.receiveShadow], flags);
  assert.throws(() => { try { throw new Error('injected-render-failure'); } finally { installed.restore(); } }, /injected-render-failure/);
  installed.restore(); assert.equal(roof.geometry, source); assert.equal(candidateDisposed, 1); assert.equal(sourceDisposed, 0);
  const concurrent = api.installChaletSnowDepositionCandidate(roof), thirdParty = new THREE.BufferGeometry(); roof.geometry = thirdParty;
  assert.throws(() => concurrent.restore(), /保留其更改/); assert.equal(roof.geometry, thirdParty); roof.geometry = source;
  assert(sourceAttributes.every((attribute, i) => attribute === source.attributes[['position', 'normal'][i]]));
  assert.deepEqual(['position', 'normal'].map(name => attributeHash(source.attributes[name])), sourceHashes);
  const module = 'src/lib/scene/exterior/ChaletSnowDepositionCandidate.ts';
  const report = { ok: true, module, moduleSha256: hash(fs.readFileSync(module)), productionMounted: false,
    sourceV3Module: 'src/lib/scene/exterior/ChaletSnowRimCandidate.ts', sourceV3ModuleSha256: hash(fs.readFileSync('src/lib/scene/exterior/ChaletSnowRimCandidate.ts')),
    originalFixture: fixtureInfo, sourceHashes, stats, normalError, protectedVertices, bottomVertices, preservedRimVertices,
    originalClosedFunctionExecutedVerbatim: true, maxSurfaceError, maxRayLift, minRayLift,
    surfaceSamples, protectedRays, porchSamples, maxPorchSurfaceError, bottomSamples, timberClearance, longitudinal, longitudinalVariation, maxCurvatureStep,
    originalFullRoofScript: { path: roofScriptPath, sha256: hash(roofScript), exitCode: scriptProcess.exitCode, logs: scriptLogs },
    deterministic: true, exceptionAndIdempotentRestore: true, preservesThirdPartyChanges: true,
    candidateVersion: 2, v1Fixture: 'docs/exploration/fixtures/chalet-snow-deposition-v1.ts',
    limits: '闭合与射线证明实际几何有低频起伏及保护范围；美术可信度、轮廓柔软程度和运动表现仍待同构建八图A/B。' };
  fs.writeFileSync('docs/exploration/chalet-snow-deposition-v2-geometry.json', JSON.stringify(report, null, 2) + '\n');
  geometry.dispose(); again.geometry.dispose(); open.dispose(); thirdParty.dispose(); verifiedV3.geometry.dispose(); baseline.dispose(); plain.dispose();
  console.log(JSON.stringify({ ...report, surfaceSamples: report.surfaceSamples.length, porchSamples: report.porchSamples.length, bottomSamples: report.bottomSamples.length }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
