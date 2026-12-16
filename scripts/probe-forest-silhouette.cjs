const fs = require('node:fs'), assert = require('node:assert/strict'), crypto = require('node:crypto'), vm = require('node:vm'), ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const fileSha = path => sha(fs.readFileSync(path));
const attrSha = attribute => sha(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));
const geometrySha = geometry => Object.fromEntries(Object.entries(geometry.attributes).map(([key, attribute]) => [key, attrSha(attribute)])
  .concat(geometry.index ? [['index', attrSha(geometry.index)]] : []));
const pointKey = point => point.toArray().map(value => Math.round(value * 1e5)).join(',');
const edgeAudit = (THREE, geometry) => {
  const position = geometry.attributes.position, index = geometry.index, count = index?.count ?? position.count, edges = new Map();
  for (let i = 0; i < count; i += 3) { const keys = [0, 1, 2].map(j => pointKey(new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(i + j) : i + j)));
    for (let j = 0; j < 3; j++) { const key = [keys[j], keys[(j + 1) % 3]].sort().join('|'); edges.set(key, (edges.get(key) ?? 0) + 1); } }
  return [...edges.values()].filter(count => count < 2 || count % 2 !== 0).length;
};
const luminance = color => color.r * .2126 + color.g * .7152 + color.b * .0722;

