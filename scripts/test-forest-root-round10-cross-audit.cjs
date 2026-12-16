const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

process.chdir(path.resolve(__dirname, '..'));
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const bytes = attribute => Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength);
const files = ['src/lib/scene/landscape.ts', 'src/lib/scene/foliage.ts', 'src/lib/scene/materials.ts',
  'src/lib/scene/exterior/ForestRootContact.ts', 'src/lib/scene/exterior/FrostedPineSpray.ts',
  'src/lib/scene/exterior/NeighbourTrailClearance.ts', 'src/lib/scene/exterior/Neighbourhood.ts',
  'src/lib/scene/exterior/NeighbourApproach.ts', 'src/lib/scene/exterior/NeighbourStoneClearance.ts',
  'src/lib/scene/exterior/NeighbourTrailOpening.ts', 'src/lib/scene/exterior/ExplorationWorld.ts'];
const snapshot = () => Object.fromEntries(files.map(file => [file, digest(fs.readFileSync(file))]));

(async () => {
  const sourceBefore = snapshot(), { load, THREE } = await createSceneLoader();
  // 直接调用当前完整factory一次，包含全部改位、散石、开口和已挂根影。
  const world = load('src/lib/scene/landscape.ts').createLandscape(); world.root.updateWorldMatrix(true, true);
  const find = name => { const object = world.root.getObjectByName(name); assert(object, name); return object; };
  const ground = find('landscape-snow-ground'), forest = find('landscape-frosted-firs');
  const trunks = find('landscape-fir-trunks'), contact = find('forest-root-soft-contact-shadows');
  const state = contact.userData.forestRootContact;
  assert.equal(contact.parent, ground.parent); assert.equal(contact.parent, world.root);
  assert.equal(trunks.count, 58); assert.equal(forest.count, 58); assert.equal(state.roots.length, 58);
  assert.equal(state.skippedOutsideReceiver, 0); assert.equal(state.triangles, 442);
  assert.equal(contact.geometry.attributes.position.count / 3, 442);
  assert.equal(contact.geometry.index, null); assert.equal(contact.geometry.groups.length, 0);

  // 从原种子与当前初始placement的AST独立重建同号矩阵，不调用任何移树实现。
  const text = fs.readFileSync('src/lib/scene/landscape.ts', 'utf8');
  const ast = ts.createSourceFile('landscape.ts', text, ts.ScriptTarget.Latest, true);
  const fn = name => ast.statements.find(s => ts.isFunctionDeclaration(s) && s.name?.text === name);
  const transpile = text => ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const { ImprovedNoise } = await import('three/examples/jsm/math/ImprovedNoise.js');
  const terrainHeight = Function('THREE', 'noise', transpile(fn('terrainHeight').getText(ast))
    + '\nreturn terrainHeight;')(THREE, new ImprovedNoise());
  const originalForest = new THREE.InstancedMesh(forest.geometry, forest.material, 58);
  const originalTrunks = new THREE.InstancedMesh(trunks.geometry, trunks.material, 58);
  const creation = fn('createLandscape');
  const loop = creation.body.statements.find(s => ts.isForStatement(s) && /i < 58/.test(s.getText(ast)));
  Function('THREE', 'rand', 'dummy', 'forest', 'trunks', 'terrainHeight', 'NEIGHBOUR_HOMES', transpile(loop.getText(ast)))
    (THREE, load('src/lib/scene/materials.ts').randomSource(11839), new THREE.Object3D(), originalForest,
      originalTrunks, terrainHeight, load('src/lib/scene/exterior/Neighbourhood.ts').NEIGHBOUR_HOMES);
  const matrix = new THREE.Matrix4(), oldMatrix = new THREE.Matrix4(), crown = new THREE.Matrix4();
  const moved = [], unchanged = [];
  let baseY = Infinity;
  for (let i = 0; i < trunks.geometry.attributes.position.count; i++)
    baseY = Math.min(baseY, trunks.geometry.attributes.position.getY(i));
  for (let i = 0; i < 58; i++) {
    trunks.getMatrixAt(i, matrix); originalTrunks.getMatrixAt(i, oldMatrix); forest.getMatrixAt(i, crown);
    const actual = matrix.toArray(), original = oldMatrix.toArray();
    const same = actual.every((v, j) => v === original[j]);
    assert.equal(matrix.elements[12], crown.elements[12]); assert.equal(matrix.elements[14], crown.elements[14]);
    for (const j of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 15]) assert.equal(actual[j], original[j]);
    const expectedBase = new THREE.Vector3(0, baseY, 0).applyMatrix4(matrix).applyMatrix4(trunks.matrixWorld)
      .applyMatrix4(ground.matrixWorld.clone().invert());
    assert(new THREE.Vector3().fromArray(state.roots[i].base).distanceTo(expectedBase) < 1e-12);
    assert.equal(state.roots[i].instance, i, '根影沿用同号最终树干矩阵');
    if (same) {
      originalForest.getMatrixAt(i, oldMatrix); assert.deepEqual(crown.toArray(), oldMatrix.toArray()); unchanged.push(i);
    } else moved.push({ index: i, originalXZ: [original[12], original[14]], actualXZ: [actual[12], actual[14]],
      deltaXZ: [actual[12] - original[12], actual[14] - original[14]],
      receiverY: state.roots[i].receiverY, contactTriangles: state.roots[i].triangles });
  }
  assert.deepEqual(moved.map(r => r.index), [4, 14, 16, 19, 36, 57]); assert.equal(unchanged.length, 52);

  // 独立以实际index的两片三角形进行重心插值，不调用factory或根影的height函数。
  const terrain = ground.geometry, gp = terrain.attributes.position, gi = terrain.index;
  const columns = terrain.parameters.widthSegments, rows = terrain.parameters.heightSegments, stride = columns + 1;
  const x0 = gp.getX(0), z0 = gp.getZ(0), dx = (gp.getX(columns) - x0) / columns;
  const dz = (gp.getZ(rows * stride) - z0) / rows;
  const support = (x, z) => {
    const col = Math.max(0, Math.min(columns - 1, Math.floor((x - x0) / dx)));
    const row = Math.max(0, Math.min(rows - 1, Math.floor((z - z0) / dz)));
    for (let half = 0; half < 2; half++) {
      const vertices = Array.from({ length: 3 }, (_, i) => new THREE.Vector3().fromBufferAttribute(gp,
        gi.getX((row * columns + col) * 6 + half * 3 + i)));
      const [a, b, c] = vertices;
      const det = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / det;
      const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / det;
      if (u >= -1e-8 && v >= -1e-8 && u + v <= 1 + 1e-8) return u * a.y + v * b.y + (1 - u - v) * c.y;
    }
    throw new Error('独立承托采样离开真实三角面');
  };
  const cp = contact.geometry.attributes.position, cuv = contact.geometry.attributes.uv;
  let offset = 0, maxHeightError = 0, maxCenterSupportError = 0, maxUvReconstructionError = 0;
  for (const r of state.roots) {
    maxCenterSupportError = Math.max(maxCenterSupportError, Math.abs(r.receiverY - support(r.base[0], r.base[2])));
    for (let i = 0; i < r.triangles; i++, offset += 3) {
      const vertices = Array.from({ length: 3 }, (_, j) => new THREE.Vector3().fromBufferAttribute(cp, offset + j));
      const center = vertices.reduce((sum, p) => sum.add(p), new THREE.Vector3()).multiplyScalar(1 / 3);
      maxHeightError = Math.max(maxHeightError, Math.abs(center.y - support(center.x, center.z) - state.lift));
      assert(new THREE.Vector3().subVectors(vertices[1], vertices[0]).cross(
        new THREE.Vector3().subVectors(vertices[2], vertices[0])).y > 0);
      for (let j = 0; j < 3; j++) maxUvReconstructionError = Math.max(maxUvReconstructionError,
        Math.abs((cuv.getX(offset + j) - .5) * 2 * r.radius + r.base[0] - vertices[j].x),
        Math.abs((.5 - cuv.getY(offset + j)) * 2 * r.radius + r.base[2] - vertices[j].z));
    }
  }
  assert.equal(offset, cp.count); assert(maxHeightError < 3e-7 && maxCenterSupportError < 1e-12);
  assert(maxUvReconstructionError < 2e-6);

  const graph = () => {
    const geometries = new Set(), materials = new Set(), textures = new Set(), instances = new Set();
    let meshes = 0, triangles = 0;
    world.root.traverse(object => {
      if (!object.isMesh && !object.isPoints) return;
      if (object.geometry) geometries.add(object.geometry);
      if (object.isInstancedMesh) instances.add(object);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material);
        for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
        for (const uniform of Object.values(material.uniforms || {})) if (uniform.value?.isTexture) textures.add(uniform.value);
      }
      let visible = object.visible; for (let p = object.parent; p; p = p.parent) visible = visible && p.visible;
      if (object.isMesh && visible && (Array.isArray(object.material) ? object.material : [object.material]).some(m => m.visible)) {
        meshes++; triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3
          * (object.isInstancedMesh ? object.count : 1);
      }
    });
    return { geometries, materials, textures, instances, meshes, triangles };
  };
  const collision = load('src/lib/scene/CameraCollision.ts').cameraObstacleBoxes;
  const boxHash = () => digest(JSON.stringify(collision(world.root).map(b => [b.min.toArray(), b.max.toArray()])));
  const stable = { groundPosition: digest(bytes(gp)), groundNormal: digest(bytes(terrain.attributes.normal)),
    groundUv: digest(bytes(terrain.attributes.uv)), groundIndex: digest(bytes(gi)), trunks: digest(bytes(trunks.instanceMatrix)),
    forest: digest(bytes(forest.instanceMatrix)), contact: digest(bytes(cp)), boxes: boxHash() };
  const withContact = graph(); world.root.remove(contact); const withoutContact = graph();
  assert.equal(boxHash(), stable.boxes); world.root.add(contact);
  assert.equal(withContact.meshes - withoutContact.meshes, 1);
  assert.equal(withContact.triangles - withoutContact.triangles, 442);
  assert.equal(withContact.materials.size - withoutContact.materials.size, 1);
  assert.equal(withContact.geometries.size - withoutContact.geometries.size, 1);
  assert.deepEqual([...withContact.textures], [...withoutContact.textures]);
  for (let repetition = 0; repetition < 2; repetition++) for (const value of [false, true]) {
    state.setEnabled(value); assert.equal(contact.material.opacity, value ? .14 : 0);
    assert.equal(state.enabled, value); assert.equal(boxHash(), stable.boxes);
    assert.deepEqual({ groundPosition: digest(bytes(gp)), groundNormal: digest(bytes(terrain.attributes.normal)),
      groundUv: digest(bytes(terrain.attributes.uv)), groundIndex: digest(bytes(gi)), trunks: digest(bytes(trunks.instanceMatrix)),
      forest: digest(bytes(forest.instanceMatrix)), contact: digest(bytes(cp)), boxes: boxHash() }, stable);
  }
  assert(!contact.userData.cameraObstacle && !contact.castShadow && !contact.receiveShadow);
  const ray = new THREE.Raycaster(new THREE.Vector3(state.roots[36].base[0], 10, state.roots[36].base[2]),
    new THREE.Vector3(0, -1, 0)); assert.equal(ray.intersectObject(contact).length, 0);

  // 树梢只读候选：更细的景观干顶，保持底部、高度、包围盒和三角预算。
  const currentTrunk = trunks.geometry;
  const proposedTrunk = new THREE.CylinderGeometry(.022, currentTrunk.parameters.radiusBottom,
    currentTrunk.parameters.height, currentTrunk.parameters.radialSegments);
  currentTrunk.computeBoundingBox(); proposedTrunk.computeBoundingBox(); forest.geometry.computeBoundingBox();
  assert.deepEqual(proposedTrunk.boundingBox.min.toArray(), currentTrunk.boundingBox.min.toArray());
  assert.deepEqual(proposedTrunk.boundingBox.max.toArray(), currentTrunk.boundingBox.max.toArray());
  assert.equal(proposedTrunk.attributes.position.count, currentTrunk.attributes.position.count);
  assert.equal(proposedTrunk.index.count, currentTrunk.index.count);
  const normals = forest.geometry.attributes.normal; let horizontalCards = 0, verticalCards = 0;
  for (let i = 0; i < normals.count; i += 4) {
    const up = Math.abs(normals.getY(i)); if (up > .99) horizontalCards++; if (up < .01) verticalCards++;
  }
  const treetop = { status: '只读研究，未替换生产树干', crownMaxLocalY: forest.geometry.boundingBox.max.y,
    nominalTrunkHeight: currentTrunk.parameters.height, cards: normals.count / 4, horizontalCards, verticalCards,
    originalTopRadius: currentTrunk.parameters.radiusTop, candidateTopRadius: .022,
    vertices: currentTrunk.attributes.position.count, trianglesPerTrunk: currentTrunk.index.count / 3,
    sameBoundingBox: true, sameBaseRadius: true, sameHeight: true,
    cause: '顶层枝卡缩短但主干顶仍宽；188卡片含正交水平/竖直平面，14等距层使稀疏上端易露出主干与卡片轮廓。',
    candidate: '仅把景观CylinderGeometry顶半径.055改为.022，保持底半径.14、高5.55及32分段；主树使用独立几何不改。',
    expected: '减少冠顶黑杆占比；卡片形态仍需同构建局部A/B判断，当前不宣称视觉改善。' };
  proposedTrunk.dispose(); originalForest.dispose(); originalTrunks.dispose();

  const resources = graph(), disposal = new Map();
  for (const object of [...resources.geometries, ...resources.materials, ...resources.textures, ...resources.instances]) {
    disposal.set(object, 0); object.addEventListener('dispose', () => disposal.set(object, disposal.get(object) + 1));
  }
  load('src/lib/scene/materials.ts').disposeObject(world.root);
  for (const [object, count] of disposal) assert.equal(count, 1, '完整factory当前可达资源仅释放一次: ' + object.type);
  const sourceAfter = snapshot(); assert.deepEqual(sourceAfter, sourceBefore, '审计期间生产源码未变');
  const build = JSON.parse(fs.readFileSync('docs/exploration/round10-build.json', 'utf8'));
  const matchesRecordedBuild = Object.entries(build.sourceAfter).every(([file, sha]) => sourceAfter[file] === sha);
  const recordedBuildConflicts = Object.entries(build.sourceAfter).filter(([file, sha]) => sourceAfter[file] !== sha)
    .map(([file, sha]) => ({ file, recordedBuildSha: sha, currentAuditSha: sourceAfter[file] }));
  const out = { ok: true, scope: '当前完整createLandscape真实factory一次；所有生产源码只读，无build或浏览器操作',
    sourceBefore, sourceAfter, sameSources: true, matchesRecordedRound10Build: matchesRecordedBuild,
    recordedBuildConflicts,
    integratedParent: 'world.root = ground.parent', roots: 58, productionTriangles: state.triangles,
    earlyFixtureTriangles: 446, earlyFixtureIsNotProductionEvidence: true, moves: moved, untouchedInstanceIds: unchanged,
    independentTrueTerrainSampling: true, maxFloat32HeightErrorMeters: maxHeightError,
    maxRootSupportErrorMeters: maxCenterSupportError, maxUvReconstructionErrorMeters: maxUvReconstructionError,
    allUpwardFaces: true, repeatedABStableTerrainTreesAndContact: true, collisionsUnchanged: true,
    collisionBoxCount: collision(world.root).length, colliderDigest: stable.boxes, raycastExcluded: true,
    addedMeshes: 1, addedMaterials: 1, addedGeometries: 1, addedTextures: 0, structuralDrawBatchBudget: 1,
    activeTextureObjectsInFactory: resources.textures.size, bufferBytes: bytes(cp).length + bytes(cuv).length,
    exactOnceResourceDisposal: { geometries: resources.geometries.size, materials: resources.materials.size,
      textures: resources.textures.size, instancedObjects: resources.instances.size,
      contactGeometry: disposal.get(contact.geometry), contactMaterial: disposal.get(contact.material) },
    sourceArrayDigests: stable, treetop,
    gpuScope: 'Node工厂和释放事件检查，不等同GPU释放、真实draw计数、FPS或静态视觉收益。Bm0浏览器A/B由主负责人负责。' };
  fs.writeFileSync('docs/exploration/forest-root-round10-cross-audit.json', JSON.stringify(out, null, 2) + '\n');
  console.log(JSON.stringify(out, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
