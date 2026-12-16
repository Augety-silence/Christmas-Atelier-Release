const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
process.chdir(path.resolve(__dirname, '..'));
const hash = array => crypto.createHash('sha256').update(Buffer.from(array.buffer, array.byteOffset, array.byteLength)).digest('hex');
const plain = value => JSON.parse(JSON.stringify(value));

// 独立 oracle：实际索引三角形的齐次六面裁剪，不使用模块的 Box3/Frustum 判定。
const distances = p => [p[3] - p[0], p[3] + p[0], p[3] + p[1], p[3] - p[1], p[3] - p[2], p[3] + p[2]];
const mask = p => distances(p).reduce((bits, distance, i) => bits | (distance < 0 ? 1 << i : 0), 0);
function transform(matrix, point, float = false) {
  const m = matrix.elements, round = float ? Math.fround : x => x;
  return [0, 1, 2, 3].map(row => {
    let value = round(round(m[row]) * point[0]);
    for (let column = 1; column < 4; column++) value = round(value + round(round(m[column * 4 + row]) * point[column]));
    return value;
  });
}
function triangleVisible(triangle) {
  let polygon = triangle;
  for (let plane = 0; plane < 6; plane++) {
    const output = [];
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length];
      const da = distances(a)[plane], db = distances(b)[plane];
      if (da >= 0) output.push(a);
      if ((da < 0) !== (db < 0)) {
        const t = da / (da - db);
        output.push(a.map((coordinate, j) => coordinate + (b[j] - coordinate) * t));
      }
    }
    polygon = output;
    if (!polygon.length) return false;
  }
  return polygon.length >= 3;
}
function geometryVisible(points, index) {
  const masks = points.map(mask);
  if (masks.some(bits => bits === 0)) return true;
  if (masks.reduce((bits, value) => bits & value, 63)) return false;
  const n = index?.count ?? points.length;
  for (let i = 0; i < n; i += 3) {
    const ids = [0, 1, 2].map(j => index ? index.getX(i + j) : i + j);
    if (ids.reduce((bits, id) => bits & masks[id], 63)) continue;
    if (triangleVisible(ids.map(id => points[id]))) return true;
  }
  return false;
}

