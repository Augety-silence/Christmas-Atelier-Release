const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const after = load('src/lib/scene/Basement.ts').createBasement();
  function measure(basement) {
    const names = ['basement-bed', 'basement-bedside-slippers', 'basement-blanket-basket',
      'basement-bedroom-acoustic-backing'];
    const hash = crypto.createHash('sha256');
    const geometries = new Set(), materials = new Set(), textures = new Set();
    let meshes = 0, triangles = 0, lights = 0;
    for (const name of names) basement.root.getObjectByName(name).traverse(object => {
      if (object.isLight) lights++;
      if (!object.isMesh) return;
      meshes++; geometries.add(object.geometry);
      hash.update(object.name + JSON.stringify([object.position.toArray(), object.quaternion.toArray(), object.scale.toArray()]));
      // 双枕滚边由下方闭合与米制采样独立验收；其余完整实体锁定本轮记录的几何指纹。
      const fixedPillowSeam = object.name === 'cushion-piped-seam' && object.parent?.name === 'basement-bed-pillow';
      for (const attribute of fixedPillowSeam ? [] :
        [object.geometry.attributes.position, object.geometry.attributes.normal, object.geometry.index])
        if (attribute) hash.update(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));
      triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material);
        for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
      }
    });
    return { meshes, geometries: geometries.size, materials: materials.size,
      textures: textures.size, lights, triangles, geometryHash: hash.digest('hex') };
  }
  // 授权的新薄裙边/被心塌落及其实际搭毯接触；固定全包指纹，不排除新增形态。
  // 来源：原始用户源码ZIP，逐字节核对记录见original-zip-material-baselines.json。
  const baseline = { meshes: 27, geometries: 27, materials: 15, textures: 9,
    lights: 0, triangles: 118804, geometryHash: '8b59117e2906eaace88af2d3d7cb4c4074830335cfcd7d97a17cb334107294a6' };
  const changed = measure(after);
  assert.deepEqual(changed, baseline, '完整指纹确认新床品造型、支撑及其余物件，所有预算保持');
  // 在真实模块中只撤销新增被心塌落，生成可移植旧形态负例；不依赖Git或补充包。
  const beddingFile = path.resolve('src/lib/scene/basement/Bedding.ts');
  let oldBedding = fs.readFileSync(beddingFile, 'utf8');
  for (const [from, to] of [
    ['(crown + folds + localGathers + settledCore + taperedGathers)', '(crown + folds + localGathers)'],
    ['0.091 + 0.48 * Math.max(0, folds) -\n      0.022 * bump(x + 0.27, 0.58) * bump(z - 0.57, 0.51)',
      '0.091 + 0.48 * Math.max(0, folds)'],
  ]) {
    assert.equal(oldBedding.split(from).length - 1, 1, '旧被心注入必须精确命中唯一新增公式');
    oldBedding = oldBedding.replace(from, to);
  }
  const negativeLoader = await createSceneLoader(), originalRead = fs.readFileSync;
  let oldCore;
  try {
    fs.readFileSync = function (file, ...args) {
      return path.resolve(String(file)) === beddingFile ? oldBedding : originalRead.call(this, file, ...args);
    };
    oldCore = negativeLoader.load('src/lib/scene/Basement.ts').createBasement();
  } finally { fs.readFileSync = originalRead; }
  const oldCoreMeasure = measure(oldCore);
  assert.deepEqual({ ...oldCoreMeasure, geometryHash: '' }, { ...baseline, geometryHash: '' },
    '旧形态负例仍须保持完全相同的资源预算');
  assert.throws(() => assert.deepEqual(oldCoreMeasure, baseline),
    { code: 'ERR_ASSERTION' }, '真实旧被心必须被同一完整造型指纹拒绝');
  const pillow = load('src/lib/scene/basement/Bedding.ts').createBedPillow(true);
  const seam = pillow.getObjectByName('cushion-piped-seam');
  const seamUV = seam.geometry.attributes.uv;
  let maxU = 0, maxV = 0;
  for (let i = 0; i < seamUV.count; i++) {
    assert(Number.isFinite(seamUV.getX(i)) && Number.isFinite(seamUV.getY(i)));
    maxU = Math.max(maxU, seamUV.getX(i)); maxV = Math.max(maxV, seamUV.getY(i));
  }
  const seamCurve = seam.geometry.parameters.path;
  assert(seamCurve.getPoint(0).distanceTo(seamCurve.getPoint(1)) < 1e-9, '双枕滚边参数端点返回原布角');
  const sp = seam.geometry.attributes.position, sc = new THREE.Vector3(), last = new THREE.Vector3();
  let seamLength = 0;
  for (let row = 0; row <= 176; row++) {
    sc.set(0, 0, 0);
    for (let radial = 0; radial < 5; radial++) sc.add(new THREE.Vector3().fromBufferAttribute(sp, row * 6 + radial));
    sc.divideScalar(5);
    if (row) seamLength += sc.distanceTo(last);
    last.copy(sc);
  }
  assert(Math.abs(maxU * .08 - seamLength) < 1e-6, '枕头滚边沿实际离散管线展开');
  assert(Math.abs(maxV * .08 - Math.PI * 2 * .0009) < 1e-8, '滚边横向按细缝周长展开');

  const slippers = after.root.getObjectByName('basement-bedside-slippers');
  let soleCount = 0;
  slippers.traverse(object => {
    if (!object.isMesh) return;
    const uv = object.geometry.attributes.uv;
    let u = 0, v = 0;
    for (let i = 0; i < uv.count; i++) {
      assert(Number.isFinite(uv.getX(i)) && Number.isFinite(uv.getY(i)));
      u = Math.max(u, uv.getX(i)); v = Math.max(v, uv.getY(i));
    }
    assert(u > 5 && u < 18 && v > 1.5 && v < 6, '拖鞋织纹按足部真实尺度展开');
    assert(object.material.map.colorSpace === THREE.SRGBColorSpace);
    assert(object.material.bumpMap.colorSpace === THREE.NoColorSpace);
    assert(object.material.bumpScale <= .0008 && object.material.roughness >= .9);
    if (Math.abs(object.scale.z - .22) < 1e-5) soleCount++;
  });
  assert.equal(soleCount, 2);

  const basket = after.root.getObjectByName('basement-blanket-basket');
  const parts = basket.children.find(object => object.isMesh);
  assert.equal(parts.userData.batchedParts, 2, '篮体与篮口保持同材质合批');
  const combinedUV = parts.geometry.attributes.uv;
  const bodyVertices = 48 * 7 * 6;
  const bodyUV = new THREE.BufferAttribute(combinedUV.array.slice(0, bodyVertices * 2), 2);
  const lipUV = new THREE.BufferAttribute(combinedUV.array.slice(bodyVertices * 2), 2);
  const max = (uv, axis) => Math.max(...Array.from({ length: uv.count }, (_, i) => axis ? uv.getY(i) : uv.getX(i)));
  assert(Math.abs(max(bodyUV, 0) * .08 - Math.PI * 2 * .325) < 1e-6, '篮体经向按真实口径展开');
  // 从合批后的实际篮体第一扇面读取内外剖面，避免以估计的高度代替展开长度。
  const p = parts.geometry.attributes.position;
  const points = new Map();
  for (let i = 0; i < 42; i++) {
    const radius = Math.hypot(p.getX(i), p.getZ(i)), y = p.getY(i);
    const key = `${radius.toFixed(6)}:${y.toFixed(6)}`;
    if (!points.has(key)) points.set(key, new THREE.Vector2(radius, y));
  }
  const profile = [...points.values()];
  assert.equal(profile.length, 8);
  const meridian = profile.reduce((sum, point, i) => i ? sum + point.distanceTo(profile[i - 1]) : 0, 0);
  assert(Math.abs(max(bodyUV, 1) * .08 - meridian) < 1e-6, '篮体纬向含内外壁真实剖面长度');
  assert(Math.abs(max(lipUV, 0) * .08 - Math.PI * 2 * .3165) < 1e-6);
  assert(Math.abs(max(lipUV, 1) * .08 - Math.PI * 2 * .009) < 1e-7);

  const { addCup } = load('src/lib/scene/basement/CozyDetails.ts');
  const a = addCup(new THREE.Group(), 0, .5, 0), b = addCup(new THREE.Group(), 0, .5, 0);
  const ceramicA = [], ceramicB = [];
  for (const [root, result] of [[a, ceramicA], [b, ceramicB]]) root.traverse(object => {
    if (object.isMesh && object.material.name === 'basement-thin-ceramic-glaze') result.push(object.material);
  });
  assert(ceramicA.length > 0); assert.equal(ceramicA.length, ceramicB.length);
  for (let i = 0; i < ceramicA.length; i++) assert.equal(ceramicA[i], ceramicB[i], '同色薄釉跨杯复用');
  const versions = new Map();
  for (const root of [pillow, slippers, basket, a, b]) root.traverse(object => {
    if (object.isMesh) for (const material of Array.isArray(object.material) ? object.material : [object.material])
      for (const texture of Object.values(material)) if (texture?.isTexture) versions.set(texture, texture.version);
  });
  for (let frame = 0; frame < 120; frame++) after.update(frame / 30);
  for (const [texture, version] of versions) assert.equal(texture.version, version, '静态织物和薄釉不重复上传');
  console.log(JSON.stringify({ result: '地下室枕头滚边、拖鞋及篮体真实织纹尺度和杯釉共享通过',
    recordedBaseline: baseline, after: changed, oldCoreMeasure, negativeControlRejected: true, seamLengthMeters: seamLength,
    basketMeridianMeters: meridian, staticTextures: versions.size }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
