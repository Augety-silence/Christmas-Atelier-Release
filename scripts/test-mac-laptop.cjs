const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createMacLaptop } = load('src/lib/scene/props/MacLaptop.ts');
  const results = [];
  for (const openAngle of [95, 112, 140]) {
    const root = createMacLaptop({
      openAngle,
      screenGlow: 0.42,
      logoGlow: 0.7,
    });
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(root);
    const size = bounds.getSize(new THREE.Vector3());
    assert(Math.abs(bounds.min.y) < 1e-7, '真实底脚承托面 y=0');
    assert(size.x > 0.305 && size.x < 0.306, '真实13英寸机身宽度');
    assert(size.y > 0.13 && size.y < 0.22, '开盖高度合理');
    assert(
      root.userData.placementSize.distanceTo(size) < 1e-7,
      '净空尺寸包含屏幕后仰',
    );
    assert(root.userData.placementBounds.min.distanceTo(bounds.min) < 1e-7);
    assert(root.userData.placementBounds.max.distanceTo(bounds.max) < 1e-7);
    assert.equal(root.userData.inspectable, true);
    assert.equal(root.userData.inspectName, 'Mac笔记本');
    const chassis = root.getObjectByName('mac-chassis');
    const lid = root.getObjectByName('mac-lid');
    const screen = root.getObjectByName('mac-screen');
    const logo = root.getObjectByName('mac-apple-logo');
    const keycaps = root.getObjectByName('mac-keycaps');
    const trackpad = root.getObjectByName('mac-trackpad');
    const speakers = root.getObjectByName('mac-speaker-perforations');
    const legends = root.getObjectByName('mac-key-legends');
    assert(
      chassis &&
        lid &&
        screen &&
        logo &&
        keycaps &&
        trackpad &&
        speakers &&
        legends,
    );
    assert(
      Math.abs(lid.rotation.x + THREE.MathUtils.degToRad(openAngle - 90)) <
        1e-8,
    );
    assert.equal(logo.geometry.userData.pathCount, 2, '苹果主体与叶片真实矢量');
    assert(
      logo.geometry.userData.source.includes('Font Awesome'),
      '轮廓来源明确',
    );
    assert.equal(screen.material.emissiveIntensity, 0.42, '屏幕柔白光');
    assert(screen.material.map?.isCanvasTexture, "屏幕有本地静态桌面");
    assert.equal(screen.material.map, screen.material.emissiveMap, "颜色与发光使用同一桌面，不出现白屏");
    assert.equal(screen.material.map.image.width, 1024);
    const uv = screen.geometry.attributes.uv;
    for (const value of uv.array) assert(value >= -1e-6 && value <= 1 + 1e-6, "屏幕 UV 归一化，内容完整");
    assert.equal(logo.material.emissiveIntensity, 0.7, '背盖苹果亮度独立可调');
    assert(logo.position.z < -0.003, '苹果位于背盖外面');
    assert(screen.position.z > 0.003, '屏幕位于正面外面');
    assert(Math.abs(logo.rotation.y - Math.PI) < 1e-8, '苹果正面朝后且不镜像');
    assert(
      new THREE.Box3()
        .setFromObject(logo)
        .getSize(new THREE.Vector3())
        .length() > 0.02,
    );
    const keyBounds = new THREE.Box3().setFromObject(keycaps);
    const bodyBounds = new THREE.Box3().setFromObject(chassis);
    const trackBounds = new THREE.Box3().setFromObject(trackpad);
    assert(keyBounds.min.y > bodyBounds.max.y + 0.0001, '键帽不穿铝壳');
    assert(keyBounds.max.y < legends.position.y - 0.0001, '字符面不与键帽共面');
    assert(keyBounds.max.z < trackBounds.min.z - 0.02, '触控板与键盘留出腕托');
    assert(
      keyBounds.max.x < 0.12 && keyBounds.min.x > -0.12,
      '键盘位于真实键盘井内',
    );
    const gKey = root.userData.keyboard.find(key => key.label === 'G');
    const keyRay = new THREE.Raycaster();
    const keyHeight = offset => {
      keyRay.set(new THREE.Vector3(gKey.x + offset, 1, gKey.z), new THREE.Vector3(0, -1, 0));
      const hit = keyRay.intersectObject(keycaps)[0];
      assert(hit, '键帽中央与边缘具有实际可见顶面');
      return hit.point.y;
    };
    const keyDish = keyHeight(gKey.width * 0.35) - keyHeight(0);
    assert(keyDish > 0.00001 && keyDish < 0.00006, '键帽实际顶面保留轻微凹面而非平板');
    const fittings = root.getObjectByName('mac-dark-fittings');
    const trackRay = new THREE.Raycaster(new THREE.Vector3(0, 1, 0.057), new THREE.Vector3(0, -1, 0));
    assert.equal(trackRay.intersectObject(fittings).length, 0, '触控板中央不叠放整片暗面');
    assert(trackRay.intersectObject(trackpad).length > 0, '玻璃触控面仍完整可见');
    const frontRay = new THREE.Raycaster(new THREE.Vector3(0, 0.0125, 0.2), new THREE.Vector3(0, 0, -1));
    assert(frontRay.intersectObject(fittings)[0].point.z > bodyBounds.max.z, '前缘开盖口细节位于真实外表面');
    const keys = root.userData.keyboard;
    assert(keys.length >= 75, '完整键盘布局而非简化几个块');
    for (let i = 0; i < keys.length; i++) {
      for (let j = i + 1; j < keys.length; j++) {
        const a = keys[i];
        const b = keys[j];
        assert(
          Math.abs(a.x - b.x) > (a.width + b.width) / 2 + 0.0003 ||
            Math.abs(a.z - b.z) > (a.depth + b.depth) / 2 + 0.0003,
          '每个键帽都有独立间隙',
        );
      }
    }
    assert.equal(root.userData.feet.length, 4, '四底脚承托');
    for (const foot of root.userData.feet) {
      const [x, y, z] = foot.center;
      assert(Math.abs(y - foot.height / 2) < 1e-8);
      assert(
        Math.abs(x) + foot.radius < 0.1525 &&
          Math.abs(z) + foot.radius < 0.1075,
      );
    }
    assert.equal(speakers.count, 320, '扬声器孔共享实例化几何');
    assert.equal(speakers.geometry.parameters.segments, 12);
    const first = new THREE.Matrix4();
    speakers.getMatrixAt(0, first);
    const center = new THREE.Vector3().setFromMatrixPosition(first);
    assert(center.y > bodyBounds.max.y, '孔面避免与机身频闪');
    assert(center.x < keyBounds.min.x - 0.002, '扬声器不穿键盘');
    const screenBounds = new THREE.Box3().setFromBufferAttribute(
      root.getObjectByName('mac-screen').geometry.attributes.position,
    );
    const screenSize = screenBounds.getSize(new THREE.Vector3());
    assert(
      Math.abs(Math.hypot(screenSize.x, screenSize.y) / 0.0254 - 13) < 0.01,
      '屏幕几何对角线真实为13英寸',
    );
    const intendedLight = lid.localToWorld(new THREE.Vector3(0, 0.098, 0.023));
    assert(root.userData.screenLightPosition.distanceTo(intendedLight) < 1e-8);
    // 从后方射线应先遇到发光苹果，再遇到铝壳，避免标志被机壳遮挡。
    const centerBack = lid.localToWorld(new THREE.Vector3(0, 0.102, -0.03));
    const normalForward = new THREE.Vector3(0, 0, 1).transformDirection(
      lid.matrixWorld,
    );
    const hits = new THREE.Raycaster(
      centerBack,
      normalForward,
    ).intersectObjects([logo, root.getObjectByName('mac-screen-frame')]);
    assert(hits.length && hits[0].object === logo, '背盖苹果可见且真实朝外');
    let meshes = 0;
    let triangles = 0;
    root.traverse(object => {
      assert(!object.isLight, '桌面模型不增加场景光源');
      if (!object.isMesh) return;
      meshes++;
      const geometry = object.geometry;
      const positions = geometry.getAttribute('position');
      const normals = geometry.getAttribute('normal');
      assert(
        normals && normals.count === positions.count,
        '每个表面均保留正确法线',
      );
      for (const attribute of [positions, normals]) {
        for (const value of attribute.array)
          assert(Number.isFinite(value), '无异常顶点和法线');
      }
      triangles +=
        ((geometry.index?.count ?? positions.count) / 3) *
        (object.isInstancedMesh ? object.count : 1);
      const surfaces = Array.isArray(object.material)
        ? object.material
        : [object.material];
      for (const surface of surfaces) {
        assert(surface.name.startsWith('Mac · '), '表面名称可审阅');
        assert.equal(surface.opacity, 1, '普通材质供展示器渐显处理');
      }
    });
    assert(meshes <= 10 && triangles <= 28000, '逐实例计算实际渲染开销');
    results.push({
      openAngle,
      meshes,
      triangles,
      keyDishMicrometres: keyDish * 1e6,
      size: size.toArray(),
      min: bounds.min.toArray(),
      max: bounds.max.toArray(),
    });
  }
  for (const options of [
    { openAngle: 60 },
    { openAngle: Infinity },
    { screenGlow: -1 },
    { logoGlow: NaN },
    { screenDiagonalInches: 0 },
    { screenDiagonalInches: Infinity },
  ])
    assert.throws(() => createMacLaptop(options));
  const larger = createMacLaptop({screenDiagonalInches:16});
  const largerBox = new THREE.Box3().setFromObject(larger,true);
  assert(Math.abs(largerBox.getSize(new THREE.Vector3()).x - .305*16/13)<.001,'两层书桌使用约37.5厘米宽的16英寸机身');
  assert(Math.abs(largerBox.min.y)<1e-7,'放大后的底脚仍准确贴地');
  assert(Math.abs(larger.userData.screenDiagonalInches-16)<.01,'缩放后的屏幕规格与真实几何一致');
  const largerLight = larger.localToWorld(larger.userData.screenLightPosition.clone());
  const largerLid = larger.getObjectByName('mac-lid').localToWorld(new THREE.Vector3(0,.098,.023));
  assert(largerLight.distanceTo(largerLid)<1e-8,'屏光坐标只随模型缩放一次');
  const provided = new THREE.Texture();
  const externalScreen = createMacLaptop({ screenTexture: provided }).getObjectByName('mac-screen');
  assert.equal(externalScreen.material.map, provided, '楼上脱敏截图仍直接使用提供纹理');
  assert.equal(externalScreen.material.emissiveMap, provided, '提供截图不被自绘桌面覆盖');
  console.log(
    JSON.stringify(
      {
        result: 'Mac尺度、支撑、开盖、真实苹果、光面与键帽间隙及渲染预算通过',
        cases: results,
      },
      null,
      2,
    ),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