(async () => {
  const { load, THREE } = await createSceneLoader();
  const sourcePath = 'src/lib/scene/exterior/ForestVisibility.ts';
  const world = load('src/lib/scene/landscape.ts').createLandscape();
  const forest = world.root.getObjectByName('landscape-frosted-firs');
  const trunks = world.root.getObjectByName('landscape-fir-trunks');
  const meshes = [forest, trunks];
  const { ForestVisibility } = load(sourcePath);
  assert.equal(forest.count, 58); assert.equal(trunks.count, 58);
  assert.equal(forest.castShadow, false); assert.equal(trunks.castShadow, false);
  assert.equal(forest.geometry.index.count / 3, 376); assert.equal(trunks.geometry.index.count / 3, 128);
  assert(!fs.readFileSync('src/lib/scene/landscape.ts', 'utf8').includes('ForestVisibility'));
  const colliders = load('src/lib/scene/CameraCollision.ts').cameraObstacleBoxes;
  const originalColliders = colliders(world.root), colliderValues = originalColliders.map(b => [b.min.toArray(), b.max.toArray()]);
  meshes.forEach(mesh => { mesh.computeBoundingBox(); mesh.computeBoundingSphere(); });
  const before = meshes.map(mesh => ({ geometry: mesh.geometry, material: mesh.material, matrix: hash(mesh.instanceMatrix.array),
    box: mesh.boundingBox, sphere: mesh.boundingSphere, frustum: mesh.frustumCulled,
    attributes: Object.fromEntries(Object.entries(mesh.geometry.attributes).map(([key, a]) => [key, hash(a.array)])),
    index: hash(mesh.geometry.index.array), map: mesh.material.map, hook: mesh.material.onBeforeCompile }));
  const candidate = new ForestVisibility(forest, trunks), sources = candidate.sourceMatrices();
  assert.equal(hash(sources.forest), before[0].matrix); assert.equal(hash(sources.trunks), before[1].matrix);
  assert.equal(sources.forest.length, 928); assert.equal(sources.trunks.length, 928);
  sources.forest[0] += 100;
  assert.equal(hash(candidate.sourceMatrices().forest), before[0].matrix, '公开快照为副本');
  const sourceMatrices = [candidate.sourceMatrices().forest, candidate.sourceMatrices().trunks];

  // 直接执行原始随机摆树循环，确认快照包含全部六株最终移树，不用seed代替工厂结果。
  const landscapeSource = fs.readFileSync('src/lib/scene/landscape.ts', 'utf8');
  const ast = ts.createSourceFile('landscape.ts', landscapeSource, ts.ScriptTarget.Latest, true);
  const fn = name => ast.statements.find(s => ts.isFunctionDeclaration(s) && s.name?.text === name);
  const transpile = code => ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const noiseModule = await import('three/examples/jsm/math/ImprovedNoise.js');
  const terrainHeight = Function('THREE', 'noise', transpile(fn('terrainHeight').getText(ast)) + '\nreturn terrainHeight;')
    (THREE, new noiseModule.ImprovedNoise());
  const loop = fn('createLandscape').body.statements.find(s => ts.isForStatement(s) && /i < 58/.test(s.getText(ast)));
  const seededForest = new THREE.InstancedMesh(forest.geometry, forest.material, 58);
  const seededTrunks = new THREE.InstancedMesh(trunks.geometry, trunks.material, 58);
  Function('THREE', 'rand', 'dummy', 'forest', 'trunks', 'terrainHeight', 'NEIGHBOUR_HOMES', transpile(loop.getText(ast)))
    (THREE, load('src/lib/scene/materials.ts').randomSource(11839), new THREE.Object3D(), seededForest, seededTrunks,
      terrainHeight, load('src/lib/scene/exterior/Neighbourhood.ts').NEIGHBOUR_HOMES);
  const movedIndices = Array.from({ length: 58 }, (_, i) => i).filter(i => hash(sourceMatrices[0].subarray(i * 16, i * 16 + 16))
    !== hash(seededForest.instanceMatrix.array.subarray(i * 16, i * 16 + 16)));
  assert.deepEqual(movedIndices, [4, 14, 16, 19, 36, 57]);

  world.root.updateWorldMatrix(true, true);
  const sourcePoints = meshes.map((mesh, j) => Array.from({ length: 58 }, (_, i) => {
    const matrix = new THREE.Matrix4().fromArray(sourceMatrices[j], i * 16);
    const p = mesh.geometry.attributes.position;
    const vertices = Array.from({ length: p.count }, (_, v) => [p.getX(v), p.getY(v), p.getZ(v), 1]);
    const worldMatrix = mesh.matrixWorld.clone().multiply(matrix);
    return { matrix, vertices, world: vertices.map(vertex => transform(worldMatrix, vertex)) };
  }));
  const oracle = (camera, float = false) => {
    const viewProjection = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse);
    const modelViews = meshes.map(mesh => camera.matrixWorldInverse.clone().multiply(mesh.matrixWorld));
    return Array.from({ length: 58 }, (_, i) => i).filter(i => meshes.some((mesh, j) => {
      const points = float ? sourcePoints[j][i].vertices.map(vertex => transform(camera.projectionMatrix,
        transform(modelViews[j], transform(sourcePoints[j][i].matrix, vertex, true), true), true))
        : sourcePoints[j][i].world.map(vertex => transform(viewProjection, vertex));
      return geometryVisible(points, mesh.geometry.index);
    }));
  };
  const assertRestored = () => meshes.forEach((mesh, j) => {
    assert.equal(mesh.count, 58); assert.equal(hash(mesh.instanceMatrix.array), before[j].matrix);
    assert.equal(mesh.boundingBox, before[j].box); assert.equal(mesh.boundingSphere, before[j].sphere);
    assert.equal(mesh.frustumCulled, before[j].frustum);
    assert.equal(mesh.geometry, before[j].geometry); assert.equal(mesh.material, before[j].material);
    assert.equal(mesh.material.map, before[j].map); assert.equal(mesh.material.onBeforeCompile, before[j].hook);
    assert.equal(hash(mesh.geometry.index.array), before[j].index);
    assert.deepEqual(Object.fromEntries(Object.entries(mesh.geometry.attributes).map(([key, a]) => [key, hash(a.array)])),
      before[j].attributes);
  });
  const poses = [];
  const basePoses = [
    ['overview', [1.7, 4.6, 15.5], [1.3, 2.4, -1.2]],
    ['fork', [5.5, 2.6, 6.9], [9.2, .6, .4]],
    ['opening', [10.6, 1.75, .1], [12.1, 1, -7.8]],
    ['west', [-15.908463478088379, 1.7120586842298509, 7.614415168762207],
      [-17.063003540039062, 1.7601411551237107, 11.147065162658691]],
    ['bridge', [-8.2, 1.9, 5.6], [-12.3, .55, 4.3]],
    ['creek-fence', [-11.8, 1.75, .5], [-14, .55, -4.08]],
    ['chimney', [.3, 3.5, 5.2], [5.6, 3.5, -4.8]],
  ];
  for (const aspect of [16 / 9, 1470 / 695, 9 / 16]) for (const [id, from, target] of basePoses)
    poses.push({ id, zone: 'exterior', from, target, fov: 65, aspect });
  for (const shot of load('src/lib/scene/CinematicTour.ts').CINEMATIC_SHOTS)
    for (const progress of [0, .5, 1]) for (const aspect of [16 / 9, 1470 / 695]) poses.push({
      id: shot.id + '-' + progress, zone: shot.zone, fov: shot.fov, aspect,
      from: shot.from.map((x, i) => x + progress * (shot.to[i] - x)),
      target: shot.lookFrom.map((x, i) => x + progress * (shot.lookTo[i] - x)),
    });
  for (let degree = 0; degree < 360; degree += 10) poses.push({ id: 'yaw-' + degree, zone: 'exterior',
    from: [1.7, 1.8, 7], target: [1.7 + Math.sin(degree * Math.PI / 180), 1.8, 7 + Math.cos(degree * Math.PI / 180)],
    fov: 65, aspect: 1470 / 695 });
  const camera = new THREE.PerspectiveCamera(65, 16 / 9, .1, 180);
  // 把原始树冠顶点放在左右视锥边缘附近，用真实顶点而非同源AABB生成边界镜位。
  const boundaryVertex = sourcePoints[0][14].world[0], start = [1.7, 1.8, 7];
  const angle = Math.atan2(boundaryVertex[0] - start[0], -(boundaryVertex[2] - start[2]));
  const half = Math.atan(Math.tan(65 * Math.PI / 360) * (1470 / 695));
  for (const side of [-1, 1]) for (const epsilon of [-1e-5, -1e-7, 0, 1e-7, 1e-5]) {
    const yaw = angle + side * half + epsilon;
    poses.push({ id: 'edge-' + side + '-' + epsilon, zone: 'exterior', from: start,
      target: [start[0] + Math.sin(yaw), start[1], start[2] - Math.cos(yaw)], fov: 65, aspect: 1470 / 695, float: true });
  }
  const results = [];
  for (const pose of poses) {
    camera.fov = pose.fov; camera.aspect = pose.aspect; camera.position.fromArray(pose.from);
    camera.lookAt(new THREE.Vector3().fromArray(pose.target)); camera.updateProjectionMatrix(); camera.updateWorldMatrix(true, false);
    const expected = oracle(camera), gpuExpected = pose.float ? oracle(camera, true) : [];
    candidate.withVisibility(camera, () => {
      const stats = candidate.stats;
      assert.equal(stats.fallbackReason, null, pose.id);
      for (const i of [...expected, ...gpuExpected]) assert(stats.selectedIndices.includes(i), pose.id + '不可漏选实例' + i);
      assert.equal(forest.count, stats.selectedCount); assert.equal(trunks.count, stats.selectedCount);
      stats.selectedIndices.forEach((index, slot) => meshes.forEach((mesh, j) =>
        assert.equal(hash(mesh.instanceMatrix.array.subarray(slot * 16, slot * 16 + 16)),
          hash(sourceMatrices[j].subarray(index * 16, index * 16 + 16)), '同号原矩阵逐字节提交')));
      results.push({ id: pose.id, zone: pose.zone, aspect: pose.aspect, selected: stats.selectedCount,
        oracleVisible: expected.length, floatOracleVisible: pose.float ? gpuExpected.length : null,
        submittedTriangles: stats.submittedTriangles, sourceTriangles: stats.sourceTriangles,
        planeMargins: stats.planeMargins });
    });
    assertRestored();
  }
  const restoredColliders = colliders(world.root).map(b => [b.min.toArray(), b.max.toArray()]);
  assert.deepEqual(restoredColliders, colliderValues, '渲染外重算全部碰撞保持');
  assert.deepEqual(originalColliders.map(b => [b.min.toArray(), b.max.toArray()]), colliderValues, '既有碰撞缓存保持');
  assert.throws(() => candidate.withVisibility(camera, () => { throw new Error('render-error'); }), /render-error/);
  assertRestored();
  assert.throws(() => candidate.withVisibility(camera, () => Promise.resolve()), /同步/); assertRestored();
  assert.throws(() => candidate.withVisibility(camera, () => candidate.withVisibility(camera, () => {})), /嵌套/);
  assertRestored();
  candidate.update(camera);
  const versions = meshes.map(mesh => mesh.instanceMatrix.version);
  candidate.update(camera);
  assert.deepEqual(meshes.map(mesh => mesh.instanceMatrix.version), versions, '同镜位同选集不重复上传矩阵');
  camera.rotation.y += Math.PI; camera.updateWorldMatrix(true, false);
  const changedExpected = oracle(camera), changedStats = candidate.update(camera);
  for (const index of changedExpected) assert(changedStats.selectedIndices.includes(index), '连续update始终从完整快照筛选');
  changedStats.selectedIndices.forEach((index, slot) => meshes.forEach((mesh, j) =>
    assert.equal(hash(mesh.instanceMatrix.array.subarray(slot * 16, slot * 16 + 16)),
      hash(sourceMatrices[j].subarray(index * 16, index * 16 + 16)))));
  candidate.restore(); assertRestored();
  camera.rotation.y -= Math.PI; camera.updateWorldMatrix(true, false);
  const fallback = [];
  const checkFallback = reason => candidate.withVisibility(camera, () => {
    assert.equal(candidate.stats.fallbackReason, reason); assert.equal(forest.count, 58); assert.equal(trunks.count, 58);
    fallback.push(reason);
  });
  forest.castShadow = true; checkFallback('shadow-casting');
  assert.throws(() => candidate.withVisibility(camera, () => candidate.withVisibility(camera, () => {})), /嵌套/);
  forest.castShadow = false;
  const originalHook = forest.material.onBeforeCompile;
  forest.material.onBeforeCompile = shader => { shader.vertexShader += '\n// arbitrary vertex hook'; };
  checkFallback('custom-material-hook'); forest.material.onBeforeCompile = originalHook;
  forest.material.displacementMap = new THREE.Texture(); checkFallback('vertex-displacement'); forest.material.displacementMap = null;
  forest.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(58 * 3), 3);
  checkFallback('additional-instance-or-morph-data'); forest.instanceColor = null;
  candidate.update(camera); candidate.dispose(); candidate.dispose(); assertRestored();
  assert.throws(() => candidate.update(camera), /释放/);

  // 独立ESM Three副本：接收原工厂对象，默认hook必须通过；未知自有hook仍回退。
  const esmThree = await import('three');
  assert.notEqual(esmThree.Material.prototype.onBeforeCompile, THREE.Material.prototype.onBeforeCompile);
  const esbuild = require('esbuild');
  const temporary = path.resolve('node_modules/.forest-visibility-probe-' + process.pid + '.mjs');
  try {
    await esbuild.build({ entryPoints: [sourcePath], outfile: temporary, bundle: true, platform: 'node',
      format: 'esm', external: ['three'], logLevel: 'silent' });
    const { ForestVisibility: CrossVisibility } = await import(require('node:url').pathToFileURL(temporary).href);
    const cross = new CrossVisibility(forest, trunks);
    cross.withVisibility(camera, () => { assert.equal(cross.stats.fallbackReason, null);
      assert.equal(cross.stats.selectedCount, results.at(-1).selected); });
    forest.material.onBeforeCompile = () => { throw new Error('unknown hook'); };
    cross.withVisibility(camera, () => assert.equal(cross.stats.fallbackReason, 'custom-material-hook'));
    forest.material.onBeforeCompile = originalHook; cross.dispose();
  } finally { fs.rmSync(temporary, { force: true }); }
  assertRestored();
  const exteriorResults = results.filter(p => p.zone === 'exterior');
  const sum = rows => rows.reduce((value, row) => value + row.selected, 0);
  const report = { ok: true, sourceSha256: crypto.createHash('sha256').update(fs.readFileSync(sourcePath)).digest('hex'),
    productionIntegrated: false, browserTested: false, sourceCount: 58, pairedMatrixSnapshotBytes: 7424,
    finalFactoryMovedIndices: movedIndices, geometricalOracle: 'source indexed triangles; homogeneous six-plane Sutherland-Hodgman clipping',
    poseCount: results.length, float32BoundaryPoseCount: results.filter(p => p.floatOracleVisible !== null).length,
    missedGeometryInstances: 0, matrixPairingErrors: 0, fullArrayRestoreErrors: 0,
    collisionCacheUnchanged: true, collisionRecomputedOutsideRenderUnchanged: true,
    materialsGeometryUvIndexUnchanged: true, crossThreeCopiesPassed: true, fallbackReasons: fallback,
    exteriorSubmissionOnly: { poses: exteriorResults.length, minInstances: Math.min(...exteriorResults.map(p => p.selected)),
      maxInstances: Math.max(...exteriorResults.map(p => p.selected)), meanInstances: sum(exteriorResults) / exteriorResults.length,
      meanTriangles: sum(exteriorResults) / exteriorResults.length * 504, fullForestTriangles: 29232 },
    limitation: '提交预算不等于FPS；室内可能已有zone隐藏，记录不计收益；不计算墙体遮挡。无浏览器或GPU实测，Float32仅CPU运算模拟。',
    metadata: plain(candidate.metadata), poses: results };
  fs.writeFileSync('docs/exploration/forest-visibility-qa.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ...report, poses: undefined }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
