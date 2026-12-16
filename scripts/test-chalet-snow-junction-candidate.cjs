const fs = require('node:fs'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const attrSha = attribute => sha(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));
const key = point => point.toArray().map(value => Math.round(value * 1e5)).join(',');
const edgeKey = (a, b) => [key(a), key(b)].sort().join('|');
const pitch = 1.5 / 2.55, slope = .28 / 1.04, cosine = Math.cos(Math.atan(slope));
const mainTop = x => 4.72 - Math.abs(x) * pitch, porchTop = z => 2.87 - (z - 2.87) * slope + .092 / cosine;
const readFaces = (THREE, geometry) => {
  const position = geometry.attributes.position, index = geometry.index;
  return Array.from({ length: (index?.count ?? position.count) / 3 }, (_, id) => {
    const points = [0, 1, 2].map(j => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(id * 3 + j) : id * 3 + j));
    const triangle = new THREE.Triangle(...points), normal = triangle.getNormal(new THREE.Vector3());
    return { id, points, triangle, normal, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(normal, points[0]) };
  });
};
const edgeAudit = faces => {
  const edges = new Map(); for (const face of faces) for (let i = 0; i < 3; i++) {
    const a = face.points[i], b = face.points[(i + 1) % 3], k = edgeKey(a, b), item = edges.get(k) ?? { a: a.toArray(), b: b.toArray(), count: 0 };
    item.count++; edges.set(k, item);
  }
  const bad = [...edges.values()].filter(edge => edge.count < 2 || edge.count % 2 !== 0);
  return { edges, badEdges: bad.length, bad: bad.slice(0, 16) };
};
const area = polygon => polygon.reduce((sum, a, i) => { const b = polygon[(i + 1) % polygon.length]; return sum + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
const split = (polygon, a, b, sign) => {
  const inside = [], outside = [], distance = p => sign * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
  for (let i = 0; i < polygon.length; i++) {
    const c = polygon[i], d = polygon[(i + 1) % polygon.length], dc = distance(c), dd = distance(d);
    if (dc >= -1e-12) inside.push(c); if (dc <= 1e-12) outside.push(c);
    if ((dc < -1e-12 && dd > 1e-12) || (dc > 1e-12 && dd < -1e-12)) {
      const t = dc / (dc - dd), p = [c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t]; inside.push(p); outside.push(p);
    }
  }
  return { inside, outside };
};
const subtract = (subject, clipper) => {
  let inner = subject, outer = []; const sign = Math.sign(area(clipper));
  for (let i = 0; i < clipper.length && inner.length; i++) {
    const halves = split(inner, clipper[i], clipper[(i + 1) % clipper.length], sign);
    if (halves.outside.length >= 3 && Math.abs(area(halves.outside)) > 1e-10) outer.push(halves.outside);
    inner = halves.inside;
  }
  if (inner.length < 3 || Math.abs(area(inner)) <= 1e-7) return { polygons: [subject], removedArea: 0 };
  return { polygons: outer, removedArea: Math.abs(area(inner)) };
};

(async () => {
  if (process.argv.includes('--probe')) {
    const vm = require('node:vm'), templatePath = 'scripts/test-chalet-snow-deposition-v2-probe.cjs';
    let code = fs.readFileSync(templatePath, 'utf8');
    assert(code.includes('loadRound19BaselineChalet(load).createChalet().root'));
    code = code.replaceAll('ChaletSnowDepositionCandidate', 'ChaletSnowJunctionCandidate')
      .replaceAll('createChaletSnowDepositionCandidate', 'createChaletSnowJunctionCandidate')
      .replaceAll('chalet-snow-deposition-v2', 'chalet-snow-junction')
      .replace("loadRound19BaselineChalet(load).createChalet().root", "load('src/lib/scene/chalet.ts').createChalet().root")
      .replaceAll('1972', '8882').replaceAll('<= 9000', '<= 10382')
      .replace('original.userData.chaletSnowRimCandidate', 'original.userData.chaletSnowDepositionCandidate')
      .replace('report.candidateVersion, 2', 'report.candidateVersion, 1')
      .replace('report.candidateGeometry.candidateVersion, 2', 'report.candidateGeometry.candidateVersion, 1')
      .replaceAll('atelierChaletSnowDepositionV2CandidateReport', 'atelierChaletSnowJunctionCandidateReport')
      .replace('docs/exploration/chalet-snow-junction-probe-qa.json', 'docs/exploration/chalet-snow-junction-candidate-probe-qa.json');
    const mockProcess = { exitCode: 0 }, errors = [];
    await vm.runInNewContext(code, { require, process: mockProcess, console: { log: value => console.log(value), error: value => errors.push(String(value)) } }, { filename: templatePath });
    assert.equal(mockProcess.exitCode, 0, errors.join('\n')); assert.equal(errors.length, 0);
    const result = JSON.parse(fs.readFileSync('docs/exploration/chalet-snow-junction-candidate-probe-qa.json', 'utf8'));
    result.qaTemplate = templatePath; result.qaTemplateSha256 = sha(fs.readFileSync(templatePath));
    result.scope = '真实当前8882tri主屋模型配合模拟渲染器执行原生四镜位33帧和第五帧故障，验证固定状态、finally与资源归还；不代表WebGL、实际图像或性能验收。';
    fs.writeFileSync('docs/exploration/chalet-snow-junction-candidate-probe-qa.json', JSON.stringify(result, null, 2) + '\n');
    return;
  }
  const { load, THREE } = await createSceneLoader(), api = load('src/lib/scene/exterior/ChaletSnowJunctionCandidate.ts');
  const root = load('src/lib/scene/chalet.ts').createChalet().root; root.updateMatrixWorld(true);
  const snow = root.getObjectByName('chalet-roof-snow'), wood = root.getObjectByName('porch-roof-timber'), source = snow.geometry;
  const sourceFaces = readFaces(THREE, source); assert.equal(sourceFaces.length, 8882); assert.equal(edgeAudit(sourceFaces).badEdges, 0);
  const sourceHash = { position: attrSha(source.attributes.position), normal: attrSha(source.attributes.normal) };
  const material = snow.material, flags = [snow.castShadow, snow.receiveShadow], children = root.children.slice();
  // 首次去重真实实验：同向共面顶三角做二维多边形差，较早面保留；不补相邻封面。
  const retained = [], dedupFaces = [], changedFaces = [], output = [];
  let removedArea = 0;
  for (const face of sourceFaces) {
    const localTop = face.normal.y > .8 && face.points.every(p => Math.abs(p.x) >= 2.6 && p.z >= 2.2448 && p.z <= 2.75001 && Math.abs(p.y - porchTop(p.z)) < .00002);
    let polygons = [face.points.map(p => [p.x, p.z])], removed = 0;
    if (localTop) for (const old of retained) {
      if (face.normal.dot(old.normal) < .999999 || Math.abs(old.plane.distanceToPoint(face.points[0])) > .000003) continue;
      const next = [];
      for (const polygon of polygons) { const result = subtract(polygon, old.points.map(p => [p.x, p.z])); next.push(...result.polygons); removed += result.removedArea; }
      polygons = next; if (!polygons.length) break;
    }
    if (removed > 0) {
      changedFaces.push(face.id); removedArea += removed / face.normal.y;
      for (const polygon of polygons) for (let i = 1; i + 1 < polygon.length; i++) {
        const points = [polygon[0], polygon[i], polygon[i + 1]].map(([x, z]) => new THREE.Vector3(x,
          (-face.plane.constant - face.normal.x * x - face.normal.z * z) / face.normal.y, z));
        if (new THREE.Triangle(...points).getArea() < 1e-10) continue;
        dedupFaces.push({ points }); output.push(...points.flatMap(p => p.toArray()));
      }
    } else { dedupFaces.push(face); output.push(...face.points.flatMap(p => p.toArray())); }
    if (localTop) retained.push(face);
  }
  const dedup = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(output, 3));
  const dedupAudit = edgeAudit(readFaces(THREE, dedup));
  assert(changedFaces.length > 0 && removedArea > .01, '去重确实移除局部重复面面积');
  assert(dedupAudit.badEdges > 0, '本轮未传播相邻封面切分的去重必须如实记录闭合失败');
  const rejected = { ok: false, approach: 'same-direction-coplanar-top-polygon-subtraction', baselineTriangles: 8882,
    outputTriangles: dedup.attributes.position.count / 3, changedSourceFaces: changedFaces, removedPairAreaLocalSquareMeters: removedArea,
    closedEdgeQuantization: 1e-5, badEdges: dedupAudit.badEdges, badEdgeExamples: dedupAudit.bad,
    reason: '真实多边形差移除重复顶面后，原封面/底面没有同步形成单一外边界，1e-5裸边出现；不能仅靠删顶面通过。此实验被拒绝，不安装。' };
  fs.writeFileSync('docs/exploration/chalet-snow-junction-candidate-dedup-rejected.json', JSON.stringify(rejected, null, 2) + '\n');
  dedup.dispose();
  const candidate = api.createChaletSnowJunctionCandidate(source, true), geometry = candidate.geometry, stats = candidate.stats;
  assert.equal(stats.sourceTriangles, 8882); assert(stats.addedTriangles > 0 && stats.addedTriangles <= 1500);
  assert.equal(stats.badEdges, 0); assert.equal(stats.closedEdgeQuantization, 1e-5);
  assert.equal(stats.addedDraws, 0); assert.equal(stats.addedMaterials, 0); assert.equal(stats.addedTextures, 0);
  assert.equal(stats.duplicateInternalFacesPreserved, true); assert(stats.maxLift > .008 && stats.maxLift <= .015); assert(stats.maxCut > .01 && stats.maxCut <= .015);
  const finalFaces = readFaces(THREE, geometry); assert.equal(edgeAudit(finalFaces).badEdges, 0);
  const basic = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), before = new THREE.Mesh(source, basic), after = new THREE.Mesh(geometry, basic), woodBasic = new THREE.Mesh(wood.geometry, basic);
  woodBasic.position.copy(wood.position); woodBasic.quaternion.copy(wood.quaternion); woodBasic.updateMatrixWorld(true);
  const domainByOriginal = new Map(), domainIndex = new Map();
  for (const [i, face] of candidate.auditSourceDomain.entries()) { domainIndex.set(face, i); const group = domainByOriginal.get(face.sourceFace) ?? []; group.push(face); domainByOriginal.set(face.sourceFace, group); }
  let untouchedFaces = 0, bottomFaces = 0, sourceVerticesPreserved = 0, maximumNormalLengthError = 0;
  const allNew = new Set(Array.from({ length: geometry.attributes.position.count }, (_, i) => key(new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, i))));
  for (const face of sourceFaces) {
    const child = domainByOriginal.get(face.id), isBottom = face.normal.y < -.5;
    const expectedUnchanged = face.points.every(p => api.chaletSnowJunctionOffset(p.x, p.y, p.z) === 0);
    if (isBottom) bottomFaces++;
    if (isBottom) for (const entry of child) {
      const target = finalFaces[domainIndex.get(entry)];
      assert(entry.vertices.every((array, j) => array.every((value, axis) => Math.fround(value) === target.points[j].getComponent(axis))),
        '原底面所有新旧共边节点保持原坐标，不能由顶面分类误移');
    }
    if (isBottom || expectedUnchanged) for (const point of face.points) { assert(allNew.has(key(point))); sourceVerticesPreserved++; }
    if (child.length === 1 && expectedUnchanged) {
      const target = finalFaces[domainIndex.get(child[0])];
      assert(face.points.every((p, j) => p.equals(target.points[j]))); untouchedFaces++;
    }
  }
  assert(bottomFaces > 0 && untouchedFaces > 0);
  let outwardRoundedEdgeNormals = 0;
  for (let i = 0; i < geometry.attributes.normal.count; i++) {
    const n = new THREE.Vector3().fromBufferAttribute(geometry.attributes.normal, i); assert(n.toArray().every(Number.isFinite));
    maximumNormalLengthError = Math.max(maximumNormalLengthError, Math.abs(n.length() - 1));
    const p = new THREE.Vector3(...candidate.auditSourceDomain[Math.floor(i / 3)].vertices[i % 3]);
    if (sourceFaces[candidate.auditSourceDomain[Math.floor(i / 3)].sourceFace].normal.y > .8
        && Math.abs(p.x) > 2.8949 && api.chaletSnowJunctionOffset(p.x, p.y, p.z) < -.01) {
      assert(n.x * Math.sign(p.x) > .8, '圆顺外上缘法线朝木顶外侧，不能越界求导后翻进雪层'); outwardRoundedEdgeNormals++;
    }
  }
  assert(outwardRoundedEdgeNormals > 0);
  assert(maximumNormalLengthError < 1e-6);
  // 每条原共边的全部邻面都必须得到相同的新链；验证没有因局部细分新增T接头。
  const incident = new Map();
  for (const face of sourceFaces) for (let j = 0; j < 3; j++) {
    const a = face.points[j], b = face.points[(j + 1) % 3], k = edgeKey(a, b), entry = incident.get(k) ?? { a, b, faces: [] };
    entry.faces.push(face.id); incident.set(k, entry);
  }
  let checkedSharedSourceEdges = 0, sharedSourceEdgesWithNewNodes = 0;
  for (const edge of incident.values()) {
    if (!edge.faces.some(id => domainByOriginal.get(id).length > 1)) continue;
    const delta = edge.b.clone().sub(edge.a), length = delta.lengthSq(); if (length < 1e-12) continue;
    const chains = edge.faces.map(id => {
      const nodes = new Map();
      for (const face of domainByOriginal.get(id)) for (const array of face.vertices) {
        const p = new THREE.Vector3(...array), t = p.clone().sub(edge.a).dot(delta) / length;
        if (t >= -.00001 && t <= 1.00001 && p.distanceToSquared(edge.a.clone().addScaledVector(delta, t)) < 4e-12) nodes.set(key(p), t);
      }
      return [...nodes.keys()].sort();
    });
    assert(chains.every(chain => JSON.stringify(chain) === JSON.stringify(chains[0])), '原共边的所有邻面必须拥有一致细分链');
    checkedSharedSourceEdges++; if (chains[0].length > 2) sharedSourceEdgesWithNewNodes++;
  }
  assert(sharedSourceEdgesWithNewNodes > 0 && checkedSharedSourceEdges > 0);
  const hit = (mesh, x, z) => new THREE.Raycaster(new THREE.Vector3(x, 7, z), new THREE.Vector3(0, -1, 0)).intersectObject(mesh)[0];
  const samples = [], support = []; let maximumRayError = 0, minimumActualWoodClearance = Infinity;
  for (const sign of [-1, 1]) for (const x of [2.52, 2.6, 2.68, 2.74, 2.8, 2.825, 2.855, 2.874, 2.882, 2.89, 2.894])
    for (const z of [2.27, 2.315, 2.4, 2.48, 2.55, 2.62, 2.7]) {
      const a = hit(before, sign * x, z), b = hit(after, sign * x, z); assert(a && b);
      const expected = api.chaletSnowJunctionOffset(sign * x, a.point.y, z), change = b.point.y - a.point.y;
      maximumRayError = Math.max(maximumRayError, Math.abs(change - expected)); samples.push({ x: sign * x, z, before: a.point.y, after: b.point.y, change, expected });
      const w = hit(woodBasic, sign * x, z);
      if (w) { const clearance = b.point.y - w.point.y; minimumActualWoodClearance = Math.min(minimumActualWoodClearance, clearance); support.push({ x: sign * x, z, snow: b.point.y, wood: w.point.y, clearance }); }
    }
  if (maximumRayError >= .004) {
    const failure = { ok: false, moduleSha256: sha(fs.readFileSync('src/lib/scene/exterior/ChaletSnowJunctionCandidate.ts')),
      stats, maximumRayError, samples: samples.filter(sample => Math.abs(sample.change - sample.expected) >= .004),
      reason: '首轮65mm共边网格没有满足局部解析包络4mm高度误差，保留真实射线失败证据。' };
    const failurePath = fs.existsSync('docs/exploration/chalet-snow-junction-candidate-first-ray-failed.json')
      ? 'docs/exploration/chalet-snow-junction-candidate-latest-ray-failed.json' : 'docs/exploration/chalet-snow-junction-candidate-first-ray-failed.json';
    fs.writeFileSync(failurePath, JSON.stringify(failure, null, 2) + '\n');
    console.log(JSON.stringify(failure, null, 2));
  }
  assert(maximumRayError < .004, '真实三角局部包络高度误差小于4mm'); assert(minimumActualWoodClearance > .025);
  const horizontal = [];
  for (const sign of [-1, 1]) for (const z of [2.27, 2.315, 2.4, 2.55, 2.7]) for (const y of [3.0576, 2.87 - (z - 2.87) * slope + .05 / cosine - .02]) {
    const ray = new THREE.Raycaster(new THREE.Vector3(sign * 3.6, y, z), new THREE.Vector3(-sign, 0, 0));
    const a = ray.intersectObject(before)[0], b = ray.intersectObject(after)[0], w = ray.intersectObject(woodBasic)[0];
    if (a && w && a.distance < w.distance) assert(b && b.distance < w.distance && Math.abs(b.point.x) > 2.89);
    horizontal.push({ sign, z, y, beforeSnow: a?.point.toArray(), afterSnow: b?.point.toArray(), wood: w?.point.toArray(), preserved: !a || !w || a.distance >= w.distance || Boolean(b && b.distance < w.distance) });
  }
  const air = [];
  for (const x of [-.6, 0, .6]) for (const y of [3.4, 3.7, 4]) {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, y, 2.8), new THREE.Vector3(0, 0, -1)); ray.far = .5;
    assert.equal(ray.intersectObject(after).length, 0); air.push({ x, y, clear: true });
  }
  const bottomRays = [];
  for (const x of [-2.874, -2.7, 2.7, 2.874]) for (const z of [2.27, 2.315, 2.4, 2.6]) {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 1, z), new THREE.Vector3(0, 1, 0));
    const a = ray.intersectObject(before)[0], b = ray.intersectObject(after)[0]; assert(a && b && Math.abs(a.point.y - b.point.y) < .000002);
    bottomRays.push({ x, z, before: a.point.y, after: b.point.y });
  }
  let sourceDisposed = 0, candidateDisposed = 0; source.addEventListener('dispose', () => sourceDisposed++);
  const installed = api.installChaletSnowJunctionCandidate(snow); installed.geometry.addEventListener('dispose', () => candidateDisposed++);
  assert.throws(() => { try { throw new Error('injected'); } finally { installed.restore(); } }, /injected/);
  installed.restore(); assert.equal(snow.geometry, source); assert.equal(sourceDisposed, 0); assert.equal(candidateDisposed, 1);
  const concurrent = api.installChaletSnowJunctionCandidate(snow), thirdParty = new THREE.BufferGeometry(); snow.geometry = thirdParty;
  assert.throws(() => concurrent.restore(), /第三方/); assert.equal(snow.geometry, thirdParty); snow.geometry = source; thirdParty.dispose();
  assert.equal(snow.material, material); assert.deepEqual([snow.castShadow, snow.receiveShadow], flags); assert.deepEqual(root.children, children);
  assert.deepEqual({ position: attrSha(source.attributes.position), normal: attrSha(source.attributes.normal) }, sourceHash);
  const repeated = api.createChaletSnowJunctionCandidate(source); assert.equal(attrSha(repeated.geometry.attributes.position), attrSha(geometry.attributes.position));
  assert.equal(attrSha(repeated.geometry.attributes.normal), attrSha(geometry.attributes.normal)); repeated.geometry.dispose();
  const report = { ok: true, module: 'src/lib/scene/exterior/ChaletSnowJunctionCandidate.ts',
    moduleSha256: sha(fs.readFileSync('src/lib/scene/exterior/ChaletSnowJunctionCandidate.ts')), productionMounted: false,
    sourceHash, stats, rejectedDedup: 'docs/exploration/chalet-snow-junction-candidate-dedup-rejected.json',
    rejectionBadEdges: rejected.badEdges, untouchedFaces, bottomFaces, sourceVerticesPreserved, maximumNormalLengthError,
    checkedSharedSourceEdges, sharedSourceEdgesWithNewNodes, sharedSourceEdgeChainsIdentical: true, outwardRoundedEdgeNormals,
    maximumRayError, minimumActualWoodClearance, samples, woodSupportSamples: support, horizontalCoverage: horizontal,
    centralAirSamples: air, bottomRays, restoresAfterFailure: true, preservesThirdPartyGeometry: true,
    deterministic: true, sourceDisposed, candidateDisposed,
    limits: '单一局部包络保留原共面内面；不宣称消除重叠或真实视觉更好。闭合/共边链/木顶支持与空气证据不能代替同构建A/B。' };
  fs.writeFileSync('docs/exploration/chalet-snow-junction-candidate-geometry.json', JSON.stringify(report, null, 2) + '\n');
  geometry.dispose(); basic.dispose();
  console.log(JSON.stringify({ ...report, samples: samples.length, woodSupportSamples: support.length, horizontalCoverage: horizontal.length, centralAirSamples: air.length, bottomRays: bottomRays.length }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
