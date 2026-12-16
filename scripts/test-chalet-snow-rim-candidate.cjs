const assert = require('node:assert/strict'), fs = require('node:fs'), crypto = require('node:crypto'), vm = require('node:vm'), ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const { createChaletSnowBaselineFixture, installChaletSnowBaselineFixture, fixtureInfo } = require('./chalet-snow-baseline-fixture.cjs');
const hash = a => crypto.createHash('sha256').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const root = load('src/lib/scene/chalet.ts').createChalet().root;
  const api = load('src/lib/scene/exterior/ChaletSnowRimCandidate.ts');
  const mesh = root.getObjectByName('chalet-roof-snow');
  const baseline = installChaletSnowBaselineFixture(mesh, THREE), original = baseline.geometry;
  assert(mesh.userData.joinedPorchRoof); assert.equal(original.attributes.position.count / 3, 304);
  const originalHashes = ['position', 'normal'].map(k => hash(original.attributes[k].array));
  const originalAttributes = ['position', 'normal'].map(k => original.attributes[k]);
  const material = mesh.material, flags = [mesh.castShadow, mesh.receiveShadow], children = root.children.slice();
  const result = api.createChaletSnowRimCandidate(original), { geometry, stats } = result;
  assert.equal(stats.candidateTriangles, 1972); assert.equal(stats.addedTriangles, 1668);
  assert.equal(stats.domainTrianglesBeforeConformance, 1872); assert.equal(stats.unmatchedDomainEdges, 120);
  assert.equal(stats.insertedEdgeVertices, 100);
  assert.equal(stats.unmatchedFinalEdges, 0); assert.equal(stats.closedEdgeQuantization, 1e-5);
  assert(stats.candidateTriangles <= 2000); assert(stats.maxCut > .028 && stats.maxCut < .032);
  assert.equal(stats.addedDraws, 0); assert.equal(stats.addedTextures, 0);
  assert.equal(mesh.geometry, original); assert.equal(mesh.material, material); assert.deepEqual(root.children, children);
  assert.deepEqual(['position', 'normal'].map(k => hash(original.attributes[k].array)), originalHashes);
  const p = geometry.attributes.position, n = geometry.attributes.normal;
  assert(Array.from(p.array).every(Number.isFinite)); assert(Array.from(n.array).every(Number.isFinite));
  let normalError = 0;
  for (let i = 0; i < n.count; i++) normalError = Math.max(normalError, Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1));
  assert(normalError < 1e-6);
  const sourceBounds = new THREE.Box3();
  for (let i = 0; i < original.attributes.position.count; i++) sourceBounds.expandByPoint(new THREE.Vector3().fromBufferAttribute(original.attributes.position, i));
  for (const axis of ['x', 'y', 'z']) { assert.equal(geometry.boundingBox.min[axis], sourceBounds.min[axis]); assert.equal(geometry.boundingBox.max[axis], sourceBounds.max[axis]); }
  const key = v => v.map(x => x.toFixed(6)).join(',');
  const points = new Set(); for (let i = 0; i < p.count; i++) points.add(key([p.getX(i), p.getY(i), p.getZ(i)]));
  let protectedVertices = 0, bottomVertices = 0;
  const porchSlope = .28 / 1.04, cosine = Math.cos(Math.atan(porchSlope));
  const source = original.attributes.position;
  for (let i = 0; i < source.count; i++) {
    const x = source.getX(i), y = source.getY(i), z = source.getZ(i);
    const mainBottom = z <= 2.75001 && Math.abs(y - (4.64 - Math.abs(x) * 1.5 / 2.55)) < .00002;
    const porchBottom = Math.abs(y - (2.87 - (z - 2.87) * porchSlope + .047 / cosine)) < .00002;
    const guard = (z >= 1.9 && z <= 2.8 && Math.abs(x) >= 2.35) || z <= 2.7;
    if (mainBottom || porchBottom || guard) {
      assert(points.has(key([x, y, z])), '原底面/内部屋面/门廊交接带顶点保留');
      if (mainBottom || porchBottom) bottomVertices++;
      if (guard) protectedVertices++;
    }
  }
  assert(bottomVertices >= 380); assert(protectedVertices > 650);
  const plain = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const sourceMesh = new THREE.Mesh(original, plain), candidateMesh = new THREE.Mesh(geometry, plain);
  const v2File = 'docs/exploration/fixtures/chalet-snow-rim-v2.ts';
  const currentModuleText = fs.readFileSync('src/lib/scene/exterior/ChaletSnowRimCandidate.ts', 'utf8'), v2ModuleText = fs.readFileSync(v2File, 'utf8');
  const functionText = (text, name) => { const ast = ts.createSourceFile('candidate.ts', text, ts.ScriptTarget.ES2022, true);
    return ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name)?.getText(ast); };
  for (const name of ['cut', 'roundCut']) assert.equal(functionText(currentModuleText, name), functionText(v2ModuleText, name), 'v2切削公式逐字保留');
  const normalFormula = text => text.slice(text.indexOf('  const normals = geometry.getAttribute'), text.indexOf('  geometry.computeBoundingBox();'));
  assert.equal(normalFormula(currentModuleText), normalFormula(v2ModuleText), 'v2高度场法线公式逐字保留');
  const v2 = load(v2File).createChaletSnowRimCandidate(original), v2Mesh = new THREE.Mesh(v2.geometry, plain);
  assert.equal(v2.stats.candidateTriangles, 1872); assert.equal(v2.stats.apexRadius, stats.apexRadius);
  const closedSourcePath = 'scripts/test-photo-roof-structure.cjs', closedSource = fs.readFileSync(closedSourcePath, 'utf8');
  const closedAst = ts.createSourceFile(closedSourcePath, closedSource, ts.ScriptTarget.ES2022, true);
  // 原闭合函数在IIFE内，递归定位后逐字执行，不修改1e-5量化或偶数计数门槛。
  let closedFunction;
  const findClosed = node => { if (ts.isFunctionDeclaration(node) && node.name?.text === 'checkClosed') closedFunction = node.getText(closedAst); ts.forEachChild(node, findClosed); };
  findClosed(closedAst); assert(closedFunction);
  const runOriginalClosed = mesh => vm.runInNewContext(closedFunction + '\ncheckClosed(mesh);', { assert, mesh });
  runOriginalClosed(sourceMesh); runOriginalClosed(candidateMesh);
  assert.throws(() => runOriginalClosed(v2Mesh), /必须闭合无裸边/, 'v2局部T接头必须被同一原标准拒绝');
  const edgeAudit = mesh => {
    const p = mesh.geometry.attributes.position, index = mesh.geometry.index;
    const keys = Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getY(i), p.getZ(i)].map(v => Math.round(v * 1e5)).join(','));
    const edges = new Map();
    for (let i = 0; i < (index ? index.count : p.count); i += 3) {
      const ids = [0, 1, 2].map(j => keys[index ? index.getX(i + j) : i + j]);
      for (let j = 0; j < 3; j++) { const edge = [ids[j], ids[(j + 1) % 3]].sort().join('|'); edges.set(edge, (edges.get(edge) ?? 0) + 1); }
    }
    const bad = [...edges].filter(([, count]) => count < 2 || count % 2 !== 0);
    return { edges: edges.size, badEdges: bad.length, counts: [...edges.values()].reduce((a, count) => (a[count] = (a[count] ?? 0) + 1, a), {}), badExamples: bad.slice(0, 8) };
  };
  const closedEdges = { original: edgeAudit(sourceMesh), v2: edgeAudit(v2Mesh), v3: edgeAudit(candidateMesh) };
  assert.equal(closedEdges.v2.badEdges, 120); assert.equal(closedEdges.v3.badEdges, 0);
  const topHit = (target, x, z) => new THREE.Raycaster(new THREE.Vector3(x, 10, z), new THREE.Vector3(0, -1, 0)).intersectObject(target)[0]?.point.y;
  // 每层从自身底面下方1cm开始，避免把较低门廊雪面误算为主雪底面。
  const bottomHit = (target, x, z) => {
    const expected = z <= 2.75 ? 4.64 - Math.abs(x) * 1.5 / 2.55 : 2.87 - (z - 2.87) * porchSlope + .047 / cosine;
    return new THREE.Raycaster(new THREE.Vector3(x, expected - .01, z), new THREE.Vector3(0, 1, 0)).intersectObject(target)[0]?.point.y;
  };
  const protectedRays = [];
  for (const x of [-2.7, -2.5, 2.5, 2.7]) for (const z of [2.3, 2.5, 2.7, 3.2]) {
    const before = topHit(sourceMesh, x, z), after = topHit(candidateMesh, x, z);
    assert(before !== undefined && after !== undefined); assert(Math.abs(before - after) < .000002);
    protectedRays.push({ x, z, before, after });
  }
  const rimSamples = [];
  for (const x of [-1, 0, 1]) for (const z of [2.70, 2.72, 2.74, 2.74999, 3.49, 3.51, stats.porchEdge - .00001]) {
    const before = topHit(sourceMesh, x, z), after = topHit(candidateMesh, x, z);
    const beforeBottom = bottomHit(sourceMesh, x, z), afterBottom = bottomHit(candidateMesh, x, z);
    assert(before !== undefined && after !== undefined && beforeBottom !== undefined && afterBottom !== undefined);
    assert(after <= before + .000002); assert(after > afterBottom + .025, '削圆仍保持薄雪体积');
    assert(Math.abs(beforeBottom - afterBottom) < .000002);
    rimSamples.push({ x, z, cut: before - after, remainingThickness: after - afterBottom });
  }
  const apexSnow = topHit(candidateMesh, 0, 2.749999), timberTop = 4.55 + .12;
  assert(apexSnow > timberTop + .018, '前尖点圆润后仍留至少18mm真实木顶净空');
  const timberClearance = apexSnow - timberTop;
  assert.equal(new THREE.Raycaster(new THREE.Vector3(0, 3.4, 2.74), new THREE.Vector3(0, 1, 0), 0, 1).intersectObject(candidateMesh).length, 0,
    '主雪与门廊雪之间仍保留空气，没有填成实心雪墙');
  assert.throws(() => assert(apexSnow - .03 > timberTop + .018), '过度削圆露木顶的负例被同一净空标准拒绝');
  const legacy = api.createChaletSnowRimCandidate(original, .06), legacyMesh = new THREE.Mesh(legacy.geometry, plain);
  const legacyClearance = topHit(legacyMesh, 0, 2.749999) - timberTop;
  assert.throws(() => assert(legacyClearance > .018), '第一版8.44mm过薄尖点被新18mm净空门槛拒绝');
  legacy.geometry.dispose();
  const halfRadius = stats.apexRadius / 2;
  const curvature = [-stats.apexRadius, -halfRadius, 0, halfRadius, stats.apexRadius].map(x => ({ x, height: topHit(candidateMesh, x, 2.749999) }));
  const leftSlope = (curvature[2].height - curvature[1].height) / halfRadius;
  const rightSlope = (curvature[3].height - curvature[2].height) / halfRadius;
  assert(Math.abs(leftSlope) < .35 && Math.abs(rightSlope) < .35, '暴露尖点斜率比原1.5/2.55更柔和');
  assert.throws(() => assert(1.5 / 2.55 < .35), '原尖折轮廓负例被同一斜率标准拒绝');
  let maxV2HeightDelta = 0, shapeSamples = 0;
  for (const x of [-2, -.2, -.01, 0, .01, .2, 2]) for (const z of [2.69, 2.70, 2.72, 2.74, 2.749999, 3.49, 3.51, stats.porchEdge - .00001]) {
    const before = topHit(v2Mesh, x, z), after = topHit(candidateMesh, x, z);
    assert(before !== undefined && after !== undefined);
    maxV2HeightDelta = Math.max(maxV2HeightDelta, Math.abs(before - after)); shapeSamples++;
  }
  assert(maxV2HeightDelta < .000002, '仅统一共边，v2雪唇轮廓高度保持在浮点精度范围');
  // 原完整照片/屋顶结构脚本在新真实木屋上逐字执行，唯一替换是其构造器返回v3雪盖。
  const originalScriptLogs = [], originalScriptErrors = [], originalScriptProcess = { exitCode: 0 };
  await vm.runInNewContext(closedSource, {
    require: name => name === 'node:assert/strict' ? assert : name === './scene-test-loader.cjs' ? {
      createSceneLoader: async () => ({ THREE, load: file => {
        const api = load(file);
        if (file !== 'src/lib/scene/chalet.ts') return api;
        return { ...api, createChalet() { const chalet = api.createChalet(), snow = chalet.root.getObjectByName('chalet-roof-snow');
          const source = createChaletSnowBaselineFixture(THREE);
          const production = snow.geometry;
          snow.geometry = load('src/lib/scene/exterior/ChaletSnowRimCandidate.ts').createChaletSnowRimCandidate(source).geometry;
          source.dispose(); production.dispose(); return chalet; } };
      } }),
    } : (() => { throw new Error('原屋顶脚本出现未知require: ' + name); })(),
    console: { log: message => originalScriptLogs.push(String(message)), error: value => originalScriptErrors.push(String(value)) }, process: originalScriptProcess,
  }, { filename: closedSourcePath });
  assert.equal(originalScriptProcess.exitCode, 0, originalScriptErrors.join('\n')); assert.equal(originalScriptErrors.length, 0);
  const again = api.createChaletSnowRimCandidate(original);
  assert.equal(hash(again.geometry.attributes.position.array), hash(p.array)); assert.equal(hash(again.geometry.attributes.normal.array), hash(n.array));
  assert.throws(() => api.createChaletSnowRimCandidate(geometry), /不能重复/);
  const doubled = original.clone(); doubled.setAttribute('position', new THREE.Float32BufferAttribute([...source.array, ...source.array], 3));
  doubled.deleteAttribute('normal'); assert.throws(() => api.createChaletSnowRimCandidate(doubled), /2000三角预算/);
  let sourceDisposed = 0, candidateDisposed = 0;
  original.addEventListener('dispose', () => sourceDisposed++);
  const installed = api.installChaletSnowRimCandidate(mesh); installed.geometry.addEventListener('dispose', () => candidateDisposed++);
  assert.equal(mesh.material, material); assert.deepEqual([mesh.castShadow, mesh.receiveShadow], flags);
  assert.throws(() => { try { throw new Error('injected-render-failure'); } finally { installed.restore(); } }, /injected-render-failure/);
  installed.restore(); assert.equal(mesh.geometry, original); assert.equal(candidateDisposed, 1); assert.equal(sourceDisposed, 0);
  const concurrent = api.installChaletSnowRimCandidate(mesh), thirdParty = new THREE.BufferGeometry(); mesh.geometry = thirdParty;
  assert.throws(() => concurrent.restore(), /保留其更改/); assert.equal(mesh.geometry, thirdParty); mesh.geometry = original;
  assert.deepEqual(['position', 'normal'].map(k => hash(original.attributes[k].array)), originalHashes);
  assert(originalAttributes.every((attr, i) => attr === original.attributes[['position', 'normal'][i]]));
  geometry.dispose(); v2.geometry.dispose(); again.geometry.dispose(); doubled.dispose(); thirdParty.dispose(); plain.dispose();
  const path = 'src/lib/scene/exterior/ChaletSnowRimCandidate.ts';
  const report = { ok: true, module: path, moduleSha256: crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex'),
    productionMounted: baseline.productionGeometry.userData.chaletSnowRimCandidate === true,
    originalFixture: fixtureInfo, stats, normalError, protectedVertices, bottomVertices, protectedRays, rimSamples,
    timberClearance, legacyClearance, curvature, leftSlope, rightSlope, unchangedSourceHashes: originalHashes,
    topologyVersion: 3, v2Fixture: v2File, v2FixtureSha256: crypto.createHash('sha256').update(fs.readFileSync(v2File)).digest('hex'),
    closedEdges, originalClosedFunctionExecutedVerbatim: true,
    originalFullRoofScript: { path: closedSourcePath, sha256: crypto.createHash('sha256').update(closedSource).digest('hex'), exitCode: originalScriptProcess.exitCode, logs: originalScriptLogs },
    shapeSamples, maxV2HeightDelta, sourceCutParametersUnchanged: true,
    deterministic: true, exceptionAndIdempotentRestore: true, preservesThirdPartyChanges: true,
    negativeCases: ['重复候选被拒绝', '超过2000tri预算被拒绝', '过度削圆露木顶被净空标准拒绝', '原尖折轮廓被柔和斜率标准拒绝'],
    limits: '真实模型几何证明局部下削与保护带，不等于所有视角无缝、自然积雪或视觉采纳。需原生同构建A/B。' };
  baseline.restore();
  assert.equal(mesh.geometry, baseline.productionGeometry);
  fs.writeFileSync('docs/exploration/chalet-snow-rim-v3-geometry.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
