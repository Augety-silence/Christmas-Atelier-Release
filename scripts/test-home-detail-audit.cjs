const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

/** 对真实桌面物件、光路和首次靠近路线作审计，检查局部细节不会破坏可达性。 */
(async () => {
  const { load, THREE } = await createSceneLoader();
  const room = load('src/lib/scene/interior.ts').createInterior({
    loadAssets: false,
  });
  await room.readyPromise;
  room.root.visible = true;
  room.wall.setPhotos(
    Array.from({ length: 24 }, (_, i) => ({
      record: { id: `audit-${i}`, name: '冬天的回忆', src: '', example: true },
      texture: new THREE.Texture(),
    })),
  );
  room.root.updateMatrixWorld(true);
  const get = name => {
    const object = room.root.getObjectByName(name);
    assert(object, `${name} 已接入真实一层场景`);
    return object;
  };
  const box = object => new THREE.Box3().setFromObject(object, true);
  const desk = get('arc-memory-desk');
  const laptop = get('arc-desk-mac-laptop');
  const desktop = get('arc-continuous-desktop');
  assert(!room.root.getObjectByName('mac-side-desk'), '独立小桌已撤掉');
  const monitor = get('large-study-monitor');
  assert.equal(laptop.parent, desk, 'Mac放回环形书桌转角');
  assert(
    laptop.position.x < -1.6 && laptop.position.z < -0.2,
    'Mac位于指定左侧转角',
  );
  assert.equal(
    laptop.userData.easterEgg,
    'study-computer',
    'Mac打开独立电脑横图',
  );
  assert(
    !desk.getObjectByName('arc-desk-teapot') &&
      !desk.getObjectByName('arc-desk-coffee-cup'),
    '圈出的茶具已移除',
  );
  assert(
    Math.abs(laptop.userData.presentationScale - 16 / 13) < 1e-6,
    '转角Mac沿用已确认的16英寸实际比例',
  );
  const papers = desk.children.filter(o =>
    o.name.startsWith('cet6-exam-paper-'),
  );
  assert.equal(papers.length, 11, '桌面有十一张错落叠放的试卷');
  assert.equal(
    monitor.userData.easterEgg,
    'study-computer',
    '显示器与草稿纸使用不同点击内容',
  );
  const mainTop = box(get('arc-continuous-desktop')).max.y;
  const downPaper = new THREE.Vector3(0, -1, 0);
  for (const paper of papers) {
    assert.equal(
      paper.userData.easterEgg,
      'cet6-june-2026',
      '每张试卷可点开彩蛋',
    );
    const bounds = box(paper);
    assert(
      bounds.min.y >= mainTop && bounds.min.y < mainTop + 0.015,
      '纸张真实贴桌或叠在前一张上',
    );
    for (const x of [bounds.min.x + 0.01, bounds.max.x - 0.01])
      for (const z of [bounds.min.z + 0.01, bounds.max.z - 0.01])
        assert(
          new THREE.Raycaster(
            new THREE.Vector3(x, mainTop + 1, z),
            downPaper,
          ).intersectObject(get('arc-continuous-desktop')).length,
          '试卷投影有真实桌面承托',
        );
    for (const part of [
      'monitor-stand',
      'monitor-weighted-base',
      'monitor-thin-housing',
    ])
      assert(!bounds.intersectsBox(box(get(part))), '纸张与显示器实体分开');
  }
  assert(
    Math.abs(box(monitor).getSize(new THREE.Vector3()).x - 0.624) < 0.001 &&
      monitor.userData.screenDiagonalInches > 27 &&
      monitor.userData.screenDiagonalInches < 28 &&
      monitor.userData.screenDiagonalInches > laptop.userData.screenDiagonalInches * 1.6,
    '中央显示器沿用约62.4厘米宽的27英寸规格，并明显大于16英寸Mac',
  );
  const laptopBounds = box(laptop);
  const top = box(desktop).max.y;
  assert(laptop.userData.inspectable, 'Mac 可进入独立三维展示');
  assert.equal(laptop.userData.inspectName, 'Mac笔记本');
  assert.equal(laptop.userData.supportSurface.name, 'arc-desktop');
  for (const [name, maximum] of [
    ['mac-screen', 0.8],
    ['mac-apple-logo', 1.2],
  ]) {
    const part = get(name);
    assert(part.isMesh, `${name} 为真实几何`);
    const materials = Array.isArray(part.material)
      ? part.material
      : [part.material];
    assert(
      materials.some(
        material =>
          material.isMeshStandardMaterial &&
          material.emissiveIntensity > 0 &&
          material.emissiveIntensity <= maximum &&
          material.emissive.r > 0 &&
          material.emissive.g > 0 &&
          material.emissive.b > 0,
      ),
      `${name} 使用克制的真实发光材质`,
    );
  }
  assert(Math.abs(laptopBounds.min.y - top) < 0.00001, '电脑底脚真实落桌');
  const dimensions = laptopBounds.getSize(new THREE.Vector3());
  assert(dimensions.x > 0.35 && dimensions.x < 0.43, '转角电脑展示体量更清楚');
  assert(dimensions.y > 0.19 && dimensions.y < 0.31, '屏幕为打开的笔记本');
  assert(dimensions.z > 0.25 && dimensions.z < 0.43, '打开屏幕后体积合理');
  const down = new THREE.Vector3(0, -1, 0);
  for (const x of [laptopBounds.min.x + 0.01, laptopBounds.max.x - 0.01])
    for (const z of [laptopBounds.min.z + 0.01, laptopBounds.max.z - 0.01]) {
      const hits = new THREE.Raycaster(
        new THREE.Vector3(x, top + 1, z),
        down,
      ).intersectObject(desktop, false);
      assert(
        hits.length && Math.abs(hits[0].point.y - top) < 0.00001,
        '电脑全部外缘投影都有实际桌面承托',
      );
    }
  for (const name of [
    'large-study-monitor',
    'arc-desk-adjustable-lamp',
    ...desk.children
      .filter(o => o.name.startsWith('arc-desk-book-'))
      .map(o => o.name),
  ])
    assert(
      !laptopBounds.intersectsBox(box(get(name))),
      `Mac 与 ${name} 不穿模`,
    );

  let triangles = 0;
  let visibleMeshes = 0;
  let actualLights = 0;
  laptop.traverse(object => {
    if (object.isLight && object.intensity > 0) actualLights++;
    if (!object.isMesh || !object.visible) return;
    visibleMeshes++;
    const geometry = object.geometry;
    triangles +=
      ((geometry.index?.count ?? geometry.attributes.position.count) / 3) *
      (object.isInstancedMesh ? object.count : 1);
    for (const attribute of [
      geometry.attributes.position,
      geometry.attributes.normal,
    ])
      if (attribute)
        for (const value of attribute.array)
          assert(Number.isFinite(value), '笔记本所有真实顶点和法线有效');
  });
  assert(triangles < 32000, '精细电脑独立预算低于3.2万三角');
  assert(visibleMeshes <= 15, '键帽与细孔使用合批或实例化');
  assert.equal(actualLights, 0, '电脑微光使用发光材质，保留照片墙主光层次');
  const wash = get('memory-photo-wall-wash');
  const light = wash.getWorldPosition(new THREE.Vector3());
  const direction = wash.target
    .getWorldPosition(new THREE.Vector3())
    .sub(light)
    .normalize();
  const hit = new THREE.Raycaster(
    light,
    direction,
    0.01,
    wash.distance,
  ).intersectObject(room.root, true)[0];
  assert(hit, '暖黄台灯光路命中真实几何');
  let ancestor = hit.object;
  while (ancestor && ancestor !== room.wall.root) ancestor = ancestor.parent;
  assert(ancestor, '新增办公内容没有遮挡台灯到照片墙的光路');

  const bounds = { minX: -5.65, maxX: 5.65, minZ: -4.27, maxZ: 5.12 };
  const { WalkControls, canWalkAt } = load('src/lib/scene/WalkControls.ts');
  const walker = {};
  WalkControls.prototype.setInteriorObstacles.call(walker, room.root, bounds);
  const safe = (x, z) => canWalkAt(x, z, true, walker.obstacles, bounds);
  const focusData = desk.userData.roomFocus;
  assert.equal(focusData.id, 'upper-desk');
  assert(
    focusData.target.y < focusData.position.y - 0.5,
    '主桌靠近后俯视桌面详情',
  );
  const deskViewHit = new THREE.Raycaster(
    focusData.position,
    focusData.target.clone().sub(focusData.position).normalize(),
    0.01,
    5,
  ).intersectObject(desk, true)[0];
  assert(
    deskViewHit && deskViewHit.point.y < focusData.position.y - 0.3,
    '俯视光轴命中真实书桌物件，而不是看向空处',
  );
  assert.equal(
    laptop.userData.roomFocus.id,
    'upper-mac',
    '转角Mac保留独立安全对位',
  );
  assert(
    safe(focusData.position.x, focusData.position.z),
    '桌后观看点有完整人物净空',
  );
  assert(safe(2.2, -2.56), '原照片墙正面落点继续保持净空');
  const { ExhibitFocus } = load('src/lib/scene/ExhibitFocus.ts');
  const camera = new THREE.PerspectiveCamera();
  const controls = {
    enabled: true,
    target: new THREE.Vector3(0, 1.55, -2.9),
    update() {},
  };
  const focus = new ExhibitFocus(camera, controls, safe, bounds);
  for (const focusData of [desk.userData.roomFocus, laptop.userData.roomFocus])
    for (const [name, start] of [
      ['入口', [0, 2.05, 4.4]],
      ['照片墙', [2.2, 1.85, -2.56]],
      ['展示柜', [3.15, 1.55, -1.4]],
    ]) {
      camera.position.set(...start);
      focus.clear();
      assert.equal(
        focus.request(focusData.id, focusData.position, focusData.target),
        'moving',
        `从${name}首次点击办公区先对位`,
      );
      for (let i = 0; i < 180; i++) {
        focus.update(1 / 60);
        assert(
          safe(camera.position.x, camera.position.z),
          `从${name}全程不穿过家具`,
        );
      }
      assert.equal(focus.focusedId, focusData.id, `从${name}完整到达桌后`);
      assert.equal(
        focus.request(focusData.id, focusData.position, focusData.target),
        'detail',
        `从${name}第二次点击才展示细节`,
      );
      assert(controls.enabled, '到位后恢复自由视角');
    }
  console.log(
    JSON.stringify(
      {
        passed: true,
        laptopTriangles: triangles,
        laptopVisibleMeshes: visibleMeshes,
        laptopBounds: {
          min: laptopBounds.min.toArray(),
          max: laptopBounds.max.toArray(),
        },
        focus: {
          position: focusData.position.toArray(),
          target: focusData.target.toArray(),
        },
        testedApproaches: 6,
        monitorWidth: box(monitor).getSize(new THREE.Vector3()).x,
        papers: desk.children.filter(o => o.name.startsWith('cet6-exam-paper-'))
          .length,
      },
      null,
      2,
    ),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
