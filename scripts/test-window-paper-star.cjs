const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const room = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false }); await room.readyPromise;
  const window = room.root.getObjectByName('living-winter-window'), root = window.getObjectByName('window-folded-paper-star');
  assert(root && root.userData.cameraObstacle === false); root.updateWorldMatrix(true, true);
  let triangles = 0, meshes = 0;
  root.traverse(o => { assert(!o.isLight); if (!o.isMesh) return; meshes++;
    assert(!o.castShadow && !o.material.transparent && !o.material.map);
    triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
  });
  assert.equal(meshes, 3); assert(triangles < 160);
  const shell = root.getObjectByName('paper-star-folded-shell'), p = shell.geometry.attributes.position;
  const edges = new Map(); let volume = 0;
  const key = v => v.toArray().map(x => x.toFixed(6)).join(',');
  for (let i = 0; i < p.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(p, i), b = new THREE.Vector3().fromBufferAttribute(p, i + 1), c = new THREE.Vector3().fromBufferAttribute(p, i + 2);
    const cross = b.clone().sub(a).cross(c.clone().sub(a)); assert(cross.length() > 1e-8, '薄纸侧边和折面都有面积');
    volume += a.dot(b.clone().cross(c)) / 6;
    for (const [x, y] of [[a,b],[b,c],[c,a]]) { const edge = [key(x),key(y)].sort().join('|'); edges.set(edge, (edges.get(edge) ?? 0) + 1); }
  }
  assert(volume > 1e-5 && Array.from(edges.values()).every(n => n === 2), '纸星是带实际纸厚的封闭折面');
  const ray = new THREE.Raycaster();
  ray.set(new THREE.Vector3(0, .025, .2), new THREE.Vector3(0, 0, -1));
  const probe = new THREE.Mesh(shell.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); probe.updateMatrixWorld(true);
  const hits = ray.intersectObject(probe); assert.equal(hits.length, 2); assert(Math.abs(hits[1].distance - hits[0].distance - .0008) < 1e-7, '真实前后面保持0.8毫米纸厚');
  const cord = root.getObjectByName('paper-star-cotton-cord'), hook = root.getObjectByName('paper-star-brass-eyelet');
  const starTop = shell.position.y + .18, cordHeight = cord.geometry.parameters.height;
  assert(Math.abs(cord.position.y - cordHeight / 2 - starTop) < 1e-8);
  assert(Math.abs(cord.position.y + cordHeight / 2 - (hook.position.y - .005)) < 1e-8);
  const bounds = new THREE.Box3().setFromObject(shell).applyMatrix4(window.matrixWorld.clone().invert());
  assert(bounds.min.x > -1.18 && bounds.max.x < -.07 && bounds.min.y > .04 && bounds.max.y < .96, '纸星位于左上玻璃区，避开中心窗格与窗帘');
  assert(bounds.min.z > .13, '折面位于窗框前方');
  console.log(JSON.stringify({ meshes, triangles, volume, closedEdges: edges.size, paperThickness: .0008, contacts: 2, realtimeLights: 0 }));
})().catch(error => { console.error(error); process.exitCode = 1; });
