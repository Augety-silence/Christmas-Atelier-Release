const fs = require('node:fs'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const output = 'docs/exploration/chalet-snow-shell-cpu.json';
const modulePath = 'src/lib/scene/exterior/ChaletSnowShellCandidate.ts';
const sha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const attrSha = a => crypto.createHash('sha256').update(Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength)).digest('hex');
const report = { schemaVersion: 1, recordedUtc: new Date().toISOString(), ok: false, productionMounted: false,
  module: modulePath, moduleSha256: sha(modulePath), stages: [], priorAttempts: [] };
report.historicalV1 = Object.fromEntries([
  ['module', 'scripts/fixtures/chalet-snow-shell-v1-source.ts'], ['cpu', 'docs/exploration/chalet-snow-shell-v1-cpu.json'],
  ['visual', 'docs/exploration/chalet-snow-shell-v1-independent-visual.json'], ['native', 'docs/exploration/chalet-snow-shell-v1-native-static.json'],
  ['bundle', 'dist/qa-chalet-snow-shell-v1.js']
].map(([key, path]) => [key, { path, sha256: sha(path) }]));
if (fs.existsSync(output)) {
  const previous = JSON.parse(fs.readFileSync(output)); report.priorAttempts = previous.priorAttempts ?? [];
  if (previous.failure) report.priorAttempts.push({ recordedUtc: previous.recordedUtc, moduleSha256: previous.moduleSha256,
    failure: previous.failure, stats: previous.stats });
}
if (!report.priorAttempts.some(p => p.failure?.initialBoundaryTJunctions)) report.priorAttempts.unshift({
  recordedUtc: report.recordedUtc, observedBeforeThisProbe: true, moduleSha256: null,
  failure: { stage: '首轮直接构造', initialBoundaryTJunctions: true, message: '首轮12120tri、28条单配边，全部在门廊后缘/主域前缘裁线T接头；没有保留失败模块SHA。' },
  stats: { candidateTriangles: 12120, addedTriangles: 3238, badEdges: 28, signedVolume: 5.6914590519933554 },
  correction: '统一已有共线裁线节点，8个边界三角重分割，未隐藏失败或新增内部封面。' });
