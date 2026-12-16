const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

// 同尺寸新软体仅撤销UV校准，严格验证形态/法线保持；旧整体缩放继续作为织纹压缩负例。
(async () => {
  const { load, THREE } = await createSceneLoader();
  const file = path.resolve('src/lib/scene/home/SculptedSeating.ts');
  const source = fs.readFileSync(file, 'utf8');
  const { createRolledArm } = load(file);
  const rounded = await import('three/examples/jsm/geometries/RoundedBoxGeometry.js');
  const variant = text => {
    const exports = {};
    vm.runInNewContext(ts.transpileModule(text, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, { exports, require: name => name === 'three' ? THREE :
      name.includes('RoundedBoxGeometry') ? rounded : load(path.resolve(path.dirname(file), `${name}.ts`)) });
    return exports;
  };
  let uncalibratedSource = source;
  for (const statement of [
    '  fitArcGridUV(geometry, 41, meridians, (row, column) => column * meridians + row);',
    '  fitArcGridUV(seamGeometry, 65, 6, undefined, new THREE.Vector3(.91, 1, 1));',
  ]) {
    assert.equal(uncalibratedSource.split(statement).length - 1, 1, '仅撤销扶手唯一主体/包边UV校准调用');
    uncalibratedSource = uncalibratedSource.replace(statement, '');
  }
  const uncalibrated = variant(uncalibratedSource);
  const armStart = source.indexOf('export function createRolledArm(');
  const pressureStart = source.indexOf("  const positions = geometry.getAttribute('position');", armStart);
  const pressureEnd = source.indexOf('  // 卧榻的窄短扶手', pressureStart);
  assert(armStart >= 0 && pressureStart > armStart && pressureEnd > pressureStart,
    '旧形态负例仅撤销真实模块新增的纬圈分配与受压块');
  const classic = variant(source.slice(0, pressureStart) + source.slice(pressureEnd));
  const size = new THREE.Vector3(.74, .85, .76);
  const legacyScaled = createRolledArm('#9f8b74');
  legacyScaled.scale.copy(size);
  const reference = uncalibrated.createRolledArm('#9f8b74', size);
  const tailored = createRolledArm('#9f8b74', size);
  const oldShape = classic.createRolledArm('#9f8b74', size);
  legacyScaled.updateWorldMatrix(true, true);
  reference.updateWorldMatrix(true, true);
  tailored.updateWorldMatrix(true, true);
  oldShape.updateWorldMatrix(true, true);
  const metric = (mesh, report) => {
    const p = mesh.geometry.attributes.position;
    const uv = mesh.geometry.attributes.uv;
    const point = i => mesh.localToWorld(new THREE.Vector3().fromBufferAttribute(p, i));
    const edge = (a, b, axis) => {
      const actual = point(a).distanceTo(point(b));
      const mapped = Math.abs((axis === 0 ? uv.getX(b) - uv.getX(a) : uv.getY(b) - uv.getY(a)) * .08);
      report.maxErrorMeters = Math.max(report.maxErrorMeters, Math.abs(actual - mapped));
      report.edges++;
    };
    if (mesh.name === 'rolled-arm-continuous-upholstery') {
      const rows = p.count / 41;
      for (let column = 1; column <= 40; column++) for (let row = 1; row < rows; row++) {
        edge((column - 1) * rows + row, column * rows + row, 0);
        edge(column * rows + row - 1, column * rows + row, 1);
      }
    } else {
      for (let row = 1; row < 6; row++) for (let column = 1; column <= 64; column++) {
        edge(row * 65 + column - 1, row * 65 + column, 0);
        edge((row - 1) * 65 + column, row * 65 + column, 1);
      }
    }
  };
  const before = { edges: 0, maxErrorMeters: 0 };
  const after = { edges: 0, maxErrorMeters: 0 };
  const uncalibratedMetric = { edges: 0, maxErrorMeters: 0 };
  let maxPositionErrorMeters = 0;
  let maxNormalError = 0;
  let legacyPositionErrorMeters = 0;
  let legacyNormalDifference = 0;
  assert.equal(tailored.children.length, reference.children.length, '不增加网格和提交');
  for (let j = 0; j < reference.children.length; j++) {
    const old = reference.children[j];
    const next = tailored.children[j];
    const legacy = legacyScaled.children[j];
    const p = old.geometry.attributes.position;
    const q = next.geometry.attributes.position;
    assert.equal(q.count, p.count, '保留原顶点预算');
    assert.deepEqual(Array.from(next.geometry.index.array), Array.from(old.geometry.index.array), '保留拓扑');
    assert.equal(next.material, old.material, '继续复用共享织物');
    assert.deepEqual(next.position.toArray(), old.position.toArray(), 'UV校准不改变实际装配位置');
    assert.deepEqual(next.quaternion.toArray(), old.quaternion.toArray(), 'UV校准不改变实际装配朝向');
    assert.deepEqual(next.scale.toArray(), old.scale.toArray(), 'UV校准不改变实际装配尺度');
    assert.equal(next.instanceMatrix, undefined); assert.equal(old.instanceMatrix, undefined);
    const oldNormal = new THREE.Matrix3().getNormalMatrix(old.matrixWorld);
    const nextNormal = new THREE.Matrix3().getNormalMatrix(next.matrixWorld);
    const legacyNormal = new THREE.Matrix3().getNormalMatrix(legacy.matrixWorld);
    for (let i = 0; i < p.count; i++) {
      const a = old.localToWorld(new THREE.Vector3().fromBufferAttribute(p, i));
      const b = next.localToWorld(new THREE.Vector3().fromBufferAttribute(q, i));
      maxPositionErrorMeters = Math.max(maxPositionErrorMeters, a.distanceTo(b));
      const na = new THREE.Vector3().fromBufferAttribute(old.geometry.attributes.normal, i).applyMatrix3(oldNormal).normalize();
      const nb = new THREE.Vector3().fromBufferAttribute(next.geometry.attributes.normal, i).applyMatrix3(nextNormal).normalize();
      maxNormalError = Math.max(maxNormalError, na.distanceTo(nb));
      const previousPoint = legacy.localToWorld(new THREE.Vector3().fromBufferAttribute(legacy.geometry.attributes.position, i));
      const previousNormal = new THREE.Vector3().fromBufferAttribute(legacy.geometry.attributes.normal, i).applyMatrix3(legacyNormal).normalize();
      legacyPositionErrorMeters = Math.max(legacyPositionErrorMeters, previousPoint.distanceTo(b));
      legacyNormalDifference = Math.max(legacyNormalDifference, previousNormal.distanceTo(nb));
    }
    metric(legacy, before); metric(old, uncalibratedMetric); metric(next, after);
  }
  assert(maxPositionErrorMeters < 1e-6 && maxNormalError < 1e-6, '世界轮廓和光照法线仅有Float32误差');
  assert(legacyPositionErrorMeters < 1e-6, '旧整体缩放与新尺寸烘焙仍保留原世界轮廓');
  // 新软体先在真实尺寸重算法线；先平均单位法线再非均匀缩放并不与该流程交换。
  assert(legacyNormalDifference > 1e-6, '原整体缩放的法线前提确实不再适用于新软体');
  assert(before.maxErrorMeters > .005, '旧整体缩放确实使每格物理织纹偏小');
  assert(after.maxErrorMeters < 1e-6, '缩放后每条织纹经纬边维持8cm实际尺度');
  assert.throws(() => assert(uncalibratedMetric.maxErrorMeters < 1e-6), { code: 'ERR_ASSERTION' },
    '同尺寸真实软体撤销UV校准后，必须被同一1微米米制尺度检查拒绝');

  const bytes = attribute => attribute ? Buffer.from(attribute.array.buffer,
    attribute.array.byteOffset, attribute.array.byteLength) : null;
  const fingerprint = root => {
    const hash = crypto.createHash('sha256');
    root.traverse(mesh => {
      if (!mesh.isMesh) return;
      hash.update(mesh.name + JSON.stringify([mesh.position.toArray(), mesh.quaternion.toArray(), mesh.scale.toArray()]));
      for (const attribute of [mesh.geometry.attributes.position, mesh.geometry.attributes.normal,
        mesh.geometry.attributes.color, mesh.geometry.index]) if (attribute) hash.update(bytes(attribute));
    });
    return hash.digest('hex');
  };
  const settledHash = 'ba4f9fedd785aa6de4a2e3c4cff12ff7a9f1204a98d15121d25b552ff7ff23fe';
  assert.equal(fingerprint(tailored), settledHash, '固定指纹锁定实际缩短新软体的轮廓、法线、拓扑与装配');
  assert.equal(fingerprint(reference), settledHash, '仅撤销UV校准必须保持完整新软体形态指纹');
  const uvFingerprint = root => {
    const hash = crypto.createHash('sha256');
    root.traverse(mesh => { if (mesh.isMesh) hash.update(bytes(mesh.geometry.attributes.uv)); });
    return hash.digest('hex');
  };
  const settledUVHash = '4b8632428a285dbad0547342a9b9bd5487d0905f2977d1693c0df09f54612a19';
  assert.equal(uvFingerprint(tailored), settledUVHash, '新软体完整米制UV逐字节锁定');
  assert.notEqual(uvFingerprint(reference), settledUVHash, '撤销真实UV校准的负例确实改变织向数组');
  const oldShapeHash = fingerprint(oldShape);
  assert.equal(oldShapeHash, '5cc08dc03f198648f2a6b51861e0aaa175e839cd4266e7ede7151d75c16e629b',
    '真实旧胶囊精确复现已记录的同尺寸造型与装配');
  assert.throws(() => assert.equal(oldShapeHash, settledHash), { code: 'ERR_ASSERTION' },
    '真实旧胶囊必须被同一完整新受压形态指纹拒绝');
  const pressureDepth = root => {
    const hit = new THREE.Raycaster(new THREE.Vector3(0, 1, -.13 * size.z), new THREE.Vector3(0, -1, 0))
      .intersectObject(root.children[0], false)[0];
    assert(hit, '真实缩短扶手中段可命中');
    const normalizedDepth = (.15 * size.y - hit.point.y) / size.y;
    assert(normalizedDepth > .015 && normalizedDepth < .025, '真实缩放后的手肘受压还原为15至25mm母形深度');
    return normalizedDepth * size.y;
  };
  const elbowDepthMeters = pressureDepth(tailored);
  assert.throws(() => pressureDepth(oldShape), { code: 'ERR_ASSERTION', message: /15至25mm/ },
    '真实旧胶囊还必须被同一实际表面受压检查拒绝');
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  let vertices = 0;
  let triangles = 0;
  let lights = 0;
  assert.equal(oldShape.children.length, 2, '旧形态负例保留原两个网格');
  tailored.traverse(object => { if (object.isLight) lights++; });
  for (const [i, mesh] of tailored.children.entries()) {
    const original = oldShape.children[i];
    geometries.add(mesh.geometry); materials.add(mesh.material);
    for (const value of Object.values(mesh.material)) if (value?.isTexture) textures.add(value);
    vertices += mesh.geometry.attributes.position.count; triangles += mesh.geometry.index.count / 3;
    assert.equal(mesh.geometry.attributes.position.count, original.geometry.attributes.position.count, '新软体保持原顶点预算');
    assert.deepEqual(bytes(mesh.geometry.index), bytes(original.geometry.index), '新软体保持真实旧胶囊全部原索引');
    assert.deepEqual(bytes(mesh.geometry.attributes.color), bytes(original.geometry.attributes.color), '新软体保持原配色');
    assert.equal(mesh.material, original.material, '新软体不增加织物材质');
    assert.deepEqual(mesh.position.toArray(), original.position.toArray(), '新软体不改变装配落点');
    assert.deepEqual(mesh.quaternion.toArray(), original.quaternion.toArray());
    assert.deepEqual(mesh.scale.toArray(), original.scale.toArray());
    assert.equal(mesh.instanceMatrix, undefined); assert.equal(original.instanceMatrix, undefined);
    if (i === 1) for (const name of Object.keys(mesh.geometry.attributes))
      assert.deepEqual(bytes(mesh.geometry.attributes[name]), bytes(original.geometry.attributes[name]),
        '原端部包边全部位置、法线与UV保持');
  }
  assert.deepEqual({ meshes: tailored.children.length, geometries: geometries.size, materials: materials.size,
    textures: textures.size, vertices, triangles, lights },
  { meshes: 2, geometries: 2, materials: 2, textures: 4, vertices: 2112, triangles: 3920, lights: 0 },
  '缩短新软体保持全部原资源预算，不新增实例或光源');
  // 原附件当前卧榻已使用导入模型；此项严格保留程序工厂扶手的物理织纹回归。
  const chaise = load('src/lib/scene/home/SoftSeating.ts').createLazyChaise();
  chaise.updateWorldMatrix(true, true);
  const arm = chaise.getObjectByName('chaise-left-relaxing-arm');
  assert.deepEqual(arm.scale.toArray(), [1, 1, 1], '程序卧榻工厂不在校准后缩小织纹');
  const integrated = { edges: 0, maxErrorMeters: 0 };
  for (const mesh of arm.children) metric(mesh, integrated);
  assert(integrated.maxErrorMeters < 1e-6, '程序工厂接入的真实扶手保持物理尺度');
  console.log(JSON.stringify({ ok: true, scope: '保留的程序卧榻工厂，当前导入模型由modern-furniture等专项覆盖', before, after, uncalibratedMetric, integrated,
    maxPositionErrorMeters, maxNormalError, legacyPositionErrorMeters, legacyNormalDifference,
    settledHash, settledUVHash, oldShapeHash, elbowDepthMeters, negativeControlsRejected: 2,
    unchangedEndPiping: true, vertices, triangles, textures: textures.size }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
