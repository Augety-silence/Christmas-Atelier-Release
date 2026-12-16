const fs = require('node:fs'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const bytes = a => Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength);
const geometryHash = geometry => Object.fromEntries(Object.entries(geometry.attributes).map(([name, a]) => [name, hash(bytes(a))])
  .concat(geometry.index ? [['index', hash(bytes(geometry.index))]] : []));

function recordOriginalSpray(draw) {
  const strokes = []; let points = [];
  const ctx = { lineWidth: 1, strokeStyle: '#000', lineCap: 'round',
    beginPath() { points = []; }, moveTo(x, y) { points.push([x, y]); }, lineTo(x, y) { points.push([x, y]); },
    quadraticCurveTo(cx, cy, x, y) { const a = points.at(-1); for (let i = 1; i <= 64; i++) {
      const t = i / 64; points.push([(1 - t) ** 2 * a[0] + 2 * t * (1 - t) * cx + t * t * x,
        (1 - t) ** 2 * a[1] + 2 * t * (1 - t) * cy + t * t * y]); } },
    stroke() { const alpha = this.strokeStyle.startsWith('rgba') ? Number(this.strokeStyle.split(',').at(-1).replace(')', '')) : 1;
      for (let i = 1; i < points.length; i++) strokes.push({ a: points[i - 1], b: points[i], width: this.lineWidth, alpha }); },
  };
  draw(ctx); return strokes;
}

function supportsAlpha(uv, strokes, width, height) {
  if (!uv) return false;
  const x = uv.x * width, y = (1 - uv.y) * height;
  return strokes.some(s => {
    if (s.alpha < .36) return false;
    const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, ((x - s.a[0]) * dx + (y - s.a[1]) * dy) / length)) : 0;
    // 向笔画内侧收0.1px；真实Canvas抗锯齿/mip不由矢量命中代替。
    return Math.hypot(x - s.a[0] - t * dx, y - s.a[1] - t * dy) <= s.width / 2 - .1;
  });
}

