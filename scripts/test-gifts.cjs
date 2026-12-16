const fs = require('node:fs');
const assert = require('node:assert/strict');
const { createGiftTestLoader } = require('./gift-test-loader.cjs');

(async () => {
  const { load, THREE } = await createGiftTestLoader();
  const { GiftBoxes } = load('src/lib/scene/GiftBoxes.ts');
  const gifts = new GiftBoxes();
  const stableSource = gifts.getContent('0');
  await gifts.readyPromise;
  assert.equal(
    gifts.getContent('0'),
    stableSource,
    '异步加载保持拾取与前景引用稳定',
  );
  assert.equal(
    stableSource.userData.assetReady,
    true,
    stableSource.userData.assetError,
  );
  assert.equal(gifts.items.length, 5);
  assert.equal(
    new Set(gifts.items.map(item => item.root.userData.giftName)).size,
    5,
  );
  let bearTriangles = 0;
  let bearMeshes = 0;
  stableSource.traverse(mesh => {
    if (!mesh.isMesh) return;
    bearMeshes++;
    bearTriangles +=
      (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) /
      3;
  });
  assert.equal(bearMeshes, 5, '真实坐姿小熊有独立毛绒、缎带与面部 mesh');
  assert.equal(bearTriangles, 22040);
  let nose;
  stableSource.traverse(object => {
    if (object.isMesh && object.material.name === 'nose') nose = object;
  });
  assert(nose, '小熊模型包含独立鼻子构件');
  const noseBounds = new THREE.Box3().setFromObject(nose);
  assert(
    noseBounds.getCenter(new THREE.Vector3()).z > 0,
    '小熊的脸朝向礼物查看者',
  );
  assert(fs.statSync('src/assets/models/gifts/teddy-bear.glb').size < 550000);
  for (let i = 0; i < gifts.items.length; i++) {
    const item = gifts.items[i];
    let meshes = 0;
    item.content.traverse(object => {
      if (object.isMesh) meshes++;
    });
    assert(meshes >= 3, `${i}: 礼物由实际模型构件组成`);
    assert(item.materialOpacity.size > 0, '异步加载的材质也参与渐显');
    assert.equal(item.content.visible, false);
    const walls = item.root.children.filter(
      o => o.isMesh && o.geometry.type === 'BoxGeometry',
    );
    assert(
      walls.every(
        o =>
          Math.min(
            o.geometry.parameters.width,
            o.geometry.parameters.height,
            o.geometry.parameters.depth,
          ) <
          item.size * 0.06,
      ),
      '盒体为薄壁',
    );
    assert(
      item.lid.getObjectByName('satin-ribbon-bow'),
      '每盒均使用现成 RibbonGeometry 宽缎带',
    );
    assert.equal(gifts.toggle(String(i)).open, true);
    for (let step = 0; step < 100; step++) gifts.update(0.04);
    assert(item.lid.rotation.x < -1.8);
    assert.equal(item.content.visible, true);
    item.root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(item.content);
    assert(
      bounds.max.y > item.root.position.y + item.height,
      '实际模型升出盒沿',
    );
    for (const [material, initial] of item.materialOpacity)
      assert(material.opacity > initial.opacity * 0.99);
    gifts.toggle(String(i));
    gifts.update(0.016, true);
    assert(Math.abs(item.lid.rotation.x) < 0.00001);
    assert.equal(item.content.visible, false);
  }
  assert(gifts.items[1].content.getObjectByName('heart-pendant-gift'));
  assert(gifts.items[2].content.getObjectByName('music-box-gift'));
  assert(gifts.items[3].content.getObjectByName('knitted-scarf-gift'));
  assert(!gifts.root.getObjectByName('winter-snow-globe-gift'), '没有未指定的雪景球礼盒');
  assert(gifts.items[4].content.getObjectByName('envelope-flap-hinge'));
  assert.equal(gifts.toggle('20'), null);
  assert.equal(gifts.toggle('01'), null);
  console.log(
    `真实小熊 GLB (${bearTriangles} 三角形 / ${bearMeshes} mesh)、本地异步加载、宽缎带、吊坠与分层信封、五盒开盖/渐显通过`,
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
