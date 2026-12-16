const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

function audit(roots) {
  const materials = new Set(), textures = new Set(), geometries = new Set();
  const hash = crypto.createHash('sha256');
  let meshes = 0, triangles = 0, lights = 0;
  for (const root of roots) root.traverse(object => {
    if (object.isLight) lights++;
    if (!object.isMesh) return;
    meshes++; geometries.add(object.geometry);
    triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3 * (object.count || 1);
    for (const key of ['position', 'normal', 'uv', 'color']) {
      const array = object.geometry.attributes[key]?.array;
      if (array) hash.update(Buffer.from(array.buffer, array.byteOffset, array.byteLength));
    }
    if (object.geometry.index) hash.update(Buffer.from(object.geometry.index.array.buffer));
    hash.update(JSON.stringify([object.position.toArray(), object.quaternion.toArray(), object.scale.toArray()]));
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    }
  });
  return { meshes, triangles, lights, geometries: geometries.size,
    materials: materials.size, textures: textures.size, geometryHash: hash.digest('hex'), materialSet: materials, textureSet: textures };
}
function publicAudit(value) {
  const { materialSet, textureSet, ...result } = value; return result;
}

(async () => {
  const { load, THREE } = await createSceneLoader();
  const cameraFile = 'src/lib/scene/props/CoupleCameras.ts';
  const cameras = load(cameraFile);
  const roots = [cameras.createSonyA7CII(), cameras.createFujiXT50()];
  const current = audit(roots);
  // 对已测量的1.5.6实体固定哈希；源码包不含.git时仍可验证，不以现行源码伪造旧版。
  const measuredBaseline = { meshes: 44, triangles: 84428, lights: 0, geometries: 44,
    materials: 36, textures: 21,
    geometryHash: '6d072ad551a480193c8c13884dd27ea6a57c7d8dd107f95e1daed6490bce7461' };
  // 固定实测基线不随提交变化，避免HEAD包含优化后再次虚构六份节省。
  const baseline = measuredBaseline;
  function verifyCameraBudget(value) {
    assert.equal(value.geometryHash, baseline.geometryHash, '已测量1.5.6完整几何字节保持');
    for (const key of ['meshes', 'triangles', 'lights', 'geometries', 'textures'])
      assert.equal(value[key], baseline[key], `${key}保持固定实测预算`);
    assert.equal(value.materials, baseline.materials - 6, '两机复用六种相同公共材质');
  }
  verifyCameraBudget(current);
  const silver = [...current.materialSet].find(material => material.name === 'brushed-silver-top-and-controls');
  assert.equal(silver.bumpMap, silver.roughnessMap);
  assert.equal(silver.bumpMap.colorSpace, THREE.NoColorSpace);
  assert.equal(silver.bumpMap.image.width, 256);
  assert(silver.bumpMap.generateMipmaps && silver.bumpMap.minFilter === THREE.LinearMipmapLinearFilter);
  const image = silver.bumpMap.image.data;
  let redMin = 255, redMax = 0, greenMin = 255, greenMax = 0;
  for (let i = 0; i < image.length; i += 4) {
    redMin = Math.min(redMin, image[i]); redMax = Math.max(redMax, image[i]);
    greenMin = Math.min(greenMin, image[i + 1]); greenMax = Math.max(greenMax, image[i + 1]);
    assert.equal(image[i + 3], 255);
  }
  assert.equal(redMin, 169); assert.equal(redMax, 197);
  assert(greenMin >= 240 && greenMax <= 248);
  assert(silver.roughness * greenMin / 255 > .40 && silver.roughness * greenMax / 255 < .43,
    '拉丝机顶保留缎面粗糙度而非镜面塑料感');
  const versions = [...current.textureSet].map(texture => texture.version);
  const names = ['brushed-silver-top-and-controls', 'pebbled-black-leather', 'black-metal-barrel',
    'polished-mount-and-hardware', 'record-and-mount-indices', 'coated-optical-glass'];
  // 在真实第二相机上复制六种公用材质，验证预算检查确实拒绝不复用的负例。
  const copies = new Map(), replaced = [];
  roots[1].traverse(mesh => {
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const next = materials.map(material => {
      if (!names.includes(material.name)) return material;
      if (!copies.has(material)) copies.set(material, material.clone());
      return copies.get(material);
    });
    if (next.some((material, i) => material !== materials[i])) {
      replaced.push([mesh, mesh.material]); mesh.material = Array.isArray(mesh.material) ? next : next[0];
    }
  });
  try {
    assert.equal(copies.size, 6, '负例覆盖第二相机实际六种公共材质');
    assert.throws(() => verifyCameraBudget(audit(roots)), /两机复用六种相同公共材质/);
  } finally {
    for (const [mesh, material] of replaced) mesh.material = material;
    for (const material of copies.values()) material.dispose();
  }
  verifyCameraBudget(audit(roots));
  const second = audit([cameras.createSonyA7CII(), cameras.createFujiXT50()]);
  for (const name of names) {
    const original = [...current.materialSet].find(material => material.name === name);
    const reused = [...second.materialSet].find(material => material.name === name);
    assert(original && original === reused, `${name}跨机/跨构建共享`);
    assert(!original.transparent && original.transmission !== 1, '相机材质不增加透明层');
  }
  assert.deepEqual([...current.textureSet].map(texture => texture.version), versions, '重复构建不上传公共纹理');
  const necklace = load('src/lib/scene/props/LucreceNecklace.ts').createLucreceNecklaceDisplay();
  const pearls = necklace.getObjectByName('lucrece-50-glass-pearls');
  assert.equal(pearls.count, 50); assert.equal(pearls.geometry.parameters.radius, .003);
  assert(pearls.visible && !pearls.material.transparent && pearls.material.opacity === 1,
    '完整珍珠是可见实体，不能因缩略图小而误判空台座');
  const globe = load('src/lib/scene/props/PoohCrystalGlobe.ts').createPoohCrystalGlobe();
  const glass = globe.getObjectByName('pooh-single-glass-shell');
  assert(glass.material.transparent && !glass.material.depthWrite && glass.material.side === THREE.FrontSide,
    '水晶罩保持单层边缘反射，不卡双层玻璃排序');
  assert(![...audit([necklace, globe]).textureSet].some(texture => texture.isRenderTargetTexture),
    '纪念物不新增屏幕折射缓存');
  console.log(JSON.stringify({ before: publicAudit(baseline), after: publicAudit(current),
    brushedHeightRange: [redMin, redMax], brushedRoughnessRange: [greenMin, greenMax],
    effectiveRoughness: [silver.roughness * greenMin / 255, silver.roughness * greenMax / 255],
    negativeControlRejected: true, pearlCount: pearls.count, newTextures: 0, repeatedCommonTextureUploads: 0 }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
