const assert = require('node:assert/strict');
const fs = require('node:fs');
const { resolve } = require('node:path');
const { createHash } = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const baselineLoader = await createSceneLoader();
  async function previous(file) {
    const modulePath = resolve(file);
    let source = fs.readFileSync(modulePath, 'utf8');
    const replaceExactly = (from, to) => {
      assert.equal(source.split(from).length - 1, 1, '旧细管UV注入必须精确命中唯一原公式');
      source = source.replace(from, to);
    };
    if (file.endsWith('EntryAccessories.ts')) {
      replaceExactly('  return scaleUV(geometry, curve.getLength(), Math.PI * 2 * radius);',
        '  return geometry;');
    } else {
      replaceExactly(
        "  const textureUV = tube.getAttribute('uv');\n" +
        "  const length = curve.getLength(), circumference = Math.PI * 2 * radius;\n" +
        "  for (let i = 0; i < textureUV.count; i++)\n" +
        "    textureUV.setXY(i, textureUV.getX(i) * length / .08,\n" +
        "      textureUV.getY(i) * circumference / .08);",
        '  const length = curve.getLength(), circumference = Math.PI * 2 * radius;');
      replaceExactly('    uv.push(end * length / .08, .5 * circumference / .08);',
        '    uv.push(end, .5);');
    }
    // 只在真实模块读入时恢复默认0..1管线UV；形态/封壳/颜色/索引仍走当前实际代码。
    const originalRead = fs.readFileSync;
    try {
      fs.readFileSync = function (name, ...args) {
        return resolve(String(name)) === modulePath ? source : originalRead.call(this, name, ...args);
      };
      return baselineLoader.load(modulePath);
    } finally { fs.readFileSync = originalRead; }
  }
  const rackFile = 'src/lib/scene/props/EntryAccessories.ts';
  const scarfFile = 'src/lib/scene/gifts/KnittedScarf.ts';
  const pale = new THREE.MeshStandardMaterial(), brass = new THREE.MeshStandardMaterial();
  const oldRack = (await previous(rackFile)).createEntryAccessories(pale, brass);
  const rack = load(rackFile).createEntryAccessories(pale, brass);
  const oldScarf = (await previous(scarfFile)).createKnittedScarf();
  const scarf = load(scarfFile).createKnittedScarf();
  const textureSets = { before: new Set(), after: new Set() };
  let changedUV = 0;
  // 固定SHA保留独立审阅后的完整实体形态；旧UV基线由真实模块内存精准注入，不读Git或补充包。
  const baselineShapes = {
    // 包08最终静态restshape、封边配色及已审阅帽檐安全修复；不排除任何position/normal/color/index。
    'entry-five-accessories': 'b33cb84dcdfaf71351dd930742b67061893d762408939f3c7c45e03f8137c76f',
    'knitted-gift': '31bc9119fae8627789e6c30a786febfc49a14dfc4c60925c74205d975fa2b86d',
  };
  function shapeHash(root) {
    const hash = createHash('sha256');
    root.traverse(object => {
      if (!object.isMesh) return;
      hash.update(object.name);
      for (const name of ['position', 'normal', 'color']) {
        const array = object.geometry.attributes[name]?.array;
        if (array) hash.update(Buffer.from(array.buffer, array.byteOffset, array.byteLength));
      }
      const array = object.geometry.index?.array;
      if (array) hash.update(Buffer.from(array.buffer, array.byteOffset, array.byteLength));
      hash.update(JSON.stringify(object.matrix.elements));
    });
    return hash.digest('hex');
  }
  function verify(before, after, name) {
    const oldMeshes = [], meshes = [], initialChangedUV = changedUV;
    before.traverse(object => { if (object.isMesh) oldMeshes.push(object); });
    after.traverse(object => { if (object.isMesh) meshes.push(object); });
    assert.equal(shapeHash(after), baselineShapes[name], '独立已记录SHA确认原模型与审阅过的帽檐安全修复');
    assert.equal(shapeHash(before), baselineShapes[name], '旧UV注入不得改变已批准的任何实体属性');
    assert.equal(meshes.length, oldMeshes.length, '不增加网格');
    assert.equal(meshes.length, name === 'entry-five-accessories' ? 37 : 3);
    let triangles = 0;
    meshes.forEach((mesh, index) => {
      const old = oldMeshes[index];
      assert.equal(mesh.name, old.name);
      for (const attr of ['position', 'normal', 'color']) {
        const a = mesh.geometry.getAttribute(attr)?.array, b = old.geometry.getAttribute(attr)?.array;
        if (a) assert([...a].every(Number.isFinite), `${name}/${mesh.name}/${attr}无非有限值`);
        assert.deepEqual(a, b, `${name}/${mesh.name}保持形状法线与原配色`);
      }
      assert.deepEqual(mesh.geometry.index?.array, old.geometry.index?.array, '保留实体薄壳与封边拓扑');
      assert.deepEqual(mesh.matrix.elements, old.matrix.elements);
      const uv = mesh.geometry.getAttribute('uv').array, previousUV = old.geometry.getAttribute('uv').array;
      for (let i = 0; i < uv.length; i++) { assert(Number.isFinite(uv[i])); if (previousUV && uv[i] !== previousUV[i]) changedUV++; }
      triangles += (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3;
      for (const [label, object] of [['before', old], ['after', mesh]]) {
        if (!object) continue;
        for (const material of Array.isArray(object.material) ? object.material : [object.material])
          for (const value of Object.values(material)) if (value?.isTexture) textureSets[label].add(value);
      }
    });
    assert.equal(triangles, name === 'entry-five-accessories' ? 68784 : 32864);
    return { name, meshes: meshes.length, triangles, shapeHash: shapeHash(after), changedUV: changedUV - initialChangedUV };
  }
  function verifySelvedgeMeters(root) {
    const selvedge = root.getObjectByName('scarf-knit-rolled-selvedge');
    const uv = selvedge.geometry.getAttribute('uv');
    const circumference = .0043 * Math.PI * 2;
    assert(Math.abs((uv.getY(10) - uv.getY(0)) * .08 - circumference) < 1e-8,
      '滚边8.6mm纱管按真实周长铺纹');
    const p = selvedge.geometry.getAttribute('position');
    let length = 0;
    for (let row = 1; row <= 160; row++) {
      const center = index => {
        const value = new THREE.Vector3();
        for (let radial = 0; radial < 10; radial++) value.add(new THREE.Vector3().fromBufferAttribute(p, index * 11 + radial));
        return value.multiplyScalar(.1);
      };
      length += center(row).distanceTo(center(row - 1));
    }
    const textureLength = (uv.getX(160 * 11) - uv.getX(0)) * .08;
    assert(Math.abs(textureLength - length) < .001, '滚边约一米弧长不再压成单个tile');
    return { length, textureLength };
  }
  function verifyEntrySelvedgeMeters(root) {
    for (const name of ['entry-pastel-scarf', 'entry-black-white-scarf']) {
      const geometry = root.getObjectByName(name).getObjectByName('soft-scarf-selvedges').geometry;
      const uv = geometry.getAttribute('uv'), circumference = .0013 * Math.PI * 2;
      for (const offset of [0, 101 * 6]) assert(Math.abs((uv.getY(offset + 5) - uv.getY(offset)) * .08 - circumference) < 1e-8,
        '玄关包边2.6mm纱管按真实周长铺纹');
    }
  }
  const report = [verify(oldRack, rack, 'entry-five-accessories'), verify(oldScarf, scarf, 'knitted-gift')];
  const material = scarf.getObjectByName('scarf-continuous-thick-cloth').material;
  const shared = load('src/lib/scene/materials.ts').textileSurface('#ffffff', 'wool', true);
  assert.equal(material.map, shared.map, '羊毛颜色复用玄关已有纹理');
  assert.equal(material.bumpMap, shared.bumpMap, '羊毛微表面复用已有线性纹理');
  assert.equal(material.bumpMap, material.roughnessMap);
  assert.notEqual(material.map, material.bumpMap, '颜色与高度不可复用同一SRGB图');
  assert.equal(material.map.colorSpace, THREE.SRGBColorSpace);
  assert.equal(material.bumpMap.colorSpace, THREE.NoColorSpace);
  assert.equal(material.roughness, .91); assert.equal(material.sheen, .85);
  assert.equal(material.sheenRoughness, .78); assert.equal(material.bumpScale, .00055);
  assert(!material.transparent && material.depthWrite);
  const { length, textureLength } = verifySelvedgeMeters(scarf);
  verifyEntrySelvedgeMeters(rack);
  assert.throws(() => verifySelvedgeMeters(oldScarf), {
    code: 'ERR_ASSERTION', message: /滚边8.6mm纱管按真实周长铺纹/,
  }, '真实原针织细管UV必须被同一米制检查拒绝');
  assert.throws(() => verifyEntrySelvedgeMeters(oldRack), {
    code: 'ERR_ASSERTION', message: /玄关包边2.6mm纱管按真实周长铺纹/,
  }, '真实原玄关细管UV必须被同一米制检查拒绝');
  for (const item of rack.children.filter(object => object.userData.accessory)) {
    assert(item.userData.inspectable && item.userData.inspectFullRotation && item.userData.shellClosed);
    item.traverse(object => {
      if (!object.isMesh) return;
      const m = object.material;
      if (object.name.includes('embroidery')) {
        assert.equal(m.map.colorSpace, THREE.SRGBColorSpace); assert.equal(m.alphaTest, .10);
        assert.equal(m.depthWrite, false); assert.equal(m.polygonOffset, true);
      }
      if (object.name === 'continuous-draped-wool-two-ends') {
        assert.equal(m.side, THREE.FrontSide); assert(!m.transparent && m.depthWrite);
      }
    });
  }
  assert(changedUV > 10000, '实际细管UV已按实物尺寸修正');
  for (const item of report) assert(item.changedUV > 0, '玄关与针织细管均需有实际UV修正');
  assert(textureSets.after.size <= 12, '全分区GPU纹理不超过已记录12张基线');
  const fleece = rack.getObjectByName('entry-fleece-hat');
  const fleeceSurface = fleece.getObjectByName('soft-open-crown-with-3mm-cloth').material;
  const pile = fleeceSurface.map;
  assert.equal(fleeceSurface.color.getHexString(), '222326', '抓绒帽保留认可的黑色');
  assert.equal(pile.name, 'entry-fleece-short-pile-albedo');
  assert.equal(pile.colorSpace, THREE.SRGBColorSpace);
  assert.equal(pile.image.width, 256); assert.equal(pile.image.height, 256);
  assert.equal(pile.wrapS, THREE.RepeatWrapping); assert.equal(pile.wrapT, THREE.RepeatWrapping);
  assert.equal(pile.magFilter, THREE.LinearFilter);
  assert.equal(pile.minFilter, THREE.LinearMipmapLinearFilter); assert(pile.generateMipmaps);
  assert.equal(fleeceSurface.bumpMap,
    load('src/lib/scene/materials.ts').textileSurface('#222326', 'velvet').bumpMap,
    '保留原共享线性起伏，不新造高度图');
  assert.equal(fleeceSurface.roughnessMap, fleeceSurface.bumpMap);
  assert.equal(fleeceSurface.roughness, 1); assert.equal(fleeceSurface.specularIntensity, .15);
  assert.equal(fleeceSurface.envMapIntensity, .45); assert.equal(fleeceSurface.sheen, .20);
  assert.equal(fleeceSurface.sheenRoughness, 1); assert.equal(fleeceSurface.bumpScale, .0011);
  const shades = new Set(); let sum = 0, sumSquares = 0, min = 255, max = 0;
  const pixels = pile.image.data;
  assert.equal(pixels.length, 256 * 256 * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    const gray = pixels[i]; shades.add(gray); sum += gray; sumSquares += gray * gray;
    min = Math.min(min, gray); max = Math.max(max, gray);
    assert.equal(pixels[i + 1], gray); assert.equal(pixels[i + 2], gray);
    assert.equal(pixels[i + 3], 255, '短绒图为不透明灰度，不引入透明排序');
  }
  const mean = sum / 65536, deviation = Math.sqrt(sumSquares / 65536 - mean * mean);
  assert(min >= 200 && max <= 250 && max - min >= 30 && shades.size >= 30,
    '真实像素有温和毛簇变化，避免纯色橡胶或强噪点');
  assert(deviation > 3 && deviation < 12, '短绒颜色在小幅范围变化');
  const version = pile.version;
  const repeatedRack = load(rackFile).createEntryAccessories(pale, brass);
  repeatedRack.getObjectByName('entry-fleece-hat').traverse(object => {
    if (object.isMesh && object.material.name === 'entry-soft-fleece')
      assert.equal(object.material.map, pile, '帽面、里衬、缝线与重复创建共享一个静态短绒图');
  });
  assert.equal(pile.version, version, '重复创建不重新生成或请求上传短绒图');
  console.log(JSON.stringify({ result: '09材质色域、共享、原造型/原Logo、薄壳排序和纱管尺度通过',
    report, changedUV, negativeControlsRejected: 2,
    texturesBefore: textureSets.before.size, texturesAfter: textureSets.after.size,
    selvedgeLength: length, selvedgeUVLength: textureLength,
    fleeceAlbedo: { width: 256, height: 256, min, max, shades: shades.size, mean, deviation,
      textureBytes: pixels.length, version } }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
