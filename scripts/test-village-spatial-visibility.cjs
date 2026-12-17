const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const create = load('src/lib/scene/exterior/DistantVillage.ts').createDistantVillage;
  const village = create(() => 0);
  assert.equal(typeof village.userData.updateSpatialVisibility, 'function');
  const source = village.children.map(mesh => ({
    name: mesh.name, count: mesh.count,
    matrices: mesh.instanceMatrix.array.slice(), colors: mesh.instanceColor?.array.slice(),
    attributes: Object.fromEntries(Object.entries(mesh.geometry.attributes)
      .filter(([, attribute]) => attribute.isInstancedBufferAttribute)
      .map(([name, attribute]) => [name, { array: attribute.array.slice(), size: attribute.itemSize }])),
    geometry: mesh.geometry, material: mesh.material,
  }));
  const fixtures = [
    { name: 'arrival-north', position: [0, 7, 18], target: [0, 2, -30] },
    { name: 'east-neighbours', position: [0, 2.2, 8], target: [22.5, 2, -26] },
    { name: 'west-trail', position: [-20, 2.2, -3], target: [-45, 2, -20] },
  ];
  const matrix = new THREE.Matrix4(), color = new THREE.Color();
  const rows = [], selections = [];
  const camera = new THREE.PerspectiveCamera(43, 16 / 9, .1, 180);
  for (const fixture of fixtures) {
    camera.position.set(...fixture.position); camera.lookAt(...fixture.target); camera.updateMatrixWorld(true);
    village.updateMatrixWorld(true);
    village.userData.updateSpatialVisibility(camera);
    const snapshot = village.userData.spatialVisibility;
    assert(snapshot.visibleHouses > 0 && snapshot.visibleHouses < 42);
    assert(snapshot.mainPassDraws <= 3);
    assert.equal(snapshot.visibleWindows, village.children[2].count);
    const version = village.children.map(mesh => mesh.instanceMatrix.version);
    village.userData.updateSpatialVisibility(camera);
    assert.deepEqual(village.children.map(mesh => mesh.instanceMatrix.version), version, '静止相机不重复上传实例缓冲');
    const bodyIds = village.children[0].userData.sourceInstanceIds;
    selections.push(bodyIds.slice());
    const windowIds = village.children[2].userData.sourceInstanceIds;
    const owners = village.children[2].userData.sourceHouseIds;
    for (let meshIndex = 0; meshIndex < 3; meshIndex++) {
      const mesh = village.children[meshIndex], original = source[meshIndex];
      assert.equal(mesh.material, original.material);
      assert.notEqual(mesh.geometry, original.geometry, '可变实例shader属性按场景隔离');
      const ids = mesh.userData.sourceInstanceIds;
      assert.equal(ids.length, mesh.count);
      for (let index = 0; index < mesh.count; index++) {
        const sourceId = ids[index]; mesh.getMatrixAt(index, matrix); if (original.colors) mesh.getColorAt(index, color);
        assert.deepEqual(matrix.elements, Array.from(original.matrices.slice(sourceId * 16, sourceId * 16 + 16)));
        if (original.colors) assert.deepEqual(color.toArray(), Array.from(original.colors.slice(sourceId * 3, sourceId * 3 + 3)));
        for (const [name, attribute] of Object.entries(original.attributes)) {
          assert.deepEqual(Array.from(mesh.geometry.getAttribute(name).array.slice(index * attribute.size, (index + 1) * attribute.size)),
            Array.from(attribute.array.slice(sourceId * attribute.size, (sourceId + 1) * attribute.size)), '实例shader属性随矩阵重排');
        }
      }
    }
    assert(windowIds.every(id => bodyIds.includes(owners[id])), '窗灯和屋体同进同出');
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const point = new THREE.Vector3();
    let visibleGeometrySamples = 0;
    for (let house = 0; house < 42; house++) {
      matrix.fromArray(source[0].matrices, house * 16);
      const geometry = source[0].geometry, position = geometry.getAttribute('position');
      const door = geometry.getAttribute('villageDoorPart');
      const rise = source[0].attributes.villageRoofRise.array[house];
      const scale = source[0].attributes.villageDoorScale.array;
      // 独立执行材质里的实例变形；任一真实顶点进入视锥，该户必须保留。
      for (let vertex = 0; vertex < position.count; vertex++) {
        point.fromBufferAttribute(position, vertex);
        if (door.getX(vertex) > .5) { point.x *= scale[house * 2]; point.y *= scale[house * 2 + 1]; }
        if (point.y > .6 && door.getX(vertex) < .5) point.y = .66 + (point.y - .66) * rise;
        point.applyMatrix4(matrix).applyMatrix4(village.matrixWorld);
        if (frustum.containsPoint(point)) { assert(bodyIds.includes(house), 'GPU变形后的可见构件不能被漏裁'); visibleGeometrySamples++; }
      }
    }
    const baseline = source.reduce((sum, item) => {
      const triangles = (item.geometry.index?.count || item.geometry.attributes.position.count) / 3;
      const sphere = village.children.find(mesh => mesh.name === item.name).userData.sourceBoundingSphere.clone();
      sphere.applyMatrix4(village.matrixWorld);
      return sum + (frustum.intersectsSphere(sphere) ? triangles * item.count : 0);
    }, 0);
    assert(snapshot.submittedTriangles < baseline * .70, '同视角提交三角至少减少30%');
    rows.push({ name: fixture.name, baselineTriangles: baseline, ...snapshot, visibleGeometrySamples });
  }
  camera.position.set(0, 300, 0); camera.lookAt(0, 500, 0); camera.updateMatrixWorld(true);
  village.userData.updateSpatialVisibility(camera);
  assert.equal(village.userData.spatialVisibility.visibleHouses, 0);
  assert.equal(village.userData.spatialVisibility.mainPassDraws, 0);
  const other = create((x, z) => (x + z) / 10);
  assert.equal(other.children[0].count, 42, '一个场景剔除不影响另一场景');
  camera.position.set(0, 7, 18); camera.lookAt(0, 2, -30); camera.updateMatrixWorld(true);
  village.position.set(30, 1, 12); village.rotation.y = .41; village.updateMatrixWorld(true);
  village.userData.updateSpatialVisibility(camera);
  const movedSelection = village.children[0].userData.sourceInstanceIds.slice();
  assert.notDeepEqual(movedSelection, selections[0], '根节点变化会刷新剔除空间');
  village.position.set(0, 0, 0); village.rotation.y = 0; village.updateMatrixWorld(true);
  village.userData.updateSpatialVisibility(camera);
  assert.equal(village.children[0].count, rows[0].visibleHouses, '恢复根节点后可见实例稳定恢复');
  village.userData.restoreSpatialVisibility();
  assert.deepEqual(village.children.map(mesh => mesh.count), source.map(item => item.count));
  assert.deepEqual(Array.from(village.children[0].geometry.getAttribute('villageDoorScale').array), Array.from(source[0].attributes.villageDoorScale.array));
  assert.equal(village.children.length, 3);
  for (let index = 0; index < 3; index++) {
    assert.deepEqual(Array.from(village.children[index].instanceMatrix.array), Array.from(source[index].matrices));
    for (const [name, attribute] of Object.entries(source[index].attributes))
      assert.deepEqual(Array.from(village.children[index].geometry.getAttribute(name).array), Array.from(attribute.array));
  }
  let ownedDisposals = 0, sharedDisposals = 0;
  village.children.forEach(mesh => mesh.geometry.addEventListener('dispose', () => ownedDisposals++));
  source.forEach(item => item.geometry.addEventListener('dispose', () => sharedDisposals++));
  village.children.forEach(mesh => mesh.geometry.dispose());
  assert.equal(ownedDisposals, 3); assert.equal(sharedDisposals, 0);
  const result = { measurement: 'Three.js CPU geometry/frustum fixture, not GPU FPS', fixtures: rows,
    allHouses: 42, buckets: 12, allWindows: source[2].count, materialCount: 2, maxDraws: 3,
    noNewTriangles: true, geometryLifecycleIsolation: true, rootTransformRestored: true };
  fs.mkdirSync('docs/iterations/2026-12-17/cloud-integration', { recursive: true });
  fs.writeFileSync('docs/iterations/2026-12-17/cloud-integration/village-spatial-metrics.json', JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
})().catch(error => { console.error(error); process.exitCode = 1; });
