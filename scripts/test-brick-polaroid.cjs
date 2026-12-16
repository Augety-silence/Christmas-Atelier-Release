const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const root = load(
    'src/lib/scene/props/BrickPolaroid.ts',
  ).createBrickPolaroid();
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root, true);
  assert(Math.abs(bounds.min.y) < 1e-7, '积木拍立得需要接触展柜层板');
  assert(bounds.max.y < 0.23 && bounds.max.y > 0.2);
  assert(bounds.getSize(new THREE.Vector3()).x < 0.17);
  assert(bounds.getSize(new THREE.Vector3()).z < 0.095);
  for (const name of [
    'brick-polaroid-pink-body-bricks',
    'brick-polaroid-large-cream-lens',
    'brick-polaroid-red-party-girl',
    'brick-polaroid-purple-room-figure',
    'brick-polaroid-rear-miniature-room',
    'brick-polaroid-room-shelves-books-and-floor-keepsakes',
    'brick-polaroid-miniature-projector-and-tripod',
    'brick-polaroid-top-rear-pink-camera',
  ])
    assert(root.getObjectByName(name), `${name} 应为真实立体构件`);
  let triangles = 0,
    draws = 0;
  root.traverse(object => {
    assert(!object.isLight, '借用原有展柜光源');
    if (!object.isMesh) return;
    draws++;
    const p = object.geometry.attributes.position;
    const n = object.geometry.attributes.normal;
    for (const attr of [p, n])
      for (let i = 0; i < attr.array.length; i++)
        assert(Number.isFinite(attr.array[i]), `${object.name} 顶点和法线有效`);
    triangles += (object.geometry.index?.count ?? p.count) / 3;
  });
  assert(triangles < 80000 && draws < 25, '细化两面的同时保持场景预算');
  const decals = root.getObjectByName('brick-polaroid-photo-decals');
  assert(decals.material.map.isDataTexture, '贴纸为同步解码的局部图集');
  const pixels = decals.material.map.image.data;
  let clear = 0,
    ink = 0;
  for (let i = 3; i < pixels.length; i += 4) pixels[i] === 0 ? clear++ : ink++;
  assert(
    clear > pixels.length / 8 && ink > pixels.length / 80,
    '图集同时保留贴纸与透明背景',
  );
  const uv = decals.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++)
    assert(
      uv.getX(i) >= 0 && uv.getX(i) <= 1 && uv.getY(i) >= 0 && uv.getY(i) <= 1,
    );
  const frontRay = new THREE.Raycaster(
    new THREE.Vector3(0.024, 0.064, 1),
    new THREE.Vector3(0, 0, -1),
  );
  assert.equal(
    frontRay.intersectObject(root, true)[0]?.object.name,
    'brick-polaroid-lens-glass',
    '从正面应先看到凸出的透明镜头',
  );
  const rearRay = new THREE.Raycaster(
    new THREE.Vector3(-0.01, 0.062, -1),
    new THREE.Vector3(0, 0, 1),
  );
  const rearHits = rearRay.intersectObject(root, true);
  assert(
    rearHits.some(
      hit =>
        hit.object.name === 'brick-polaroid-purple-room-figure-painted-bricks',
    ),
    '从背面可以直接看到凹槽中的小人',
  );
  const wallRay = new THREE.Raycaster(
    new THREE.Vector3(0, 0.127, -1),
    new THREE.Vector3(0, 0, 1),
  );
  assert.equal(
    wallRay.intersectObject(root, true)[0]?.object.name,
    'brick-polaroid-miniature-golden-brick-wall',
    '背面房间不被粉色壳体封成黑板',
  );
  const clone = root.clone(true);
  assert.equal(clone.userData.inspectName, '我为你拼的拍立得');
  assert.deepEqual(clone.userData.dimensions, root.userData.dimensions);
  assert.equal(
    clone.getObjectByName('brick-polaroid-complete-front-and-rear').scale.z,
    0.74,
    '放大查看时保留内部定标，正背均可旋转',
  );
  console.log(
    JSON.stringify(
      {
        ok: true,
        triangles,
        draws,
        dimensions: root.userData.dimensions,
        texture: [512, 512],
        atlasTransparentPixels: clear,
      },
      null,
      2,
    ),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
