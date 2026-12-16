const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
process.chdir(path.resolve(__dirname, '..'));

const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const bytes = attribute => Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength);
const snapshot = geometry => Object.fromEntries(['position', 'normal', 'uv'].map(name =>
  [name, digest(bytes(geometry.attributes[name]))]).concat([['index', digest(bytes(geometry.index))]]));

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createForestTrunkTaper } = load('src/lib/scene/exterior/ForestTrunkTaper.ts');
  const source = new THREE.CylinderGeometry(.055, .14, 5.55, 32);
  const original = snapshot(source), sourceParameters = { ...source.parameters }, sourceVersion = source.attributes.position.version;
  assert.equal(source.boundingBox, null); assert.equal(source.boundingSphere, null);
  const candidate = createForestTrunkTaper(source), reference = new THREE.CylinderGeometry(.022, .14, 5.55, 32);
  assert.deepEqual(snapshot(candidate), snapshot(reference), '全部顶点/法线/UV/index与独立参考Cylinder数值逐位一致');
  assert.deepEqual(snapshot(source), original); assert.deepEqual(source.parameters, sourceParameters);
  assert.equal(source.boundingBox, null); assert.equal(source.boundingSphere, null, '纯模块不改原边界缓存');
  assert.equal(source.attributes.position.version, sourceVersion);
  assert.notEqual(candidate.attributes.position, source.attributes.position); assert.notEqual(candidate.index, source.index);
  assert.equal(candidate.attributes.position.count, 196); assert.equal(candidate.index.count, 384);
  assert.deepEqual(bytes(candidate.attributes.uv), bytes(source.attributes.uv));
  assert.deepEqual(bytes(candidate.index), bytes(source.index));
  const originalBox = new THREE.Box3().setFromBufferAttribute(source.attributes.position);
  assert(candidate.boundingBox.equals(originalBox));
  const sphereCenter = originalBox.getCenter(new THREE.Vector3()); let originalRadiusSquared = 0;
  for (let i = 0; i < source.attributes.position.count; i++) originalRadiusSquared = Math.max(originalRadiusSquared,
    new THREE.Vector3().fromBufferAttribute(source.attributes.position, i).distanceToSquared(sphereCenter));
  assert(candidate.boundingSphere.equals(new THREE.Sphere(sphereCenter, Math.sqrt(originalRadiusSquared))),
    '原外包球也保持，保证已有实例剔除范围稳定');
  assert.deepEqual(candidate.groups, source.groups);
  reference.computeBoundingSphere(); assert(candidate.boundingSphere.equals(reference.boundingSphere));
  const oldPoint = source.attributes.position, point = candidate.attributes.position, normal = candidate.attributes.normal;
  const minY = originalBox.min.y, maxY = originalBox.max.y;
  let bottomVertices = 0, topMaxRadius = 0, sourceTopMaxRadius = 0;
  for (let i = 0; i < point.count; i++) {
    assert.equal(point.getY(i), oldPoint.getY(i), '全部纵向顶点保持');
    if (point.getY(i) === minY) {
      assert.equal(point.getX(i), oldPoint.getX(i)); assert.equal(point.getZ(i), oldPoint.getZ(i)); bottomVertices++;
    }
    if (point.getY(i) === maxY) {
      topMaxRadius = Math.max(topMaxRadius, Math.hypot(point.getX(i), point.getZ(i)));
      sourceTopMaxRadius = Math.max(sourceTopMaxRadius, Math.hypot(oldPoint.getX(i), oldPoint.getZ(i)));
    }
  }
  assert(bottomVertices > 64); assert(Math.abs(topMaxRadius - .022) < 2e-9);
  assert(Math.abs(sourceTopMaxRadius - .055) < 2e-9);
  const slope = (.14 - .022) / 5.55;
  assert(Math.abs(normal.getY(0) - slope / Math.sqrt(1 + slope * slope)) < 1e-8,
    '真实圆锥面法线跟随新斜率，避免只缩顶点却保留旧法线');
  assert.notEqual(digest(bytes(normal)), original.normal);

  // 只重建当前seed的58个非平凡实例，避免为纯几何候选重复创建完整场景。
  const text = fs.readFileSync('src/lib/scene/landscape.ts', 'utf8');
  const ast = ts.createSourceFile('landscape.ts', text, ts.ScriptTarget.Latest, true);
  const fn = name => ast.statements.find(s => ts.isFunctionDeclaration(s) && s.name?.text === name);
  const transpile = text => ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const { ImprovedNoise } = await import('three/examples/jsm/math/ImprovedNoise.js');
  const terrainHeight = Function('THREE', 'noise', transpile(fn('terrainHeight').getText(ast))
    + '\nreturn terrainHeight;')(THREE, new ImprovedNoise());
  const trunks = new THREE.InstancedMesh(source, new THREE.MeshBasicMaterial(), 58);
  const dummyForest = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 58);
  const loop = fn('createLandscape').body.statements.find(s => ts.isForStatement(s) && /i < 58/.test(s.getText(ast)));
  Function('THREE', 'rand', 'dummy', 'forest', 'trunks', 'terrainHeight', 'NEIGHBOUR_HOMES', transpile(loop.getText(ast)))
    (THREE, load('src/lib/scene/materials.ts').randomSource(11839), new THREE.Object3D(), dummyForest, trunks,
      terrainHeight, load('src/lib/scene/exterior/Neighbourhood.ts').NEIGHBOUR_HOMES);
  const matrixHash = digest(bytes(trunks.instanceMatrix)), matrixAttribute = trunks.instanceMatrix,
    matrixVersion = trunks.instanceMatrix.version;
  const bounds = geometry => {
    const result = [], box = new THREE.Box3().setFromBufferAttribute(geometry.attributes.position), matrix = new THREE.Matrix4();
    for (let i = 0; i < 58; i++) { trunks.getMatrixAt(i, matrix); const b = box.clone().applyMatrix4(matrix);
      result.push([b.min.toArray(), b.max.toArray()]); }
    return result;
  };
  const beforeBoxes = bounds(source); assert.deepEqual(bounds(candidate), beforeBoxes);
  for (let repetition = 0; repetition < 2; repetition++) for (const geometry of [source, candidate]) {
    trunks.geometry = geometry;
    assert.equal(trunks.instanceMatrix, matrixAttribute); assert.equal(trunks.instanceMatrix.version, matrixVersion);
    assert.equal(digest(bytes(trunks.instanceMatrix)), matrixHash); assert.deepEqual(bounds(geometry), beforeBoxes);
  }
  trunks.geometry = source;
  assert.throws(() => createForestTrunkTaper(new THREE.CylinderGeometry(.06, .14, 5.55, 32)), /仅适用于/);
  const shifted = source.clone().translate(1, 0, 0);
  assert.throws(() => createForestTrunkTaper(shifted), /无法保持/, '拒绝已平移且边界无法保持的输入'); shifted.dispose();
  const disposal = { source: 0, candidate: 0 };
  source.addEventListener('dispose', () => disposal.source++); candidate.addEventListener('dispose', () => disposal.candidate++);
  candidate.dispose(); assert.deepEqual(disposal, { source: 0, candidate: 1 }, '候选单独释放不伤原几何');
  assert.deepEqual(snapshot(source), original);
  const output = { ok: true, pureUnattachedGeometry: true, sourcePositionNormalUvIndexAndParametersUnmodified: true,
    matchesReferenceCylinder02201455532ByteForByte: true, vertices: 196, triangles: 128,
    allBottomVerticesPreserved: bottomVertices, topMaxRadius, sourceTopMaxRadius, correctConeNormals: true,
    sameLocalAnd58InstanceBounds: true, sameUvAndIndex: true, sameHeight: true, originalBoundsCacheUnmodified: true,
    sameBoundingSphereAndMaterialGroups: true,
    matrixFixture: '当前原seed11839初始placement的58个实例；不将其称为六株改位后的生产集成',
    all58MatrixAttributeIdentityBytesAndVersionPreserved: true, repeatedSameMeshABGeometrySwap: true,
    independentCandidateDisposal: true, materialTextureLightAndDrawChanges: 0,
    sourceSha: { module: digest(fs.readFileSync('src/lib/scene/exterior/ForestTrunkTaper.ts')),
      landscapeFixture: digest(Buffer.from(text)) },
    geometryDigests: { source: original, candidate: snapshot(candidate) },
    gpuPixelsVisualAndPerformance: '未挂生产，待主负责人同构建A/B；不宣称树梢或卡片感已改善' };
  fs.writeFileSync('docs/exploration/forest-trunk-taper-qa.json', JSON.stringify(output, null, 2) + '\n');
  console.log(JSON.stringify(output, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
