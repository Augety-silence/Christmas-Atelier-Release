const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { THREE, load } = await createSceneLoader();
  const box = load('src/lib/scene/gifts/MusicBox.ts').createMusicBoxGift();
  box.updateMatrixWorld(true);
  const part = name => {
    const object = box.getObjectByName(name);
    assert(object, `${name} 是独立可审计构件`);
    return object;
  };
  const body = part('musicbox-walnut-case');
  const bed = part('musicbox-movement-bed');
  const drum = part('musicbox-pinned-cylinder');
  const comb = part('musicbox-metal-comb');
  const stands = part('musicbox-bearing-stands');
  const mechanics = part('musicbox-pins-axles-and-winding-key');
  const cover = part('musicbox-clear-dome');
  const note = part('musicbox-sculpted-musical-note');
  const bounds = new THREE.Box3().setFromObject(box);
  assert(bounds.min.y >= 0.02, '底部不进入礼盒内衬');
  assert(bounds.max.y <= 0.5, '延续礼物原尺寸');
  assert(bounds.getSize(new THREE.Vector3()).x < 0.5, '侧钥匙仍保持紧凑轮廓');
  assert(bounds.getSize(new THREE.Vector3()).z < 0.47, '圆主体直径约46厘米');
  const ray = new THREE.Raycaster(
    new THREE.Vector3(0, 0.6, 0),
    new THREE.Vector3(0, -1, 0),
  );
  assert(
    Math.abs(ray.intersectObject(body)[0].point.y - 0.126) < 1e-6,
    '木壳中央真实凹座',
  );
  assert(
    Math.abs(new THREE.Box3().setFromObject(bed).max.y - 0.168) < 1e-6,
    '机芯底座顶面精确',
  );
  assert(
    Math.abs(new THREE.Box3().setFromObject(stands).min.y - 0.168) < 1e-6,
    '滚筒支架落于机芯板',
  );
  assert(
    Math.abs(new THREE.Box3().setFromObject(comb).min.y - 0.168) < 1e-6,
    '梳齿固定柱真实支撑',
  );
  assert.equal(drum.userData.axis, '+x');
  const axlePassage = new THREE.Raycaster(
    new THREE.Vector3(-0.2, 0.228, -0.059),
    new THREE.Vector3(1, 0, 0),
  );
  assert.equal(
    axlePassage.intersectObject(stands).length,
    0,
    '两端支架真实通孔避开滚筒轴',
  );
  assert.equal(drum.userData.pins.length, 48, '滚筒有真实针阵');
  for (const pin of drum.userData.pins) {
    const relative = new THREE.Vector3(...pin.center).sub(
      new THREE.Vector3(...drum.userData.center),
    );
    relative.x = 0;
    assert(
      Math.abs(relative.length() - drum.userData.radius - 0.001) < 1e-8,
      '拨针在滚筒表面',
    );
    assert(
      pin.center[0] >= -0.073 && pin.center[0] <= 0.073,
      '针点不超出滚筒端面',
    );
  }
  assert.equal(comb.userData.teeth.length, 16, '独立音梳齿');
  for (const tooth of comb.userData.teeth) {
    assert(
      tooth.anchoredZ === 0.061 && tooth.tipZ < -0.016,
      '梳齿固定梁与滚筒有合理距离',
    );
    assert(tooth.bottomY > 0.22, '音梳保留自由振动空间');
  }
  const shaft = mechanics.userData.windingShaft;
  assert(shaft.minX < 0.215 && shaft.maxX > 0.25, '侧轴真实穿入木壁');
  assert(mechanics.userData.keyGripPlaneX > 0.24, '双耳钥匙位于盒外');
  const noteBounds = new THREE.Box3().setFromObject(note);
  assert(Math.abs(noteBounds.min.y - 0.168) < 1e-6, '音符支杆有底盘支撑');
  assert(noteBounds.max.y > 0.44, '音乐符号是可见完整雕塑');
  assert(
    cover.material.transparent &&
      !cover.material.depthWrite &&
      !cover.castShadow,
    '玻璃稳定透明不遮机芯阴影',
  );
  assert(cover.userData.intentionalOpenBase, '玻璃罩开口插入铜座');
  assert(
    new THREE.Box3().setFromObject(cover).min.y < 0.17,
    '罩与框座真实接合',
  );
  assert(
    box.userData.assetSource.includes('MIT') &&
      box.userData.licenseURL.includes('LICENSE'),
    '许可出处明确',
  );
  let triangles = 0;
  let draws = 0;
  box.traverse(object => {
    if (!object.isMesh) return;
    const geometry = object.geometry;
    const positions = geometry.getAttribute('position');
    const normals = geometry.getAttribute('normal');
    assert(positions && normals, '模型有完整表面和法线');
    for (let i = 0; i < positions.count; i++) {
      assert(
        Number.isFinite(positions.getX(i)) &&
          Number.isFinite(positions.getY(i)) &&
          Number.isFinite(positions.getZ(i)),
      );
      assert(
        Number.isFinite(normals.getX(i)) &&
          Number.isFinite(normals.getY(i)) &&
          Number.isFinite(normals.getZ(i)),
      );
    }
    if (geometry.type === 'LatheGeometry')
      assert(geometry.parameters.segments >= 80, '大圆轮廓平滑');
    assert(!object.material.transmission, '不启用实时折射');
    triangles += (geometry.index?.count ?? positions.count) / 3;
    draws++;
  });
  assert(
    triangles <= 25000 && draws <= 12,
    `${triangles} tris / ${draws} draws`,
  );
  assert.equal(triangles, box.userData.triangleCount);
  assert.equal(draws, box.userData.meshCount);
  console.log(
    JSON.stringify({ ok: true, triangles, draws, bounds: box.userData.bounds }),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
