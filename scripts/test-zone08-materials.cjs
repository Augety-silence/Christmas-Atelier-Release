const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const files = ['DessertPlatter.ts', 'HomeFood.ts', 'HomeFoodGeometry.ts'].map(name => `src/lib/scene/props/${name}`);
  const originalRead = fs.readFileSync;
  let originals;
  try {
    originals = new Map(files.map(file => [path.resolve(file), execFileSync('git', ['show', `HEAD:${file}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })]));
  } catch { originals = new Map(); }
  let before;
  try {
    fs.readFileSync = function (file, ...args) { return originals.get(path.resolve(String(file))) ?? originalRead.call(this, file, ...args); };
    if (originals.size) {
      const { load } = await createSceneLoader();
      const food = load('src/lib/scene/props/HomeFood.ts');
      before = [food.createHomeCheesecakePlate(), food.createHomeSweetSourEggs()];
    }
  } finally { fs.readFileSync = originalRead; }
  const { load, THREE } = await createSceneLoader();
  const food = load('src/lib/scene/props/HomeFood.ts');
  const after = [food.createHomeCheesecakePlate(), food.createHomeSweetSourEggs()];
  const micro = load('src/lib/scene/props/DessertPlatter.ts').homeFoodMicroSurface();
  function measure(roots) {
    const hash = crypto.createHash('sha256');
    const geometries = new Set(), materials = new Set(), textures = new Set();
    let meshes = 0, triangles = 0, lights = 0;
    for (const root of roots) root.traverse(object => {
      if (object.isLight) lights++;
      if (!object.isMesh) return;
      meshes++; geometries.add(object.geometry);
      hash.update(object.name + JSON.stringify([object.position.toArray(), object.quaternion.toArray(), object.scale.toArray()]));
      for (const attribute of [object.geometry.attributes.position, object.geometry.attributes.normal, object.geometry.attributes.color,
        object.geometry.index, object.instanceMatrix, object.instanceColor])
        if (attribute && !(object.name === 'dessert-whole-and-half-cocoa-mochi-shells' && attribute === object.geometry.attributes.color))
          hash.update(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));
      triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3 * (object.isInstancedMesh ? object.count : 1);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material);
        for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
      }
    });
    return { meshes, geometries: geometries.size, materials: materials.size, textures: textures.size,
      triangles, lights, geometryHash: hash.digest('hex') };
  }
  // 源码包排除.git；此时用已核验的独立几何基线，离线测试仍可运行。
  const baseline = before ? measure(before) : { meshes: 14, geometries: 14, materials: 7, textures: 1,
    triangles: 48750, lights: 0, geometryHash: 'a9144b7cc4da44efdb148a59839955555f0ffe7ce44a38bc4f7c64d0420111e4' };
  const changed = measure(after);
  assert.deepEqual(changed, baseline, '仅豁免获授权可可壳体颜色，全部其它食物顶点、颜色、索引、实例矩阵与预算保持');
  const cocoaColor = after[0].getObjectByName('dessert-whole-and-half-cocoa-mochi-shells').geometry.attributes.color;
  const cocoaColorHash = crypto.createHash('sha256').update(Buffer.from(cocoaColor.array.buffer,
    cocoaColor.array.byteOffset, cocoaColor.array.byteLength)).digest('hex');
  assert.equal(cocoaColorHash, '0a4fb9a512ab592ee4c3c4eff83f9dd1714fa56f4ab2d82baf158a9372a57a1d',
    '获授权可可壳体颜色仍检查精确指纹，连续性由test-package06-cocoa-continuity约束');
  assert.equal(micro.colorSpace, THREE.NoColorSpace);
  assert.equal(micro.image.width, 128); assert.equal(micro.image.height, 128);
  assert.equal(micro.image.data.byteLength, 65536);
  let rMin = 255, rMax = 0, gMin = 255, gMax = 0;
  for (let i = 0; i < micro.image.data.length; i += 4) {
    rMin = Math.min(rMin, micro.image.data[i]); rMax = Math.max(rMax, micro.image.data[i]);
    gMin = Math.min(gMin, micro.image.data[i + 1]); gMax = Math.max(gMax, micro.image.data[i + 1]);
    assert.equal(micro.image.data[i + 3], 255);
  }
  assert(rMin >= 105 && rMax <= 150 && rMax - rMin >= 30, '高度保留微粒起伏');
  assert(gMin >= 235 && gMax <= 250, '粉末粗糙度不再被高度暗部压低');
  const dessert = after[0];
  const ceramic = dessert.getObjectByName('dessert-warm-white-footed-platter');
  const soft = dessert.getObjectByName('dessert-six-mini-cheesecake-thick-ivory-centres').material;
  const powder = dessert.getObjectByName('dessert-six-mini-cheesecake-black-crumb-tops').material;
  assert(soft.roughness * gMin / 255 > .83 && soft.roughness * gMax / 255 < .89);
  assert(powder.roughness * gMin / 255 > .90 && powder.roughness * gMax / 255 < .96);
  assert(ceramic.material.roughness * gMin / 255 > .33 && ceramic.material.roughness * gMax / 255 < .36);
  assert.equal(ceramic.material.metalness, 0); assert.equal(ceramic.material.bumpMap, micro);
  const dish = after[1], kitchenPlate = dish.getObjectByName('fried-eggs-footed-serving-plate');
  assert.equal(kitchenPlate.material.bumpMap, micro); assert.equal(kitchenPlate.material.metalness, 0);
  for (const object of [ceramic, kitchenPlate, dish.getObjectByName('fried-eggs-four-batched-crisp-whites')]) {
    const p = object.geometry.attributes.position, uv = object.geometry.attributes.uv;
    assert.equal(uv.count, p.count);
    for (let i = 0; i < p.count; i++) {
      assert(Math.abs(uv.getX(i) - p.getX(i) * 48) < 1e-6);
      assert(Math.abs(uv.getY(i) - p.getZ(i) * 48) < 1e-6);
    }
  }
  const repeated = food.createHomeCheesecakePlate();
  assert.equal(repeated.getObjectByName(ceramic.name).material, ceramic.material, '多次创建共享瓷釉和唯一图');
  const version = micro.version;
  for (let frame = 0; frame < 120; frame++) {
    assert.equal(load('src/lib/scene/props/DessertPlatter.ts').homeFoodMicroSurface(), micro);
    assert.equal(micro.version, version, '静止时不重新生成或上传');
  }
  console.log(JSON.stringify({ result: '08区材质通道、物理纹理尺度、共享预算及食物几何保持通过', before: baseline, after: changed,
    microSurface: { rMin, rMax, gMin, gMax, bytes: micro.image.data.byteLength },
    effectiveRoughness: { cheesecake: [soft.roughness * gMin / 255, soft.roughness * gMax / 255],
      powder: [powder.roughness * gMin / 255, powder.roughness * gMax / 255] } }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
