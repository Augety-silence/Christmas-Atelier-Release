const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const factories = load('src/lib/scene/props/CoupleCameras.ts');
  const results = [];
  for (const [factory, expectedHeight, lensLength, expectedDepth, bodySize] of [
    ['createSonyA7CII', 0.097, 0.1133, 0.2011, [0.124, 0.0711, 0.0634]],
    ['createFujiXT50', 0.084, 0.0714, 0.12335, [0.1238, 0.084, 0.0488]],
  ]) {
    const root = factories[factory]();
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(root);
    const size = bounds.getSize(new THREE.Vector3());
    assert(Math.abs(bounds.min.y) < 1e-7, '相机底框落在陈列面');
    assert(size.x > 0.122 && size.x < 0.135, '机宽与约124毫米本体及侧挂环一致');
    assert(
      Math.abs(size.y - expectedHeight) < 0.002,
      '整机高度计入机身、镜头与遮光罩',
    );
    assert(
      Math.abs(size.z - expectedDepth) < 0.002,
      '整机深度计入镜头、后取景器与遮光罩',
    );
    assert.deepEqual(
      Array.from(root.userData.specification.bodySize),
      bodySize,
      '机身尺寸仍遵循官方参数',
    );
    assert.equal(root.userData.frontAxis, '+Z');
    assert(
      root.userData.inspectable && root.userData.inspectName,
      '已提供展柜详情信息',
    );
    assert.equal(root.userData.specification.lensLength, lensLength);
    assert(
      root.userData.specification.source.startsWith('https://www.'),
      '保存官方规格链接',
    );
    const glass = root.getObjectByName('camera-recessed-coated-front-element');
    const barrel = root.getObjectByName(
      'camera-continuous-stepped-lens-barrel',
    );
    assert(glass && barrel, '真实镜筒与前镜片存在');
    const glassBounds = new THREE.Box3().setFromObject(glass);
    const barrelBounds = new THREE.Box3().setFromObject(barrel);
    assert(glassBounds.min.y > bounds.min.y, '前镜片未沉入底框');
    assert(glassBounds.max.z < barrelBounds.max.z, '前镜片真实内嵌于滤镜口');
    const centre = glassBounds.getCenter(new THREE.Vector3());
    const ray = new THREE.Raycaster(
      new THREE.Vector3(centre.x, centre.y, 0.3),
      new THREE.Vector3(0, 0, -1),
    );
    const hit = ray
      .intersectObject(root, true)
      .find(h => !h.object.material.transparent);
    assert.equal(hit?.object, glass, '从正前方看进镜筒能看到实际镜片');
    if (factory === 'createSonyA7CII') {
      const hood = root.getObjectByName('sony-alc-sh152-petal-lens-hood');
      assert(hood, '24–105 G 配有原厂花瓣遮光罩');
      assert.equal(hood.userData.accessory, 'ALC-SH152');
      const hoodBounds = new THREE.Box3().setFromObject(hood);
      assert(
        Math.abs(hoodBounds.max.z - root.userData.hoodFront) < 1e-6,
        '遮光罩真实前沿与包围盒一致',
      );
      assert(hoodBounds.min.z < barrelBounds.max.z, '遮光罩安装环咬合镜筒前口');
      const edges = new Map();
      const index = hood.geometry.index;
      for (let i = 0; i < index.count; i += 3) {
        for (let j = 0; j < 3; j++) {
          const a = index.getX(i + j);
          const b = index.getX(i + ((j + 1) % 3));
          const key = a < b ? `${a}:${b}` : `${b}:${a}`;
          edges.set(key, (edges.get(key) || 0) + 1);
        }
      }
      assert(
        [...edges.values()].every(count => count === 2),
        '花瓣罩薄壁所有边均闭合，无缺面',
      );
      const positions = hood.geometry.getAttribute('position');
      const frontReach = [];
      for (let i = 0; i < root.userData.radialSegments; i++)
        frontReach.push(positions.getZ(3 * root.userData.radialSegments + i));
      assert(
        Math.max(...frontReach) - Math.min(...frontReach) > 0.02,
        '花瓣前沿具有连续弧形长短瓣',
      );
      assert(root.getObjectByName('sony-g-lens-badge'), '镜筒侧面有 G 标记');
      assert(
        root.getObjectByName('sony-zoom-focal-length-scale'),
        '镜筒上方有变焦刻度',
      );
    }
    if (factory === 'createFujiXT50') {
      const eyecup = root.getObjectByName('fuji-left-round-evf-eyecup');
      const viewfinder = root.getObjectByName(
        'fuji-left-electronic-viewfinder',
      );
      const flash = root.getObjectByName(
        'fuji-top-integrated-pop-up-flash-lid',
      );
      assert(
        eyecup && viewfinder && flash,
        '左侧圆形 EVF 与中央顶部闪光灯分开建模',
      );
      assert.equal(root.userData.viewfinder.position, 'rear-left');
      assert.equal(root.userData.flash.position, 'top-center');
      assert.equal(flash.userData.state, 'closed');
      const viewfinderBounds = new THREE.Box3().setFromObject(viewfinder);
      const eyecupBounds = new THREE.Box3().setFromObject(eyecup);
      const flashBounds = new THREE.Box3().setFromObject(flash);
      const viewfinderCentre = viewfinderBounds.getCenter(new THREE.Vector3());
      assert(
        viewfinderCentre.x > 0.035 &&
          viewfinderCentre.x < 0.05 &&
          viewfinderBounds.max.z < 0,
        'EVF 位于机背观察的左侧（+X），而非中央或镜头正面',
      );
      assert(
        Math.abs(flashBounds.getCenter(new THREE.Vector3()).x) < 0.005 &&
          eyecupBounds.min.x > flashBounds.max.x &&
          eyecupBounds.max.x < bounds.max.x &&
          eyecupBounds.max.y < flashBounds.min.y,
        '眼杯在机身宽度内且低于中央闪光灯，二者互不穿插',
      );
      assert(
        eyecupBounds
          .getCenter(new THREE.Vector3())
          .distanceTo(viewfinderCentre) < 0.003 &&
          eyecupBounds.max.z > viewfinderBounds.max.z,
        '取景器镜片与圆眼杯同心，镜片内嵌',
      );
      const backing = root.getObjectByName('camera-black-metal-barrel');
      const shoulder = root.getObjectByName(
        'camera-brushed-silver-top-and-controls',
      );
      const supportY = viewfinderCentre.y - 0.0075;
      const backingFront = new THREE.Raycaster(
        new THREE.Vector3(viewfinderCentre.x, supportY, 0.15),
        new THREE.Vector3(0, 0, -1),
      )
        .intersectObject(backing, false)
        .find(hit => hit.point.z < 0);
      const shoulderBack = new THREE.Raycaster(
        new THREE.Vector3(viewfinderCentre.x, supportY, -0.08),
        new THREE.Vector3(0, 0, 1),
      ).intersectObject(shoulder, false)[0];
      assert(
        backingFront &&
          shoulderBack &&
          backingFront.point.z > shoulderBack.point.z + 0.003,
        '取景器底座与银色肩壳实际咬合，左移后没有悬空接头',
      );
      const rearDisplay = root.getObjectByName('camera-articulating-rear-lcd');
      const rearDisplayBounds = new THREE.Box3().setFromObject(rearDisplay);
      assert(
        eyecupBounds.min.y > rearDisplayBounds.max.y + 0.004,
        '左侧眼杯高于后屏和边框，未遮住显示画面',
      );
      assert(
        flashBounds.max.y > viewfinderBounds.getCenter(new THREE.Vector3()).y &&
          flashBounds.min.z > viewfinderBounds.max.z,
        '闪光灯盖保留在顶部中央，与机背左侧取景器分离',
      );
      const baffle = root.getObjectByName(
        'camera-front-element-annular-light-baffle',
      );
      assert(baffle, '富士前镜片周围有实体遮光环');
      for (let j = 0; j < 24; j++) {
        const angle = (j / 24) * Math.PI * 2;
        const apertureRay = new THREE.Raycaster(
          new THREE.Vector3(
            centre.x + Math.sin(angle) * 0.0222,
            centre.y + Math.cos(angle) * 0.0222,
            0.3,
          ),
          new THREE.Vector3(0, 0, -1),
        );
        const annulusHit = apertureRay
          .intersectObject(root, true)
          .find(h => !h.object.material.transparent);
        assert.equal(
          annulusHit?.object,
          baffle,
          '镜片周围各角度均由黑遮光环挡住深处镀铬卡口',
        );
      }
    }
    // 从侧面穿过原本的机身/卡口间隙，必须命中实际接环颈外壁。
    const [mountX, mountY, mountZ] = root.userData.lensCenter;
    const bodyFront = factory === 'createSonyA7CII' ? 0.0175 : 0.0167;
    const gapMid = (bodyFront + mountZ - 0.0015) / 2;
    const sideRay = new THREE.Raycaster(
      new THREE.Vector3(mountX + 0.05, mountY, gapMid),
      new THREE.Vector3(-1, 0, 0),
    );
    const neckHit = sideRay
      .intersectObject(root, true)
      .find(h => !h.object.material.transparent);
    assert(
      neckHit && Math.abs(neckHit.point.x - (mountX + 0.0265)) < 0.0002,
      '短卡口颈实际填补机身到镜头间隙，没有悬空接头',
    );
    const rear = root.getObjectByName('camera-articulating-rear-lcd');
    const screenBounds = new THREE.Box3().setFromObject(rear);
    assert(screenBounds.min.z < -0.025, '后屏位于机身背面');
    assert(
      root.children.filter(o => o.name === 'camera-engraved-dial-face')
        .length >= 2,
      '顶板有各自模式/胶片模拟和曝光拨轮',
    );
    assert(
      root.userData.bodyDetailFeatures.includes('sculpted-bezier-palm-grip'),
      '真曲线掌托进入模型',
    );
    assert(
      root.userData.bodyDetailFeatures.includes('closed-usb-hdmi-mic-covers'),
      '独立接口盖与闭合接缝进入模型',
    );
    const gripNormals = [];
    for (const x of [-0.056, -0.051, -0.046]) {
      const gripRay = new THREE.Raycaster(
        new THREE.Vector3(x, mountY - 0.01, 0.08),
        new THREE.Vector3(0, 0, -1),
      );
      const gripHit = gripRay
        .intersectObject(root, true)
        .find(h => !h.object.material.transparent);
      assert.equal(
        gripHit?.object.material.name,
        'pebbled-black-leather',
        '掌托前端是实际毛面材质曲面',
      );
      assert(
        gripHit.point.z > (factory === 'createSonyA7CII' ? 0.025 : 0.021),
        '掌托弧面向前鼓出而非普通薄平面',
      );
      gripNormals.push(gripHit.face.normal.x);
    }
    assert(
      Math.max(...gripNormals) - Math.min(...gripNormals) > 0.12,
      '掌托连续弧面具有随位置变化的法线',
    );
    const silver = root.getObjectByName(
      'camera-brushed-silver-top-and-controls',
    ).material;
    assert(
      silver.roughnessMap &&
        silver.roughnessMap === silver.bumpMap &&
        silver.bumpScale < 0.0001,
      '肩壳采用微弱纹理拉丝，不增加实时反射',
    );
    const controlAtlas = root.getObjectByName(
      'camera-rear-control-lettering-atlas',
    );
    assert(
      controlAtlas.userData.markings.includes('DISP'),
      '共面的后部铭文合并仍保留实机标记',
    );
    if (factory === 'createSonyA7CII') {
      const atlas = root.getObjectByName('sony-front-body-lettering-atlas');
      assert(
        atlas.userData.markings.includes('SONY') &&
          atlas.userData.markings.includes('7C'),
        'Sony 正面标记共用一张贴花',
      );
    }
    let triangles = 0;
    let meshes = 0;
    root.traverse(o => {
      assert(!o.isLight, '相机不增加动态照明');
      if (!o.isMesh) return;
      meshes++;
      const n = o.geometry.getAttribute('normal');
      for (let i = 0; i < n.count; i++) {
        const length = n.getX(i) ** 2 + n.getY(i) ** 2 + n.getZ(i) ** 2;
        assert(
          Number.isFinite(length) && length > 0.9 && length < 1.1,
          '全部镜筒/外壳法线有限并归一化',
        );
      }
      triangles +=
        (o.geometry.index?.count ?? o.geometry.getAttribute('position').count) /
        3;
    });
    assert(
      triangles < 45000 && meshes <= 24,
      '相机新增独立镜头罩/取景器后仍保持每台渲染预算',
    );
    assert.equal(triangles, root.userData.triangleCount);
    assert.equal(meshes, root.userData.meshCount);
    const clone = root.clone(true);
    assert(
      clone.getObjectByName('camera-recessed-coated-front-element'),
      '查看器克隆保留镜头',
    );
    results.push({
      name: root.userData.inspectName,
      dimensions: size.toArray(),
      triangles,
      meshes,
    });
  }
  console.log(JSON.stringify({ ok: true, cameras: results }, null, 2));
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
