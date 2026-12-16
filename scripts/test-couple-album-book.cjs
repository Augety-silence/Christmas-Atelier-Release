const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createCoupleAlbumBook, COUPLE_ALBUM_COVERS } = load('src/lib/scene/props/CoupleAlbumBook.ts');
  const album = createCoupleAlbumBook({ loadAssets: false });
  const second = createCoupleAlbumBook({ loadAssets: false });
  album.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(album);
  assert(Math.abs(bounds.min.y) < 1e-9, '印刷封底就是实际承托面');
  assert(Math.abs((bounds.max.x - bounds.min.x) - (bounds.max.z - bounds.min.z)) < 0.003,
    '实体相册封面为方形，细圆脊不改变书体比例');
  assert(bounds.max.y > 0.045 && bounds.max.y < 0.05, '约4.8cm实体装订厚度');
  for (const side of ['front', 'back']) {
    const mesh = album.getObjectByName(`couple-album-${side}-cover`);
    assert(mesh && mesh.material === second.getObjectByName(mesh.name).material, '相册复用印刷材质');
    assert(COUPLE_ALBUM_COVERS[side].endsWith(`memories/album/${side}-cover.webp`));
    assert(fs.statSync(`src/assets/memories/album/${side}-cover.webp`).size < 900000,
      '复用既有压缩素材，没有再次打包大PNG');
    const geometry = mesh.geometry;
    const normal = geometry.getAttribute('normal');
    assert((side === 'front' ? normal.getY(0) : -normal.getY(0)) > 0.99, '封面与封底朝外');
    const p = geometry.getAttribute('position'), uv = geometry.getAttribute('uv');
    // 原图上沿始终朝书头(-z)；后封面横向反转以便从书外阅读。
    for (let i = 0; i < p.count; i++) {
      assert(Math.sign(p.getZ(i)) === Math.sign(0.5 - uv.getY(i)), '封面/封底书头一致');
      assert(Math.sign(p.getX(i)) === (side === 'front' ? 1 : -1) * Math.sign(uv.getX(i) - 0.5),
        '封底从外侧阅读时不会镜像');
    }
  }
  let triangles = 0, meshes = 0;
  album.traverse(mesh => {
    if (!mesh.isMesh) return;
    meshes++;
    const p = mesh.geometry.getAttribute('position');
    for (const v of p.array) assert(Number.isFinite(v));
    triangles += (mesh.geometry.index?.count ?? p.count) / 3;
  });
  assert(meshes <= 6 && triangles < 4500, '相册细化有明确网格预算');
  const room = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false });
  room.root.updateMatrixWorld(true);
  const tableAlbum = room.root.getObjectByName('table-album');
  assert(tableAlbum?.userData.albumBook && tableAlbum.userData.roomFocus, '方形实体相册接入原茶几及观察点');
  assert.equal(tableAlbum.parent.name, 'coffee-table');
  const tableTop = tableAlbum.parent.getObjectByName('imported-furniture-model');
  assert(tableTop, '存在实际导入的圆形茶几');
  const tableSupport = new THREE.Box3().setFromObject(tableTop).max.y;
  assert(Math.abs(new THREE.Box3().setFromObject(tableAlbum).min.y - tableSupport) < 1e-7,
    '相册贴合真实桌板；整桌落地平移不能误判为相册悬空');
  for (const name of ['snacks-plate', 'table-candle']) {
    const item = room.root.getObjectByName(name);
    assert(!new THREE.Box3().setFromObject(tableAlbum).intersectsBox(new THREE.Box3().setFromObject(item)),
      `实体相册和${name}保留净空`);
  }
  console.log(JSON.stringify({ meshes, triangles, footprint: [bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z],
    thickness: bounds.max.y, tableSupport, originalCovers: true }));
})().catch(error => { console.error(error); process.exitCode = 1; });
