const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const world = load('src/lib/scene/landscape.ts').createLandscape();
  const root = world.root.getObjectByName('winter-neighbourhood');
  const homes = root.children.filter(o => o.name.startsWith('neighbour-house-'));
  const snowGeometries = new Set(), ray = new THREE.Raycaster();
  let topSamples = 0, edgePairs = 0;
  for (const home of homes) {
    const snow = home.getObjectByName('neighbour-roof-snow');
    const roof = home.getObjectByName('neighbour-roof');
    assert.notEqual(snow.geometry, roof.geometry, '积雪需要独立软边实体，不能只复制薄直屋顶');
    assert.equal(snow.position.y, 0, '雪层在实际屋面坐标中建模');
    assert(!snow.castShadow && snow.material.depthWrite && !snow.material.transparent);
    snowGeometries.add(snow.geometry);
    const p = snow.geometry.attributes.position, index = snow.geometry.index.array;
    assert(Array.from(p.array).every(Number.isFinite));
    let volume = 0; const edges = new Map();
    for (let i = 0; i < index.length; i += 3) {
      const v = [0, 1, 2].map(j => new THREE.Vector3().fromBufferAttribute(p, index[i + j]));
      const [a, b, c] = v;
      assert(b.clone().sub(a).cross(c.clone().sub(a)).length() > 1e-8, '雪层没有退化三角');
      volume += a.dot(b.clone().cross(c)) / 6;
      for (let j = 0; j < 3; j++) {
        const edge = [index[i + j], index[i + (j + 1) % 3]].sort((a, b) => a - b).join(':');
        edges.set(edge, (edges.get(edge) || 0) + 1);
      }
    }
    assert(volume > 1.5 && volume < 4, '封闭雪层具有正向实体体积');
    assert(Array.from(edges.values()).every(n => n === 2), '上下表面和檐边完全闭合');
    edgePairs += edges.size;
    const probe = new THREE.Mesh(snow.geometry, snow.material);
    const heights = [];
    for (const x of [-2.2, -1.5, -.7, 0, .7, 1.5, 2.2]) for (const z of [-2.2, -.8, .5, 1.9]) {
      ray.set(new THREE.Vector3(x, 10, z), new THREE.Vector3(0, -1, 0));
      const hit = ray.intersectObject(probe)[0]; assert(hit);
      const roofHeight = 4 - Math.abs(x) * 1.4 / 2.38;
      const depth = hit.point.y - roofHeight;
      assert(depth > .06 && depth < .19, '雪顶位于原斜屋面上方并保留真实厚度');
      heights.push(depth); topSamples++;
    }
    assert(Math.max(...heights) - Math.min(...heights) > .018, '雪面有厘米级风积变化');
    assert(snow.geometry.index.count / 3 <= 1200, '单屋雪顶控制在1200三角以内');
  }
  assert.equal(snowGeometries.size, 1, '三栋近邻复用一份封闭雪顶');
  console.log(JSON.stringify({ houses: homes.length, snowGeometries: snowGeometries.size, topSamples, closedEdgePairs: edgePairs }));
})().catch(e => { console.error(e); process.exitCode = 1; });
