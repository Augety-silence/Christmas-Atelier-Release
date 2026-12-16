const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createSceneLoader } = require('./scene-test-loader.cjs');

const shellName = 'dessert-whole-and-half-cocoa-mochi-shells';

function measureCrown(root, THREE) {
  const shell = root.getObjectByName(shellName), p = shell.geometry.attributes.position, c = shell.geometry.attributes.color;
  const data = root.userData.food, wholes = data.items.filter(item => item.kind === 'whole-cocoa-mochi');
  const color = new THREE.Color();
  const luma = i => { color.fromBufferAttribute(c, i).convertLinearToSRGB(); return color.r * .2126 + color.g * .7152 + color.b * .0722; };
  let fanEdges = 0, ringEdges = 0, maxFanContrast = 0, maxRingGradient = 0;
  const welded = new Map();
  for (let i = 0; i < p.count; i += 3) {
    for (const whole of wholes) {
      const ids = [i, i + 1, i + 2];
      if (!ids.every(k => Math.hypot(p.getX(k) - whole.x, p.getZ(k) - whole.z) <= whole.radius + 1e-6 &&
        (p.getY(k) - data.bedY) / whole.scale[1] >= .046)) continue;
      for (let j = 0; j < 3; j++) {
        const a = ids[j], b = ids[(j + 1) % 3], contrast = Math.abs(luma(a) - luma(b));
        const length = Math.hypot(p.getX(a) - p.getX(b), p.getY(a) - p.getY(b), p.getZ(a) - p.getZ(b));
        assert(length > 1e-6, '真实顶部扇面无零长度边');
        maxFanContrast = Math.max(maxFanContrast, contrast); fanEdges++;
        if (Math.abs(p.getY(a) - p.getY(b)) < 1e-7) { maxRingGradient = Math.max(maxRingGradient, contrast / length); ringEdges++; }
      }
      for (const k of ids) {
        const key = [p.getX(k), p.getY(k), p.getZ(k)].map(v => Math.round(v * 1e7)).join(',');
        const rgb = [c.getX(k), c.getY(k), c.getZ(k)];
        if (welded.has(key)) assert(rgb.every((v, j) => Math.abs(v - welded.get(key)[j]) <= 1e-7), '共位置顶点不出现颜色接缝');
        else welded.set(key, rgb);
      }
    }
  }
  assert(fanEdges >= 384 && ringEdges >= 128, '检查两颗整大福的实际极点扇面与顶环');
  return { fanEdges, ringEdges, maxFanContrast, maxRingGradient, weldedPoints: welded.size };
}

(async () => {
  const { load, THREE } = await createSceneLoader();
  const food = load('src/lib/scene/props/HomeFood.ts');
  const roots = [food.createHomeCheesecakePlate(), food.createHomeSweetSourEggs()];
  const crown = measureCrown(roots[0], THREE);
  console.log(JSON.stringify({ crown }));
  assert(crown.maxFanContrast <= .012, '大福极点至顶环的显示亮度变化不超过1.2%，避免扇面硬色带');
  assert(crown.maxRingGradient <= .8, '顶环相邻顶点的显示亮度变化不超过每毫米0.08%，避免放射棱');
  let baselineCompared = false, changedShellColors = 0, previousCrown;
  if (process.argv[2]) {
    const originalRead = fs.readFileSync;
    const names = ['HomeFoodGeometry.ts', 'DessertPlatter.ts', 'HomeFood.ts'];
    const originals = new Map(names.map(name => [path.resolve('src/lib/scene/props', name),
      fs.readFileSync(path.join(process.argv[2], 'src/lib/scene/props', name), 'utf8')]));
    let before;
    try {
      fs.readFileSync = function(file, ...args) { return originals.get(path.resolve(String(file))) ?? originalRead.call(this, file, ...args); };
      const previous = (await createSceneLoader()).load('src/lib/scene/props/HomeFood.ts');
      before = [previous.createHomeCheesecakePlate(), previous.createHomeSweetSourEggs()];
    } finally { fs.readFileSync = originalRead; }
    previousCrown = measureCrown(before[0], THREE);
    assert(previousCrown.maxFanContrast > .012 && previousCrown.maxRingGradient > .8, '补充源码真实顶部色带负例仍被两项阈值拦截');
    for (let root = 0; root < roots.length; root++) {
      const a = [], b = [];
      roots[root].traverse(mesh => { if (mesh.isMesh) a.push(mesh); });
      before[root].traverse(mesh => { if (mesh.isMesh) b.push(mesh); });
      assert.equal(a.length, b.length);
      for (let i = 0; i < a.length; i++) {
        assert.equal(a[i].name, b[i].name);
        for (const [name, attribute] of Object.entries(a[i].geometry.attributes)) {
          if (root === 0 && a[i].name === shellName && name === 'color') {
            assert.equal(attribute.count, b[i].geometry.attributes.color.count);
            for (let j = 0; j < attribute.array.length; j++) if (attribute.array[j] !== b[i].geometry.attributes.color.array[j]) changedShellColors++;
          } else assert.deepEqual(Array.from(attribute.array), Array.from(b[i].geometry.attributes[name].array), '全部非壳色属性逐字节保持');
        }
        if (a[i].geometry.index) assert.deepEqual(Array.from(a[i].geometry.index.array), Array.from(b[i].geometry.index.array));
        for (const name of ['instanceMatrix', 'instanceColor']) if (a[i][name]) assert.deepEqual(Array.from(a[i][name].array), Array.from(b[i][name].array));
        assert.deepEqual([a[i].position.toArray(), a[i].quaternion.toArray(), a[i].scale.toArray()],
          [b[i].position.toArray(), b[i].quaternion.toArray(), b[i].scale.toArray()]);
        const ma = a[i].material, mb = b[i].material;
        for (const name of ['name', 'roughness', 'metalness', 'envMapIntensity', 'bumpScale', 'side', 'transparent']) assert.equal(ma[name], mb[name]);
        for (const name of ['bumpMap', 'roughnessMap']) if (ma[name]) {
          assert.equal(ma[name].name, mb[name].name);
          assert.deepEqual(Array.from(ma[name].image.data), Array.from(mb[name].image.data));
        }
      }
      assert.equal(JSON.stringify(roots[root].userData), JSON.stringify(before[root].userData), '九件甜点、四蛋及全部真实支撑数据保持');
    }
    assert(changedShellColors > 0); baselineCompared = true;
  }
  console.log(JSON.stringify({ ok: true, crown, previousCrown, changedShellColors, baselineCompared,
    allowedAttribute: `${shellName}.color`, addedGeometry: 0, addedMaterial: 0, addedTexture: 0 }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