(async () => {
  if (process.argv.includes('--browser-probe')) {
    const templatePath = 'scripts/test-forest-leader-crown-v1-probe.cjs'; let code = fs.readFileSync(templatePath, 'utf8');
    assert(code.includes('candidate.mesh.material.map.addEventListener'));
    code = code.replaceAll('ForestLeaderCrownCandidate', 'ForestSilhouetteCandidate')
      .replaceAll('createForestLeaderCrownCandidate', 'createForestSilhouetteCandidate')
      .replaceAll('forest-leader-crown-v1', 'forest-silhouette').replaceAll('atelierForestLeaderCrownV1Report', 'atelierForestSilhouetteReport')
      .replaceAll('candidate.mesh', 'candidate.branches').replaceAll('2784', '7424')
      .replace('report.candidateGeometry.totalTriangles', 'report.candidateGeometry.netAddedTriangles')
      .replace('stats.memory.textures = 43 + (resourcesResident ? 1 : 0);', 'stats.memory.textures = 43;')
      .replace('picture.textures === 44', 'picture.textures === 43')
      .replace("candidate.branches.material.map.addEventListener('dispose', () => candidateDisposed.texture++);", `candidate.stemGeometry.addEventListener('dispose', () => candidateDisposed.geometry++);
        candidate.stemMaterial.addEventListener('dispose', () => candidateDisposed.material++);`)
      .replaceAll('{ geometry: 1, material: 1, texture: 1 }', '{ geometry: 2, material: 2, texture: 0 }');
    let qa; const mockProcess = { exitCode: 0 }, errors = [];
    const qaFs = { ...fs, writeFileSync(path, data, ...args) {
      if (path === 'docs/exploration/forest-silhouette-probe-qa.json') qa = JSON.parse(data);
      else fs.writeFileSync(path, data, ...args);
    } };
    await vm.runInNewContext(code, { Buffer, require: name => name === 'node:fs' ? qaFs : require(name), process: mockProcess,
      console: { log() {}, error: value => errors.push(String(value)) } }, { filename: templatePath });
    assert.equal(mockProcess.exitCode, 0, errors.join('\n')); assert.equal(errors.length, 0); assert(qa?.ok);
    qa.templatePath = templatePath; qa.templateSha256 = fileSha(templatePath);
    const cpu = JSON.parse(fs.readFileSync('docs/exploration/forest-silhouette-cpu.json', 'utf8'));
    assert.equal(cpu.moduleSha256, fileSha('src/lib/scene/exterior/ForestSilhouetteCandidate.ts'));
    cpu.probeQa = qa; fs.writeFileSync('docs/exploration/forest-silhouette-cpu.json', JSON.stringify(cpu, null, 2) + '\n');
    console.log(JSON.stringify(qa, null, 2)); return;
  }
  const { load, THREE } = await createSceneLoader();
  const api = load('src/lib/scene/exterior/ForestSilhouetteCandidate.ts'), world = load('src/lib/scene/landscape.ts').createLandscape();
  const forest = world.root.getObjectByName('landscape-frosted-firs'), trunks = world.root.getObjectByName('landscape-fir-trunks');
  world.root.updateMatrixWorld(true);
  const collision = load('src/lib/scene/CameraCollision.ts').cameraObstacleBoxes;
  const boxes = () => collision(world.root).map(box => [box.min.toArray(), box.max.toArray()]);
  const originalBoxes = boxes(); assert.equal(originalBoxes.length, 682);
  const sources = [forest, trunks], before = sources.map(source => ({ geometry: source.geometry, material: source.material,
    geometrySha: geometrySha(source.geometry), matrix: source.instanceMatrix, matrixSha: attrSha(source.instanceMatrix), version: source.instanceMatrix.version,
    count: source.count, map: source.material.map, mapVersion: source.material.map.version, materialVersion: source.material.version,
    color: source.material.color.getHex(), flags: [source.castShadow, source.receiveShadow], children: source.children.slice() }));
  const rootChildren = world.root.children.slice(), originalObjects = []; world.root.traverse(object => originalObjects.push(object));
  const unchanged = () => sources.forEach((source, i) => { const old = before[i]; assert.equal(source.geometry, old.geometry); assert.equal(source.material, old.material);
    assert.deepEqual(geometrySha(source.geometry), old.geometrySha); assert.equal(source.instanceMatrix, old.matrix);
    assert.equal(attrSha(source.instanceMatrix), old.matrixSha); assert.equal(source.instanceMatrix.version, old.version); assert.equal(source.count, old.count);
    assert.equal(source.material.map, old.map); assert.equal(source.material.map.version, old.mapVersion); assert.equal(source.material.version, old.materialVersion);
    assert.equal(source.material.color.getHex(), old.color); assert.deepEqual([source.castShadow, source.receiveShadow], old.flags); });
  const result = api.createForestSilhouetteCandidate(forest, trunks), { stemGeometry, stemMaterial, branches, stats } = result;
  unchanged(); assert.equal(branches.parent, null); assert.equal(stats.netAddedTriangles, 7424); assert(stats.netAddedTriangles <= 8000);
  assert.equal(stats.newDraws, 1); assert.equal(stats.newTextures, 0); assert.equal(stats.newLights, 0); assert.equal(stats.perFrameUploads, 0);
  assert.equal(stemGeometry.index.count / 3, 128); assert.equal(branches.geometry.attributes.position.count / 3, 7424);
  assert.equal(branches.geometry.groups.length, 0); assert.equal(branches.material.map, null); assert.equal(branches.material.alphaTest, 0);
  assert.equal(branches.material.vertexColors, true); assert.equal(branches.userData.cameraObstacle, false);
  assert.equal(stemMaterial.map, trunks.material.map); assert.equal(stemMaterial.roughness, trunks.material.roughness);
  assert.equal(stemMaterial.onBeforeCompile, trunks.material.onBeforeCompile); assert.equal(stemMaterial.customProgramCacheKey, trunks.material.customProgramCacheKey);
  assert.equal(branches.material.onBeforeCompile, forest.material.onBeforeCompile); assert.equal(branches.material.customProgramCacheKey, forest.material.customProgramCacheKey);
  assert.equal(stemMaterial.color.getHexString(), 'a99880'); assert.equal(edgeAudit(THREE, stemGeometry), 0);
  const originalStemBounds = new THREE.Box3().setFromBufferAttribute(trunks.geometry.attributes.position);
  assert(stemGeometry.boundingBox.equals(originalStemBounds));
  const originalBottom = [], candidateBottom = new Set();
  for (let i = 0; i < stemGeometry.attributes.position.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(stemGeometry.attributes.position, i); if (Math.abs(p.y + 2.775) < .000001) candidateBottom.add(pointKey(p));
  }
  for (let i = 0; i < trunks.geometry.attributes.position.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(trunks.geometry.attributes.position, i);
    if (Math.abs(p.y + 2.775) < .000001) { assert(candidateBottom.has(pointKey(p))); originalBottom.push(p.toArray()); }
  }
  assert.equal(originalBottom.length, 98);
  const crownBounds = new THREE.Box3().setFromBufferAttribute(forest.geometry.attributes.position), matrix = new THREE.Matrix4();
  for (let tree = 0; tree < 58; tree++) {
    forest.getMatrixAt(tree, matrix); const bound = crownBounds.clone().applyMatrix4(matrix).expandByScalar(.000002);
    for (let i = tree * 384; i < (tree + 1) * 384; i++) assert(bound.containsPoint(new THREE.Vector3().fromBufferAttribute(branches.geometry.attributes.position, i)));
  }
  let maximumNormalLengthError = 0;
  for (const geometry of [stemGeometry, branches.geometry]) for (let i = 0; i < geometry.attributes.normal.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, i), n = new THREE.Vector3().fromBufferAttribute(geometry.attributes.normal, i);
    assert([...p.toArray(), ...n.toArray()].every(Number.isFinite)); maximumNormalLengthError = Math.max(maximumNormalLengthError, Math.abs(n.length() - 1));
  }
  assert(maximumNormalLengthError < 1e-6);
  const branchLevels = result.branchAudit.filter(branch => branch.instance === 36);
  assert.equal(branchLevels.length, 8); assert(branchLevels.at(-1).length < .05 && branchLevels[0].length > .3);
  for (let i = 1; i < branchLevels.length; i++) assert(branchLevels[i].length < branchLevels[i - 1].length);
  const noInteraction = new THREE.Raycaster(new THREE.Vector3(0, 10, 0), new THREE.Vector3(0, -1, 0)).intersectObject(branches);
  assert.equal(noInteraction.length, 0);
  // 用实际bark函数记录22,000笔深色条纹，并在32x32中心样本解析合成，解释材质乘色。
  const materialPath = 'src/lib/scene/materials.ts', materialText = fs.readFileSync(materialPath, 'utf8');
  const ast = ts.createSourceFile(materialPath, materialText, ts.ScriptTarget.ES2022, true);
  const surface = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'surfaceTexture'); assert(surface);
  const rects = [], ctx = { fillStyle: '', fillRect(x, y, width, height) { rects.push({ x, y, width, height, color: this.fillStyle }); } };
  const cache = new Map(), paint = vm.runInNewContext(ts.transpileModule(surface.getText(ast).replace(/^export /, ''),
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText + '\nsurfaceTexture;',
    { THREE, surfaceSources: cache, randomSource: load('src/lib/scene/materials.ts').randomSource,
      document: { createElement: () => ({ width: 512, height: 512, getContext: () => ctx }) } });
  const painted = paint('bark', 25); assert.equal(rects.length, 22001); assert.equal(rects[0].color, '#655344');
  const grid = Array.from({ length: 1024 }, () => [101, 83, 68]);
  for (const rect of rects.slice(1)) {
    const values = rect.color.match(/[\d.]+/g).map(Number), [r, g, b, alpha] = values;
    const left = Math.max(0, Math.ceil(rect.x / 16 - .5)), right = Math.min(31, Math.floor((rect.x + rect.width) / 16 - .5));
    const top = Math.max(0, Math.ceil(rect.y / 16 - .5)), bottom = Math.min(31, Math.floor((rect.y + rect.height) / 16 - .5));
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) { const rgb = grid[y * 32 + x];
      rgb[0] = rgb[0] * (1 - alpha) + r * alpha; rgb[1] = rgb[1] * (1 - alpha) + g * alpha; rgb[2] = rgb[2] * (1 - alpha) + b * alpha; }
  }
  const average = grid.reduce((sum, rgb) => sum.map((value, i) => value + rgb[i] / grid.length), [0, 0, 0]);
  const modeled = color => grid.reduce((sum, rgb) => sum + luminance(new THREE.Color().setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace).multiply(color)) / grid.length, 0);
  const sourceReflectance = modeled(trunks.material.color), candidateReflectance = modeled(stemMaterial.color);
  painted.dispose(); for (const texture of cache.values()) texture.dispose();
  assert(candidateReflectance > sourceReflectance * 2 && candidateReflectance < sourceReflectance * 5);
  const projection = [];
  for (const tree of [14, 36]) {
    const treeMatrix = new THREE.Matrix4(); trunks.getMatrixAt(tree, treeMatrix);
    const crownMatrix = new THREE.Matrix4(); forest.getMatrixAt(tree, crownMatrix);
    const center = new THREE.Vector3(0, 3.7, 0).applyMatrix4(crownMatrix).applyMatrix4(forest.matrixWorld);
    const camera = new THREE.PerspectiveCamera(43, 1470 / 695, .1, 200); camera.position.copy(center).add(new THREE.Vector3(5.5, .6, 5)); camera.lookAt(center); camera.updateMatrixWorld(true);
    const project = p => (p.clone().applyMatrix4(treeMatrix).applyMatrix4(trunks.matrixWorld).project(camera).x + 1) * 735;
    for (const [height, radius, x, z] of stats.stemProfile) {
      const originalRadius = .14 + (.055 - .14) * height / 5.55;
      const original = Array.from({ length: 64 }, (_, i) => project(new THREE.Vector3(Math.sin(i / 64 * Math.PI * 2) * originalRadius, height - 2.775, Math.cos(i / 64 * Math.PI * 2) * originalRadius)));
      const candidate = Array.from({ length: height === 0 ? 32 : 8 }, (_, i) => project(new THREE.Vector3(x + Math.sin(i / (height === 0 ? 32 : 8) * Math.PI * 2) * radius,
        height - 2.775, z + Math.cos(i / (height === 0 ? 32 : 8) * Math.PI * 2) * radius)));
      projection.push({ tree, height, sourceRadius: originalRadius, candidateRadius: radius, sourceWidthPixels: Math.max(...original) - Math.min(...original),
        candidateWidthPixels: Math.max(...candidate) - Math.min(...candidate), camera: camera.position.toArray(), target: center.toArray() });
    }
  }
  const disposed = { sourceGeometry: 0, sourceMaterial: 0, sourceTexture: 0 };
  for (const source of sources) { source.geometry.addEventListener('dispose', () => disposed.sourceGeometry++);
    source.material.addEventListener('dispose', () => disposed.sourceMaterial++); source.material.map.addEventListener('dispose', () => disposed.sourceTexture++); }
  const lifecycle = [];
  const auditResources = candidate => { const result = { stemGeometry: 0, stemMaterial: 0, branchGeometry: 0, branchMaterial: 0 };
    candidate.stemGeometry.addEventListener('dispose', () => result.stemGeometry++); candidate.stemMaterial.addEventListener('dispose', () => result.stemMaterial++);
    candidate.branches.geometry.addEventListener('dispose', () => result.branchGeometry++); candidate.branches.material.addEventListener('dispose', () => result.branchMaterial++); return result; };
  for (const mode of ['render-failure', 'third-party-geometry', 'third-party-reparent']) {
    const installed = api.installForestSilhouetteCandidate(forest, trunks), resources = auditResources(installed);
    assert.deepEqual(boxes(), originalBoxes); assert.equal(forest.count, 58); assert.equal(trunks.count, 58);
    if (mode === 'render-failure') { assert.throws(() => { try { throw new Error('injected'); } finally { installed.restore(); } }, /injected/); }
    else if (mode === 'third-party-geometry') {
      const external = new THREE.BufferGeometry(); trunks.geometry = external; assert.throws(() => installed.restore(), /第三方/);
      assert.equal(trunks.geometry, external); assert.deepEqual(resources, { stemGeometry: 0, stemMaterial: 0, branchGeometry: 0, branchMaterial: 0 });
      trunks.geometry = before[1].geometry; installed.restore(); external.dispose();
    } else {
      const external = new THREE.Group(); external.add(installed.branches); assert.throws(() => installed.restore(), /第三方/);
      assert.equal(installed.branches.parent, external); assert.throws(() => api.installForestSilhouetteCandidate(forest, trunks), /重复/);
      assert.deepEqual(resources, { stemGeometry: 0, stemMaterial: 0, branchGeometry: 0, branchMaterial: 0 });
      forest.add(installed.branches); installed.restore();
    }
    installed.restore(); assert.deepEqual(resources, { stemGeometry: 1, stemMaterial: 1, branchGeometry: 1, branchMaterial: 1 }); unchanged();
    lifecycle.push({ mode, restored: true, resources, sourcesUnchanged: true });
  }
  assert.deepEqual(disposed, { sourceGeometry: 0, sourceMaterial: 0, sourceTexture: 0 });
  assert.deepEqual(world.root.children, rootChildren); const finalObjects = []; world.root.traverse(object => finalObjects.push(object)); assert.deepEqual(finalObjects, originalObjects);
  const repeated = api.createForestSilhouetteCandidate(forest, trunks);
  assert.deepEqual(geometrySha(stemGeometry), geometrySha(repeated.stemGeometry)); assert.deepEqual(geometrySha(branches.geometry), geometrySha(repeated.branches.geometry)); repeated.dispose();
  const wrongCount = new THREE.InstancedMesh(forest.geometry, forest.material, 57); wrongCount.parent = forest.parent;
  assert.throws(() => api.createForestSilhouetteCandidate(wrongCount, trunks), /58棵/);
  const nan = new THREE.InstancedMesh(forest.geometry, forest.material, 58); nan.parent = forest.parent; nan.instanceMatrix.copy(forest.instanceMatrix); nan.instanceMatrix.array[0] = NaN;
  assert.throws(() => api.createForestSilhouetteCandidate(nan, trunks), /无效/); unchanged();
  const report = { ok: true, module: 'src/lib/scene/exterior/ForestSilhouetteCandidate.ts', moduleSha256: fileSha('src/lib/scene/exterior/ForestSilhouetteCandidate.ts'),
    productionMounted: false, sourceLandscapeSha256: fileSha('src/lib/scene/landscape.ts'), sourceMaterialsSha256: fileSha(materialPath), stats,
    observedImages: ['docs/exploration/evidence/forest-leader-crown-v1-near-leader36-baseline.jpg', 'docs/exploration/evidence/forest-leader-crown-v1-near-leader36-candidate.jpg',
      'docs/exploration/evidence/forest-leader-crown-v1-overview-baseline.jpg'].map(path => ({ path, sha256: fileSha(path), personallyViewed: true })),
    previousRejectedVisual: 'docs/exploration/forest-leader-crown-v1-independent-visual.json',
    diagnosis: { sourceTrunkHeight: 5.55, sourceTopRadius: .055, originalCrownTop: crownBounds.max.y,
      crownAboveTrunkMeters: crownBounds.max.y - 5.55, sourceCrownTrianglesPerInstance: 376,
      sourceBarkColor: before[1].material.color.getHexString(), barkBasePaint: '#655344', darkStripeRects: 22000, modeledGrid: [32, 32],
      modeledMeanTextureSrgb255: average, modeledSourceDiffuseLuminance: sourceReflectance, modeledCandidateDiffuseLuminance: candidateReflectance,
      modeledDiffuseRatio: candidateReflectance / sourceReflectance,
      observation: '原近36图中粗黑直杆贯穿冠层，v1只补梢且形成密实窄柱；几何高度已相接，亮度有材质乘色与深条纹叠加来源。',
      limit: '矩形中心点解析合成忽略Canvas抗锯齿/mip，漫反射乘色不含实际光照、雾、阴影或显示色调，不是渲染像素测量。' },
    geometry: { stemBadEdges: 0, all98SourceBottomVerticesPreserved: true, sameStemBounds: true, all58CrownBoundsContainBranches: true,
      sourceAttributesMaterialsTexturesAndMatricesUnchanged: true, originalObjectTreeUnchanged: true, maximumNormalLengthError,
      branchLevelsForTree36: branchLevels, projection, projectionLimit: '仅实际矩阵/相机投影的横截面宽度；不可称可见像素或视觉收益。' },
    collisionBoxes: 682, collisionsIdentical: true, noInteractionRayInterception: true, lifecycle, sourceResourcesDisposed: disposed, deterministic: true,
    limits: ['净新增7424tri、1draw；替换干身仍128tri/棵，不计成额外7424tri。所有候选资源仅静态创建，没有逐帧上传。',
      '0新纹理，保留原树皮贴图；克隆树皮颜色变亮不改山体、星空或光源。', '仍需正常总览与近林原生A/B；数据通过不代表树形已更自然。'] };
  result.dispose(); fs.writeFileSync('docs/exploration/forest-silhouette-cpu.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ...report, observedImages: report.observedImages.length, geometry: { ...report.geometry, projection: projection.length } }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
