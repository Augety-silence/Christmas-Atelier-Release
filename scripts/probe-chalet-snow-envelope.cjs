const fs = require('node:fs'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const { createChaletSnowBaselineFixture } = require('./chalet-snow-baseline-fixture.cjs');
const output = 'docs/exploration/chalet-snow-envelope-cpu.json';
const modulePath = 'src/lib/scene/exterior/ChaletSnowJunctionEnvelopeCandidate.ts';
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const attrSha = attribute => crypto.createHash('sha256').update(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength)).digest('hex');
const report = { schemaVersion: 1, recordedUtc: new Date().toISOString(), ok: false, productionMounted: false,
  module: modulePath, moduleSha256: sha(modulePath), stages: [] };
if (fs.existsSync(output)) {
  const previous = JSON.parse(fs.readFileSync(output));
  report.priorAttempts = previous.priorAttempts ?? [];
  if (previous.failure) report.priorAttempts.push({ recordedUtc: previous.recordedUtc,
    moduleSha256: previous.moduleSha256, failure: previous.failure, stats: previous.stats });
}
let stage = '304→v3→v2与121mm硬侧面诊断';
const passed = () => report.stages.push({ stage, passed: true });
const plain = value => JSON.parse(JSON.stringify(value));
(async () => {
  const { load, THREE } = await createSceneLoader();
  const api = load(modulePath), old = load('src/lib/scene/exterior/ChaletSnowJunctionCandidate.ts');
  const joined = createChaletSnowBaselineFixture(THREE);
  const rim = load('src/lib/scene/exterior/ChaletSnowRimCandidate.ts').createChaletSnowRimCandidate(joined);
  const rebuilt = load('src/lib/scene/exterior/ChaletSnowDepositionCandidate.ts').createChaletSnowDepositionCandidate(rim.geometry);
  const root = load('src/lib/scene/chalet.ts').createChalet().root;
  root.position.set(5.6, -.04, -4.8); root.rotation.y = -.14; root.scale.setScalar(1.06); root.updateMatrixWorld(true);
  const roof = root.getObjectByName('chalet-roof-snow'), wood = root.getObjectByName('porch-roof-timber'), source = roof.geometry;
  const sourceHash = { position: attrSha(source.attributes.position), normal: attrSha(source.attributes.normal) };
  assert.equal(joined.attributes.position.count / 3, 304); assert.equal(rim.geometry.attributes.position.count / 3, 1972);
  assert.equal(source.attributes.position.count / 3, 8882);
  assert.deepEqual(sourceHash, { position: attrSha(rebuilt.geometry.attributes.position), normal: attrSha(rebuilt.geometry.attributes.normal) });
  const originalMaterial = roof.material, originalFlags = [roof.castShadow, roof.receiveShadow];
  const key = p => p.toArray().map(value => Math.round(value * 1e5)).join(',');
  const readFaces = geometry => {
    const p = geometry.attributes.position, index = geometry.index;
    return Array.from({ length: (index?.count ?? p.count) / 3 }, (_, id) => {
      const points = [0, 1, 2].map(j => new THREE.Vector3().fromBufferAttribute(p, index ? index.getX(id * 3 + j) : id * 3 + j));
      const triangle = new THREE.Triangle(...points); return { id, points, triangle,
        normal: triangle.getNormal(new THREE.Vector3()), area: triangle.getArea() };
    });
  };
  const originals304 = readFaces(joined), inheritance = [172, 208, 210, 299].map(id => {
    const face = originals304[id];
    return { original304Face: id, vertices: face.points.map(p => p.toArray()),
      oldOffsets: face.points.map(p => old.chaletSnowJunctionOffset(p.x, p.y, p.z)),
      newOffsets: face.points.map(p => api.chaletSnowJunctionEnvelopeOffset(p.x, p.y, p.z)) };
  });
  const diagnostic = JSON.parse(fs.readFileSync('docs/exploration/chalet-snow-junction-diagnosis.json'));
  report.sourceHash = sourceHash;
  report.diagnosis = { record: 'docs/exploration/chalet-snow-junction-diagnosis.json',
    recordSha256: sha('docs/exploration/chalet-snow-junction-diagnosis.json'), exact304ToV3ToV2Recomputed: true,
    inherited304Vertices: inheritance, actualExternalSideHeight: diagnostic.diagnosis.externalSideHeightMeters,
    actualWedgeHeightAboveMain: diagnostic.diagnosis.maximumOriginalWedgeVertexAboveMainMeters,
    partialCoplanarPairsFromPriorDiagnosis: diagnostic.diagnosis.partialOverlapPairs,
    prior15mmCandidateLimitation: '旧候选仅给5cm坡差附近顶面最大9.375mm抬升，并对15mm外缘微切；121.5mm高外侧立面及约110.6mm原楔坡差不是该尺度能消除。檐底面没有被改，所以旧两ROI完全相同。',
    newApproach: '以门廊实际雪顶为上限，抬起相邻主坡形成宽雪上表面过渡，使原竖直外封面下部被真实抬坡遮蔽；不删除大片雪、不调相机或灯光。内部封面和共面重叠保持，不保证严格布尔联合。' };
  passed();

  stage = '3000tri/140mm局部抬坡与闭合/原底面';
  const candidate = api.createChaletSnowJunctionEnvelopeCandidate(source, true);
  const geometry = candidate.geometry; report.stats = candidate.stats;
  assert(candidate.stats.addedTriangles <= 3000 && candidate.stats.addedTriangles > 0);
  assert(candidate.stats.maxLift <= .140001 && candidate.stats.maxLift > .08);
  assert.equal(candidate.stats.maxCut, 0); assert.equal(candidate.stats.badEdges, 0);
  const sourceFaces = readFaces(source), finalFaces = readFaces(geometry), bottomCases = [];
  let sourceDegenerate = sourceFaces.filter(face => face.area < 1e-12).length;
  let candidateDegenerate = finalFaces.filter(face => face.area < 1e-12).length;
  const edges = new Map();
  for (const face of finalFaces) for (let j = 0; j < 3; j++) {
    const edge = [key(face.points[j]), key(face.points[(j + 1) % 3])].sort().join('|');
    edges.set(edge, (edges.get(edge) ?? 0) + 1);
  }
  const oddOrSingleEdges = [...edges.values()].filter(count => count < 2 || count % 2).length;
  assert.equal(oddOrSingleEdges, 0);
  candidate.auditSourceDomain.forEach((domain, i) => {
    const sourceFace = sourceFaces[domain.sourceFace];
    if (sourceFace.normal.y < -.5) {
      domain.vertices.forEach((array, j) => assert(array.every((value, axis) => Math.fround(value) === finalFaces[i].points[j].getComponent(axis))));
      bottomCases.push(i);
    }
  });
  const sourceBottomFaces = sourceFaces.filter(face => face.normal.y < -.5).length;
  assert(sourceBottomFaces > 700 && bottomCases.length >= sourceBottomFaces);
  const byOriginal = new Map();
  for (const face of candidate.auditSourceDomain) {
    const children = byOriginal.get(face.sourceFace) ?? []; children.push(face); byOriginal.set(face.sourceFace, children);
  }
  const sourceEdges = new Map();
  for (const face of sourceFaces) for (let j = 0; j < 3; j++) {
    const a = face.points[j], b = face.points[(j + 1) % 3], edge = [key(a), key(b)].sort().join('|');
    const entry = sourceEdges.get(edge) ?? { a, b, faces: [] }; entry.faces.push(face.id); sourceEdges.set(edge, entry);
  }
  let checkedSharedSourceEdges = 0, sharedEdgesWithNewNodes = 0;
  for (const edge of sourceEdges.values()) {
    if (!edge.faces.some(id => byOriginal.get(id).length > 1)) continue;
    const direction = edge.b.clone().sub(edge.a), length = direction.lengthSq(); if (length < 1e-12) continue;
    const chains = edge.faces.map(id => {
      const nodes = new Set();
      for (const child of byOriginal.get(id)) for (const array of child.vertices) {
        const p = new THREE.Vector3(...array), t = p.clone().sub(edge.a).dot(direction) / length;
        if (t >= -.00001 && t <= 1.00001 && p.distanceToSquared(edge.a.clone().addScaledVector(direction, t)) < 4e-12) nodes.add(key(p));
      }
      return [...nodes].sort();
    });
    assert(chains.every(chain => JSON.stringify(chain) === JSON.stringify(chains[0])));
    checkedSharedSourceEdges++; if (chains[0].length > 2) sharedEdgesWithNewNodes++;
  }
  assert(checkedSharedSourceEdges > 0 && sharedEdgesWithNewNodes > 0);
  report.geometryAudit = { independentOddOrSingleEdges: oddOrSingleEdges,
    multiplyPairedEdges: [...edges.values()].filter(count => count > 2).length,
    strictManifoldGuaranteed: false, sourceDegenerateFaces: sourceDegenerate, candidateDegenerateFaces: candidateDegenerate,
    sourceBottomFaces, candidateBottomChildFacesPreserved: bottomCases.length,
    checkedSharedSourceEdges, sharedEdgesWithNewNodes, allSharedSourceEdgeChainsIdentical: true,
    sourceBottomCoordinatesExactlyPreserved: true,
    positionSha256: attrSha(geometry.attributes.position), normalSha256: attrSha(geometry.attributes.normal),
    limitation: '1e-5边配对与底面保护通过只证明当前闭合约束；原多体内部封面与共面面保留，偶数多配边不等于单一流形或无自相交。' };
  passed();

  stage = '真实木顶/侧向覆盖/底面与中央空气射线';
  const basic = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const before = new THREE.Mesh(source, basic), after = new THREE.Mesh(geometry, basic);
  const woodMesh = new THREE.Mesh(wood.geometry, basic); woodMesh.position.copy(wood.position); woodMesh.quaternion.copy(wood.quaternion); woodMesh.updateMatrixWorld(true);
  const hit = (mesh, x, z) => new THREE.Raycaster(new THREE.Vector3(x, 7, z), new THREE.Vector3(0, -1, 0)).intersectObject(mesh)[0];
  const topSamples = [], support = []; let minimumWoodClearance = Infinity, maxLocatedLift = 0;
  for (const sign of [-1, 1]) for (const x of [2.52, 2.60, 2.68, 2.74, 2.80, 2.825, 2.855, 2.874, 2.89, 2.894, 2.92, 2.94, 2.98, 3.02])
    for (const z of [2.20, 2.245, 2.27, 2.315, 2.4, 2.48, 2.55, 2.62, 2.70]) {
      const a = hit(before, sign * x, z), b = hit(after, sign * x, z); assert(a && b);
      const lift = b.point.y - a.point.y; assert(lift >= -.002 && lift <= .142);
      maxLocatedLift = Math.max(maxLocatedLift, lift);
      topSamples.push({ x: sign * x, z, before: a.point.y, after: b.point.y, lift,
        target: api.chaletSnowJunctionEnvelopeTarget(sign * x, z), beforeFace: a.faceIndex, afterSourceFace: candidate.auditSourceDomain[b.faceIndex].sourceFace });
      const w = hit(woodMesh, sign * x, z);
      if (w) { const clearance = b.point.y - w.point.y; minimumWoodClearance = Math.min(minimumWoodClearance, clearance);
        support.push({ x: sign * x, z, snow: b.point.y, wood: w.point.y, clearance }); }
    }
  assert(minimumWoodClearance > .025 && maxLocatedLift > .08);
  const horizontal = [];
  for (const sign of [-1, 1]) for (const z of [2.27, 2.315, 2.4, 2.55, 2.7]) for (const y of [3.0576, 2.87 - (z - 2.87) * (.28 / 1.04) + .05 / Math.cos(Math.atan(.28 / 1.04)) - .02]) {
    const ray = new THREE.Raycaster(new THREE.Vector3(sign * 3.6, y, z), new THREE.Vector3(-sign, 0, 0));
    const a = ray.intersectObject(before)[0], b = ray.intersectObject(after)[0], w = ray.intersectObject(woodMesh)[0];
    const required = a && w && a.distance < w.distance;
    if (required) assert(b && b.distance < w.distance);
    horizontal.push({ sign, z, y, beforeSnow: a?.point.toArray(), afterSnow: b?.point.toArray(), wood: w?.point.toArray(), preserved: !required || Boolean(b && b.distance < w.distance) });
  }
  const bottomRays = [];
  for (const x of [-2.874, -2.7, 2.7, 2.874]) for (const z of [2.27, 2.315, 2.4, 2.6]) {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 1, z), new THREE.Vector3(0, 1, 0));
    const a = ray.intersectObject(before)[0], b = ray.intersectObject(after)[0]; assert(a && b && Math.abs(a.point.y - b.point.y) < .000002);
    bottomRays.push({ x, z, before: a.point.y, after: b.point.y });
  }
  const air = [];
  for (const x of [-.6, 0, .6]) for (const y of [3.4, 3.7, 4]) {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, y, 2.8), new THREE.Vector3(0, 0, -1), 0, .5);
    const a = ray.intersectObject(before), b = ray.intersectObject(after); assert.equal(a.length, 0); assert.equal(b.length, 0);
    air.push({ x, y, z: 2.8, direction: [0, 0, -1], distance: .5, beforeHits: a.length, afterHits: b.length });
  }
  report.coverage = { minimumWoodClearance, maxLocatedLift, topSamples, woodSupportSamples: support,
    horizontalSamples: horizontal, bottomRays, centralAirRays: air };
  passed();

  stage = '实际两ROI相机的几何射线变化';
  const worldBefore = new THREE.Mesh(source, basic), worldAfter = new THREE.Mesh(geometry, basic);
  for (const mesh of [worldBefore, worldAfter]) { mesh.matrixAutoUpdate = false; mesh.matrix.copy(roof.matrixWorld); mesh.updateMatrixWorld(true); }
  const roiCases = [];
  for (const { pose, position, target, box } of [
    { pose: 'roof-oblique', position: [11.3, 7.8, 3], target: [5.6, 3, -4.1], box: [770, 480, 845, 550] },
    { pose: 'porch-side', position: [12, 3.4, .1], target: [5.6, 3, -3], box: [700, 310, 810, 360] }]) {
    const camera = new THREE.PerspectiveCamera(43, 1470 / 695, .1, 1000); camera.position.set(...position); camera.lookAt(new THREE.Vector3(...target)); camera.updateMatrixWorld(true);
    const samples = []; let changedFrontSurface = 0;
    for (let y = box[1] + 2; y < box[3]; y += 5) for (let x = box[0] + 2; x < box[2]; x += 5) {
      const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(x / 1470 * 2 - 1, 1 - y / 695 * 2), camera);
      const a = ray.intersectObject(worldBefore)[0], b = ray.intersectObject(worldAfter)[0];
      if (a && b) { const displacement = a.point.distanceTo(b.point), fromFace = candidate.auditSourceDomain[b.faceIndex].sourceFace;
        if (displacement > .005) changedFrontSurface++;
        samples.push({ pixel: [x, y], beforeSourceFace: a.faceIndex, afterSourceFace: fromFace, pointDistance: displacement,
          beforeLocal: roof.worldToLocal(a.point.clone()).toArray(), afterLocal: roof.worldToLocal(b.point.clone()).toArray() }); }
    }
    assert(changedFrontSurface > 0);
    const originalTargetExposure = [6602, 6766, 6768, 8877].map(face => {
      const originalHits = samples.filter(sample => sample.beforeSourceFace === face);
      return { originalSourceFace: face, beforeHits: originalHits.length,
        changedFirstSourceFace: originalHits.filter(sample => sample.afterSourceFace !== face).length,
        pointDisplacementOver5mm: originalHits.filter(sample => sample.pointDistance > .005).length };
    });
    roiCases.push({ pose, camera: { position, target, fov: 43, pixels: [1470, 695] }, box, originalTargetExposure,
      samples, changedFrontSurfaceOver5mm: changedFrontSurface,
      limit: '投影射线证明确实改变目标处首先击中的雪面，不能冒称已减轻真实像素暗片或通过八图视觉。' });
  }
  report.roiGeometry = roiCases; passed();

  stage = '固定geometry/material/失败恢复/重复安装还原';
  let sourceDisposals = 0, candidateDisposals = 0; source.addEventListener('dispose', () => sourceDisposals++);
  const installed = api.installChaletSnowJunctionEnvelopeCandidate(roof);
  installed.geometry.addEventListener('dispose', () => candidateDisposals++);
  assert.throws(() => { try { throw new Error('independent-injected'); } finally { installed.restore(); } }, /independent-injected/);
  installed.restore(); assert.equal(roof.geometry, source); assert.equal(sourceDisposals, 0); assert.equal(candidateDisposals, 1);
  const concurrent = api.installChaletSnowJunctionEnvelopeCandidate(roof), thirdParty = new THREE.BufferGeometry(); roof.geometry = thirdParty;
  assert.throws(() => concurrent.restore(), /第三方/); assert.equal(roof.geometry, thirdParty); roof.geometry = source; thirdParty.dispose();
  const repeated = api.createChaletSnowJunctionEnvelopeCandidate(source);
  assert.equal(attrSha(repeated.geometry.attributes.position), attrSha(geometry.attributes.position));
  assert.equal(attrSha(repeated.geometry.attributes.normal), attrSha(geometry.attributes.normal)); repeated.geometry.dispose();
  assert.deepEqual(sourceHash, { position: attrSha(source.attributes.position), normal: attrSha(source.attributes.normal) });
  assert.equal(roof.material, originalMaterial); assert.deepEqual([roof.castShadow, roof.receiveShadow], originalFlags);
  report.ownership = { sourceAttributesUnchanged: true, sameMaterialAndFlags: true, sourceDisposals,
    candidateDisposals, restoreAfterFailure: true, thirdPartyGeometryPreserved: true, deterministic: true };
  passed();
  report.ok = true; report.readyForNativeEightImages = true;
  report.priorAttemptInterpretation = ['首轮位移143.45mm超过140mm上限，保留真实失败；抬坡系数从.96降到.93，当前最大138.96mm。',
    '第二轮空气探针误用向下射线，原基线也有2次命中；改为与既有诊断相同的九条中央向后半米射线，before/after均0。原始harness失败记录完整保留。'];
  report.limits = ['当前只通过CPU上表面/边配对/覆盖/底面/所有权，未看新候选八图，不接默认。',
    '保留原内部封面和重叠面，尚不能保证严格布尔联合、单流形和无自相交。',
    '140mm抬坡是明显形态实验，可能产生厚雪鼓包或新硬折，需主负责人捕获同构建八图。',
    '不处理檐底细条纹；旧两ROI完全相同的结论继续保留。', '不声明GPU/FPS、阴影消融或真实像素收益。'];
  fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ path: output, ok: report.ok, stats: report.stats,
    coverage: { minimumWoodClearance, maxLocatedLift, topSamples: topSamples.length },
    roiGeometry: roiCases.map(({ samples, ...item }) => ({ ...item, samples: samples.length })) }));
  geometry.dispose(); joined.dispose(); rim.geometry.dispose(); rebuilt.geometry.dispose(); basic.dispose();
})().catch(error => { report.failure = { stage, name: error.name, message: error.message, stack: error.stack };
  fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n'); console.error(JSON.stringify({ path: output, ok: false, failure: report.failure })); process.exitCode = 1; });
