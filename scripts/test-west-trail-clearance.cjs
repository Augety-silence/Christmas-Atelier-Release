const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const { auditForestRootContact } = require('./forest-root-contact-audit.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { cameraObstacleBoxes, constrainCameraMove } = load('src/lib/scene/CameraCollision.ts');
  const after = load('src/lib/scene/landscape.ts').createLandscape();
  after.root.updateMatrixWorld(true);
  const layers = world => ['landscape-frosted-firs', 'landscape-fir-trunks'].map(name => world.root.getObjectByName(name));
  const rows = world => {
    const p = world.exploration.root.getObjectByName('exploration-two-bank-walking-trails').geometry.attributes.position;
    return Array.from({ length: 65 }, (_, row) => [0, 2, 4].map(column => new THREE.Vector3().fromBufferAttribute(p, 325 + row * 5 + column)));
  };
  const forestBoxes = world => {
    const matrix = new THREE.Matrix4(), boxes = [];
    for (const mesh of layers(world)) {
      mesh.geometry.computeBoundingBox();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        boxes.push(mesh.geometry.boundingBox.clone().applyMatrix4(matrix.clone().premultiply(mesh.matrixWorld)));
      }
    }
    return boxes;
  };
  const heights = [.9, 1.6, 2.4, 4.3];
  const verify = (world, boxes) => {
    let sweptSegments = 0;
    const route = rows(world);
    for (const height of heights) for (let lane = 0; lane < 3; lane++) {
      for (let row = 0; row < route.length; row++) {
        const point = route[row][lane].clone(); point.y += height;
        const safe = constrainCameraMove(point, point, boxes, .23);
        assert(safe.distanceTo(point) < 1e-6, `西岸雪路第${row}行/眼高${height}仍侵入冠体或实体`);
        if (!row) continue;
        const from = route[row - 1][lane].clone(); from.y += height;
        const swept = constrainCameraMove(from, point, boxes, .23);
        assert(swept.distanceTo(point) < 1e-6, `西岸雪路第${row}段连续相机扫掠被阻挡`);
        sweptSegments++;
      }
    }
    return sweptSegments;
  };
  const sweptSegments = verify(after, forestBoxes(after));
  const sourcePath = 'src/lib/scene/landscape.ts', source = fs.readFileSync(sourcePath, 'utf8');
  const call = /^\s*clearWestTrail\(forest, trunks, exploration\.root, groundHeight\);\s*$/m;
  assert(call.test(source), '负例只关闭真实局部移动调用，保留全部模型/随机序列');
  const previousSource = source.replace(call, '');
  const previousExports = {}, noise = await import('three/examples/jsm/math/ImprovedNoise.js');
  vm.runInNewContext(ts.transpileModule(previousSource, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
    exports: previousExports, Float32Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Uint8ClampedArray,
    require: name => name === 'three' ? THREE : name.endsWith('/ImprovedNoise.js') ? noise :
      load(path.resolve(path.dirname(sourcePath), name + '.ts')),
  });
  const before = previousExports.createLandscape(); before.root.updateMatrixWorld(true);
  assert.throws(() => verify(before, forestBoxes(before)), /侵入冠体|扫掠被阻挡/, '原低冠侵入的同标准负例必须失败');
  assert.equal(verify(after, cameraObstacleBoxes(after.root)), sweptSegments,
    '实际完整外景cameraObstacleBoxes也保留三条西岸雪路');
  const hash = array => crypto.createHash('sha256').update(Buffer.from(array.buffer, array.byteOffset, array.byteLength)).digest('hex');
  const geometryHashes = new Map();
  const geometryHash = geometry => {
    if (!geometryHashes.has(geometry)) geometryHashes.set(geometry, Object.fromEntries([
      ...Object.entries(geometry.attributes).map(([name, attribute]) => [name, hash(attribute.array)]),
      ['index', geometry.index ? hash(geometry.index.array) : null],
    ]));
    return geometryHashes.get(geometry);
  };
  const textureDescriptor = texture => texture ? { name: texture.name, colorSpace: texture.colorSpace,
    anisotropy: texture.anisotropy, repeat: texture.repeat.toArray(), wrap: [texture.wrapS, texture.wrapT],
    filters: [texture.minFilter, texture.magFilter], image: [texture.image.width, texture.image.height],
    dataHash: texture.image.data ? hash(texture.image.data) : null } : null;
  const budget = world => {
    const geometry = new Set(), materials = new Set(), textures = new Set(); let triangles = 0, meshes = 0, lights = 0;
    world.root.traverse(object => {
      if (object.isLight) lights++;
      if (!object.isMesh) return;
      meshes++; geometry.add(object.geometry);
      triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3 * (object.isInstancedMesh ? object.count : 1);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material);
        for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
      }
    });
    return { meshes, geometries: geometry.size, materials: materials.size, textures: textures.size, lights, triangles };
  };
  const afterContact = auditForestRootContact(after, load, THREE), beforeContact = auditForestRootContact(before, load, THREE);
  assert.equal(afterContact.triangles, 442);
  assert.deepEqual({ ...budget(after), triangles: budget(after).triangles - afterContact.triangles },
    { ...budget(before), triangles: budget(before).triangles - beforeContact.triangles },
    '根影已按各自真实树位重建，其余完整外景几何/材质/贴图/灯/三角预算不变');
  const changed = [], trunkChanged = [], transformations = [], beforeLayers = layers(before), afterLayers = layers(after);
  const homes = load('src/lib/scene/exterior/Neighbourhood.ts').NEIGHBOUR_HOMES;
  for (let layer = 0; layer < 2; layer++) {
    const oldMesh = beforeLayers[layer], newMesh = afterLayers[layer];
    assert.equal(oldMesh.count, 58); assert.equal(newMesh.count, 58);
    assert.deepEqual(geometryHash(oldMesh.geometry), geometryHash(newMesh.geometry), '两共享几何全部顶点/索引字节保持');
    for (const key of ['name', 'alphaTest', 'roughness', 'side']) assert.equal(newMesh.material[key], oldMesh.material[key]);
    assert.equal(newMesh.material.color.getHex(), oldMesh.material.color.getHex());
    for (const key of ['map', 'bumpMap', 'roughnessMap']) assert.deepEqual(textureDescriptor(newMesh.material[key]), textureDescriptor(oldMesh.material[key]));
    for (let i = 0; i < 58; i++) {
      const oldRow = oldMesh.instanceMatrix.array.subarray(i * 16, i * 16 + 16);
      const newRow = newMesh.instanceMatrix.array.subarray(i * 16, i * 16 + 16);
      if (hash(oldRow) === hash(newRow)) continue;
      if (layer) trunkChanged.push(i);
      assert.deepEqual(Array.from(newRow.subarray(0, 12)), Array.from(oldRow.subarray(0, 12)), '原旋转/尺度Float32字节保持');
      assert.equal(newRow[14], oldRow[14], '局部只向西移动，不改z'); assert(newRow[12] < oldRow[12]);
      if (!layer) {
        changed.push(i);
        assert(Math.abs(newRow[13] - after.terrainHeight(newRow[12], newRow[14])) < 2e-6, '树基落在实际地形三角面');
        assert(homes.every(home => Math.hypot(newRow[12] - home.x, newRow[14] - home.z) > 5.3 * home.scale));
        assert(Math.hypot(newRow[12] - 5.6, newRow[14] + 4.8) > 5.3, '保持原住宅排除半径');
        transformations.push({ instance: i, before: Array.from(oldRow.subarray(12, 15)), after: Array.from(newRow.subarray(12, 15)),
          deltaX: newRow[12] - oldRow[12], deltaY: newRow[13] - oldRow[13] });
      }
    }
  }
  assert.deepEqual(changed, [16, 36], '仅两棵实际低冠侵入实例移动，其余56矩阵逐字节保持');
  assert.deepEqual(trunkChanged, changed, '树干层独立验证仅同两实例变化');
  for (const i of changed) {
    const oldCrown = beforeLayers[0].instanceMatrix.array.subarray(i * 16, i * 16 + 16);
    const oldTrunk = beforeLayers[1].instanceMatrix.array.subarray(i * 16, i * 16 + 16);
    const crown = afterLayers[0].instanceMatrix.array.subarray(i * 16, i * 16 + 16);
    const trunk = afterLayers[1].instanceMatrix.array.subarray(i * 16, i * 16 + 16);
    assert.equal(crown[12], trunk[12]); assert.equal(crown[14], trunk[14]);
    assert(Math.abs((trunk[13] - crown[13]) - (oldTrunk[13] - oldCrown[13])) < 1e-6, '干冠保持原垂直偏移并同移');
  }
  const oldInstances = [], newInstances = [];
  before.root.traverse(object => { if (object.isInstancedMesh && !beforeLayers.includes(object)) oldInstances.push(object); });
  after.root.traverse(object => { if (object.isInstancedMesh && !afterLayers.includes(object)) newInstances.push(object); });
  assert.equal(oldInstances.length, newInstances.length);
  for (let i = 0; i < oldInstances.length; i++) assert.equal(hash(oldInstances[i].instanceMatrix.array), hash(newInstances[i].instanceMatrix.array),
    '后续随机实例不受重排影响');
  const worldGeometry = world => {
    const descriptors = [];
    world.root.traverse(object => {
      if (object.isMesh) descriptors.push({ name: object.name,
        geometry: geometryHash(object === afterContact.mesh ? beforeContact.mesh.geometry : object.geometry), matrix: object.matrixWorld.toArray() });
    });
    return descriptors;
  };
  assert.deepEqual(worldGeometry(after), worldGeometry(before), '原地形、住宅与所有外景网格几何/物体变换保持');
  assert.deepEqual(rows(after).map(row => row.map(point => point.toArray())), rows(before).map(row => row.map(point => point.toArray())), '原西岸雪路字节保持');
  console.log(JSON.stringify({ ok: true, changed, trunkChanged, unchangedForestInstances: 56, sweptSegments,
    lanes: 3, eyeHeights: heights, oldIntrusionNegativeRejected: true, fullCameraBoxesVerified: true,
    sharedGeometriesAndBudgetPreserved: true, completeWorldGeometryPreserved: true, originalRandomSequencePreserved: true,
    budget: budget(after), rootContact: { after: afterContact.triangles, before: beforeContact.triangles, reconstructedFromEachBaseline: true },
    transformations, browserVisualAcceptance: '待主代理固定镜位确认' }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