let stage = '真实木屋/原8882几何绑定';
const passed = () => report.stages.push({ stage, passed: true });
(async () => {
  const { load, THREE } = await createSceneLoader();
  const api = load(modulePath), root = load('src/lib/scene/chalet.ts').createChalet().root;
  root.updateMatrixWorld(true);
  const roof = root.getObjectByName('chalet-roof-snow'), source = roof.geometry;
  const sourceHash = Object.fromEntries(Object.entries(source.attributes).map(([k, a]) => [k, attrSha(a)]));
  const sourceIndexSha = source.index ? attrSha(source.index) : null;
  const originalMaterial = roof.material, originalFlags = [roof.castShadow, roof.receiveShadow];
  assert.equal((source.index?.count ?? source.attributes.position.count) / 3, 8882);
  report.sourceHash = sourceHash; report.realSupports = ['chalet-roof-timber', 'porch-roof-timber']; passed();

  stage = '完整联合边界/闭合/连通/顶点链接/正朝向';
  const candidate = api.createChaletSnowShellCandidate(source), geometry = candidate.geometry;
  report.stats = candidate.stats;
  assert(candidate.stats.candidateTriangles <= 15000); assert.equal(candidate.stats.badEdges, 0);
  assert.equal(candidate.stats.inheritedOriginalFaces, 0); assert.equal(candidate.stats.preservedOriginalInternalFaces, false);
  const p = geometry.attributes.position, ix = Array.from(geometry.index.array);
  const points = Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i));
  const faces = [], edgeMap = new Map(), vertexLinks = new Map(), uniqueFaces = new Set();
  let minArea = Infinity, volume = 0, topWrong = 0, bottomWrong = 0, normalsWrong = 0;
  for (let i = 0; i < ix.length; i += 3) {
    const ids = ix.slice(i, i + 3), a = points[ids[0]], b = points[ids[1]], c = points[ids[2]];
    const tri = new THREE.Triangle(a, b, c), normal = tri.getNormal(new THREE.Vector3()), area = tri.getArea();
    minArea = Math.min(minArea, area); volume += a.dot(b.clone().cross(c)) / 6;
    const tag = candidate.audit.faceTags[i / 3];
    if (tag.surface === 'top' && normal.y <= 0) topWrong++;
    if (tag.surface === 'bottom' && normal.y >= 0) bottomWrong++;
    const faceKey = [...ids].sort((a, b) => a - b).join(':'); assert(!uniqueFaces.has(faceKey)); uniqueFaces.add(faceKey);
    const box = new THREE.Box3().setFromPoints([a, b, c]); faces.push({ id: i / 3, ids, tri, normal, box });
    for (let j = 0; j < 3; j++) {
      const u = ids[j], v = ids[(j + 1) % 3], key = u < v ? u + ':' + v : v + ':' + u;
      const e = edgeMap.get(key) ?? { faces: [], balance: 0 }; e.faces.push(i / 3); e.balance += u < v ? 1 : -1; edgeMap.set(key, e);
      const links = vertexLinks.get(u) ?? []; links.push([ids[(j + 1) % 3], ids[(j + 2) % 3]]); vertexLinks.set(u, links);
    }
  }
  for (let i = 0; i < p.count; i++) {
    const n = new THREE.Vector3().fromBufferAttribute(geometry.attributes.normal, i);
    if (!Number.isFinite(n.length()) || Math.abs(n.length() - 1) > 1e-4) normalsWrong++;
  }
  const badEdges = [...edgeMap.values()].filter(e => e.faces.length !== 2 || e.balance !== 0).length;
  assert.equal(badEdges, 0); assert.equal(topWrong, 0); assert.equal(bottomWrong, 0); assert.equal(normalsWrong, 0); assert(minArea > 1e-11 && volume > 0);
  const adjacency = faces.map(() => []);
  for (const e of edgeMap.values()) { adjacency[e.faces[0]].push(e.faces[1]); adjacency[e.faces[1]].push(e.faces[0]); }
  const visited = new Set(), components = [];
  for (let i = 0; i < faces.length; i++) if (!visited.has(i)) {
    const stack = [i]; visited.add(i); let count = 0;
    while (stack.length) { const f = stack.pop(); count++; for (const next of adjacency[f]) if (!visited.has(next)) { visited.add(next); stack.push(next); } }
    components.push(count);
  }
  assert.equal(components.length, 1);
  let badVertexLinks = 0;
  for (const links of vertexLinks.values()) {
    const graph = new Map();
    for (const [a, b] of links) { graph.set(a, [...(graph.get(a) ?? []), b]); graph.set(b, [...(graph.get(b) ?? []), a]); }
    const seen = new Set(), stack = [graph.keys().next().value];
    while (stack.length) { const n = stack.pop(); if (seen.has(n)) continue; seen.add(n); stack.push(...graph.get(n)); }
    if ([...graph.values()].some(neighbours => neighbours.length !== 2) || seen.size !== graph.size) badVertexLinks++;
  }
  assert.equal(badVertexLinks, 0);
  const eulerCharacteristic = vertexLinks.size - edgeMap.size + faces.length;
  report.geometryAudit = { independentBadEdges: badEdges, duplicateFaces: 0, badVertexLinks, components, eulerCharacteristic,
    genus: (2 - eulerCharacteristic) / 2, signedVolume: volume, minTriangleArea: minArea, topWrong, bottomWrong,
    invalidNormals: normalsWrong, positionSha256: attrSha(p), indexSha256: attrSha(geometry.index), normalSha256: attrSha(geometry.attributes.normal),
    interpretation: '逐边双配反向、全部顶点链接单环、单一连通、正体积确认该量化三角网为有向闭合边界；中央空腔使拓扑可能含柄，不能将欧拉数非2误判为开放。' };
  passed();

  stage = '独立非邻接三角相交/共面面积重叠';
  const buckets = new Map(), pairSet = new Set(), cell = .25;
  for (const f of faces) {
    for (let x = Math.floor(f.box.min.x / cell); x <= Math.floor(f.box.max.x / cell); x++)
      for (let y = Math.floor(f.box.min.y / cell); y <= Math.floor(f.box.max.y / cell); y++)
        for (let z = Math.floor(f.box.min.z / cell); z <= Math.floor(f.box.max.z / cell); z++) {
          const key = x + ',' + y + ',' + z, old = buckets.get(key) ?? [];
          for (const other of old) pairSet.add(other * faces.length + f.id);
          old.push(f.id); buckets.set(key, old);
        }
  }
  const eps = 2e-6;
  const strictCross = (a, b) => {
    const verts = [a.tri.a, a.tri.b, a.tri.c], plane = new THREE.Plane().setFromNormalAndCoplanarPoint(b.normal, b.tri.a);
    for (let j = 0; j < 3; j++) {
      const u = verts[j], v = verts[(j + 1) % 3], du = plane.distanceToPoint(u), dv = plane.distanceToPoint(v);
      if (!((du > eps && dv < -eps) || (du < -eps && dv > eps))) continue;
      const hit = u.clone().lerp(v, du / (du - dv));
      const bary = b.tri.getBarycoord(hit, new THREE.Vector3());
      if (Math.min(bary.x, bary.y, bary.z) > eps) return true;
    }
    return false;
  };
  const projectedOverlap = (a, b) => {
    const n = a.normal; const axis = Math.abs(n.x) > Math.abs(n.y) && Math.abs(n.x) > Math.abs(n.z) ? 'x' : Math.abs(n.y) > Math.abs(n.z) ? 'y' : 'z';
    const proj = p => axis === 'x' ? [p.y, p.z] : axis === 'y' ? [p.x, p.z] : [p.x, p.y];
    let polygon = [a.tri.a, a.tri.b, a.tri.c].map(proj), other = [b.tri.a, b.tri.b, b.tri.c].map(proj);
    const cross = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
    const sign = Math.sign(cross(...other));
    for (let j = 0; j < 3 && polygon.length; j++) {
      const u = other[j], v = other[(j + 1) % 3], out = [];
      for (let k = 0; k < polygon.length; k++) {
        const q = polygon[k], r = polygon[(k + 1) % polygon.length], dq = sign * cross(u, v, q), dr = sign * cross(u, v, r);
        if (dq >= 0) out.push(q);
        if ((dq < 0) !== (dr < 0)) { const t = dq / (dq - dr); out.push([q[0] + (r[0] - q[0]) * t, q[1] + (r[1] - q[1]) * t]); }
      }
      polygon = out;
    }
    return Math.abs(polygon.reduce((sum, q, i) => { const r = polygon[(i + 1) % polygon.length]; return sum + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2;
  };
  let aabbPairs = 0, strictCrossings = 0, coplanarAreaOverlaps = 0, maximumCoplanarOverlap = 0;
  const intersectionSamples = [];
  for (const encoded of pairSet) {
    const a = faces[Math.floor(encoded / faces.length)], b = faces[encoded % faces.length];
    if (!a.box.intersectsBox(b.box)) continue; aabbPairs++;
    const parallel = a.normal.clone().cross(b.normal).lengthSq() < 1e-12;
    const planeDistance = Math.abs(a.normal.dot(b.tri.a.clone().sub(a.tri.a)));
    if (parallel && planeDistance < 1e-7) {
      const area = projectedOverlap(a, b); maximumCoplanarOverlap = Math.max(maximumCoplanarOverlap, area);
      if (area > 1e-9) { coplanarAreaOverlaps++; if (intersectionSamples.length < 20) intersectionSamples.push({ faces: [a.id, b.id], area, type: 'coplanar' }); }
    } else if (strictCross(a, b) || strictCross(b, a)) {
      strictCrossings++; if (intersectionSamples.length < 20) intersectionSamples.push({ faces: [a.id, b.id], type: 'strict-cross' });
    }
  }
  report.selfIntersectionAudit = { bucketCell: cell, broadPhasePairs: pairSet.size, aabbPairs, strictCrossings,
    coplanarAreaOverlaps, maximumCoplanarOverlap, intersectionSamples, strictPlaneDistanceTolerance: eps,
    projectedAreaThreshold: 1e-9, limitation: '独立遍历所有AABB候选对，查严格穿越和共面面积重叠；2µm容差附近接触不被声明为精确算术无交，边界构造解析约束与拓扑检查共同支持当前离散壳。' };
  assert.equal(strictCrossings, 0); assert.equal(coplanarAreaOverlaps, 0); passed();

  stage = '真实木主坡/门廊支承和侧向覆盖';
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const snow = new THREE.Mesh(geometry, material), baseline = new THREE.Mesh(source, material); snow.updateMatrixWorld(true); baseline.updateMatrixWorld(true);
  const supports = ['chalet-roof-timber', 'porch-roof-timber'].map(name => {
    const original = root.getObjectByName(name), mesh = new THREE.Mesh(original.geometry, material);
    mesh.matrixAutoUpdate = false; mesh.matrix.copy(original.matrixWorld); mesh.updateMatrixWorld(true); return { name, mesh };
  });
  const samples = [], sideSamples = []; let minimumWoodClearance = Infinity;
  for (const { name, mesh } of supports) {
    const limits = name === 'chalet-roof-timber' ? [-3.045, 3.045, -2.74, 2.74] : [-2.874, 2.874, 2.26, 3.49];
    for (let xi = 0; xi <= 36; xi++) for (let zi = 0; zi <= 24; zi++) {
      const x = THREE.MathUtils.lerp(limits[0], limits[1], xi / 36), z = THREE.MathUtils.lerp(limits[2], limits[3], zi / 24);
      const ray = new THREE.Raycaster(new THREE.Vector3(x, 7, z), new THREE.Vector3(0, -1, 0));
      const w = ray.intersectObject(mesh)[0]; if (!w) continue;
      const hits = ray.intersectObject(snow), top = hits.find(h => h.face.normal.y > 0 && h.point.y >= w.point.y + .003 && h.point.y < w.point.y + .5);
      assert(top, name + '木顶未被相邻雪上表面覆盖：' + JSON.stringify({ x, z, wood: w.point.y, snow: hits.map(h => h.point.y) }));
      const clearance = top.point.y - w.point.y; minimumWoodClearance = Math.min(minimumWoodClearance, clearance);
      const levels = []; for (const hit of hits) if (!levels.some(y => Math.abs(y - hit.point.y) < 1e-5)) levels.push(hit.point.y);
      const woodTopInsideSnow = levels.filter(y => y > w.point.y - .001).length % 2 === 1;
      assert(woodTopInsideSnow, name + '雪层底面悬在木顶之上：' + JSON.stringify({ x, z, wood: w.point.y, levels }));
      samples.push({ support: name, x, z, wood: w.point.y, coveringSnowTop: top.point.y, clearance, woodTopMinus1mmInsideSnow: woodTopInsideSnow });
    }
  }
  assert(minimumWoodClearance > .015);
  for (const sign of [-1, 1]) for (const z of [2.27, 2.40, 2.55, 2.70, 2.90, 3.15, 3.40]) {
    const y = 2.87 - (z - 2.87) * (.28 / 1.04) + .05 / Math.cos(Math.atan(.28 / 1.04)) - .015;
    const ray = new THREE.Raycaster(new THREE.Vector3(sign * 3.6, y, z), new THREE.Vector3(-sign, 0, 0));
    const w = ray.intersectObject(supports[1].mesh)[0], before = ray.intersectObject(baseline)[0], after = ray.intersectObject(snow)[0];
    const required = Boolean(w && before && before.distance < w.distance);
    if (required) assert(after && after.distance < w.distance);
    sideSamples.push({ sign, z, y, requiredByBaseline: required, wood: w?.point.toArray(), before: before?.point.toArray(), after: after?.point.toArray(),
      snowBeforeWood: Boolean(after && w && after.distance < w.distance) });
  }
  report.coverage = { minimumWoodClearance, samples, supportSamples: samples.length, sideSamples,
    allWoodTopMinus1mmInsideSnow: true,
    interpretation: '分别寻找距每块真实木顶上方0.5m内的相邻向上雪面；每个木顶下1mm点处于实际雪体，排除只覆盖高处但底面悬空。中央不把高处主雪面误算成门廊覆盖。边缘保持旧基线已有的侧遮挡。' }; passed();

  stage = 'v1/v2实际外雪缘厚度剖面与木檐共面诊断';
  const v1 = load('scripts/fixtures/chalet-snow-shell-v1-source.ts').createChaletSnowShellCandidate(source);
  assert.equal(v1.stats.candidateVersion, 1); assert.equal(v1.stats.candidateTriangles, 12148);
  const v1Mesh = new THREE.Mesh(v1.geometry, material); v1Mesh.updateMatrixWorld(true);
  const measureTopInterval = (mesh, x, z) => {
    const hits = new THREE.Raycaster(new THREE.Vector3(x, 7, z), new THREE.Vector3(0, -1, 0)).intersectObject(mesh);
    const levels = []; for (const hit of hits) if (!levels.some(y => Math.abs(y - hit.point.y) < 1e-5)) levels.push(hit.point.y);
    assert(levels.length >= 2 && levels.length % 2 === 0);
    return { x, z, top: levels[0], adjacentBottom: levels[1], topIntervalThickness: levels[0] - levels[1], shellIntervals: levels.length / 2 };
  };
  const sideEdgeProfiles = [], frontEdgeProfiles = [];
  for (const sign of [-1, 1]) for (const z of [-2.5, -1.5, 0, 1.65, 2.10, 2.245, 2.40, 2.55, 2.70, 2.74]) {
    const before = measureTopInterval(v1Mesh, sign * (3.05 - .00001), z);
    const after = measureTopInterval(snow, sign * (3.057 - .00001), z);
    assert(after.topIntervalThickness > .015 && after.topIntervalThickness < before.topIntervalThickness);
    sideEdgeProfiles.push({ sign, z, v1: before, v2: after, thicknessReduction: before.topIntervalThickness - after.topIntervalThickness });
  }
  for (const x of [-3.04, -2.90, -2.875, -2.60, -1.5, -.5, 0, .5, 1.5, 2.60, 2.875, 2.90, 3.04]) {
    const before = measureTopInterval(v1Mesh, x, 2.75 - .00001), after = measureTopInterval(snow, x, 2.757 - .00001);
    frontEdgeProfiles.push({ x, v1: before, v2: after, thicknessReduction: before.topIntervalThickness - after.topIntervalThickness });
  }
  report.edgeThickness = { source: '真实候选三角网向下射线的最上连续雪体区间，不把中央两层之间空气计入厚度', sideEdgeProfiles, frontEdgeProfiles,
    maximumSideThicknessV1: Math.max(...sideEdgeProfiles.map(p => p.v1.topIntervalThickness)),
    maximumSideThicknessV2: Math.max(...sideEdgeProfiles.map(p => p.v2.topIntervalThickness)),
    minimumSideThicknessV2: Math.min(...sideEdgeProfiles.map(p => p.v2.topIntervalThickness)),
    limitation: '比较各自真实外雪缘内侧10µm，v2外挑7mm，因此不是同一x/z点的高度差；只说明离散几何剖面，不说明可见厚板感已改善。' };
  const { inspectChaletEaveOverlap } = require('./probe-chalet-eave-overlap.cjs');
  report.eaveOverlap = inspectChaletEaveOverlap(THREE, roof, root.getObjectByName('chalet-roof-timber'),
    { original8882: source, shellV1: v1.geometry, shellV2: geometry });
  report.eaveOverlap.scriptPath = 'scripts/probe-chalet-eave-overlap.cjs'; report.eaveOverlap.scriptSha256 = sha(report.eaveOverlap.scriptPath);
  assert(report.eaveOverlap.results[0].coplanarTrianglePairCount > 0 && report.eaveOverlap.results[1].coplanarTrianglePairCount > 0);
  assert.equal(report.eaveOverlap.results[2].coplanarTrianglePairCount, 0);
  assert.equal(report.eaveOverlap.results[2].summedPairOverlapArea, 0);
  v1.geometry.dispose(); passed();

  stage = '房间空气/中央双层空腔/无填充雪墙';
  const occupied = (mesh, x, y, z) => {
    const hits = new THREE.Raycaster(new THREE.Vector3(x, 7, z), new THREE.Vector3(0, -1, 0)).intersectObject(mesh);
    const levels = [];
    for (const h of hits) if (!levels.some(old => Math.abs(old - h.point.y) < 1e-5)) levels.push(h.point.y);
    return levels.filter(level => level > y + 1e-5).length % 2 === 1;
  };
  const roomAir = [], centralAir = [];
  for (const x of [-2.3, -1.15, 0, 1.15, 2.3]) for (const z of [-1.9, -.95, 0, .95, 1.9]) for (const y of [.7, 1.8, 2.8, 3.1]) {
    assert(!occupied(snow, x, y, z)); roomAir.push({ x, y, z, occupied: false });
  }
  for (const x of [-1.2, -.6, 0, .6, 1.2]) for (const z of [2.30, 2.45, 2.60, 2.74]) for (const y of [3.40, 3.60, 3.80]) {
    assert(!occupied(baseline, x, y, z)); assert(!occupied(snow, x, y, z)); centralAir.push({ x, y, z, occupied: false });
  }
  const directedAirRays = [];
  for (const x of [-.6, 0, .6]) for (const y of [3.4, 3.7, 4]) {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, y, 2.8), new THREE.Vector3(0, 0, -1), 0, .5);
    assert.equal(ray.intersectObject(baseline).length, 0); assert.equal(ray.intersectObject(snow).length, 0);
    directedAirRays.push({ x, y, z: 2.8, direction: [0, 0, -1], distance: .5, beforeHits: 0, afterHits: 0 });
  }
  report.air = { roomAir, centralAir, directedAirRays, roomSamples: roomAir.length, centralSamples: centralAir.length,
    limitation: '这些实际几何射线/占用点确认当前测试范围；连续构造保留两层高度间空腔，未宣称任意室内所有位置都已射线穷举。' }; passed();

  stage = '原子安装/注入失败/第三方/重复恢复/原属性保护';
  let sourceDisposals = 0, ownDisposals = 0; source.addEventListener('dispose', () => sourceDisposals++);
  const installed = api.installChaletSnowShellCandidate(roof); installed.geometry.addEventListener('dispose', () => ownDisposals++);
  assert.throws(() => api.installChaletSnowShellCandidate(roof), /不能重复/);
  installed.restore(); installed.restore(); assert.equal(roof.geometry, source); assert.equal(ownDisposals, 1);
  const concurrent = api.installChaletSnowShellCandidate(roof), thirdParty = new THREE.BufferGeometry();
  let thirdPartyCandidateDisposals = 0; concurrent.geometry.addEventListener('dispose', () => thirdPartyCandidateDisposals++);
  roof.geometry = thirdParty; assert.throws(() => concurrent.restore(), /第三方/); concurrent.restore();
  assert.equal(roof.geometry, thirdParty); assert.equal(thirdPartyCandidateDisposals, 1); roof.geometry = source; thirdParty.dispose();
  const atomicMesh = new THREE.Mesh(source, material); let savedGeometry = source, injected = false, atomicDisposals = 0;
  Object.defineProperty(atomicMesh, 'geometry', { get: () => savedGeometry, set(value) {
    savedGeometry = value;
    if (!injected && value.userData.chaletSnowShellCandidate) { injected = true; value.addEventListener('dispose', () => atomicDisposals++); throw new Error('independent-shell-assignment-injected'); }
  } });
  assert.throws(() => api.installChaletSnowShellCandidate(atomicMesh), /assignment-injected/);
  assert.equal(savedGeometry, source); assert.equal(atomicDisposals, 1);
  const repeated = api.createChaletSnowShellCandidate(source);
  for (const k of ['position', 'normal']) assert.equal(attrSha(repeated.geometry.attributes[k]), attrSha(geometry.attributes[k]));
  assert.equal(attrSha(repeated.geometry.index), attrSha(geometry.index)); repeated.geometry.dispose();
  assert.deepEqual(Object.fromEntries(Object.entries(source.attributes).map(([k, a]) => [k, attrSha(a)])), sourceHash);
  assert.equal(source.index ? attrSha(source.index) : null, sourceIndexSha); assert.equal(sourceDisposals, 0);
  assert.equal(roof.material, originalMaterial); assert.deepEqual([roof.castShadow, roof.receiveShadow], originalFlags);
  report.ownership = { sourceAttributesUnchanged: true, sourceIndexUnchanged: true, sourceDisposals, candidateDisposals: ownDisposals,
    thirdPartyGeometryPreserved: true, thirdPartyCandidateDisposals, atomicAssignmentFailureRestored: true, atomicDisposals,
    sameMaterialAndFlags: true, deterministic: true, repeatedRestoreIdempotent: true }; passed();
  report.ok = true; report.readyForNativeEightImages = true;
  report.limits = ['CPU闭合/支承/净空/相交检查不等于视觉收益；必须同构建固定四镜位八图评审，不默认安装。',
    '两个真实薄壳的解析联合边界保留中央空气；不能以一个整域顶/底高度场填满主屋到门廊的空腔。',
    '严格配边和顶点链接在1µm节点量化后检查；独立相交审计有明确浮点容差，未宣称精确算术证明。',
    '全部雪面与底面重建，宏观形态有意变化；0新draw/mat/tex是复用原mesh/material，不代表GPU/FPS。',
    '没有阴影消融，不把旧暗痕根因确定为重叠、透出或阴影；新拓扑完全去除旧内面，实图仍需确认。'];
  fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ path: output, ok: true, stats: report.stats, geometryAudit: report.geometryAudit,
    selfIntersectionAudit: report.selfIntersectionAudit, coverage: { minimumWoodClearance, samples: samples.length }, air: { room: roomAir.length, central: centralAir.length } }));
  geometry.dispose(); material.dispose();
})().catch(error => { report.failure = { stage, name: error.name, message: error.message, stack: error.stack };
  fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n'); console.error(JSON.stringify({ path: output, ok: false, failure: report.failure })); process.exitCode = 1; });
