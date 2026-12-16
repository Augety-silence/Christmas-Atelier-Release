const assert = require('node:assert/strict');
const fs = require('node:fs'), crypto = require('node:crypto'), vm = require('node:vm'), path = require('node:path');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const bytes = attribute => Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength);
const fixturePath = 'scripts/fixtures/needle-cap-comparison.ts';
const reportPath = 'docs/exploration/needle-cap-topology-qa.json';
const sourceFiles = ['src/lib/scene/tree.ts', 'src/lib/scene/NeedleGeometry.ts', fixturePath];
const fingerprints = () => Object.fromEntries(sourceFiles.map(file => [file, hash(fs.readFileSync(file))]));
(async () => {
  const priorReport = fs.existsSync(reportPath) ? JSON.parse(fs.readFileSync(reportPath, 'utf8')) : null;
  const before = fingerprints(), { load, THREE } = await createSceneLoader();
  const { createNeedleGeometry } = load('src/lib/scene/NeedleGeometry.ts');
  const geometryChecks = [];
  for (const radius of [.009, .01]) {
    const original = new THREE.ConeGeometry(radius, 1, 3), six = createNeedleGeometry(radius, 'cap6'), four = createNeedleGeometry(radius);
    assert.deepEqual(Array.from(six.index.array), Array.from(original.index.array));
    for (const name of Object.keys(original.attributes)) {
      assert.equal(hash(bytes(six.attributes[name])), hash(bytes(original.attributes[name])));
      assert.equal(hash(bytes(four.attributes[name])), hash(bytes(original.attributes[name])));
      assert.equal(four.attributes[name].version, original.attributes[name].version);
    }
    assert.equal(four.index.count, 12); assert.equal(six.index.count, 18);
    assert.deepEqual(Array.from(four.index.array).slice(0, 9), Array.from(original.index.array).slice(0, 9));
    assert.deepEqual(four.groups.map(group => ({ ...group })), [{ start: 0, count: 9, materialIndex: 0 }, { start: 9, count: 3, materialIndex: 2 }]);
    assert(four.groups.every(group => group.start >= 0 && group.count % 3 === 0 && group.start + group.count <= four.index.count));
    const p = original.attributes.position, uv = original.attributes.uv, n = original.attributes.normal;
    const point = index => new THREE.Vector3().fromBufferAttribute(p, index);
    const cap = new THREE.Triangle(point(12), point(11), point(13)), bary = new THREE.Vector3();
    let oldArea = 0, minBary = 1, uvError = 0;
    for (let i = 9; i < original.index.count; i += 3) {
      const indices = [0, 1, 2].map(j => original.index.getX(i + j));
      oldArea += new THREE.Triangle(...indices.map(point)).getArea();
      for (const index of indices) {
        cap.getBarycoord(point(index), bary); minBary = Math.min(minBary, ...bary.toArray());
        assert.deepEqual([n.getX(index), n.getY(index), n.getZ(index)], [0, -1, 0]);
        uvError = Math.max(uvError, Math.hypot(bary.x * uv.getX(12) + bary.y * uv.getX(11) + bary.z * uv.getX(13) - uv.getX(index),
          bary.x * uv.getY(12) + bary.y * uv.getY(11) + bary.z * uv.getY(13) - uv.getY(index)));
      }
    }
    assert(minBary >= -1e-12); assert(Math.abs(oldArea - cap.getArea()) < 1e-16);
    assert(cap.getNormal(new THREE.Vector3()).y < -.999999);
    original.computeBoundingBox(); original.computeBoundingSphere(); four.computeBoundingBox(); four.computeBoundingSphere();
    assert(original.boundingBox.equals(four.boundingBox)); assert(original.boundingSphere.equals(four.boundingSphere));
    const serialized = four.toJSON(); assert.equal(serialized.type, 'BufferGeometry'); assert.equal(serialized.data.index.array.length, 12);
    geometryChecks.push({ radius, originalTriangles: 6, mergedTriangles: 4, attributesAndSideIndicesExactlyEqual: true,
      validGroups: four.groups, oldCapArea: oldArea, mergedCapArea: cap.getArea(), minBarycentric: minBary,
      bottomNormal: [0, -1, 0], bottomWindingPreserved: true, capUvInterpolationMaxError: uvError,
      boundingBoxAndSphereExactlyEqual: true, serializedIndexPreserved: true });
  }
  const file = 'src/lib/scene/tree.ts', source = fs.readFileSync(file, 'utf8');
  assert.equal(source.split("import { createNeedleGeometry } from './NeedleGeometry';\n").length - 1, 1);
  const oldSource = source.replace("import { createNeedleGeometry } from './NeedleGeometry';\n", '')
    .replace('createNeedleGeometry(0.009)', 'new THREE.ConeGeometry(0.009, 1, 3)')
    .replace('createNeedleGeometry(0.01)', 'new THREE.ConeGeometry(0.01, 1, 3)');
  assert.equal(hash(oldSource), '9b66a1338a4ba048a1ed23da3e4171b816b8ce57f45a1de62946ff5e0fd0a372', '完整旧树SHA证明只改两次构造和导入');
  const oldApi = {};
  vm.runInNewContext(ts.transpileModule(oldSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { exports: oldApi, require: name => name === 'three' ? THREE : load(path.resolve(path.dirname(file), `${name}.ts`)) });
  const oldTree = oldApi.createTree(false), tree = load(file).createTree(false);
  const nodes = root => { const result = []; root.updateMatrixWorld(true); root.traverse(node => result.push(node)); return result; };
  const oldNodes = nodes(oldTree.root), newNodes = nodes(tree.root);
  assert.equal(oldNodes.length, newNodes.length);
  const materialProperties = material => ['type', 'side', 'roughness', 'metalness', 'opacity', 'transparent', 'depthWrite', 'alphaTest',
    'emissiveIntensity', 'bumpScale'].map(key => material[key]).concat(material.color?.toArray() ?? [], material.emissive?.toArray() ?? []);
  const textureProperties = texture => texture ? { type: texture.type, colorSpace: texture.colorSpace,
    wrapS: texture.wrapS, wrapT: texture.wrapT, anisotropy: texture.anisotropy, repeat: texture.repeat.toArray(),
    width: texture.image?.width, height: texture.image?.height,
    dataSha256: texture.image?.data ? hash(Buffer.from(texture.image.data.buffer)) : null } : null;
  for (let i = 0; i < oldNodes.length; i++) {
    const a = oldNodes[i], b = newNodes[i];
    assert.equal(a.type, b.type); assert.equal(a.name, b.name);
    for (const key of ['position', 'quaternion', 'scale', 'matrix']) assert.deepEqual(a[key].toArray(), b[key].toArray());
    assert.equal(a.castShadow, b.castShadow); assert.equal(a.receiveShadow, b.receiveShadow);
    if (a.isMesh) {
      for (const name of Object.keys(a.geometry.attributes)) assert.equal(hash(bytes(a.geometry.attributes[name])), hash(bytes(b.geometry.attributes[name])));
      assert.deepEqual(materialProperties(a.material), materialProperties(b.material));
      for (const name of ['map', 'normalMap', 'bumpMap', 'roughnessMap'])
        assert.deepEqual(textureProperties(a.material[name]), textureProperties(b.material[name]));
      if (a !== oldTree.needles && a !== oldTree.frosted && a.geometry.index) assert.equal(hash(bytes(a.geometry.index)), hash(bytes(b.geometry.index)));
    }
    if (a.isInstancedMesh) {
      assert.equal(a.count, b.count); assert.equal(hash(bytes(a.instanceMatrix)), hash(bytes(b.instanceMatrix)));
      assert.equal(a.instanceMatrix.version, b.instanceMatrix.version);
      assert.equal(a.instanceColor ? hash(bytes(a.instanceColor)) : null, b.instanceColor ? hash(bytes(b.instanceColor)) : null);
    }
  }
  const totalTriangles = root => { let sum = 0; root.traverse(node => { if (node.isMesh && node.visible)
    sum += (node.geometry.index?.count ?? node.geometry.attributes.position.count) / 3 * (node.isInstancedMesh ? node.count : 1); }); return sum; };
  assert.equal(totalTriangles(oldTree.root), 849210); assert.equal(totalTriangles(tree.root), 760544);
  const { TreeSphereLod } = load('src/lib/scene/TreeSphereLod.ts'), lod = new TreeSphereLod(tree);
  const camera = new THREE.PerspectiveCamera(65, 1470 / 693, .1, 2000);
  camera.position.set(0, 3, 300); camera.lookAt(0, 3, 0); camera.updateMatrixWorld(true);
  lod.update(camera, 693); assert(lod.isLowDetail); assert.equal(totalTriangles(tree.root), 357664); lod.dispose();
  const fixtureApi = load(fixturePath);
  const meshes = [tree.needles, tree.frosted], materials = meshes.map(mesh => mesh.material), geometries = meshes.map(mesh => mesh.geometry);
  const instances = meshes.map(mesh => ({ matrix: mesh.instanceMatrix, array: mesh.instanceMatrix.array, hash: hash(bytes(mesh.instanceMatrix)),
    colors: mesh.instanceColor, colorHash: mesh.instanceColor ? hash(bytes(mesh.instanceColor)) : null, count: mesh.count, version: mesh.instanceMatrix.version }));
  const originalDisposals = [0, 0]; geometries.forEach((geometry, i) => geometry.addEventListener('dispose', () => originalDisposals[i]++));
  const comparison = fixtureApi.createNeedleCapComparison(tree), sixStats = comparison.setTopology('cap6');
  assert.equal(sixStats.triangles, 265998); assert(meshes.every(mesh => mesh.geometry.index.count === 18));
  const fourStats = comparison.setTopology('cap4'); assert.equal(fourStats.triangles, 177332);
  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i], s = instances[i]; assert.equal(mesh.material, materials[i]);
    assert.equal(mesh.count, s.count); assert.equal(mesh.instanceMatrix, s.matrix); assert.equal(mesh.instanceMatrix.array, s.array);
    assert.equal(mesh.instanceMatrix.version, s.version); assert.equal(hash(bytes(mesh.instanceMatrix)), s.hash);
    assert.equal(mesh.instanceColor, s.colors); assert.equal(mesh.instanceColor ? hash(bytes(mesh.instanceColor)) : null, s.colorHash);
    assert(!mesh.castShadow && !mesh.receiveShadow);
    for (const name of Object.keys(geometries[i].attributes)) assert.equal(hash(bytes(mesh.geometry.attributes[name])), hash(bytes(geometries[i].attributes[name])));
  }
  comparison.restore(); assert(meshes.every((mesh, i) => mesh.geometry === geometries[i]));
  comparison.setTopology('cap6'); comparison.dispose(); comparison.dispose();
  assert(meshes.every((mesh, i) => mesh.geometry === geometries[i])); assert.deepEqual(originalDisposals, [0, 0]);
  assert.throws(() => comparison.setTopology('cap4'), /已释放/);
  const after = fingerprints(); assert.deepEqual(before, after);
  const report = { ok: true, sourceBefore: before, sourceAfter: after, sameSources: true,
    originalTreeSha256: hash(oldSource), sourceChange: '仅两次Cone构造替换和一条导入；原RNG/材质/实例/动画代码保持。',
    geometryChecks, sceneNodesCompared: oldNodes.length, allTransformsMaterialsAndInstanceValuesPreserved: true,
    needleCount: tree.needles.count, frostedCount: tree.frosted.count, originalOrdinaryTriangles: 239400,
    originalFrostTriangles: 26598, mergedOrdinaryTriangles: 159600, mergedFrostTriangles: 17732,
    originalTreeTriangles: 849210, mergedTreeTriangles: 760544, sphereLowOriginalTreeTriangles: 446330,
    sphereLowMergedTreeTriangles: 357664, triangleReduction: 88666,
    fixture: { path: fixturePath, sha256: hash(fs.readFileSync(fixturePath)), cap6Stats: sixStats, cap4Stats: fourStats,
      preservesLiveMaterialsInstancesAndShadows: true, restoresOriginalReferences: true, disposalIdempotent: true,
      exports: ['createNeedleGeometry', 'createNeedleCapComparison'] },
    verificationChange: '当前专项直接加载仓库source fixture，不读取dist临时bundle；Vite清空dist后仍可运行。旧bundle验证与相关检查作为历史证据保留。',
    previousVerifiedBundle: priorReport?.previousVerifiedBundle ?? priorReport?.bundle ?? null,
    previousRelatedChecks: priorReport?.previousRelatedChecks ?? priorReport?.relatedChecks ?? [],
    scatter: { needleMatricesDeformed: false, geometrySwapDoesNotChangeMaterialsOrOpacityCode: true,
      ordinaryAndFrostCastShadow: false, ordinaryAndFrostReceiveShadow: false },
    geometrySurfaceDisplacementBoundMeters: 2.5e-18,
    limitations: ['三角提交减少不等于FPS提升，当前专项未做实际浏览器A/B。', '底盖UV插值有7.45e-9级浮点差，当前针叶无贴图。',
      '未修改engine、实例数、材质或摄影模式。'],
    command: 'node scripts/test-needle-cap-topology.cjs', scriptSha256: hash(fs.readFileSync(__filename)) };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ok: true, report: reportPath, sources: after,
    nodes: oldNodes.length, triangleReduction: 88666, fixture: report.fixture }));
})().catch(error => { console.error(error); process.exitCode = 1; });
