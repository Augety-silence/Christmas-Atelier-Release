const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const { auditForestRootContact } = require('./forest-root-contact-audit.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const sourcePath = 'src/lib/scene/landscape.ts', source = fs.readFileSync(sourcePath, 'utf8');
  const world = load(sourcePath).createLandscape(); world.root.updateMatrixWorld(true);
  const posts = world.root.getObjectByName('landscape-fence-posts');
  const rails = posts.parent.children.find(object => object.isInstancedMesh && object !== posts);
  const ice = world.root.getObjectByName('exploration-frozen-meandering-creek');
  const banks = world.root.getObjectByName('exploration-continuous-sculpted-snowbanks');
  const terrain = world.root.getObjectByName('landscape-snow-ground');
  const matrix = new THREE.Matrix4(), ray = new THREE.Raycaster();
  const hitAt = (point, mesh) => {
    ray.set(new THREE.Vector3(point.x, 20, point.z), new THREE.Vector3(0, -1, 0));
    return ray.intersectObject(mesh, false)[0];
  };
  posts.getMatrixAt(0, matrix);
  const endpoint = new THREE.Vector3().setFromMatrixPosition(matrix).applyMatrix4(posts.matrixWorld);
  assert(!hitAt(endpoint, ice), '围栏新端柱必须在真实冰面之外');
  assert.equal(posts.count, 19); assert.equal(rails.count, 32, '只移除西端一柱两杆与近邻两柱六杆');
  const opening = posts.parent.userData.neighbourTrailOpening;
  assert.deepEqual(Array.from(opening.removedPosts), [12, 13]);
  assert.deepEqual(Array.from(opening.removedRails), [20, 21, 22, 23, 24, 25]);
  assert(Math.abs(opening.endCentres[1][0] - opening.endCentres[0][0] - 2.7) < 2e-6, '近邻开口固定2.7米');
  const afterContact = auditForestRootContact(world, load, THREE);
  assert.equal(afterContact.triangles, 442);

  // 只恢复旧围栏段；西岸移树、河面材质及其他开发成果全部保留。
  let baselineSource = source.replace('    21,\n  );\n  posts.name', '    22,\n  );\n  posts.name')
    .replace('    38,\n  );\n  let postIndex = 0;', '    40,\n  );')
    .replace('    if (i === 0) continue;\n', '')
    .replace('posts.setMatrixAt(postIndex++, dummy.matrix);', 'posts.setMatrixAt(i, dummy.matrix);')
    .replace("  openNeighbourTrailFence(posts, rails, root.getObjectByName('neighbour-snow-footpath') as THREE.Mesh<THREE.BufferGeometry>);\n", '');
  assert.notEqual(baselineSource, source, '旧围栏负例匹配实际构造段');
  const noise = await import('three/examples/jsm/math/ImprovedNoise.js'), exported = {};
  vm.runInNewContext(ts.transpileModule(baselineSource, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText, { exports: exported, Float32Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Uint8ClampedArray,
    require: name => name === 'three' ? THREE : name.endsWith('/ImprovedNoise.js') ? noise :
      load(path.resolve(path.dirname(sourcePath), name + '.ts')),
  });
  const before = exported.createLandscape(); before.root.updateMatrixWorld(true);
  const beforeContact = auditForestRootContact(before, load, THREE);
  assert.equal(beforeContact.triangles, afterContact.triangles, '仅恢复围栏不改变树位与根影');
  const oldPosts = before.root.getObjectByName('landscape-fence-posts');
  const oldRails = oldPosts.parent.children.find(object => object.isInstancedMesh && object !== oldPosts);
  assert.equal(oldPosts.count, 22); assert.equal(oldRails.count, 40);
  oldPosts.getMatrixAt(0, matrix);
  const oldEndpoint = new THREE.Vector3().setFromMatrixPosition(matrix);
  assert(hitAt(oldEndpoint, ice), '真实旧第一柱仍侵入冰面，负例不可失效');
  assert.throws(() => assert.equal(Boolean(hitAt(oldEndpoint, ice)), false), assert.AssertionError);

  const hash = array => crypto.createHash('sha256').update(Buffer.from(array.buffer, array.byteOffset, array.byteLength)).digest('hex');
  const mappings = { posts: [], rails: [] };
  for (const [name, current, old, retained, offset] of [['posts', posts, oldPosts, opening.retainedPosts, 1], ['rails', rails, oldRails, opening.retainedRails, 2]]) {
    for (let i = 0; i < current.count; i++) {
      const originalIndex = retained[i] + offset;
      assert.equal(hash(current.instanceMatrix.array.subarray(i * 16, i * 16 + 16)),
        hash(old.instanceMatrix.array.subarray(originalIndex * 16, (originalIndex + 1) * 16)), '剩余每个实例矩阵逐字节保持');
      mappings[name].push([i, originalIndex]);
    }
  }
  const postCentres = [], postBottoms = [];
  for (let i = 0; i < posts.count; i++) {
    posts.getMatrixAt(i, matrix);
    const center = new THREE.Vector3().setFromMatrixPosition(matrix);
    const bottom = new THREE.Vector3(0, -.5, 0).applyMatrix4(matrix);
    assert(!hitAt(center, ice), '所有保留柱中心在冰面外');
    const surfaces = [hitAt(center, terrain), hitAt(center, banks)].filter(Boolean);
    assert(surfaces.length, '每根柱有真实雪地或雪岸支撑');
    const support = Math.max(...surfaces.map(hit => hit.point.y));
    assert(bottom.y <= support + .02, '端柱及剩余柱不得在雪地上明显悬浮');
    postCentres.push(center); postBottoms.push({ index: i, bottomY: bottom.y, supportY: support, gap: bottom.y - support });
  }
  let iceRailSamples = 0;
  for (let i = 0; i < rails.count; i++) {
    rails.getMatrixAt(i, matrix);
    for (let sample = 0; sample <= 20; sample++) {
      const point = new THREE.Vector3(0, sample / 20 - .5, 0).applyMatrix4(matrix);
      if (hitAt(point, ice)) iceRailSamples++;
    }
    for (const y of [-.5, .5]) {
      const end = new THREE.Vector3(0, y, 0).applyMatrix4(matrix);
      assert(postCentres.some(center => Math.hypot(center.x - end.x, center.z - end.z) < 2e-6), '每根横杆两端仍接实体柱，不能留下悬杆');
    }
  }
  assert.equal(iceRailSamples, 0, '新围栏横杆全部退出真实溪流冰面');

  const descriptors = (root, excluded) => {
    const records = [];
    root.traverse(object => {
      if (!object.isMesh || excluded.includes(object)) return;
      records.push({ name: object.name, matrix: object.matrixWorld.toArray(),
        geometry: Object.fromEntries(Object.entries(object.geometry.attributes).map(([key, value]) => [key, hash(value.array)])),
        index: object.geometry.index ? hash(object.geometry.index.array) : null,
        instances: object.isInstancedMesh ? hash(object.instanceMatrix.array) : null,
      });
    });
    return records;
  };
  assert.deepEqual(descriptors(world.root, [posts, rails]), descriptors(before.root, [oldPosts, oldRails]),
    '其余完整模型/随机实例/地形/通路/桥矩阵与几何保持');
  const triangles = mesh => (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3 * mesh.count;
  const reducedTriangles = triangles(oldPosts) + triangles(oldRails) - triangles(posts) - triangles(rails);
  assert(reducedTriangles > 0, '围栏预算下降');
  assert.equal(posts.geometry.attributes.position.count, oldPosts.geometry.attributes.position.count);
  assert.equal(rails.geometry.attributes.position.count, oldRails.geometry.attributes.position.count);
  console.log(JSON.stringify({ ok: true, posts: posts.count, rails: rails.count, endpoint: endpoint.toArray(),
    oldPostIntrusionNegativeRejected: true, iceRailSamples, railSamples: rails.count * 21,
    endpointSupport: postBottoms[0], originalIndexMapping: mappings,
    remainingMatricesByteIdentical: true, noDanglingRails: true, otherWorldGeometryAndInstancesPreserved: true,
    reducedTriangles, addedMeshesTexturesLights: 0, browserOrFullWorldOrPlush: false }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
