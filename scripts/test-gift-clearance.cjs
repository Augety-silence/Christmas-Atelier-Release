const assert = require('node:assert/strict');
const { createGiftTestLoader } = require('./gift-test-loader.cjs');
(async () => {
  const { load, THREE } = await createGiftTestLoader();
  const { GiftBoxes } = load('src/lib/scene/GiftBoxes.ts');
  const gifts = new GiftBoxes();
  await gifts.readyPromise;
  assert.equal(gifts.getContent('0').userData.assetReady, true);
  const point = new THREE.Vector3();
  for (const item of gifts.items) {
    const radius = Math.hypot(item.root.position.x, item.root.position.z);
    assert(radius < 3.05, '礼物聚拢在树脚附近');
  }
  for (let step = 0; step <= 20; step++) {
    for (const item of gifts.items) {
      item.progress = step / 20;
      item.open = true;
    }
    gifts.update(0);
    gifts.root.updateMatrixWorld(true);
    for (const item of gifts.items) {
      // 按每个真实顶点的高度检查树冠，避免世界轴包围盒把空角误判为穿模。
      item.root.traverse(mesh => {
        if (!mesh.isMesh) return;
        const vertices = mesh.geometry.attributes.position;
        for (let vertex = 0; vertex < vertices.count; vertex++) {
          point
            .fromBufferAttribute(vertices, vertex)
            .applyMatrix4(mesh.matrixWorld);
          const crown = 2.28 * THREE.MathUtils.clamp((6 - point.y) / 5.3, 0, 1);
          assert(
            Math.hypot(point.x, point.z) > crown + 0.07,
            `${item.root.userData.giftName}开盖过程应与树冠留净空`,
          );
        }
      });
    }
  }
  for (const item of gifts.items) {
    item.progress = 0.39;
    item.open = true;
  }
  gifts.update(0);
  const teddy = gifts.items[0];
  const bearMesh = teddy.content.getObjectByProperty('isMesh', true);
  const faded = bearMesh.material.opacity;
  assert(faded < 0.1, '礼物刚显现时低透明度渐入');
  gifts.update(2);
  assert(bearMesh.material.opacity > 0.95);
  assert(teddy.content.scale.x > teddy.size * 0.88);

  const { TreeMemories, treePhotoPlacement } = load(
    'src/lib/scene/memories.ts',
  );
  const branches = [];
  for (let i = 0; i < 24; i++) {
    const y = 2 + (i % 6) * 0.62;
    const angle = i * 2.4;
    const radius = (6 - y) * 0.36;
    branches.push({
      end: new THREE.Vector3(
        Math.cos(angle) * radius,
        y,
        Math.sin(angle) * radius,
      ),
      angle,
    });
  }
  const memories = new TreeMemories(branches);
  for (let i = 0; i < branches.length; i++)
    await memories.add(
      { type: 'image/jpeg', name: 'sample.jpg', size: 100 },
      false,
      { position: branches[i].end, angle: branches[i].angle },
    );
  memories.root.updateMatrixWorld(true);
  for (let i = 0; i < branches.length; i++) {
    const object = memories.root.children[i];
    const frame = object.children[0];
    const box = new THREE.Box3().setFromObject(frame);
    const normal = new THREE.Vector3(
      Math.cos(branches[i].angle),
      0,
      Math.sin(branches[i].angle),
    );
    const placement = treePhotoPlacement(branches[i]);
    // 沿树冠径向测实际相框四角，不用旋转后的世界轴包围盒夸大穿模。
    for (const x of [-0.33, 0.33])
      for (const y of [-0.41, 0.41])
        for (const z of [-0.0225, 0.0225]) {
          const point = new THREE.Vector3(x, y, z).applyMatrix4(
            frame.matrixWorld,
          );
          assert(point.dot(normal) > placement.crownRadius + 0.035);
        }
    const radialPosition = Math.hypot(object.position.x, object.position.z);
    assert(radialPosition < placement.crownRadius + 0.14, '照片贴近树冠悬挂');
    assert(box.min.y > 0.8, '相框不拖到地面或礼物区');
    const twig = object.children[2];
    const start = new THREE.Vector3(0, -0.5, 0).applyMatrix4(twig.matrixWorld);
    const end = new THREE.Vector3(0, 0.5, 0).applyMatrix4(twig.matrixWorld);
    assert(
      Math.min(
        start.distanceTo(branches[i].end),
        end.distanceTo(branches[i].end),
      ) < 1e-5,
      '支撑枝条必须接到真实树枝端点',
    );
  }

  const { GiftShowcase } = load('src/lib/scene/GiftShowcase.ts');
  const showcase = new GiftShowcase();
  const source = gifts.getContent('0');
  const sourceMaterial = source.getObjectByProperty('isMesh', true).material;
  const sourceOpacity = sourceMaterial.opacity;
  const sourceGeometry = source.getObjectByProperty('isMesh', true).geometry;
  let geometryDisposed = 0;
  sourceGeometry.addEventListener('dispose', () => geometryDisposed++);
  assert(showcase.open(source, '小熊'));
  assert(showcase.active);
  showcase.update(0.1);
  assert(showcase.openness > 0 && showcase.openness < 1);
  showcase.update(1);
  assert(showcase.openness > 0.999);
  assert.equal(
    sourceMaterial.opacity,
    sourceOpacity,
    '前景淡入不改变原礼物材质',
  );
  showcase.root.traverse(object =>
    assert.equal(object.layers.mask, 2, '模型与照明属于独立礼物层'),
  );
  const before = showcase.root.children[0].rotation.y;
  showcase.rotate(50, 20);
  assert(showcase.root.children[0].rotation.y > before, '拖拽旋转真实三维物体');
  showcase.close();
  showcase.update(0.03);
  const closing = showcase.openness;
  showcase.open(source, '小熊');
  assert.equal(showcase.openness, closing, '快速重开从当前状态继续');
  showcase.close();
  showcase.update(1, true);
  assert(!showcase.active);
  assert(!showcase.root.visible);
  assert.equal(geometryDisposed, 0, '关闭前景不释放共享原模型几何');
  assert(showcase.open(gifts.getContent('1'), '心形吊坠'));
  showcase.update(0, true);
  assert.equal(showcase.openness, 1);
  assert(showcase.root.children[0].rotation.x > 0.8, '平面礼物倾斜展示正面');
  showcase.dispose();
  assert.equal(geometryDisposed, 0);
  console.log(
    '礼物开盖/浮起净空、渐显放大、24相框净空与枝条连接、独立3D查看/旋转/中断/资源释放验证通过',
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
