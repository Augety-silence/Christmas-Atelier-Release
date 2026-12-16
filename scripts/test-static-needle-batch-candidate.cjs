const assert = require('node:assert/strict'), fs = require('node:fs'), crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const plain = value => JSON.parse(JSON.stringify(value));
const f = Math.fround;

(async () => {
  const { load, THREE } = await createSceneLoader();
  const api = load('src/lib/scene/StaticNeedleBatchCandidate.ts'), createTree = load('src/lib/scene/tree.ts').createTree;
  const createNeedle = load('src/lib/scene/NeedleGeometry.ts').createNeedleGeometry;
  const chunk = THREE.ShaderChunk.defaultnormal_vertex;
  assert(chunk.includes('transformedNormal /= vec3( dot( im[ 0 ], im[ 0 ] ), dot( im[ 1 ], im[ 1 ] ), dot( im[ 2 ], im[ 2 ] ) );'));
  assert(chunk.includes('transformedNormal = im * transformedNormal;'));
  // 独立scalar Float32模型逐操作模拟所读r170 GLSL。不是GPU实测，FMA实现允许不同舍入。
  const gpuNormal = (matrix, normal) => {
    const dot = offset => f(f(f(matrix[offset] * matrix[offset]) + f(matrix[offset + 1] * matrix[offset + 1])) + f(matrix[offset + 2] * matrix[offset + 2]));
    const x = f(normal.x / dot(0)), y = f(normal.y / dot(4)), z = f(normal.z / dot(8));
    const component = row => f(f(f(matrix[row] * x) + f(matrix[row + 4] * y)) + f(matrix[row + 8] * z));
    return [component(0), component(1), component(2)];
  };
  const gpuPosition = (matrix, position) => [0, 1, 2].map(row => f(f(f(f(matrix[row] * position.x) + f(matrix[row + 4] * position.y)) + f(matrix[row + 8] * position.z)) + matrix[row + 12]));
  const angle = (a, b) => Math.atan2(a.clone().cross(b).length(), a.dot(b));
  const oracle = (source, geometry) => {
    const sourceIndex = source.geometry.index, srcPos = source.geometry.attributes.position, srcNormal = source.geometry.attributes.normal;
    const srcUv = source.geometry.attributes.uv, positions = geometry.attributes.position, normals = geometry.attributes.normal, colors = geometry.attributes.color;
    const referenced = [...new Set(sourceIndex.array)], matrix = new THREE.Matrix4(), linear = new THREE.Matrix3();
    const point = new THREE.Vector3(), normal = new THREE.Vector3(), expected = new THREE.Vector3(), direction = new THREE.Vector3(), stored = new THREE.Vector3();
    const worldNormal = new THREE.Matrix3().getNormalMatrix(new THREE.Matrix4().compose(new THREE.Vector3(),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(.23, -.51, .13)), new THREE.Vector3(.82, 1.21, 1.04)));
    let positionDoubleError = 0, normalDoubleError = 0, positionFloatError = 0, normalFloatError = 0, directionFloatError = 0;
    let colorError = 0, uvError = 0, trianglesChecked = 0;
    const expectedColor = new THREE.Color();
    for (let instance = 0; instance < source.count; instance++) {
      source.getMatrixAt(instance, matrix); linear.setFromMatrix4(matrix);
      const e = matrix.elements, denominator = [new THREE.Vector3(e[0], e[1], e[2]).lengthSq(), new THREE.Vector3(e[4], e[5], e[6]).lengthSq(), new THREE.Vector3(e[8], e[9], e[10]).lengthSq()];
      if (source.instanceColor) source.getColorAt(instance, expectedColor);
      for (let j = 0; j < referenced.length; j++) {
        const vertex = referenced[j], out = instance * referenced.length + j;
        point.fromBufferAttribute(srcPos, vertex); expected.copy(point).applyMatrix4(matrix); stored.fromBufferAttribute(positions, out);
        positionDoubleError = Math.max(positionDoubleError, stored.distanceTo(expected));
        positionFloatError = Math.max(positionFloatError, stored.distanceTo(direction.fromArray(gpuPosition(e, point))));
        normal.fromBufferAttribute(srcNormal, vertex);
        expected.copy(normal).divide(new THREE.Vector3(...denominator)).applyMatrix3(linear); stored.fromBufferAttribute(normals, out);
        normalDoubleError = Math.max(normalDoubleError, stored.distanceTo(expected));
        direction.fromArray(gpuNormal(e, normal)); normalFloatError = Math.max(normalFloatError, stored.distanceTo(direction));
        directionFloatError = Math.max(directionFloatError, angle(stored.applyMatrix3(worldNormal).normalize(), direction.applyMatrix3(worldNormal).normalize()));
        if (colors) colorError = Math.max(colorError, Math.abs(colors.getX(out) - expectedColor.r), Math.abs(colors.getY(out) - expectedColor.g), Math.abs(colors.getZ(out) - expectedColor.b));
        if (srcUv) uvError = Math.max(uvError, Math.abs(geometry.attributes.uv.getX(out) - srcUv.getX(vertex)), Math.abs(geometry.attributes.uv.getY(out) - srcUv.getY(vertex)));
      }
      for (let i = 0; i < 12; i++) assert.equal(geometry.index.getX(instance * 12 + i), instance * referenced.length + referenced.indexOf(sourceIndex.getX(i)), '完整保持实例顺序/三角顺序/绕序');
      trianglesChecked += 4;
    }
    assert(positionDoubleError < 4e-7); assert(normalDoubleError < 2e-6);
    assert(positionFloatError < 2e-6); assert(normalFloatError < 8e-6); assert(directionFloatError < 3e-6);
    assert.equal(colorError, 0); assert.equal(uvError, 0);
    const copy = new THREE.InstancedMesh(source.geometry.clone(), source.material, source.count);
    copy.instanceMatrix.copy(source.instanceMatrix); copy.computeBoundingSphere();
    assert(geometry.boundingSphere.center.distanceTo(copy.boundingSphere.center) < 1e-12);
    assert(Math.abs(geometry.boundingSphere.radius - copy.boundingSphere.radius) < 1e-12); copy.geometry.dispose(); copy.dispose();
    return { trianglesChecked, positionDoubleError, normalDoubleError, positionFloatError, normalFloatError, directionFloatError, colorError, uvError, sourceConservativeSphereMatched: true };
  };
  const factories = [];
  for (const compact of [false, true]) {
    const tree = createTree(compact), scene = new THREE.Scene(); scene.add(tree.root);
    const sources = [tree.needles, tree.frosted], sourceState = sources.map(source => ({
      matrixHash: hash(source.instanceMatrix.array), colorHash: source.instanceColor ? hash(source.instanceColor.array) : null,
      geometry: source.geometry, material: source.material, version: source.material.version, vertexColors: source.material.vertexColors,
      visible: source.visible, sphere: source.boundingSphere, sourceSphere: source.geometry.boundingSphere,
    }));
    const children = [...tree.root.children], originalHook = scene.onBeforeRender;
    let previousHookCalls = 0;
    scene.onBeforeRender = function() { assert.equal(this, scene); previousHookCalls++; };
    const previousHook = scene.onBeforeRender;
    const installed = api.installStaticNeedleBatchCandidate(tree, scene), stats = plain(installed.stats());
    assert(stats.bufferBytes <= 24 * 1024 * 1024); assert.equal(stats.triangles, (tree.needles.count + tree.frosted.count) * 4);
    assert.equal(tree.needles, sources[0]); assert.equal(tree.frosted, sources[1]);
    assert(sources.every(source => source.visible === false));
    assert.equal(installed.batches[0].material.vertexColors, true);
    assert.notEqual(installed.batches[0].material, tree.needles.material); assert.equal(installed.batches[1].material, tree.frosted.material);
    assert.throws(() => api.installStaticNeedleBatchCandidate(tree, scene), /已有接管/);
    const results = installed.batches.map((batch, i) => oracle(sources[i], batch.geometry));
    const buffers = installed.batches.map(batch => ({
      attributes: Object.fromEntries(Object.entries(batch.geometry.attributes).map(([name, attribute]) => [name, { identity: attribute.array, hash: hash(attribute.array), version: attribute.version }])),
      index: { identity: batch.geometry.index.array, hash: hash(batch.geometry.index.array), version: batch.geometry.index.version },
    }));
    let geometryDisposals = 0, materialDisposals = 0, sourceDisposals = 0;
    installed.batches.forEach(batch => batch.geometry.addEventListener('dispose', () => geometryDisposals++));
    installed.batches[0].material.addEventListener('dispose', () => materialDisposals++);
    sources.forEach(source => { source.geometry.addEventListener('dispose', () => sourceDisposals++); source.material.addEventListener('dispose', () => sourceDisposals++); });
    for (const opacity of [1, .98, .7, .15, .2, 1]) {
      for (const source of sources) { source.material.opacity = opacity; const transparent = opacity < .995;
        if (source.material.transparent !== transparent) { source.material.transparent = transparent; source.material.needsUpdate = true; } }
      // renderer在Scene回调后才projectObject/分类render list；该时刻材质必须已同步。
      scene.onBeforeRender.call(scene, {}, scene, new THREE.PerspectiveCamera(), null);
      installed.batches.forEach((batch, i) => { assert.equal(batch.material.opacity, sources[i].material.opacity); assert.equal(batch.material.transparent, sources[i].material.transparent); });
    }
    assert.equal(previousHookCalls, 6);
    installed.batches.forEach((batch, i) => {
      for (const [name, attribute] of Object.entries(batch.geometry.attributes)) { const saved = buffers[i].attributes[name];
        assert.equal(attribute.array, saved.identity); assert.equal(hash(attribute.array), saved.hash); assert.equal(attribute.version, saved.version); }
      assert.equal(batch.geometry.index.array, buffers[i].index.identity); assert.equal(hash(batch.geometry.index.array), buffers[i].index.hash);
      assert.equal(batch.geometry.index.version, buffers[i].index.version);
      assert.equal(hash(sources[i].instanceMatrix.array), sourceState[i].matrixHash);
      assert.equal(sources[i].geometry, sourceState[i].geometry); assert.equal(sources[i].material, sourceState[i].material);
      assert.equal(sources[i].material.vertexColors, sourceState[i].vertexColors);
      assert.equal(sources[i].boundingSphere, sourceState[i].sphere); assert.equal(sources[i].geometry.boundingSphere, sourceState[i].sourceSphere);
      if (sources[i].instanceColor) assert.equal(hash(sources[i].instanceColor.array), sourceState[i].colorHash);
    });
    const sourceVersionsBeforeDisposal = sources.map(source => source.material.version);
    const disposal = plain(installed.dispose()); installed.dispose();
    assert.equal(disposal.restored, true); assert.equal(geometryDisposals, 2); assert.equal(materialDisposals, 1); assert.equal(sourceDisposals, 0);
    assert.equal(scene.onBeforeRender, previousHook); assert.deepEqual(tree.root.children, children);
    assert(sources.every((source, i) => source.visible === sourceState[i].visible && source.material.version === sourceVersionsBeforeDisposal[i]));
    assert.throws(() => installed.sync(), /已撤销/);
    scene.onBeforeRender = originalHook;
    factories.push({ compact, stats, geometryOracle: results, normalFloat32ModelIsNotGpu: true, dynamicOpacityAndTransparencyBeforeRenderList: true,
      originalAttributesAndMaterialFlagsUnchanged: true, noPerFrameBufferUpload: true, disposal });
    tree.root.traverse(object => { object.geometry?.dispose(); if (object.material) for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.dispose(); });
  }

  const tiny = () => {
    const root = new THREE.Group(), material = new THREE.MeshStandardMaterial(), needles = new THREE.InstancedMesh(createNeedle(.009), material, 3);
    const frosted = new THREE.InstancedMesh(createNeedle(.01), new THREE.MeshStandardMaterial(), 2);
    const matrix = new THREE.Matrix4(), color = new THREE.Color(.2, .4, .3);
    for (let i = 0; i < 3; i++) { matrix.compose(new THREE.Vector3(i * .2, 1 + i * .1, -.3),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(.5, -.2, i * .7)), new THREE.Vector3(1, .09 + i * .05, 1));
      needles.setMatrixAt(i, matrix); needles.setColorAt(i, color); if (i < 2) frosted.setMatrixAt(i, matrix); }
    root.add(needles, frosted); const scene = new THREE.Scene(); scene.add(root); return { tree: { root, needles, frosted }, scene };
  };
  // 剪切负例：r170的columnLength²近似与通用inverse-transpose不同，必须保留真实shader行为。
  const shear = tiny(), shearMatrix = new THREE.Matrix4().set(1, .35, .12, 0, .08, .15, -.09, 1, .07, .02, .92, 0, 0, 0, 0, 1);
  shear.tree.needles.setMatrixAt(0, shearMatrix);
  const shearBatch = api.bakeStaticNeedleGeometry(shear.tree.needles), refs = [...new Set(shear.tree.needles.geometry.index.array)];
  shear.tree.needles.getMatrixAt(0, shearMatrix);
  const inverseTranspose = new THREE.Matrix3().getNormalMatrix(shearMatrix), input = new THREE.Vector3(), actual = new THREE.Vector3();
  let wrongNormalAngle = 0, shaderNormalAngle = 0;
  for (let i = 0; i < refs.length; i++) {
    input.fromBufferAttribute(shear.tree.needles.geometry.attributes.normal, refs[i]); actual.fromBufferAttribute(shearBatch.geometry.attributes.normal, i).normalize();
    wrongNormalAngle = Math.max(wrongNormalAngle, angle(actual, input.clone().applyMatrix3(inverseTranspose).normalize()));
    shaderNormalAngle = Math.max(shaderNormalAngle, angle(actual, new THREE.Vector3().fromArray(gpuNormal(shearMatrix.elements, input)).normalize()));
  }
  assert(wrongNormalAngle > .1); assert(shaderNormalAngle < 1e-6); shearBatch.geometry.dispose();
  const exceptional = [];
  {
    const { tree, scene } = tiny(), original = scene.onBeforeRender;
    scene.onBeforeRender = () => { throw new Error('injected-existing-scene-hook'); };
    const expected = scene.onBeforeRender, candidate = api.installStaticNeedleBatchCandidate(tree, scene);
    try { assert.throws(() => scene.onBeforeRender.call(scene, {}, scene, {}, null), /injected/); }
    finally { candidate.dispose(); }
    assert.equal(scene.onBeforeRender, expected); assert(tree.needles.visible && tree.frosted.visible); scene.onBeforeRender = original;
    exceptional.push({ case: 'render-hook-failure-finally', restored: true });
  }
  {
    const { tree, scene } = tiny(), candidate = api.installStaticNeedleBatchCandidate(tree, scene), outside = () => 'outside';
    scene.onBeforeRender = outside; tree.root.add(new THREE.Group()); const last = tree.root.children.at(-1);
    const result = plain(candidate.dispose()); assert.equal(result.restored, false); assert.equal(scene.onBeforeRender, outside);
    assert.equal(tree.root.children.at(-1), last); assert(tree.needles.visible && tree.frosted.visible);
    exceptional.push({ case: 'external-hook-and-root-child', preserved: true, result });
  }
  {
    const { tree, scene } = tiny(), candidate = api.installStaticNeedleBatchCandidate(tree, scene);
    tree.needles.instanceMatrix.needsUpdate = true; assert.throws(() => candidate.sync(), /所有权改变/); candidate.dispose();
    exceptional.push({ case: 'dynamic-instance-refused', restored: true });
  }
  {
    const { tree, scene } = tiny(), previous = scene.onBeforeRender, originalChildren = [...tree.root.children];
    Object.defineProperty(scene, 'onBeforeRender', { value: previous, writable: false, configurable: true });
    assert.throws(() => api.installStaticNeedleBatchCandidate(tree, scene));
    assert.equal(scene.onBeforeRender, previous); assert.deepEqual(tree.root.children, originalChildren); assert(tree.needles.visible && tree.frosted.visible);
    assert.equal(Object.getOwnPropertySymbols(tree.root).length, 0); assert.equal(Object.getOwnPropertySymbols(scene).length, 0);
    exceptional.push({ case: 'setup-hook-failure', restored: true });
  }
  {
    const { tree, scene } = tiny(), previous = scene.onBeforeRender, children = [...tree.root.children];
    const originalDispose = THREE.BufferGeometry.prototype.dispose; let released = 0;
    THREE.BufferGeometry.prototype.dispose = function() { released++; return originalDispose.call(this); };
    tree.needles.material.clone = () => { throw new Error('injected-material-clone'); };
    try { assert.throws(() => api.installStaticNeedleBatchCandidate(tree, scene), /injected-material-clone/); }
    finally { THREE.BufferGeometry.prototype.dispose = originalDispose; }
    assert.equal(released, 1); assert.equal(scene.onBeforeRender, previous); assert.deepEqual(tree.root.children, children);
    assert(tree.needles.visible && tree.frosted.visible);
    exceptional.push({ case: 'clone-failure-releases-unregistered-geometry', released, restored: true });
  }
  {
    const { tree } = tiny(), originalDispose = THREE.BufferGeometry.prototype.dispose; let released = 0;
    THREE.BufferGeometry.prototype.dispose = function() { released++; return originalDispose.call(this); };
    tree.needles.getMatrixAt = () => { throw new Error('injected-sphere-read'); };
    try { assert.throws(() => api.bakeStaticNeedleGeometry(tree.needles), /injected-sphere-read/); }
    finally { THREE.BufferGeometry.prototype.dispose = originalDispose; }
    assert.equal(released, 1);
    exceptional.push({ case: 'bounds-failure-releases-baked-geometry', released, restored: true });
  }
  const negatives = [];
  for (const [name, mutate] of [
    ['invalid-matrix', tree => { tree.needles.instanceMatrix.array[0] = NaN; }],
    ['nonaffine', tree => { tree.needles.instanceMatrix.array[3] = .1; }],
    ['zero-axis', tree => { tree.needles.instanceMatrix.array.fill(0, 0, 3); }],
    ['cap6', tree => { tree.needles.geometry = createNeedle(.009, 'cap6'); }],
    ['unknown-attribute', tree => { tree.needles.geometry.setAttribute('tangent', new THREE.Float32BufferAttribute(new Float32Array(15 * 4), 4)); }],
    ['displacement', tree => { tree.needles.material.displacementMap = new THREE.Texture(); }],
    ['partial-range', tree => { tree.needles.geometry.setDrawRange(3, 9); }],
    ['oversized-count', tree => { tree.needles.count = 1000000; }],
  ]) { const { tree } = tiny(); mutate(tree); assert.throws(() => api.bakeStaticNeedleGeometry(tree.needles)); negatives.push(name); }
  const report = { ok: true, moduleSha256: hash(fs.readFileSync('src/lib/scene/StaticNeedleBatchCandidate.ts')), factories,
    oracle: '真实r170 ShaderChunk公式核对 + 独立Three Matrix4/Matrix3 double + scalar Float32运算模型；不等于实际GPU/FMA误差或视觉验收。',
    nonuniformNormalHandled: true, shearNegative: { wrongInverseTransposeAngleRadians: wrongNormalAngle, shaderModelAngleRadians: shaderNormalAngle },
    exceptional, negatives, photosAndOtherTreeObjects: '未修改tree其它引用、几何/材质或scene其它子对象；本专项未创建50照片，原生完整场景由负责人检查。',
    performanceScope: 'CPU construction耗时与新增buffer字节由当前Node报告；没有浏览器、GPU或正常rAF性能证明。', productionMounted: false };
  fs.writeFileSync('docs/exploration/static-needle-batch-candidate-qa.json', JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report));
})().catch(error => { console.error(error); process.exitCode = 1; });
