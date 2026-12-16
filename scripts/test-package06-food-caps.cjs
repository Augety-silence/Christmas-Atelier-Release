const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const helper = load('src/lib/scene/props/HomeFoodGeometry.ts');
  const profile = [[0, 0], [.025, 0], [.04, .008], [.038, .026], [.020, .035], [0, .038]];
  const half = helper.foodVolume(profile, () => new THREE.Color('#73543e'), undefined, -Math.PI / 2, Math.PI / 2, 32);
  const mesh = new THREE.Mesh(half, new THREE.MeshStandardMaterial()); mesh.updateWorldMatrix(true, true);
  for (const x of [-.012, .012]) {
    const hits = new THREE.Raycaster(new THREE.Vector3(x, .018, -.02), new THREE.Vector3(0, 0, 1))
      .intersectObject(mesh, false);
    assert(hits.length && Math.abs(hits[0].distance - .02) < 1e-6,
      '两侧真实切面均从食物外部可见，不允许朝向半体内部');
  }
  const edges = new Map(), index = half.index;
  for (let i = 0; i < index.count; i += 3) {
    const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    for (let j = 0; j < 3; j++) {
      const a = ids[j], b = ids[(j + 1) % 3], key = a < b ? `${a}:${b}` : `${b}:${a}`;
      const value = edges.get(key) ?? { count: 0, winding: 0 };
      value.count++; value.winding += a < b ? 1 : -1; edges.set(key, value);
    }
  }
  assert([...edges.values()].every(edge => edge.count === 2 && edge.winding === 0),
    '半体封口和曲面共享真实闭合拓扑及一致的外法线');
  const food = load('src/lib/scene/props/HomeFood.ts');
  const current = [food.createHomeCheesecakePlate(), food.createHomeSweetSourEggs()];
  let baselineCompared = false;
  if (process.argv[2]) {
    const originalRead = fs.readFileSync;
    const sourceNames = ['HomeFoodGeometry.ts', 'DessertPlatter.ts', 'HomeFood.ts'];
    const originals = new Map(sourceNames.map(name => [path.resolve('src/lib/scene/props', name),
      fs.readFileSync(path.join(process.argv[2], 'src/lib/scene/props', name), 'utf8')]));
    let before;
    try {
      fs.readFileSync = function(file, ...args) { return originals.get(path.resolve(String(file))) ?? originalRead.call(this, file, ...args); };
      const loader = await createSceneLoader(), previous = loader.load('src/lib/scene/props/HomeFood.ts');
      before = [previous.createHomeCheesecakePlate(), previous.createHomeSweetSourEggs()];
      const oldGeometry = loader.load('src/lib/scene/props/HomeFoodGeometry.ts')
        .foodVolume(profile, () => new THREE.Color('#73543e'), undefined, -Math.PI / 2, Math.PI / 2, 32);
      const oldMesh = new THREE.Mesh(oldGeometry, new THREE.MeshStandardMaterial()); oldMesh.updateWorldMatrix(true, true);
      const oldHit = new THREE.Raycaster(new THREE.Vector3(.012, .018, -.02), new THREE.Vector3(0, 0, 1)).intersectObject(oldMesh, false);
      assert.equal(oldHit.length, 0, '补充源码真实切面朝内的失败基线已复现');
    } finally { fs.readFileSync = originalRead; }
    for (let root = 0; root < current.length; root++) {
      const a = [], b = [];
      current[root].traverse(mesh => { if (mesh.isMesh) a.push(mesh); });
      before[root].traverse(mesh => { if (mesh.isMesh) b.push(mesh); });
      assert.equal(a.length, b.length);
      for (let i = 0; i < a.length; i++) {
        assert.equal(a[i].name, b[i].name);
        for (const [name, attribute] of Object.entries(a[i].geometry.attributes)) {
          // 最终视觉复验只授权这一个合批壳体的调色；其余属性和食品逐字节保持。
          if (root === 0 && a[i].name === 'dessert-whole-and-half-cocoa-mochi-shells' && name === 'color') {
            assert.equal(attribute.count, b[i].geometry.attributes.color.count); continue;
          }
          assert.deepEqual(Array.from(attribute.array), Array.from(b[i].geometry.attributes[name].array),
            '实际拼盘与四蛋的形体、法线、非可可壳体顶点色、UV逐字节不变');
        }
        if (a[i].geometry.index) assert.deepEqual(Array.from(a[i].geometry.index.array), Array.from(b[i].geometry.index.array));
        for (const name of ['instanceMatrix', 'instanceColor']) if (a[i][name])
          assert.deepEqual(Array.from(a[i][name].array), Array.from(b[i][name].array), '粉末实例保持真实位置和色彩');
      }
      assert.equal(JSON.stringify(current[root].userData), JSON.stringify(before[root].userData), '食物数量与真实支撑数据保持');
    }
    baselineCompared = true;
  }
  console.log(JSON.stringify({ ok: true, outwardCutRays: 2, orientedWeldedEdges: edges.size,
    halfVertices: half.attributes.position.count, halfTriangles: index.count / 3,
    baselineCompared, addedGeometry: 0, addedMaterial: 0, addedTexture: 0 }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
