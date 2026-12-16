const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { mergeGeometries } = await import('three/examples/jsm/utils/BufferGeometryUtils.js');
  const source = fs.readFileSync('src/lib/scene/home/HomeFurnishings.ts', 'utf8');
  const parsed = ts.createSourceFile('HomeFurnishings.ts', source, ts.ScriptTarget.Latest, true);
  const declaration = parsed.statements.find(node =>
    ts.isFunctionDeclaration(node) && node.name?.text === 'mergeTrim');
  assert(declaration, '执行真实刚性细件合批函数');
  const exports = {};
  vm.runInNewContext(ts.transpileModule(`export ${declaration.getText(parsed)}`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, THREE, mergeGeometries });
  const { mergeTrim } = exports;

  function fixture() {
    const root = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ color: '#c5baa9', roughness: 0.8 });
    for (const [index, name] of ['left', 'right'].entries()) {
      const geometry = new THREE.BoxGeometry(0.12, 0.08, 0.05);
      const mesh = new THREE.Mesh(index ? geometry.toNonIndexed() : geometry, material);
      if (index) geometry.dispose();
      mesh.name = name;
      mesh.position.set(index ? 0.2 : -0.2, 0.1 + index * 0.05, 0.03);
      mesh.rotation.y = index ? 0.3 : -0.4;
      mesh.scale.set(1.2, 0.8, 1.1);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.part = name;
      root.add(mesh);
    }
    return root;
  }

  // 材质、动画、透明排序、层掩码与不完整几何不兼容时，应完整保留原对象。
  const guards = [
    ['different material', root => { root.children[1].material = root.children[0].material.clone(); }],
    ['transparent', root => { root.children[0].material.transparent = true; }],
    ['interactive', root => { root.children[1].userData.inspectAction = 'toggle'; }],
    ['dynamic', root => { root.children[1].userData.dynamic = true; }],
    ['hidden', root => { root.children[1].visible = false; }],
    ['layers', root => { root.children[1].layers.set(1); }],
    ['render order', root => { root.children[1].renderOrder = 2; }],
    ['mirrored', root => { root.children[1].scale.x = -1; }],
    ['attribute mismatch', root => { root.children[1].geometry.deleteAttribute('uv'); }],
    ['partial range', root => { root.children[1].geometry.setDrawRange(0, 3); }],
    ['nested children', root => { root.children[1].add(new THREE.Group()); }],
  ];
  for (const [name, change] of guards) {
    const root = fixture();
    change(root);
    const before = [...root.children];
    mergeTrim(root, 'merged', ['left', 'right']);
    assert.deepEqual(root.children, before, `${name} 不发生错误合批`);
  }
  const mixed = fixture();
  const beforeBounds = new THREE.Box3().setFromObject(mixed, true);
  const originals = [...mixed.children];
  let originalDisposals = 0;
  originals.forEach(mesh => mesh.geometry.addEventListener('dispose', () => originalDisposals++));
  mergeTrim(mixed, 'merged', ['left', 'right']);
  assert.equal(mixed.children.length, 1, '兼容的不同索引格式实际合批');
  const merged = mixed.children[0];
  const afterBounds = new THREE.Box3().setFromObject(mixed, true);
  assert(beforeBounds.min.distanceTo(afterBounds.min) < 1e-7 &&
    beforeBounds.max.distanceTo(afterBounds.max) < 1e-7, '非均匀缩放与旋转后的完整轮廓保留');
  assert.equal(merged.material, originals[0].material, '共享原始材质对象');
  assert.equal(originalDisposals, 0, '不销毁可能共享的原模型几何');
  assert.equal(merged.geometry.index.count / 3, 24, '混合索引几何保留全部二十四个三角');
  assert.deepEqual(JSON.parse(JSON.stringify(merged.userData.rigidParts)), [
    { name: 'left', data: { part: 'left' }, triangleCount: 12 },
    { name: 'right', data: { part: 'right' }, triangleCount: 12 },
  ], '具名细件与元数据可追溯');

  const cabinet = load('src/lib/scene/home/HomeFurnishings.ts')
    .createGlassDisplayCabinet({ loadExternalAssets: false });
  const drone = load('src/lib/scene/props/DjiGiftDrone.ts').createDjiGiftDrone();
  const pig = load('src/lib/scene/props/PigIceCream.ts').createPigIceCream({ coneHeightScale: 2 });
  const fuji = load('src/lib/scene/props/CoupleCameras.ts').createFujiXT50();
  const cases = [
    [drone, 'drone-rigid-shell-and-four-guards'],
    [pig, 'pig-fixed-cream-trim'],
    [pig, 'pig-rosy-embroidery'],
    [pig, 'pig-dark-embroidery'],
    [pig, 'pig-white-embroidery-and-velvet'],
    [fuji, 'fuji-fixed-lens-barrel-and-baffle'],
  ];
  const evidence = [];
  for (const [original, name] of cases) {
    const displayed = cabinet.getObjectByName(name);
    assert(displayed?.isMesh, `${name} 在真实展柜中接入`);
    let vertexOffset = 0;
    let expectedTriangles = 0;
    for (const part of displayed.userData.rigidParts) {
      const raw = original.getObjectByName(part.name);
      assert(raw?.isMesh, `${part.name} 能按元数据追溯工厂的具名零件`);
      raw.updateMatrix();
      const geometry = raw.geometry.clone().applyMatrix4(raw.matrix);
      const position = geometry.getAttribute('position');
      const actual = displayed.geometry.getAttribute('position');
      for (let index = 0; index < position.count; index++) {
        const expected = new THREE.Vector3().fromBufferAttribute(position, index);
        const received = new THREE.Vector3().fromBufferAttribute(actual, index + vertexOffset);
        assert(expected.distanceTo(received) < 1e-7, `${part.name} 每个变换后顶点精确保留`);
      }
      const triangles = (geometry.index?.count ?? position.count) / 3;
      assert.equal(part.triangleCount, triangles, `${part.name} 原三角统计保留`);
      assert.deepEqual(JSON.parse(JSON.stringify(part.data)),
        JSON.parse(JSON.stringify(raw.userData)), `${part.name} 原元数据保留`);
      vertexOffset += position.count;
      expectedTriangles += triangles;
      geometry.dispose();
    }
    assert.equal(vertexOffset, displayed.geometry.getAttribute('position').count, '未增加或遗漏几何');
    assert.equal((displayed.geometry.index?.count ?? vertexOffset) / 3, expectedTriangles,
      '合批保持全部三角');
    evidence.push({ name, parts: displayed.userData.rigidParts.length, triangles: expectedTriangles });
  }
  for (const name of ['pig-hat-lid-pivot', 'pig-hat-opening-cream-dome',
    'pig-hat-diamond-ring', 'drone-three-blade-propellers', 'camera-recessed-coated-front-element'])
    assert(cabinet.getObjectByName(name), `${name} 的动态/光学接口保留`);
  const cloned = cabinet.clone(true);
  for (const [, name] of cases)
    assert.deepEqual(JSON.parse(JSON.stringify(cloned.getObjectByName(name).userData.rigidParts)),
      JSON.parse(JSON.stringify(cabinet.getObjectByName(name).userData.rigidParts)),
      '详情克隆保留原具名零件元数据');
  console.log(JSON.stringify({ passed: true, guardedCases: guards.length, evidence }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
