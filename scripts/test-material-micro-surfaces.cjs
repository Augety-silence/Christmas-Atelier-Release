const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  // 保留实际生成的像素，验证通道值，而不是仅检查纹理属性。
  const document = {
    createElement() {
      const canvas = { width: 0, height: 0 };
      const context = new Proxy({
        createImageData(width, height) {
          return { width, height, data: new Uint8ClampedArray(width * height * 4) };
        },
        putImageData(pixels) { canvas.pixels = pixels; },
      }, { get: (target, key) => target[key] || (() => {}) });
      canvas.getContext = () => context;
      return canvas;
    },
  };
  const surfaces = {};
  const code = ts.transpileModule(fs.readFileSync('src/lib/scene/materials.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  vm.runInNewContext(code, { exports: surfaces, require: name => {
    if (name === 'three') return THREE;
    assert(['./WoodMicroSurface', './WovenSurface', './WoodAlbedo', './MineralSurfacePixels'].includes(name));
    return load(`src/lib/scene/${name.slice(2)}.ts`);
  }, document });
  const oak = surfaces.woodSurface('#bba17c', 37);
  const darkerOak = surfaces.woodSurface('#71573f', 37);
  const walnut = surfaces.woodSurface('#71573f', 948);
  assert.equal(oak.map, darkerOak.map, '同木种不同颜色共享同一GPU纹理对象');
  assert.notEqual(oak.map, walnut.map, '不同木纹种子保留不同节疤与纤维');
  assert.equal(oak.bumpMap, walnut.bumpMap, '不同木种复用静态微观导管图');
  assert.equal(oak.bumpMap, oak.roughnessMap, '起伏R与薄蜡膜G共用一张图');
  assert.notEqual(oak.map, oak.bumpMap, '木色不再直接当作高度');
  assert.equal(oak.map.colorSpace, THREE.SRGBColorSpace);
  assert.equal(oak.bumpMap.colorSpace, THREE.NoColorSpace);
  assert(oak.bumpScale <= 0.001, '木材保留小于1mm的微表面幅度');
  const pixels = oak.bumpMap.image.pixels;
  assert.equal(pixels.width, 256); assert.equal(pixels.height, 256);
  let minHeight = 255, maxHeight = 0, minRoughness = 255, maxRoughness = 0;
  for (let i = 0; i < pixels.data.length; i += 4) {
    minHeight = Math.min(minHeight, pixels.data[i]);
    maxHeight = Math.max(maxHeight, pixels.data[i]);
    minRoughness = Math.min(minRoughness, pixels.data[i + 1]);
    maxRoughness = Math.max(maxRoughness, pixels.data[i + 1]);
    assert.equal(pixels.data[i + 3], 255, '实木微表面不引入透明像素');
  }
  assert(maxHeight - minHeight > 20, '实际像素具有可读微观导管起伏');
  assert(minRoughness > 220 && maxRoughness < 245, '粗糙度保持薄蜡木面的克制范围');
  const versions = [oak.map.version, oak.bumpMap.version];
  for (let i = 0; i < 50; i++) surfaces.woodSurface('#bba17c', 37);
  assert.deepEqual([oak.map.version, oak.bumpMap.version], versions, '缓存命中不重新上传纹理');
  const fabrics = ['linen', 'wool', 'velvet'].map(style => surfaces.textileSurface('#c4b291', style));
  assert.equal(new Set(fabrics.map(m => `${m.roughness}:${m.sheen}:${m.sheenRoughness}`)).size, 3,
    '亚麻羊毛绒布具有不同反射响应');

  const textiles = load('src/lib/scene/props/Textiles.ts');
  const cushion = textiles.createCushion({ width: 0.6, height: 0.5, depth: 0.16 });
  const seam = cushion.getObjectByName('cushion-piped-seam').geometry;
  const uv = seam.getAttribute('uv'), p = seam.getAttribute('position');
  const points = [];
  for (let i = 0; i <= 128; i++) {
    const center = new THREE.Vector3();
    for (let radial = 0; radial < 8; radial++) center.add(new THREE.Vector3().fromBufferAttribute(p, i * 9 + radial));
    points.push(center.multiplyScalar(1 / 8));
  }
  const length = points.slice(1).reduce((sum, point, i) => sum + point.distanceTo(points[i]), 0);
  const mappedLength = uv.getX(128 * 9) * 0.08;
  assert(Math.abs(mappedLength - length) / length < 0.02, '滚边经线UV与实际周长使用相同8cm尺度');
  assert(Math.abs(uv.getY(8) * 0.08 - Math.PI * 2 * cushion.userData.seamRadius) < 1e-8,
    '滚边纬线UV与细管周长一致');
  console.log(JSON.stringify({ ok: true, woodHeight: [minHeight, maxHeight],
    woodRoughness: [minRoughness, maxRoughness], sharedWoodMicroTexture: true,
    fabricResponses: fabrics.map(m => ({ roughness: m.roughness, sheen: m.sheen })),
    seamLengthMeters: length, seamUVLengthMeters: mappedLength }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
