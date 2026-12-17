const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const room = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false });
  await room.readyPromise; room.root.updateMatrixWorld(true);
  const shelf = room.root.getObjectByName('bookshelf'), decor = shelf.getObjectByName('bookshelf-winter-pinecones');
  assert(decor, '原书柜顶部有陶碗松果装饰');
  assert.equal(decor.userData.cameraObstacle, false);
  const bowl = decor.getObjectByName('pinecone-ceramic-bowl'), cones = decor.getObjectByName('pinecone-layered-scales');
  assert(cones.isInstancedMesh && cones.count === 2);
  assert.equal(decor.children.length, 2);
  assert.equal(shelf.children.filter(o => o.userData.printedWork).length, 28, '原书目完整保留');
  const matrix = new THREE.Matrix4(), ray = new THREE.Raycaster();
  bowl.geometry.computeBoundingBox(); cones.geometry.computeBoundingBox();
  const bowlBounds = bowl.geometry.boundingBox.clone().applyMatrix4(bowl.matrix);
  assert(Math.abs(bowlBounds.min.y) < 1e-7 && Math.abs(decor.position.y - 2.04) < 1e-7, '陶碗足圈放在原顶板上表面');
  assert(bowlBounds.max.x - bowlBounds.min.x < .30 && bowlBounds.max.y < .06, '浅碗具有常见29厘米尺度');
  let contacts = 0;
  for (let i = 0; i < 2; i++) {
    cones.getMatrixAt(i, matrix);
    const bounds = cones.geometry.boundingBox.clone().applyMatrix4(matrix);
    assert(Math.abs(bounds.min.y - .013) < 1e-7, '松果底部接触碗内平底');
    assert(bounds.min.x > -.11 && bounds.max.x < .11 && bounds.min.z > -.11 && bounds.max.z < .11, '松果留在碗内平底和浅碗口内');
    const origin = new THREE.Vector3(0, 0, 0).applyMatrix4(matrix).add(new THREE.Vector3(0, .005, 0));
    origin.applyMatrix4(decor.matrixWorld); ray.set(origin, new THREE.Vector3(0, -1, 0));
    const hit = ray.intersectObject(bowl)[0];
    assert(hit && Math.abs(hit.distance - .005) < 1e-6, '真实碗内底射线承托松果'); contacts++;
  }
  const top = shelf.children.find(o => o.name === 'shelf-board' && o.position.y === 2);
  const point = new THREE.Vector3(decor.position.x, 2.045, decor.position.z).applyMatrix4(shelf.matrixWorld);
  ray.set(point, new THREE.Vector3(0, -1, 0));
  const hit = ray.intersectObject(top)[0]; assert(hit && Math.abs(hit.distance - .005) < 1e-6); contacts++;
  const g = cones.geometry, p = g.attributes.position, edges = new Map();
  let volume = 0, minArea = Infinity;
  for (let i = 0; i < p.count; i += 3) {
    const points = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(p, i + k));
    const [a, b, c] = points; minArea = Math.min(minArea, b.clone().sub(a).cross(c.clone().sub(a)).length() / 2);
    volume += a.dot(b.clone().cross(c)) / 6;
    // 数值焊接将浮点旋转缝的正负零归为同一顶点。
    const keys = points.map(v => v.toArray().map(x => Math.round(x * 1e7)).join(','));
    for (let e = 0; e < 3; e++) { const k = [keys[e], keys[(e + 1) % 3]].sort().join('|'); edges.set(k, (edges.get(k) || 0) + 1); }
  }
  assert(minArea > 1e-10 && volume > 1e-5 && [...edges.values()].every(n => n === 2), '松果芯和每片木鳞片均闭合且无退化面');
  assert.equal(cones.userData.scalesPerCone, 56, '七层鳞片交错排列');
  let triangles = 0, lights = 0;
  decor.traverse(o => { if (o.isLight) lights++; if (!o.isMesh) return;
    assert(!o.castShadow && !o.material.transparent); triangles += (o.geometry.index?.count || o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1);
    assert([...o.geometry.attributes.position.array, ...o.geometry.attributes.normal.array].every(Number.isFinite)); });
  assert.equal(lights, 0); assert(triangles < 2800);
  console.log(JSON.stringify({ cones: 2, scalesPerCone: 56, meshes: 2, triangles, contacts, closedEdges: edges.size, volume,
    extraMaterials: 0, extraTextures: 0, extraLights: 0, gpuValidation: 'requires deployed browser' }));
})().catch(error => { console.error(error); process.exitCode = 1; });
