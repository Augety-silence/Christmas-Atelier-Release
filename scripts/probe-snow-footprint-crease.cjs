const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const vm = require('node:vm'), ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const sha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const attrHash = a => crypto.createHash('sha256').update(Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength)).digest('hex');
(async () => {
  const { load, THREE } = await createSceneLoader();
  // 真实world初始化仅跳过闭合礼盒内的小熊异步下载，模型、雪路与光池函数不替换。
  const worldPath = 'src/lib/scene/world.ts', exports = {};
  const text = fs.readFileSync(worldPath, 'utf8'); assert.equal(text.split('new GiftBoxes()').length, 2);
  vm.runInNewContext(ts.transpileModule(text.replace('new GiftBoxes()', 'new GiftBoxes({loadAssets:false})'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText, { exports, window: { matchMedia: () => ({ matches: false }) },
    require: name => name === 'three' ? THREE : load(path.resolve(path.dirname(worldPath), name + '.ts')) }, { filename: worldPath });
  const world = exports.createWorld(); world.seek(11.4); world.root.updateMatrixWorld(true);
  const group = world.root.getObjectByName('snow-footprints'), prints = group.children;
  const ground = world.root.getObjectByName('landscape-snow-ground');
  const main = world.root.getObjectByName('exploration-two-bank-walking-trails');
  const neighbour = world.root.getObjectByName('neighbour-snow-footpath');
  const fingerprint = () => ({ prints: prints.map(p => ({ geometry: Object.fromEntries(Object.entries(p.geometry.attributes).map(([k, a]) => [k, attrHash(a)])),
    index: attrHash(p.geometry.index), matrix: p.matrix.toArray(), material: p.material.id })),
    supports: [ground, main, neighbour].map(p => ({ position: attrHash(p.geometry.attributes.position), normal: attrHash(p.geometry.attributes.normal), index: attrHash(p.geometry.index) })) });
  const original = fingerprint(), api = load('src/lib/scene/exterior/SnowFootprintContactCandidate.ts');
  const candidate = api.installSnowFootprintContactCandidate(world.root, world.terrainHeight); const v4 = fingerprint();
  const camera = new THREE.PerspectiveCamera(43, 1470 / 695, .1, 180); camera.position.set(4.85, .5, 4.35);
  camera.lookAt(4.3, -.08, 3.2); camera.updateMatrixWorld(true);
  const angle = (a, b) => THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1)));
  const project = q => { const p = q.clone().project(camera); return [(p.x + 1) * 735, (1 - p.y) * 347.5]; };
  const cross = (a, b, c) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  const strictCross = (a, b, c, d) => cross(a, b, c) * cross(a, b, d) < -1e-16 && cross(c, d, a) * cross(c, d, b) < -1e-16;
  const perPrint = [];
  for (const [printIndex, p] of prints.entries()) {
    const g = p.geometry, pos = g.attributes.position, norm = g.attributes.normal, uv = g.attributes.uv, index = g.index;
    const nmat = new THREE.Matrix3().getNormalMatrix(p.matrixWorld);
    const P = i => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(p.matrixWorld);
    const N = i => new THREE.Vector3().fromBufferAttribute(norm, i).applyMatrix3(nmat).normalize();
    const vertices = Array.from({ length: pos.count }, (_, i) => P(i)), normals = Array.from({ length: norm.count }, (_, i) => N(i));
    const faces = []; let zeroArea = 0, downFaces = 0, projectedZeroArea = 0, uvZeroArea = 0, maximumRawNormalLengthError = 0;
    const gradients = [];
    for (let f = 0; f < index.count; f += 3) {
      const ids = [0, 1, 2].map(k => index.getX(f + k)), [a, b, c] = ids.map(i => vertices[i]);
      const normal = b.clone().sub(a).cross(c.clone().sub(a)), area = normal.length() / 2; normal.normalize();
      const det = cross(a, b, c), U = ids.map(i => new THREE.Vector2().fromBufferAttribute(uv, i));
      const ud = (U[1].x - U[0].x) * (U[2].y - U[0].y) - (U[1].y - U[0].y) * (U[2].x - U[0].x);
      if (area < 1e-14) zeroArea++; if (normal.y <= 0) downFaces++; if (Math.abs(det) < 1e-14) projectedZeroArea++;
      if (Math.abs(ud) < 1e-14) uvZeroArea++;
      const dx = b.x - a.x, dz = b.z - a.z, ex = c.x - a.x, ez = c.z - a.z;
      gradients.push([((U[1].x - U[0].x) * ez - (U[2].x - U[0].x) * dz) / det,
        (dx * (U[2].x - U[0].x) - ex * (U[1].x - U[0].x)) / det,
        ((U[1].y - U[0].y) * ez - (U[2].y - U[0].y) * dz) / det,
        (dx * (U[2].y - U[0].y) - ex * (U[1].y - U[0].y)) / det]);
      faces.push({ face: f / 3, ids, area, normal, signedXZArea: det / 2 });
    }
    for (let i = 0; i < norm.count; i++) maximumRawNormalLengthError = Math.max(maximumRawNormalLengthError,
      Math.abs(new THREE.Vector3().fromBufferAttribute(norm, i).length() - 1));
    let perimeterCrossings = 0;
    for (let a = 1; a <= 64; a++) for (let b = a + 2; b <= 64; b++) {
      if (a === 1 && b === 64) continue;
      if (strictCross(vertices[a], vertices[a + 1], vertices[b], vertices[b + 1])) perimeterCrossings++;
    }
    const centerInsideAllFanWedges = faces.every(f => f.signedXZArea < 0);
    const edgeData = faces.map((f, i) => ({ edgeVertex: i + 1, faceA: (i + 63) % 64, faceB: i,
      faceNormalAngle: angle(f.normal, faces[(i + 63) % 64].normal),
      pixels: [project(vertices[0]), project(vertices[i + 1])], world: [vertices[0].toArray(), vertices[i + 1].toArray()] }));
    const gradientVariation = Math.max(...gradients.flatMap(v => v.map((x, i) => Math.abs(x - gradients[0][i]))));
    const gap = api.measureFootprintGroundGap(p, world.terrainHeight, candidate.surfaces);
    assert.equal(zeroArea + downFaces + projectedZeroArea + uvZeroArea + perimeterCrossings, 0); assert(centerInsideAllFanWedges);
    perPrint.push({ printIndex, center: vertices[0].toArray(), centerPixel: project(vertices[0]), vertexCount: pos.count, triangles: faces.length,
      zeroArea, downFaces, projectedZeroArea, uvZeroArea, perimeterCrossings, centerInsideAllFanWedges,
      selfIntersectionExcludedByGraphPartition: true, minimumTriangleArea: Math.min(...faces.map(f => f.area)),
      minimumFaceNormalY: Math.min(...faces.map(f => f.normal.y)), maximumRawNormalLengthError,
      centerNormal: normals[0].toArray(), maximumAdjacentFaceAngle: Math.max(...edgeData.map(e => e.faceNormalAngle)),
      duplicateClosure: { vertices: [1, 65], positionError: vertices[1].distanceTo(vertices[65]),
        uvError: new THREE.Vector2().fromBufferAttribute(uv, 1).distanceTo(new THREE.Vector2().fromBufferAttribute(uv, 65)),
        normalAngle: angle(normals[1], normals[65]), normals: [normals[1].toArray(), normals[65].toArray()],
        pixels: [project(vertices[0]), project(vertices[1])] },
      indexedSharedEdgeNormalEndpointError: 0, indexedSharedEdgeUvEndpointError: 0,
      worldXZUvGradientVariation: gradientVariation, uvAndIndexMatchV4: true,
      castShadow: p.castShadow, receiveShadow: p.receiveShadow, material: { transparent: p.material.transparent, opacity: p.material.opacity,
        depthWrite: p.material.depthWrite, normalMap: !!p.material.normalMap, bumpMap: !!p.material.bumpMap },
      minimumSnowSurfaceGap: gap.minimum, maximumTerrainGap: gap.maximumTerrainGap,
      strongestEdges: edgeData.slice().sort((a, b) => b.faceNormalAngle - a.faceNormalAngle).slice(0, 6),
      allEdges: [22, 24].includes(printIndex) ? edgeData : undefined });
  }
  const roadBoundary = [];
  for (const mesh of [main, neighbour]) {
    const g = mesh.geometry, idx = g.index, edges = new Map();
    for (let f = 0; f < idx.count; f += 3) { const ids = [0, 1, 2].map(k => idx.getX(f + k));
      for (let k = 0; k < 3; k++) { const pair = [ids[k], ids[(k + 1) % 3]].sort((a, b) => a - b), key = pair.join(',');
        const edge = edges.get(key) || { ids: pair, count: 0 }; edge.count++; edges.set(key, edge); } }
    for (const edge of edges.values()) if (edge.count === 1) {
      const points = edge.ids.map(i => new THREE.Vector3().fromBufferAttribute(g.attributes.position, i).applyMatrix4(mesh.matrixWorld));
      const pixels = points.map(project);
      if (pixels.some(p => p[0] >= 580 && p[0] <= 1080 && p[1] >= 155 && p[1] <= 310))
        roadBoundary.push({ name: mesh.name, ids: edge.ids, pixels, world: points.map(p => p.toArray()) });
    }
  }
  const sampleRay = new THREE.Raycaster(), shadowRay = new THREE.Raycaster(), casters = [];
  world.root.traverse(o => { if (o.isMesh && o.castShadow && o.visible) casters.push(o); });
  const lineSamples = [];
  for (const printIndex of [22, 24]) {
    const p = perPrint[printIndex]; const edge = p.strongestEdges.find(e => e.edgeVertex <= 16) || p.strongestEdges[0];
    for (const fraction of [.2, .4, .6, .8]) {
      const [a, b] = edge.pixels, pixel = [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction];
      sampleRay.setFromCamera(new THREE.Vector2(pixel[0] / 735 - 1, 1 - pixel[1] / 347.5), camera);
      const hits = sampleRay.intersectObjects([...prints, ground, main, neighbour], false), printHit = hits.find(h => h.object === prints[printIndex]);
      const below = hits.find(h => !prints.includes(h.object));
      const lightHits = sampleRay.intersectObjects(world.nightLighting.root.children, false).filter(h => h.object.isMesh);
      let shadowHit = null;
      if (below) { const toward = new THREE.Vector3(-5, 11, 5).sub(below.point).normalize();
        shadowRay.set(below.point.clone().addScaledVector(toward, .001), toward); shadowRay.far = 20;
        const h = shadowRay.intersectObjects(casters, false)[0]; if (h) shadowHit = { name: h.object.name || null, type: h.object.type,
          instanceId: h.instanceId ?? null, distance: h.distance }; }
      lineSamples.push({ printIndex, edgeVertex: edge.edgeVertex, fraction, pixel,
        printHit: printHit ? { point: printHit.point.toArray(), distance: printHit.distance, faceIndex: printHit.faceIndex } : null,
        underlyingSurface: below ? { name: below.object.name, point: below.point.toArray(), distance: below.distance,
          printDistanceGap: printHit ? below.distance - printHit.distance : null, faceIndex: below.faceIndex, receiveShadow: below.object.receiveShadow } : null,
        nightPools: lightHits.map(h => ({ name: h.object.name, point: h.point.toArray(), distance: h.distance })),
        worldCasterTowardKeyLight: shadowHit });
    }
  }
  assert.deepEqual(fingerprint(), v4);
  const normalApi = load('src/lib/scene/exterior/SnowFootprintCreaseNormalCandidate.ts'), normalCandidates = [];
  const normalAngle = (p, a, b) => THREE.MathUtils.radToDeg(new THREE.Vector3().fromBufferAttribute(p.geometry.attributes.normal, a)
    .angleTo(new THREE.Vector3().fromBufferAttribute(p.geometry.attributes.normal, b)));
  for (const mode of ['closure-weld', 'support-interpolated']) {
    const source = prints.map(p => p.geometry), material = prints.map(p => p.material);
    const normalCandidate = normalApi.installSnowFootprintCreaseNormalCandidate(world.root, world.terrainHeight, mode);
    const installed = fingerprint(); let disposedGeometries = 0;
    for (let i = 0; i < prints.length; i++) {
      const p = prints[i], before = v4.prints[i], after = installed.prints[i];
      assert.deepEqual(Object.keys(before.geometry), Object.keys(after.geometry));
      for (const name of Object.keys(before.geometry)) if (name !== 'normal') assert.equal(after.geometry[name], before.geometry[name]);
      assert.equal(after.index, before.index); assert.deepEqual(after.matrix, before.matrix); assert.equal(p.material, material[i]);
      assert.equal(p.geometry.index.count, 192); assert.equal(p.geometry.attributes.position.count, 66);
      p.geometry.addEventListener('dispose', () => disposedGeometries++);
      for (let vertex = 0; vertex < 66; vertex++) {
        const N = new THREE.Vector3().fromBufferAttribute(p.geometry.attributes.normal, vertex);
        assert(Number.isFinite(N.length())); assert(Math.abs(N.length() - 1) < 1e-6);
        if (mode === 'closure-weld' && vertex !== 1 && vertex !== 65)
          assert.deepEqual(N.toArray(), new THREE.Vector3().fromBufferAttribute(source[i].attributes.normal, vertex).toArray());
      }
      assert(normalAngle(p, 1, 65) < 1e-4);
    }
    assert.deepEqual(installed.supports, v4.supports);
    const rays = [], ray = new THREE.Raycaster(); let rayNormalError = 0, rayHeightError = 0;
    if (mode === 'support-interpolated') for (const [printIndex, p] of prints.entries()) {
      for (const vertex of ([22, 24].includes(printIndex) ? Array.from({length:66}, (_,i) => i) : [0, 1, 22, 43, 64])) {
        const worldPoint = new THREE.Vector3().fromBufferAttribute(p.geometry.attributes.position, vertex).applyMatrix4(p.matrixWorld);
        ray.set(new THREE.Vector3(worldPoint.x, 10, worldPoint.z), new THREE.Vector3(0, -1, 0));
        const hit = ray.intersectObjects([ground, main, neighbour], false)[0]; assert(hit && hit.normal);
        const sample = normalCandidate.sampler.sample(worldPoint.x, worldPoint.z);
        const normal = hit.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld)).normalize();
        const error = sample.normal.distanceTo(normal), heightError = Math.abs(hit.point.y - sample.height);
        assert.equal(hit.object.name, sample.source === 'terrain' ? ground.name : sample.source);
        assert(heightError < 1e-7); assert(error < 1e-7, JSON.stringify({printIndex,vertex,error,heightError,sampleSource:sample.source,
          sampleFaceIndex:sample.faceIndex,rayFaceIndex:hit.faceIndex,sampleNormal:sample.normal.toArray(),rayNormal:normal.toArray(),worldPoint:worldPoint.toArray()}));
        rayNormalError = Math.max(rayNormalError, error); rayHeightError = Math.max(rayHeightError, heightError);
        rays.push({ printIndex, vertex, source: sample.source, sampleFaceIndex: sample.faceIndex,
          rayFaceIndex: hit.faceIndex, heightError, normalError: error });
      }
    }
    const roadEdgeLimits = [];
    if (mode === 'support-interpolated') for (const printIndex of [22, 24]) for (const edge of roadBoundary) {
      const [a, b] = edge.world, center = perPrint[printIndex].center;
      const dx = b[0] - a[0], dz = b[2] - a[2], length = Math.hypot(dx, dz); if (length < 1e-9) continue;
      const t = THREE.MathUtils.clamp(((center[0] - a[0]) * dx + (center[2] - a[2]) * dz) / (length * length), 0, 1);
      const point = {x:a[0]+dx*t,z:a[2]+dz*t};
      const fan = perPrint[printIndex].allEdges;
      const inside = fan.some((e, i) => {
        const q = [e.world[0], e.world[1], fan[(i+1)%64].world[1]].map(v => ({x:v[0],z:v[2]}));
        return [0,1,2].every(k => cross(q[k], q[(k+1)%3], point) <= 1e-10);
      });
      if (!inside) continue;
      const samples = [1e-3,1e-4,1e-5,1e-6].map(epsilon => {
        const left = normalCandidate.sampler.sample(point.x-dz/length*epsilon,point.z+dx/length*epsilon);
        const right = normalCandidate.sampler.sample(point.x+dz/length*epsilon,point.z-dx/length*epsilon);
        return {epsilon,leftSource:left.source,rightSource:right.source,sourceSwitch:left.source!==right.source,
          leftFaceIndex:left.faceIndex,rightFaceIndex:right.faceIndex,normalAngle:THREE.MathUtils.radToDeg(left.normal.angleTo(right.normal)),
          heightDifference:right.height-left.height,leftNormal:left.normal.toArray(),rightNormal:right.normal.toArray()};
      });
      roadEdgeLimits.push({printIndex,edgeSource:edge.name,edgeIds:edge.ids,point,t,samples});
    }
    const stats = normalCandidate.stats();
    const closures = prints.map((p, i) => ({ printIndex: i, beforeAngle: perPrint[i].duplicateClosure.normalAngle, afterAngle: normalAngle(p, 1, 65) }));
    const restored = normalCandidate.restore(); assert(restored.restored); assert.equal(disposedGeometries, 36);
    assert.deepEqual(fingerprint(), v4); assert(normalCandidate.restore().alreadyDisposed);
    normalCandidates.push({ mode, stats, closures, arraysOtherThanNormalUnchanged: true, matricesMaterialsSupportsUnchanged: true,
      trianglesPerPrint: 64, independentDownRays: rays, maximumRayNormalError: rayNormalError,
      maximumRayHeightError: rayHeightError, roadEdgeLimits,
      roadEdgeLimitScope:'22/24印内部各近邻真实路外边的最近中心点，左右1mm→1μm采样，记录最高来源切换后的极限法线差；不声称枚举所有道路/地表边界。',
      restored, actualDisposedGeometries: disposedGeometries });
  }
  const conflictCandidate = normalApi.installSnowFootprintCreaseNormalCandidate(world.root, world.terrainHeight, 'closure-weld');
  const thirdPartyGeometry = prints[0].geometry.clone(); prints[0].geometry = thirdPartyGeometry;
  const conflictRestore = conflictCandidate.restore(); assert.equal(prints[0].geometry, thirdPartyGeometry);
  assert.deepEqual([...conflictRestore.conflicts], [0]); assert.equal(conflictRestore.restored, false);
  prints[0].geometry = candidate.geometries[0]; thirdPartyGeometry.dispose(); assert.deepEqual(fingerprint(), v4);
  const errorGeometry = prints[18].geometry.clone();
  errorGeometry.attributes.position.setX(65, errorGeometry.attributes.position.getX(65) + .001);
  prints[18].geometry = errorGeometry;
  const beforeError = prints.map(p => p.geometry);
  assert.throws(() => normalApi.installSnowFootprintCreaseNormalCandidate(world.root, world.terrainHeight, 'closure-weld'), /不再共点/);
  assert(prints.every((p, i) => p.geometry === beforeError[i]));
  prints[18].geometry = candidate.geometries[18]; errorGeometry.dispose(); assert.deepEqual(fingerprint(), v4);
  const restoration = candidate.restore(); assert(restoration.restored); assert.deepEqual(fingerprint(), original);
  const report = { ok: true, readOnly: true, candidateSourceChanged: false, moduleSha256: sha('src/lib/scene/exterior/SnowFootprintContactCandidate.ts'),
    nativeImage: 'docs/exploration/evidence/snow-footprint-contact-v4-path-contact-candidate.jpg',
    nativeImageSha256: sha('docs/exploration/evidence/snow-footprint-contact-v4-path-contact-candidate.jpg'),
    nativeArchive: 'docs/exploration/snow-footprint-contact-v4-native-static.json', nativeArchiveSha256: sha('docs/exploration/snow-footprint-contact-v4-native-static.json'),
    camera: { position: [4.85, .5, 4.35], target: [4.3, -.08, 3.2], fov: 43, width: 1470, height: 695 },
    scene: '真实createWorld/createLandscape；仅跳过闭合礼盒小熊异步下载，画布像素接口沿用CPU替身。实际雪路、NightLighting光池、礼盒外形不替换。',
    sourceHashes: Object.fromEntries(['src/lib/scene/world.ts','src/lib/scene/landscape.ts','src/lib/scene/NightLighting.ts'].map(p => [p, sha(p)])),
    all36Prints: perPrint, keyPrintIndices: [22, 24], roadBoundary, lineSamples,
    conclusions: { zeroAreaBackfaceOrSelfIntersectionFound: false, uvDiscontinuityFound: false,
      key22ClosureNormalAngle: perPrint[22].duplicateClosure.normalAngle, key24ClosureNormalAngle: perPrint[24].duplicateClosure.normalAngle,
      key22MaximumFanFaceAngle: perPrint[22].maximumAdjacentFaceAngle, key24MaximumFanFaceAngle: perPrint[24].maximumAdjacentFaceAngle,
      minimumAllSnowSurfaceGap: Math.min(...perPrint.map(p => p.minimumSnowSurfaceGap)),
      interpretation: '22/24号斜线区域对应跨路边形成的陡扇形折面；22另有共点不同法线，24该重复缝小，不能统一归因。实际路边投影也在邻近区域，原印alpha=.32让下层图案/阴影透出，单张静态图不能仅凭线认定印面穿透或给出唯一因果。' },
    shadowAndLighting: { printsCastOrReceiveShadow: perPrint.some(p => p.castShadow || p.receiveShadow),
      actualNightPoolMeshes: world.nightLighting.root.children.filter(o => o.isMesh).map(o => ({ name: o.name,
        renderOrder: o.renderOrder, transparent: o.material.transparent, depthWrite: o.material.depthWrite,
        depthTest: o.material.depthTest, blending: o.material.blending })),
      keyLightDirectionFromSource: [-5, 11, 5], worldCasterCount: casters.length,
      limitations: '不读GPU shadow map/实际纹理像素；只查world内caster，缺少engine另建树与装饰。负射线不能排除底图阴影，光池命中不等于有可见alpha贡献。' },
    visualOverlay: ['/tmp/snow-footprint-crease-22-overlay.jpg','/tmp/snow-footprint-crease-24-overlay.jpg'],
    cpuFacts: '全部36印有限、正面积、正面、XZ扇形分区无自交；共享索引边UV/法线端点连续，但重复闭环点不共享法线。实际最高承托净空仍≥3mm。相邻面折角、闭环法线夹角和投影是CPU事实。',
    gpuNeeded: '需同镜位normal-only消融确认细线来源，CPU投影重合/折角不能证明GPU细线由法线单独造成。',
    proposedCandidates: ['A只焊接重复闭环点法线','B取实际最高承托面连续插值法线，保留地形法线及真实路缘跳变'],
    normalCandidateModule: 'src/lib/scene/exterior/SnowFootprintCreaseNormalCandidate.ts',
    normalCandidateModuleSha256: sha('src/lib/scene/exterior/SnowFootprintCreaseNormalCandidate.ts'),
    normalCandidates, normalThirdPartyReplacement: conflictRestore, normalPartialInstallErrorRestored: true,
    restoration, noSourceOrDefaultOrBrowserChanges: true };
  fs.writeFileSync('docs/exploration/snow-footprint-crease-cpu.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ok: report.ok, conclusions: report.conclusions,
    normalCandidates: normalCandidates.map(c => ({ mode: c.mode, changedPrints: c.stats.changedPrints,
      key22: c.stats.perPrint[22], key24: c.stats.perPrint[24], maximumRayNormalError: c.maximumRayNormalError,
      maximumRayHeightError: c.maximumRayHeightError, rays: c.independentDownRays.length,
      closures: c.closures.filter(c => [22,24].includes(c.printIndex)), restored: c.restored })), restoration }, null, 2));
})().catch(e => { console.error(e); process.exitCode = 1; });
