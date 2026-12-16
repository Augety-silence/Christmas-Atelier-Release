const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  // 复用支持 measureText 和 createImageData 的共享替身，几何与材质代码仍真实执行。
  const { load, THREE } = await createSceneLoader();
  const {
    createMemoryDesk,
    createGlassDisplayCabinet,
    createDiningSet,
    createKitchenBlock,
  } = load('src/lib/scene/home/HomeFurnishings.ts');
  const roots = [
    createMemoryDesk(),
    createGlassDisplayCabinet({ loadExternalAssets: false }),
    createDiningSet(),
    createKitchenBlock(),
  ];
  const counts = [];
  for (const root of roots) {
    await root.ready;
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(root);
    assert(Math.abs(bounds.min.y) < 1e-6, `${root.name} 全部落地`);
    assert.equal(root.userData.walkObstacle, true, '家具参与步行碰撞');
    let triangles = 0;
    let drawnTriangles = 0;
    let meshes = 0;
    root.traverse(object => {
      if (object instanceof THREE.Mesh) {
        meshes++;
        const p = object.geometry.getAttribute('position');
        for (const value of p.array)
          assert(Number.isFinite(value), `${object.name} 顶点有限`);
        const geometryTriangles = (object.geometry.index?.count ?? p.count) / 3;
        triangles += geometryTriangles;
        drawnTriangles += geometryTriangles * (object.isInstancedMesh ? object.count : 1);
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        for (const material of materials)
          assert(!(material.transmission > 0), '不引入昂贵玻璃透射');
      }
      if (object.userData.supportSurface) {
        const supported = new THREE.Box3().setFromObject(object);
        assert(
          Math.abs(supported.min.y - object.userData.supportSurface.y) < 1e-5,
          `${object.name} 与支撑面真实接触`,
        );
      }
    });
    const display = root.name === 'glass-memory-display-cabinet';
    assert(triangles < (display ? 550000 : 180000), `${root.name} 三角预算`);
    assert(meshes < (display ? 140 : 65), `${root.name} draw call 预算`);
    counts.push({
      name: root.name,
      triangles,
      drawnTriangles,
      meshes,
      bounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
    });
  }

  const [desk, cabinet, dining, kitchen] = roots;
  const lamp = desk.getObjectByName('memory-desk-warm-lamp');
  assert(
    desk.lightPosition.distanceTo(
      lamp.getObjectByName('lamp-bulb').getWorldPosition(new THREE.Vector3()),
    ) < 1e-8,
    '台灯光源定位准确',
  );
  const deskBox = new THREE.Box3().setFromObject(desk);
  assert(
    Math.abs(deskBox.max.x - 1.1) < 1e-6 &&
      Math.abs(deskBox.min.x + 1.1) < 1e-6,
    '桌组宽 2.2 米',
  );
  assert.equal(cabinet.shelfSlots.length, 12, '12 个可寻址陈列位');
  assert.equal(
    cabinet.shelfSlots.filter(slot => !slot.occupied).length,
    3,
    '九个既有陈列对象保留，留出 3 个空位（未加载外部相机）',
  );
  assert.equal(cabinet.shelfSlots.filter(slot => slot.occupied).length, 9,
    '一本收藏书、七件纪念物与项链占用九个独立陈列位');
  const frontGlass = cabinet.getObjectByName('cabinet-glass-door-left');
  assert.equal(frontGlass.material.depthWrite, false, '薄玻璃不写深度');
  assert(
    frontGlass.position.z > cabinet.shelfSlots[0].position.z + 0.2,
    '陈列物与玻璃门留出厚度',
  );
  assert.equal(
    dining.children.filter(object => object.name.startsWith('dining-chair-'))
      .length,
    4,
    '四把椅子',
  );
  assert.equal(kitchen.userData.sink.basinDepth, 0.11, '凹入水槽有明确深度');
  const sink = kitchen.getObjectByName('kitchen-real-hollow-sink');
  const countertop = kitchen.getObjectByName('kitchen-stone-countertops');
  const ray = new THREE.Raycaster(
    new THREE.Vector3(0, 2, 0),
    new THREE.Vector3(0, -1, 0),
  );
  assert.equal(
    ray.intersectObject(countertop).length,
    0,
    '水槽中心不被实心台面封堵',
  );
  assert(ray.intersectObject(sink).length > 0, '水槽内有真实盆底');

  const asset = fs.readFileSync('src/assets/models/home/antique-camera.glb');
  const encoded = JSON.parse(
    fs.readFileSync('src/assets/models/home/antique-camera.json', 'utf8'),
  );
  assert(
    asset.equals(Buffer.from(encoded.dataURI.split(',')[1], 'base64')),
    '构建内嵌资源与源 GLB 完全一致',
  );
  assert.equal(asset.readUInt32LE(0), 0x46546c67, '实际 glTF 二进制文件');
  assert.equal(asset.readUInt32LE(8), asset.length, 'GLB 长度正确');
  const jsonLength = asset.readUInt32LE(12);
  const gltf = JSON.parse(asset.subarray(20, 20 + jsonLength));
  assert.equal(gltf.asset.extras.license, 'CC0-1.0');
  let modelTriangles = 0;
  for (const mesh of gltf.meshes)
    for (const primitive of mesh.primitives)
      modelTriangles += gltf.accessors[primitive.indices].count / 3;
  assert.equal(modelTriangles, 20066, '采用真实外部模型几何');
  assert(asset.length < 1150000, '模型资源压缩到约 1 MB');
  for (const view of gltf.bufferViews) {
    assert(
      view.byteOffset + view.byteLength <= gltf.buffers[0].byteLength,
      'bufferView 无越界',
    );
    assert.equal(view.byteOffset % 4, 0, 'bufferView 字节对齐');
  }
  console.log(
    JSON.stringify(
      {
        passed: true,
        counts,
        externalModel: {
          bytes: asset.length,
          triangles: modelTriangles,
          license: gltf.asset.extras.license,
        },
      },
      null,
      2,
    ),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
