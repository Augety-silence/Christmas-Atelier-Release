const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const source = 'src/lib/scene/home/SculptedSeating.ts';
  const next = load(source);
  const previous = {};
  const rounded = await import('three/examples/jsm/geometries/RoundedBoxGeometry.js');
  // 原胶囊负例从真实模块中只撤销新增纬圈分配/受压，其他材料、端边与管线仍走实际代码。
  let oldSource = fs.readFileSync(source, 'utf8');
  const armStart = oldSource.indexOf('export function createRolledArm(');
  const pressureStart = oldSource.indexOf("  const positions = geometry.getAttribute('position');", armStart);
  const pressureEnd = oldSource.indexOf('  // 卧榻的窄短扶手', pressureStart);
  assert(armStart >= 0 && pressureStart > armStart && pressureEnd > pressureStart,
    '旧扶手负例必须精确命中新增几何变形块');
  oldSource = oldSource.slice(0, pressureStart) + oldSource.slice(pressureEnd);
  vm.runInNewContext(ts.transpileModule(oldSource,
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
    exports: previous,
    require: name => name === 'three' ? THREE : name.includes('RoundedBoxGeometry') ? rounded :
      name.includes('Textiles') ? load('src/lib/scene/props/Textiles.ts') : load('src/lib/scene/materials.ts'),
  });
  const arraysEqual = (actual, expected, label) => assert.deepEqual(
    Buffer.from(actual.buffer, actual.byteOffset, actual.byteLength),
    Buffer.from(expected.buffer, expected.byteOffset, expected.byteLength), label);
  const report = [];
  const fingerprint = root => {
    const hash = crypto.createHash('sha256');
    root.traverse(object => {
      if (!object.isMesh) return;
      hash.update(object.name + JSON.stringify([object.position.toArray(), object.quaternion.toArray(), object.scale.toArray()]));
      for (const attribute of [object.geometry.attributes.position, object.geometry.attributes.normal,
        object.geometry.attributes.color, object.geometry.index])
        if (attribute) hash.update(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));
    });
    return hash.digest('hex');
  };
  function verify(before, after, name) {
    const oldMeshes = [], newMeshes = [];
    before?.traverse(object => { if (object.isMesh) oldMeshes.push(object); });
    after.traverse(object => { if (object.isMesh) newMeshes.push(object); });
    assert.equal(newMeshes.length, 2, '材质细化不增加网格');
    assert.equal(fingerprint(after), name === 'hug-chair'
      ? '914c4ddbe92dc1ac73a686dbf176a4fec23da976f6da3ce515c2ef6a6ee1cee6'
      : '1acf2a95b608e6c3a4438af780cac155c73fe6292c91635b434f4c31c9421039',
    '完整指纹锁定原窝椅及新受压扶手的造型、法线、拓扑与对象变换');
    let triangles = 0;
    newMeshes.forEach((mesh, i) => {
      const old = oldMeshes[i];
      if (old) {
        if (name === 'hug-chair' || i === 1)
          arraysEqual(mesh.geometry.attributes.position.array, old.geometry.attributes.position.array, '窝椅与扶手端部包边位置保持');
        assert.deepEqual(mesh.geometry.attributes.color?.array, old.geometry.attributes.color?.array, '原织物配色保持');
        assert.deepEqual(mesh.matrix.elements, old.matrix.elements, '原软壳与包边对象变换保持');
        arraysEqual(mesh.geometry.index.array, old.geometry.index.array, '保留拓扑与接触');
        assert.equal(mesh.material, old.material, '复用已有静态织物材质');
      }
      assert.equal(mesh.material.map?.colorSpace, THREE.SRGBColorSpace);
      assert.equal(mesh.material.bumpMap?.colorSpace, THREE.NoColorSpace);
      assert.equal(mesh.material.bumpMap, mesh.material.roughnessMap);
      assert(mesh.material.roughness >= .9 && mesh.material.metalness === 0);
      triangles += mesh.geometry.index.count / 3;
    });
    report.push({ name, meshes: newMeshes.length, triangles });
    return newMeshes;
  }
  const chair = verify(previous.createHugChair(1.25, 1.4, '#a88675'),
    next.createHugChair(1.25, 1.4, '#a88675'), 'hug-chair');
  const arm = verify(previous.createRolledArm('#6c7764'), next.createRolledArm('#6c7764'), 'rolled-arm');
  function elbowPressure(mesh) {
    mesh.updateMatrixWorld(true);
    const hit = new THREE.Raycaster(new THREE.Vector3(0, 1, -0.13),
      new THREE.Vector3(0, -1, 0)).intersectObject(mesh, false)[0];
    assert(hit, '真实扶手中段有连续表面');
    const depth = 0.15 - hit.point.y;
    assert(depth > 0.015 && depth < 0.025, '扶手真实曲面应有15至25mm手肘受压');
    return depth;
  }
  const armElbowDepth = elbowPressure(arm[0]);
  assert.throws(() => elbowPressure(previous.createRolledArm('#6c7764').children[0]),
    { code: 'ERR_ASSERTION', message: /15至25mm/ }, '原等半径胶囊必须被同一真实曲面检查拒绝');
  let maxUVErrorMeters = 0;
  const edge = (mesh, from, to, axis) => {
    const p = mesh.geometry.attributes.position, uv = mesh.geometry.attributes.uv;
    const a = new THREE.Vector3().fromBufferAttribute(p, from).multiply(mesh.scale);
    const b = new THREE.Vector3().fromBufferAttribute(p, to).multiply(mesh.scale);
    const physical = a.distanceTo(b);
    const mapped = Math.abs((axis === 0 ? uv.getX(to) - uv.getX(from) : uv.getY(to) - uv.getY(from)) * .08);
    maxUVErrorMeters = Math.max(maxUVErrorMeters, Math.abs(mapped - physical));
    assert(Math.abs(mapped - physical) < 1e-6, `${mesh.name}织纹沿实际曲面边保持8cm尺度（Float32误差小于1微米）`);
    return physical;
  };
  let edges = 0, arcLength = 0;
  for (let row = 1; row <= 40; row++) for (let column = 1; column <= 64; column++) {
    edge(chair[0], row * 65 + column - 1, row * 65 + column, 0);
    edge(chair[0], (row - 1) * 65 + column, row * 65 + column, 1);
    edges += 2;
  }
  for (let column = 1; column <= 128; column++)
    arcLength += edge(chair[1], (column - 1) * 6, column * 6, 0);
  const pointCount = arm[0].geometry.attributes.position.count / 41;
  for (let row = 1; row < pointCount; row++) for (let column = 1; column <= 40; column++) {
    edge(arm[0], (column - 1) * pointCount + row, column * pointCount + row, 0);
    edge(arm[0], column * pointCount + row - 1, column * pointCount + row, 1);
    edges += 2;
  }
  for (let row = 1; row < 6; row++) for (let column = 1; column <= 64; column++) {
    edge(arm[1], row * 65 + column - 1, row * 65 + column, 0);
    edge(arm[1], (row - 1) * 65 + column, row * 65 + column, 1);
    edges += 2;
  }
  const versions = new Map();
  for (const mesh of [...chair, ...arm])
    for (const value of Object.values(mesh.material)) if (value?.isTexture) versions.set(value, value.version);
  for (let i = 0; i < 20; i++) { next.createHugChair(1.25, 1.4, '#a88675'); next.createRolledArm('#6c7764'); }
  for (const [texture, version] of versions) assert.equal(texture.version, version, '静态织物缓存命中不重复上传');
  assert(!fs.readFileSync(source, 'utf8').includes('CanvasTexture'), '此区不新增纹理生成');
  console.log(JSON.stringify({ ok: true, textures: versions.size, addedTextures: 0, unchangedChairAndArmTopology: true,
    settledArmShapeLocked: true, armElbowDepth, negativeControlRejected: true,
    physicalWeaveEdges: edges, maxUVErrorMeters, chairPipingLengthMeters: arcLength, report }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
