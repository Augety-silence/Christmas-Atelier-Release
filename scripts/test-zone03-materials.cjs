const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createCandle } = load('src/lib/scene/props/Candle.ts');
  const { mineralSurface } = load('src/lib/scene/materials.ts');
  const brass = createCandle();
  const second = createCandle({ burning: false });
  const ceramic = createCandle({ holder: 'ceramic' });
  const firstHolder = brass.root.getObjectByName('candle-holder');
  assert.equal(firstHolder.material, second.root.getObjectByName('candle-holder').material,
    '多个黄铜烛台共用同一静态材质');
  assert.notEqual(firstHolder.material, ceramic.root.getObjectByName('candle-holder').material);
  for (const holder of [firstHolder, ceramic.root.getObjectByName('candle-holder')]) {
    assert(holder.material.bumpMap && holder.material.roughnessMap);
    assert.equal(holder.material.bumpMap.colorSpace, THREE.NoColorSpace);
    assert(holder.material.bumpScale < .0001, '烛托只保留细微的表面起伏');
    const points = holder.geometry.attributes.position;
    const uv = holder.geometry.attributes.uv;
    assert.equal(points.count, uv.count);
    for (let i = 0; i < uv.count; i++) {
      assert(Math.abs(uv.getX(i) * .08 - points.getX(i)) < 1e-7);
      assert(Math.abs(uv.getY(i) * .08 - points.getZ(i)) < 1e-7);
    }
  }
  assert.equal(firstHolder.material.bumpMap, mineralSurface('#ffffff', 'metal').bumpMap,
    '烛台复用现有金属细纹，没有生成另一张纹理');
  const unlitWax = second.root.getObjectByName('candle-wax').material[0];
  for (let frame = 0; frame < 120; frame++) brass.update(frame / 30);
  assert.equal(unlitWax.emissiveIntensity, 0, '共用静态烛台不会串改另一支熄灭蜡烛');
  brass.setBurning(false);
  second.setBurning(true);
  assert.equal(brass.root.getObjectByName('candle-flame-pivot').visible, false);
  assert.equal(second.root.getObjectByName('candle-flame-pivot').visible, true);

  const fireplaceFile = path.resolve('src/lib/scene/fireplace.ts');
  const fireplace = load(fireplaceFile).createFireplace();
  // 唯一获授权的实体变化是炉火由3片改为5片；只在真实模块内存副本中还原旧火焰循环。
  let oldSource = fs.readFileSync(fireplaceFile, 'utf8');
  const fireStart = oldSource.indexOf("  fire.name = 'firebox-flames';");
  const fireEnd = oldSource.indexOf('  root.add(fire);', fireStart);
  assert(fireStart >= 0 && fireEnd > fireStart, '旧火焰负例精确命中真实炉火组');
  let oldFlames = oldSource.slice(fireStart, fireEnd);
  for (const [next, previous] of [
    ['for (let i = 0; i < 5; i++)', 'for (let i = 0; i < 3; i++)'],
    ['new THREE.PlaneGeometry(0.68 + (i % 3) * 0.13, 0.92 + (i % 2) * 0.22)',
      'new THREE.PlaneGeometry(1.25, 1.3)'],
    ['flame.position.set((i - 2) * 0.17, 0.69 + (i % 2) * 0.10, 0.24 + (i % 2) * 0.06);',
      'flame.position.set((i - 1) * 0.17, 0.84, 0.27);'],
    ['flame.rotation.y = (i * Math.PI) / 5;', 'flame.rotation.y = (i * Math.PI) / 3;'],
  ]) {
    assert.equal(oldFlames.split(next).length - 1, 1, '旧火焰仅还原一个已记录的几何/落点参数');
    oldFlames = oldFlames.replace(next, previous);
  }
  oldSource = oldSource.slice(0, fireStart) + oldFlames + oldSource.slice(fireEnd);
  const negativeLoader = await createSceneLoader();
  const originalRead = fs.readFileSync;
  let oldFireplace;
  try {
    fs.readFileSync = function (file, ...args) {
      return path.resolve(String(file)) === fireplaceFile ? oldSource : originalRead.call(this, file, ...args);
    };
    oldFireplace = negativeLoader.load(fireplaceFile).createFireplace();
  } finally { fs.readFileSync = originalRead; }

  // 后续已授权的羊毛袜与常青枝束分别有独立几何/承托审计。
  // 原ZIP的全区指纹继续锁定原壁炉核心，不能把新增装饰混入历史指纹。
  const approvedDecorNames = new Set(['mantel-wool-stockings', 'mantel-resting-evergreen']);
  const isApprovedDecor = object => {
    for (let node = object; node; node = node.parent) if (approvedDecorNames.has(node.name)) return true;
    return false;
  };
  const approvedDecor = { meshes: 0, triangles: 0, lights: 0 };
  fireplace.root.traverse(object => {
    if (!isApprovedDecor(object)) return;
    if (object.isLight) approvedDecor.lights++;
    if (object.isMesh) {
      approvedDecor.meshes++;
      approvedDecor.triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3 *
        (object.isInstancedMesh ? object.count : 1);
    }
  });
  assert.equal(approvedDecor.meshes, 5, '已授权四个挂袜实例批次与一个枝束批次全部保留');
  assert.equal(approvedDecor.lights, 0, '既有装饰继续不增加实时灯光');
  assert(approvedDecor.triangles < 6600, '挂袜和枝束保留各自已批准的几何预算');

  const fingerprint = root => {
    const result = crypto.createHash('sha256');
    root.traverse(object => {
      if (!object.isMesh || isApprovedDecor(object)) return;
      for (const attribute of [object.geometry.attributes.position, object.geometry.index]) {
        if (attribute) result.update(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));
      }
      if (object.instanceMatrix) result.update(Buffer.from(object.instanceMatrix.array.buffer));
    });
    return result.digest('hex');
  };
  // 基线来自原始用户源码ZIP；来源与逐字节核对见docs/exploration/original-zip-material-baselines.json。
  const newFingerprint = '55ca04906a52bc92ffdbb4102a66a28e863198055f6511dbfe73a44f9f1fa25a';
  const oldFingerprint = fingerprint(oldFireplace.root);
  assert.equal(oldFingerprint, '3b7c11aec5926d7266603682abed5018787fbfac5b1de2c4ec5bfe0522800961',
    '真实旧3片火焰仍精确复现原全区位置、索引与实例指纹');
  assert.throws(() => assert.equal(oldFingerprint, newFingerprint), { code: 'ERR_ASSERTION' },
    '同一新形态指纹必须拒绝真实旧3片火焰，不允许只放宽全区hash');

  const fixedMeshes = root => {
    const result = new Map();
    const visit = (object, key) => {
      if (object.name === 'firebox-flames' || approvedDecorNames.has(object.name)) return;
      if (object.isMesh) result.set(key, object);
      object.children.forEach((child, index) => visit(child, `${key}/${index}`));
    };
    visit(root, 'root');
    return result;
  };
  const originalMeshes = fixedMeshes(oldFireplace.root);
  const unchangedMeshes = fixedMeshes(fireplace.root);
  assert.equal(originalMeshes.size, 32); assert.equal(unchangedMeshes.size, 32);
  const arrayBytes = attribute => attribute ?
    Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength) : null;
  let unchangedInstances = 0;
  for (const [key, mesh] of unchangedMeshes) {
    const previous = originalMeshes.get(key);
    assert(previous, '每个既有非火焰实体仍处于原装配节点');
    assert.equal(mesh.name, previous.name);
    assert.deepEqual(mesh.position.toArray(), previous.position.toArray(), '其余32网格局部位置保持');
    assert.deepEqual(mesh.quaternion.toArray(), previous.quaternion.toArray(), '其余32网格朝向保持');
    assert.deepEqual(mesh.scale.toArray(), previous.scale.toArray(), '其余32网格装配尺度保持');
    for (const name of ['position', 'normal', 'color', 'uv'])
      assert.deepEqual(arrayBytes(mesh.geometry.attributes[name]), arrayBytes(previous.geometry.attributes[name]),
        `其余32网格${name}完整原始数组保持`);
    assert.deepEqual(arrayBytes(mesh.geometry.index), arrayBytes(previous.geometry.index), '其余32网格全部原索引保持');
    assert.deepEqual(arrayBytes(mesh.instanceMatrix), arrayBytes(previous.instanceMatrix), '其余32网格全部实例矩阵保持');
    if (mesh.isInstancedMesh) { assert.equal(mesh.count, previous.count); unchangedInstances += mesh.count; }
  }
  const fire = fireplace.root.getObjectByName('firebox-flames');
  const oldFire = oldFireplace.root.getObjectByName('firebox-flames');
  assert.equal(fire.children.length, 5); assert.equal(oldFire.children.length, 3);
  for (const [i, flame] of fire.children.entries()) {
    assert.equal(flame.geometry.parameters.width, 0.68 + (i % 3) * 0.13);
    assert.equal(flame.geometry.parameters.height, 0.92 + (i % 2) * 0.22);
    assert.deepEqual(flame.position.toArray(), [(i - 2) * 0.17, 0.69 + (i % 2) * 0.10, 0.24 + (i % 2) * 0.06]);
    assert.equal(flame.rotation.y, i * Math.PI / 5);
    assert.equal(flame.geometry.index.count / 3, 2, '每片火焰仍仅两个三角形');
    assert.equal(flame.material, fire.children[0].material, '5片火焰继续共享同一shader材质');
    assert.deepEqual(arrayBytes(flame.geometry.index), arrayBytes(oldFire.children[0].geometry.index),
      '火焰局部平面拓扑保持');
  }
  const oldBudget = { meshes: originalMeshes.size + oldFire.children.length,
    geometries: new Set([...originalMeshes.values(), ...oldFire.children].map(mesh => mesh.geometry)).size,
    triangles: [...originalMeshes.values(), ...oldFire.children].reduce((sum, mesh) =>
      sum + (mesh.geometry.index?.count || mesh.geometry.attributes.position.count) / 3 * (mesh.count || 1), 0) };
  assert.deepEqual(oldBudget, { meshes: 35, geometries: 35, triangles: 46952 }, '真实旧火焰保留原实体预算');
  const geometry = new Set();
  const materials = new Set();
  const textures = new Set();
  const hash = crypto.createHash('sha256');
  let meshes = 0;
  let triangles = 0;
  let lights = 0;
  fireplace.root.traverse(object => {
    if (object.isLight) lights++;
    if (!object.isMesh || isApprovedDecor(object)) return;
    meshes++;
    geometry.add(object.geometry);
    for (const attribute of [object.geometry.attributes.position, object.geometry.index]) {
      if (attribute) hash.update(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));
    }
    if (object.instanceMatrix) hash.update(Buffer.from(object.instanceMatrix.array.buffer));
    triangles += (object.geometry.index?.count || object.geometry.attributes.position.count) / 3 * (object.count || 1);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    }
  });
  assert.equal(hash.digest('hex'), newFingerprint, '完整新火焰形态及其余全部位置、索引与实例矩阵锁定');
  assert.equal(meshes, 37); assert.equal(triangles, 46956); assert.equal(lights, 1);
  assert.equal(geometry.size, 37); assert.equal(materials.size, 16); assert.equal(textures.size, 6);
  assert.equal(meshes - oldBudget.meshes, 2, '授权5片火焰仅新增两个网格');
  assert.equal(geometry.size - oldBudget.geometries, 2, '授权5片火焰仅新增两个平面几何');
  assert.equal(triangles - oldBudget.triangles, 4, '授权5片火焰仅新增四个三角形');
  const hood = fireplace.root.getObjectByName('chimney-hood');
  assert.equal(hood.material.name, 'hearth-forged-iron');
  assert.equal(hood.material.bumpMap, firstHolder.material.bumpMap);
  assert.equal(hood.material.bumpMap.colorSpace, THREE.NoColorSpace);
  assert(hood.geometry.attributes.uv && [...hood.geometry.attributes.uv.array].every(Number.isFinite));
  const versions = new Map([...textures].map(texture => [texture, texture.version]));
  for (let frame = 0; frame < 120; frame++) fireplace.update(frame / 30);
  for (const texture of textures) assert.equal(texture.version, versions.get(texture), '燃烧时不重复上传材质纹理');
  fireplace.setBurning(false); fireplace.update(4);
  assert.equal(fireplace.light.visible, false);
  assert.equal(fireplace.root.getObjectByName('firebox-flames').visible, false);
  console.log(JSON.stringify({ zone: 'hearth-and-candle', meshes, triangles, lights,
    geometries: geometry.size, materials: materials.size, textures: textures.size,
    baselineMaterials: 32, baselineTextures: 9, newGlobalTextures: 0,
    staticFrames: 120, unchangedMeshes: unchangedMeshes.size, unchangedInstances,
    oldBudget, addedMeshes: 2, addedTriangles: 4, oldFingerprint, newFingerprint, approvedDecor,
    oldFlameRejected: true, gitIndependentNegative: true,
    result: '独立燃烧、共享材质、授权5片火焰及其余32网格原位置拓扑与线性色域通过' }));
})().catch(error => { console.error(error); process.exitCode = 1; });