(async () => {
  const { load, THREE } = await createSceneLoader();
  const api = load('src/lib/scene/exterior/ForestLeaderCrownCandidate.ts');
  const world = load('src/lib/scene/landscape.ts').createLandscape(); world.root.updateMatrixWorld(true);
  const forest = world.root.getObjectByName('landscape-frosted-firs'), trunks = world.root.getObjectByName('landscape-fir-trunks');
  const colliders = load('src/lib/scene/CameraCollision.ts').cameraObstacleBoxes;
  const originalCollision = colliders(world.root).map(box => [box.min.toArray(), box.max.toArray()]);
  // 射线oracle会按需创建原模型包围球；提前建立缓存，再核对候选不更改它。
  for (const mesh of [forest, trunks]) { mesh.geometry.computeBoundingSphere(); mesh.computeBoundingSphere(); }
  const snapshot = mesh => ({ geometry: mesh.geometry, material: mesh.material, attributes: geometryHash(mesh.geometry),
    matrix: mesh.instanceMatrix, matrixHash: hash(bytes(mesh.instanceMatrix)), matrixVersion: mesh.instanceMatrix.version,
    count: mesh.count, box: mesh.boundingBox, sphere: mesh.boundingSphere, map: mesh.material.map,
    mapVersion: mesh.material.map.version, materialVersion: mesh.material.version, hook: mesh.material.onBeforeCompile,
    cacheKey: mesh.material.customProgramCacheKey, children: mesh.children.slice(), localMatrix: mesh.matrix.toArray() });
  const sources = [forest, trunks], before = sources.map(snapshot), rootChildren = world.root.children.slice();
  const candidate = api.createForestLeaderCrownCandidate(forest, trunks), { mesh, stats } = candidate;
  assert.equal(mesh.parent, null); assert.equal(stats.instances, 58); assert.equal(stats.totalTriangles, 2784);
  assert.equal(stats.trianglesPerTree, 48); assert(stats.totalTriangles <= 3000);
  assert.equal(stats.addedDraws, 1); assert.equal(stats.addedMaterials, 1); assert.equal(stats.addedTextures, 1);
  assert.equal(stats.textureBaseRgbaBytes, 131072); assert.equal(stats.addedLights, 0); assert.equal(stats.perFrameUploads, 0);
  assert.equal(mesh.geometry.groups.length, 0); assert.equal(mesh.geometry.index, null);
  assert(mesh.material.isMeshStandardMaterial && mesh.material.alphaTest === .36 && mesh.material.side === THREE.DoubleSide);
  assert.equal(mesh.material.color.getHex(), forest.material.color.getHex()); assert.equal(mesh.material.roughness, forest.material.roughness);
  assert.equal(mesh.material.onBeforeCompile, forest.material.onBeforeCompile); assert.equal(mesh.material.customProgramCacheKey, forest.material.customProgramCacheKey);
  assert.notEqual(mesh.material, forest.material); assert.notEqual(mesh.material.map, forest.material.map);
  assert.equal(mesh.castShadow, false); assert.equal(mesh.userData.cameraObstacle, false);
  assert.deepEqual(world.root.children, rootChildren);
  const unchanged = () => sources.forEach((source, i) => {
    const b = before[i]; assert.equal(source.geometry, b.geometry); assert.equal(source.material, b.material);
    assert.deepEqual(geometryHash(source.geometry), b.attributes); assert.equal(source.instanceMatrix, b.matrix);
    assert.equal(hash(bytes(source.instanceMatrix)), b.matrixHash); assert.equal(source.instanceMatrix.version, b.matrixVersion);
    assert.equal(source.count, b.count); assert.equal(source.boundingBox, b.box); assert.equal(source.boundingSphere, b.sphere);
    assert.equal(source.material.map, b.map); assert.equal(source.material.map.version, b.mapVersion); assert.equal(source.material.version, b.materialVersion);
    assert.equal(source.material.onBeforeCompile, b.hook); assert.equal(source.material.customProgramCacheKey, b.cacheKey);
    assert.deepEqual(source.matrix.toArray(), b.localMatrix);
  });
  unchanged();
  const p = mesh.geometry.attributes.position, normal = mesh.geometry.attributes.normal, uv = mesh.geometry.attributes.uv;
  assert(Array.from(p.array).every(Number.isFinite)); assert(Array.from(normal.array).every(Number.isFinite));
  assert(Array.from(uv.array).every(value => value >= 0 && value <= 1));
  let normalError = 0, minimumGroundClearance = Infinity;
  for (let i = 0; i < p.count; i++) {
    normalError = Math.max(normalError, Math.abs(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) - 1));
    minimumGroundClearance = Math.min(minimumGroundClearance, p.getY(i) - world.terrainHeight(p.getX(i), p.getZ(i)));
  }
  assert(normalError < 1e-6); assert(minimumGroundClearance > 2.4, '新增短枝全部高于实际地面2.4m，保持人行空间');
  const sourceBounds = new THREE.Box3().setFromBufferAttribute(forest.geometry.attributes.position), transform = new THREE.Matrix4();
  for (let instance = 0; instance < 58; instance++) {
    forest.getMatrixAt(instance, transform); const box = sourceBounds.clone().applyMatrix4(transform).expandByScalar(.000002);
    for (let vertex = instance * 144; vertex < (instance + 1) * 144; vertex++)
      assert(box.containsPoint(new THREE.Vector3().fromBufferAttribute(p, vertex)), '每棵附加短枝都在该棵原世界包围范围');
  }
  assert(stats.candidateTip < stats.sourceCrownTop && stats.candidateTip > stats.sourceTrunkTop);
  const originalStrokes = recordOriginalSpray(load('src/lib/scene/exterior/FrostedPineSpray.ts').drawFrostedPineSpray);
  const foliageOcclusion = []; let n = 0, originalCovered = 0, candidateCovered = 0, additionCovered = 0;
  for (const instance of [14, 16, 36]) {
    forest.getMatrixAt(instance, transform); const rows = [];
    for (const localY of [5.49, 5.525, 5.545]) for (let azimuth = 0; azimuth < 360; azimuth += 15) {
      const angle = azimuth * Math.PI / 180;
      const origin = new THREE.Vector3(Math.cos(angle) * 2, localY, Math.sin(angle) * 2).applyMatrix4(transform);
      const target = new THREE.Vector3(0, localY, 0).applyMatrix4(transform);
      const ray = new THREE.Raycaster(origin, target.clone().sub(origin).normalize(), 0, origin.distanceTo(target) + .1);
      const trunk = ray.intersectObject(trunks).find(hit => hit.instanceId === instance); assert(trunk);
      const baseline = ray.intersectObject(forest).some(hit => hit.instanceId === instance && hit.distance < trunk.distance
        && supportsAlpha(hit.uv, originalStrokes, 1024, 512));
      const hits = []; THREE.Mesh.prototype.raycast.call(mesh, ray, hits);
      const addition = hits.some(hit => Math.floor(hit.faceIndex / 48) === instance && hit.distance < trunk.distance
        && supportsAlpha(hit.uv, candidate.textureAudit.strokes, 256, 128));
      rows.push({ localY, azimuth, baseline, addition, candidate: baseline || addition });
      n++; originalCovered += baseline; additionCovered += addition; candidateCovered += baseline || addition;
    }
    foliageOcclusion.push({ instance, samples: rows.length, baselineCovered: rows.filter(row => row.baseline).length,
      candidateCovered: rows.filter(row => row.candidate).length, rows });
  }
  assert(candidateCovered > originalCovered + n * .15, '矢量alpha支持必须在原干顶前产生至少15%的新增遮挡，轴心卡片负例不能混过');
  assert(foliageOcclusion.every(tree => tree.candidateCovered > tree.baselineCovered));
  assert.equal(candidate.textureAudit.twigs, 52); assert.equal(candidate.textureAudit.needles, 1040);
  let textureMargin = Infinity;
  for (const stroke of candidate.textureAudit.strokes) for (const point of [stroke.a, stroke.b])
    textureMargin = Math.min(textureMargin, point[0] - stroke.width / 2, 256 - point[0] - stroke.width / 2,
      point[1] - stroke.width / 2, 128 - point[1] - stroke.width / 2);
  assert(textureMargin > 3, '静态素材四边保持透明余量');
  const noInteraction = new THREE.Raycaster(new THREE.Vector3(0, 10, 0), new THREE.Vector3(0, -1, 0));
  assert.equal(noInteraction.intersectObject(mesh).length, 0);
  forest.add(mesh); assert.deepEqual(colliders(world.root).map(box => [box.min.toArray(), box.max.toArray()]), originalCollision);
  forest.remove(mesh); unchanged();
  const again = api.createForestLeaderCrownCandidate(forest, trunks);
  assert.deepEqual(geometryHash(again.mesh.geometry), geometryHash(mesh.geometry));
  assert.deepEqual(again.textureAudit, candidate.textureAudit); again.dispose();
  const disposed = { sourceGeometry: 0, sourceMaterial: 0, sourceTexture: 0, candidateGeometry: 0, candidateMaterial: 0, candidateTexture: 0 };
  forest.geometry.addEventListener('dispose', () => disposed.sourceGeometry++); forest.material.addEventListener('dispose', () => disposed.sourceMaterial++);
  forest.material.map.addEventListener('dispose', () => disposed.sourceTexture++);
  const installed = api.installForestLeaderCrownCandidate(forest, trunks);
  installed.mesh.geometry.addEventListener('dispose', () => disposed.candidateGeometry++);
  installed.mesh.material.addEventListener('dispose', () => disposed.candidateMaterial++);
  installed.mesh.material.map.addEventListener('dispose', () => disposed.candidateTexture++);
  assert.throws(() => api.installForestLeaderCrownCandidate(forest, trunks), /不能重复附加/);
  assert.throws(() => { try { throw new Error('injected-render-failure'); } finally { installed.restore(); } }, /injected-render-failure/);
  installed.restore(); assert.deepEqual(forest.children, before[0].children);
  assert.deepEqual(disposed, { sourceGeometry: 0, sourceMaterial: 0, sourceTexture: 0, candidateGeometry: 1, candidateMaterial: 1, candidateTexture: 1 });
  const thirdParty = new THREE.Group(), moved = api.installForestLeaderCrownCandidate(forest, trunks);
  thirdParty.add(moved.mesh); assert.throws(() => moved.restore(), /保留其更改/); assert.equal(moved.mesh.parent, thirdParty);
  assert.throws(() => api.installForestLeaderCrownCandidate(forest, trunks), /不能重复附加/, '第三方重挂后仍禁止同一松林重叠安装');
  thirdParty.remove(moved.mesh); moved.restore(); unchanged();
  const taper = load('src/lib/scene/exterior/ForestTrunkTaper.ts').createForestTrunkTaper(trunks.geometry), originalTrunk = trunks.geometry;
  trunks.geometry = taper; const paired = api.createForestLeaderCrownCandidate(forest, trunks);
  assert.deepEqual(geometryHash(paired.mesh.geometry), geometryHash(mesh.geometry)); paired.dispose(); trunks.geometry = originalTrunk; taper.dispose();
  const incomplete = forest.count; forest.count = 57; assert.throws(() => api.createForestLeaderCrownCandidate(forest, trunks), /完整58棵/); forest.count = incomplete;
  unchanged();
  const module = 'src/lib/scene/exterior/ForestLeaderCrownCandidate.ts';
  const report = { ok: true, module, moduleSha256: hash(fs.readFileSync(module)), productionMounted: false,
    sourceLandscapeSha256: hash(fs.readFileSync('src/lib/scene/landscape.ts')), sourceFoliageSha256: hash(fs.readFileSync('src/lib/scene/foliage.ts')),
    stats, sourceForestMatrixHash: before[0].matrixHash, sourceTrunkMatrixHash: before[1].matrixHash,
    sourceCount: 58, originalAttributesMatricesMaterialsTexturesUnchanged: true, all58SourceBoundsPreserved: true,
    normalError, minimumGroundClearance, collisionBoxesUnchanged: originalCollision.length, noInteractionRayInterception: true,
    textureMargin, foliageOcclusion: { samples: n, originalCovered, additionCovered, candidateCovered,
      method: '真实三角/实例/UV、原干前面距离；新旧素材矢量笔画内缩0.1px作alpha支持。', trees: foliageOcclusion,
      limit: '不计实际Canvas抗锯齿、mip、照明和像素可见度；矢量遮挡通过不等于视觉改善。' },
    deterministic: true, exceptionAndIdempotentRestore: true, preservesThirdPartyReparenting: true, trunkTaperSeparateCompatibility: true,
    independentResourceDisposal: disposed, limits: '仅可撤销附加候选；近远图是否更自然、是否产生新格栅或贴片感，由同构建真实A/B独立审阅。' };
  fs.writeFileSync('docs/exploration/forest-leader-crown-v1-geometry.json', JSON.stringify(report, null, 2) + '\n');
  candidate.dispose();
  console.log(JSON.stringify({ ...report, stats: { ...stats, treeBounds: stats.treeBounds.length }, foliageOcclusion: { ...report.foliageOcclusion, trees: foliageOcclusion.map(({ rows, ...tree }) => tree) } }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
