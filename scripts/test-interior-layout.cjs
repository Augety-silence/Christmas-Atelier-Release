const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createInterior } = load('src/lib/scene/interior.ts');
  const { photoCollageLayout } = load('src/lib/scene/photoCollage.ts');
  const room = createInterior({ loadAssets: false });
  const { PRESETS } = load('src/lib/scene/presets.ts');
  const { createBasement, createBasementAccess } = load(
    'src/lib/scene/Basement.ts',
  );
  const basement = createBasement();
  const woodenMaterials = new Set();
  for (const root of [room.root, basement.root, createBasementAccess()]) {
    root.traverse(object => {
      for (const material of Array.isArray(object.material)
        ? object.material
        : [object.material]) {
        if (material?.name?.startsWith('interior-'))
          woodenMaterials.add(material);
      }
    });
  }
  assert(
    woodenMaterials.size >= 8,
    '覆盖两层墙体、梁柱、家具、照片框、壁炉台和地下门',
  );
  for (const preset of PRESETS) {
    room.setStyle(preset.settings);
    basement.setStyle(preset.settings);
    for (const material of woodenMaterials) {
      const { r, g, b } = material.color;
      assert(
        r * 0.2126 + g * 0.7152 + b * 0.0722 >
          (material.name.includes('trim') ? 0.22 : 0.32),
        '浅木主体与稍深饰边保持明暗层次',
      );
      assert(material.map, '木构件保留细腻纹理');
    }
  }
  let curvedParts = 0;
  for (const root of [room.root, basement.root, createBasementAccess()]) {
    root.traverse(object => {
      const geometry = object.geometry;
      if (!geometry) return;
      const p = geometry.parameters;
      if (geometry.type === 'CylinderGeometry') {
        const radius = Math.max(p.radiusTop, p.radiusBottom);
        const chordError = radius * (1 - Math.cos(Math.PI / p.radialSegments));
        assert(
          p.radialSegments >= 32 && chordError <= radius * 0.005,
          '可见圆柱轮廓不出现少边形截面',
        );
        curvedParts++;
      }
      if (geometry.type === 'TorusGeometry') {
        assert(
          p.tubularSegments >= 48 &&
            p.radius * (1 - Math.cos(Math.PI / p.tubularSegments)) <= 0.001 &&
            p.tube * (1 - Math.cos(Math.PI / p.radialSegments)) <= 0.0006,
          '圆弧中心线和管截面均平滑',
        );
        curvedParts++;
      }
      if (geometry.type === 'TubeGeometry') {
        assert(
          p.tubularSegments >= 16 &&
            p.radialSegments >= 6 &&
            p.radius * (1 - Math.cos(Math.PI / p.radialSegments)) <= 0.0005,
          `${object.name} 茶壶弯嘴与线缆平滑：${JSON.stringify(p)}`,
        );
        curvedParts++;
      }
      if (geometry.type === 'LatheGeometry') {
        assert(
          p.segments >= 64 && p.points.length >= 8,
          '旋转体的周向保持平滑，曲线轮廓由各物件结构测试覆盖',
        );
        assert(
          p.points.every(point => point.x >= 0),
          '旋转体半径有效',
        );
      }
      if (
        [
          'CylinderGeometry',
          'TorusGeometry',
          'TubeGeometry',
          'LatheGeometry',
          'SphereGeometry',
        ].includes(geometry.type)
      ) {
        assert(!object.material.flatShading, '曲面使用平滑法线');
        assert(geometry.attributes.normal, '曲面保留顶点法线');
      }
    });
  }
  assert(curvedParts > 50, '审计覆盖室内圆弧与独立细化的旋转体');
  room.root.updateMatrixWorld(true);
  const floor = new THREE.Box3().setFromObject(
    room.root.getObjectByName('upper-floor'),
  );
  assert(floor.max.x - floor.min.x >= 12, '一层宽度扩大至约12米');
  assert(floor.max.z - floor.min.z >= 10, '一层进深扩大至约10米');
  const ceiling = new THREE.Box3().setFromObject(
    room.root.getObjectByName('upper-ceiling'),
  );
  assert(Math.abs(ceiling.min.y - 3.76) < 1e-6, '扩建不拉伸一层家具和层高');
  assert.equal(room.door.root.position.z, 5.4, '正门跟随新前墙');
  const photosBounds = new THREE.Box3().setFromObject(room.wall.root);
  assert(
    photosBounds.min.y > 1.24 && photosBounds.max.y < 3.12,
    '照片板位于书桌上方',
  );
  assert(
    photosBounds.min.z > -4.53 && photosBounds.max.z < -4.3,
    '照片板贴后墙且不穿墙',
  );
  for (const name of ['upper-right-back-wall', 'upper-right-front-wall']) {
    const wall = new THREE.Box3().setFromObject(
      room.root.getObjectByName(name),
    );
    assert(
      wall.max.z <= 2.34 + 1e-6 || wall.min.z >= 3.66 - 1e-6,
      '扩建右墙绕开地下入口',
    );
  }
  const bookshelf = room.root.getObjectByName('bookshelf');
  assert(bookshelf, '书柜需要归属完整柜体');
  const front = new THREE.Vector3(0, 0, 1).applyQuaternion(
    bookshelf.quaternion,
  );
  assert(front.x > 0.99 && Math.abs(front.z) < 0.001, '书柜正面朝客厅 +X');
  const shelfBounds = new THREE.Box3().setFromObject(bookshelf);
  assert(
    shelfBounds.min.x > -5.92 && shelfBounds.max.x < -5.45,
    '书柜背靠左墙且不穿墙',
  );
  const books = bookshelf.children.filter(o => o.name === 'shelf-book');
  assert.equal(books.length, 28);
  for (const book of books) {
    book.geometry.computeBoundingBox();
    const local = book.geometry.boundingBox.clone().applyMatrix4(book.matrix);
    assert(
      Math.abs(local.min.y - book.userData.supportY) < 1e-6,
      '书底落在层板上',
    );
    assert(local.min.x > -0.445 && local.max.x < 0.445, '书不能穿左右柜板');
    assert(
      local.min.z > -0.165 && local.max.z < 0.18,
      '书不能穿背板或伸出柜前',
    );
  }
  const hearth = new THREE.Box3().setFromObject(room.fireplace.root);
  assert(!shelfBounds.intersectsBox(hearth), '书柜不与壁炉相交');
  const table = room.root.getObjectByName('coffee-table');
  const tabletop = table.children.find(
    o =>
      o.geometry?.type === 'BoxGeometry' && o.geometry.parameters.width === 1.9,
  );
  const tableBounds = new THREE.Box3().setFromObject(tabletop);
  for (const name of ['snacks-plate']) {
    const bounds = new THREE.Box3().setFromObject(
      room.root.getObjectByName(name),
    );
    assert(
      Math.abs(bounds.min.y - tableBounds.max.y) < 0.0011,
      `${name}接触桌面`,
    );
    assert(
      bounds.min.x >= tableBounds.min.x - 0.001 &&
        bounds.max.x <= tableBounds.max.x + 0.001,
      `${name}不越出桌面左右`,
    );
    assert(
      bounds.min.z >= tableBounds.min.z - 0.001 &&
        bounds.max.z <= tableBounds.max.z + 0.001,
      `${name}不越出桌面前后`,
    );
  }
  const tea = new THREE.Box3().setFromObject(
    room.root.getObjectByName('snacks-plate'),
  );
  const candle = new THREE.Box3().setFromObject(
    room.root.getObjectByName('table-candle'),
  );
  assert(!tea.intersectsBox(candle), '拼盘和蜡烛不穿插');
  const obstacles = [];
  room.root.traverse(object => {
    if (object.userData.walkObstacle)
      obstacles.push(new THREE.Box3().setFromObject(object));
  });
  const route = [
    [0, 4.55],
    [0, 2.95],
    [5.0, 2.95],
  ];
  for (let segment = 1; segment < route.length; segment++) {
    for (let i = 0; i <= 100; i++) {
      const t = i / 100;
      const x =
        route[segment - 1][0] + (route[segment][0] - route[segment - 1][0]) * t;
      const z =
        route[segment - 1][1] + (route[segment][1] - route[segment - 1][1]) * t;
      for (const box of obstacles)
        assert(
          !(
            x > box.min.x - 0.2 &&
            x < box.max.x + 0.2 &&
            z > box.min.z - 0.2 &&
            z < box.max.z + 0.2
          ),
          '玄关中央通路转向地下入口保留人物半径',
        );
    }
  }
  const clock = new THREE.Box3().setFromObject(
    room.root.getObjectByName('wall-clock'),
  );
  assert(clock.max.z < 1.8, '墙钟不占地下入口门洞');
  const collage = photoCollageLayout(4);
  assert.equal(collage.length, 24);
  assert.equal(
    new Set(collage.map(p => p.recordIndex)).size,
    4,
    '印刷副本不增加虚构条目',
  );
  assert(
    Math.max(...collage.map(p => p.scale)) -
      Math.min(...collage.map(p => p.scale)) >
      0.12,
    '拼贴具有自然大小变化',
  );
  assert(
    Math.max(...collage.map(p => p.rotation)) -
      Math.min(...collage.map(p => p.rotation)) >
      0.4,
    '纸张方向不机械一致',
  );
  for (const memoryCount of [1, 4, 7, 12, 17, 24]) {
    for (const p of photoCollageLayout(memoryCount)) {
      const halfX =
        (0.43 * Math.abs(Math.cos(p.rotation)) +
          0.55 * Math.abs(Math.sin(p.rotation))) *
        p.scale;
      const halfY =
        (0.55 * Math.abs(Math.cos(p.rotation)) +
          0.43 * Math.abs(Math.sin(p.rotation))) *
        p.scale;
      assert(
        p.x - halfX > 0.03 && p.x + halfX < 3.97,
        '旋转后拍立得仍在木框内',
      );
      assert(
        p.y - halfY >= 1.119 && p.y + halfY < 3.55,
        '拼贴避开底部故事纸条',
      );
    }
  }
  room.wall.setPhotos(
    Array.from({ length: 4 }, (_, index) => ({
      record: {
        id: String(index),
        name: '冬景',
        src: `sample-${index}`,
        story: '冬日',
        example: true,
      },
      texture: new THREE.Texture(),
    })),
  );
  room.wall.root.updateMatrixWorld(true);
  const collageGroup = room.wall.root.getObjectByName('polaroid-collage');
  const notes = collageGroup.children.filter(
    o => o.geometry?.type === 'PlaneGeometry',
  );
  assert.equal(notes.length, 4, '每条真实回忆仅一张故事纸条');
  for (const note of notes) {
    const image = note.material.map.image;
    assert.equal(
      image.width / image.height,
      note.geometry.parameters.width / note.geometry.parameters.height,
      '故事纹理与纸条比例一致，汉字不被横向拉伸',
    );
  }
  const printGroups = collageGroup.children.filter(
    o => o.name === 'memory-print-group',
  );
  assert.equal(printGroups.length, 4);
  assert.equal(room.wall.root.userData.printCount, 24);
  for (const group of printGroups) {
    assert.equal(
      group.children.filter(o => o instanceof THREE.InstancedMesh).length,
      4,
      '每条回忆仅4个实例批次',
    );
    const pictures = group.children.find(o => o.material?.map);
    assert.equal(pictures.count, 6);
    const matrix = new THREE.Matrix4();
    pictures.getMatrixAt(0, matrix);
    const center = new THREE.Vector3(0, 0.065, 0.0012)
      .applyMatrix4(matrix)
      .applyMatrix4(pictures.matrixWorld);
    const ray = new THREE.Raycaster(
      new THREE.Vector3(center.x, center.y, center.z + 1),
      new THREE.Vector3(0, 0, -1),
    );
    const hit = ray.intersectObject(pictures)[0];
    assert(
      hit && hit.object.parent.userData.memoryId === group.userData.memoryId,
      '实例化照片仍指向真实回忆',
    );
  }
  console.log(
    '一层结构、紧凑家居布局和连续地下入口通路通过；书柜朝向/归属/支撑、桌面接触、地下入口动线和24张印刷副本对应4条回忆通过。',
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
