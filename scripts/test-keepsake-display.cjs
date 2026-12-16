const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const cabinet = load(
    'src/lib/scene/home/HomeFurnishings.ts',
  ).createGlassDisplayCabinet({ loadExternalAssets: false });
  const keepsakeNames = [
    'pig-ice-cream-keepsake',
    'dji-gift-drone',
    'pooh-crystal-keepsake',
    'casio-calculator-keepsake',
    'brick-polaroid-keepsake',
    'sony-a7c-ii-keepsake',
    'fuji-xt50-keepsake',
  ];
  const slots = cabinet.shelfSlots;
  assert.equal(slots.length, 12, '保留既有预设使用的十二个展位');
  for (let level = 0; level < 4; level++) {
    for (const [column, expectedX] of [-0.508, 0, 0.508].entries()) {
      const slot = slots[level * 3 + column];
      assert.equal(
        slot.id,
        `shelf-${level}-slot-${column}`,
        '展位 id 与索引兼容',
      );
      assert.equal(slot.position.x, expectedX, '左右格对齐玻璃门视觉中心');
    }
  }
  assert.equal(
    slots.filter(s => s.occupied).length,
    9,
    '八件纪念物与一本收藏各占独立陈列位',
  );
  cabinet.updateMatrixWorld(true);
  const placement = [];
  for (const name of keepsakeNames) {
    const object = cabinet.getObjectByName(name);
    assert(object && object.parent === cabinet, `${name} 真实接入展示柜`);
    const slot = slots.find(s => s.id === object.userData.supportSurface.name);
    const bounds = new THREE.Box3().setFromObject(object, true);
    assert(
      Math.abs(bounds.min.y - slot.position.y) < 0.001,
      `${name} 贴合真实层板`,
    );
    const center = bounds.getCenter(new THREE.Vector3());
    assert(
      Math.abs(center.x - slot.position.x) < 1e-7,
      `${name} 在旋转缩放后仍位于各格正中央`,
    );
    assert(
      Math.abs(center.z - slot.position.z) < 1e-7,
      `${name} 以完整模型前后范围居中`,
    );
    assert(
      bounds.min.x > slot.position.x - slot.maxWidth / 2 &&
        bounds.max.x < slot.position.x + slot.maxWidth / 2,
      `${name} 不侵占相邻展位`,
    );
    assert(
      bounds.min.z > -0.22 && bounds.max.z < 0.21,
      `${name} 与背板及前玻璃门有净空`,
    );
    assert(bounds.max.y < slot.position.y + 0.39, `${name} 不穿上层层板`);
    assert(
      bounds.min.x > 0.05 || bounds.max.x < -0.05,
      `${name} 避开柜门中央竖框`,
    );
    assert(
      object.userData.inspectName && object.userData.inspectable,
      `${name} 可打开独立详情`,
    );
    placement.push({
      name,
      min: bounds.min.toArray(),
      max: bounds.max.toArray(),
    });
  }
  const book = cabinet.getObjectByName('shelf-book');
  const bookBounds = new THREE.Box3().setFromObject(book, true);
  assert(bookBounds.min.x > 0.05, '顶层书完整避开中央竖框');
  assert(
    bookBounds.min.z > -0.22 && bookBounds.max.z < 0.21,
    '书籍与前后板留出净空',
  );
  assert(bookBounds.max.y < 2.115, '直立书籍不碰顶层灯槽');
  for (const name of ['sony-a7c-ii-keepsake', 'fuji-xt50-keepsake']) {
    const cameraBounds = new THREE.Box3().setFromObject(
      cabinet.getObjectByName(name),
      true,
    );
    assert(!bookBounds.intersectsBox(cameraBounds), '收藏书不侵占相机展位');
  }
  const frontGlassZ = cabinet.getObjectByName('cabinet-glass-door-left')
    .position.z;
  const sonyBounds = new THREE.Box3().setFromObject(
    cabinet.getObjectByName('sony-a7c-ii-keepsake'),
    true,
  );
  assert(
    frontGlassZ - sonyBounds.max.z > 0.08,
    '1.25 倍 Sony 的 24–105 G 花瓣罩与前玻璃至少留八厘米',
  );
  for (const [name, expectedDegrees] of [
    ['sony-a7c-ii-keepsake', 45],
    ['fuji-xt50-keepsake', -45],
  ]) {
    const camera = cabinet.getObjectByName(name);
    const expectedYaw = THREE.MathUtils.degToRad(expectedDegrees);
    assert(
      Math.abs(camera.rotation.y - expectedYaw) < 1e-8,
      '两台相机以相反的三分之四角度陈列',
    );
    assert.equal(
      camera.userData.inspectYaw,
      camera.rotation.y,
      '三维详情沿用斜向陈列角度',
    );
    const lensGlass = camera.getObjectByName(
      'camera-recessed-coated-front-element',
    );
    const lensCenter = new THREE.Box3()
      .setFromObject(lensGlass, true)
      .getCenter(new THREE.Vector3());
    const front = new THREE.Vector3(0, 0, 1).applyQuaternion(camera.quaternion);
    const glassRay = new THREE.Raycaster(
      lensCenter.clone().addScaledVector(front, 0.3),
      front.clone().negate(),
    );
    const lensHit = glassRay
      .intersectObject(cabinet, true)
      .find(hit => !hit.object.material.transparent);
    assert.equal(
      lensHit?.object,
      lensGlass,
      '斜向真实光轴能够穿过镜头罩抵达镜片，未被门框或书遮住',
    );
  }
  const lighting = cabinet.getObjectByName('cabinet-integrated-lighting');
  const lights = lighting.children.filter(object => object.isSpotLight);
  assert.equal(lights.length, 8, '每层左右格各有对应照明');
  for (const light of lights)
    assert(
      Math.abs(Math.abs(light.position.x) - 0.508) < 1e-8 &&
        Math.abs(light.position.x - light.target.position.x) < 1e-8,
      '灯槽和光锥对准各格中心',
    );
  for (let level = 0; level < 3; level++) {
    const diffuser = lighting.getObjectByName(
      `cabinet-led-shelf-${level}-diffusers`,
    );
    assert(
      diffuser && diffuser.userData.fixtureSegments === 2,
      '同层两段无交互柔光罩合并提交',
    );
    const bounds = new THREE.Box3().setFromObject(diffuser, true);
    assert(
      Math.abs(bounds.min.x + 0.954) < 1e-6 &&
        Math.abs(bounds.max.x - 0.954) < 1e-6,
      '合并保留左右灯罩完整尺寸',
    );
    const y = bounds.getCenter(new THREE.Vector3()).y;
    for (const x of [-0.508, 0.508]) {
      const ray = new THREE.Raycaster(
        new THREE.Vector3(x, y, 0.4),
        new THREE.Vector3(0, 0, -1),
      );
      assert(ray.intersectObject(diffuser).length, '左右柔光罩仍保留可见实体');
    }
    const centreRay = new THREE.Raycaster(
      new THREE.Vector3(0, y, 0.4),
      new THREE.Vector3(0, 0, -1),
    );
    assert.equal(
      centreRay.intersectObject(diffuser).length,
      0,
      '合并未把灯罩中间的间隙填成实体',
    );
    const sources = lights.filter(
      light => light.userData.fixtureName === diffuser.name,
    );
    assert.equal(sources.length, 2, '每段实体柔光罩仍有对应光源');
    assert(
      sources.every(light => Math.abs(light.position.y - bounds.min.y) < 0.002),
      '合并后的同层光源仍贴合发光底面',
    );
  }

  // 比较真实模型顶点范围，确认陈列比例，并继续用上方净空检查约束放大后的物件。
  const { createSonyA7CII, createFujiXT50 } = load(
    'src/lib/scene/props/CoupleCameras.ts',
  );
  const { createDjiGiftDrone } = load('src/lib/scene/props/DjiGiftDrone.ts');
  const { createPigIceCream } = load('src/lib/scene/props/PigIceCream.ts');
  const sizeOf = object =>
    new THREE.Box3().setFromObject(object, true).getSize(new THREE.Vector3());
  for (const [name, create, factor] of [
    ['sony-a7c-ii-keepsake', createSonyA7CII, 1.25],
    ['fuji-xt50-keepsake', createFujiXT50, 1.25],
    ['dji-gift-drone', createDjiGiftDrone, 2],
  ]) {
    const displayed = cabinet.getObjectByName(name);
    const original = create();
    original.rotation.copy(displayed.rotation);
    const actual = sizeOf(displayed);
    const expected = sizeOf(original).multiplyScalar(factor);
    assert(
      actual.distanceTo(expected) < 1e-6,
      `${name} 的三个实际尺寸均放大到 ${factor} 倍`,
    );
  }
  const displayedPig = cabinet.getObjectByName('pig-ice-cream-keepsake');
  const originalPig = createPigIceCream();
  originalPig.rotation.copy(displayedPig.rotation);
  originalPig.updateMatrixWorld(true);
  const bodyName = 'pig-pink-soft-plush-body';
  assert(
    sizeOf(displayedPig.getObjectByName(bodyName)).distanceTo(
      sizeOf(originalPig.getObjectByName(bodyName)).multiplyScalar(0.75),
    ) < 1e-6,
    '猪猪绒团等比例缩为 0.75，保持圆润体积',
  );
  const coneName = 'pig-waffle-cone-soft-shell';
  const actualCone = sizeOf(displayedPig.getObjectByName(coneName));
  const expectedCone = sizeOf(originalPig.getObjectByName(coneName)).multiply(
    new THREE.Vector3(0.75, 1.5, 0.75),
  );
  assert(
    actualCone.distanceTo(expectedCone) < 1e-6,
    '甜筒单独拉长为 2 倍后随整体缩为 0.75',
  );
  const pigSlot = slots.find(
    s => s.id === displayedPig.userData.supportSurface.name,
  );
  const { setPigHatOpen: openPigHat } = load(
    'src/lib/scene/props/PigIceCream.ts',
  );
  openPigHat(displayedPig, 1);
  const openPigBounds = new THREE.Box3().setFromObject(displayedPig, true);
  assert(
    openPigBounds.max.y < pigSlot.position.y + 0.39,
    '拉长甜筒后开盖仍不穿上层玻璃板',
  );
  openPigHat(displayedPig, 0);

  const { GiftShowcase } = load('src/lib/scene/GiftShowcase.ts');
  const { setPigHatOpen } = load('src/lib/scene/props/PigIceCream.ts');
  const source = cabinet.getObjectByName(keepsakeNames[0]);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 50);
  const showcase = new GiftShowcase();
  camera.add(showcase.root);
  assert(showcase.open(source, source.userData.inspectName));
  showcase.update(1, true);
  camera.updateMatrixWorld(true);
  const clone = showcase.root.getObjectByName('pig-ice-cream-keepsake');
  assert(clone && clone !== source, '放大展示用独立克隆，柜内摆放不移动');
  assert.equal(
    clone.getObjectByName('pig-hat-diamond-ring').visible,
    false,
    '详情首次显示时帽子闭合',
  );
  const pointerTo = object => {
    camera.updateMatrixWorld(true);
    const center = new THREE.Box3()
      .setFromObject(object, true)
      .getCenter(new THREE.Vector3())
      .project(camera);
    return new THREE.Vector2(center.x, center.y);
  };
  const lid = clone.getObjectByName('pig-hat-opening-cream-dome');
  let pointer = pointerTo(lid);
  assert(showcase.canActivateDetail(camera, pointer), '实际三维射线命中帽盖');
  assert(
    !showcase.canActivateDetail(camera, new THREE.Vector2(0.95, -0.95)),
    '空白区域不误开帽子',
  );

  // 直接执行产品的指针代码，验证点击和拖动沿用真实控制逻辑。
  const parsed = ts.createSourceFile(
    'engine.ts',
    fs.readFileSync('src/lib/scene/engine.ts', 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const sceneClass = parsed.statements.find(
    n => ts.isClassDeclaration(n) && n.name.text === 'ChristmasScene',
  );
  const selectedMethods = ['onPointerDown', 'onPointerUp', 'onGiftKey', 'activateExhibit',
    'pickCollectible', 'publishInteraction', 'setFocusInteraction', 'clearPointerGesture', 'pickVisibleRoomHit'];
  const members = sceneClass.members.filter(
    n =>
      n.name &&
      selectedMethods.includes(
        n.name.getText(parsed),
      ),
  );
  assert.equal(members.length, selectedMethods.length, '真实指针和展柜选择方法及清理/拾取依赖完整抽取');
  const lookExports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/RoomLookControls.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: lookExports, require: () => THREE,
    window: { addEventListener() {}, removeEventListener() {} },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} } });
  const pointerElement = () => {
    const captures = new Set();
    return {
      addEventListener() {}, removeEventListener() {},
      setPointerCapture: pointer => captures.add(pointer),
      hasPointerCapture: pointer => captures.has(pointer),
      releasePointerCapture: pointer => captures.delete(pointer),
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 1000 }),
    };
  };
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      `export class Controller { ${members.map(n => n.getText(parsed)).join('\n')} }`,
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      },
    ).outputText,
    { exports, THREE, CustomEvent, performance, document: { querySelector: () => null },
      IDLE_INTERACTION: load('src/lib/scene/interactionState.ts').IDLE_INTERACTION },
  );
  const controller = new exports.Controller();
  const selectionCamera = new THREE.PerspectiveCamera(42, 1, 0.1, 50);
  selectionCamera.position.set(0, 1.55, 2.4);
  selectionCamera.lookAt(0, 1.2, 0);
  selectionCamera.updateMatrixWorld(true);
  const selection = new exports.Controller();
  const selectionElement = pointerElement();
  const selectionControls = { enabled: true, target: new THREE.Vector3() };
  const interiorRoot = new THREE.Group();
  interiorRoot.add(cabinet);
  let selected;
  Object.assign(selection, {
    interior: { root: interiorRoot },
    exhibitFocus: { request: () => 'detail' },
    walking: { clear() {} },
    roomLook: new lookExports.RoomLookControls(selectionElement, selectionCamera, selectionControls, () => true, () => true),
    previewTouches: new Map(), previewPinch: 0, activePointer: -1, pointerDragged: false, pointerGestureVersion: 0,
    renderer: { domElement: selectionElement },
    interaction: { phase: 'idle', name: '', actionLabel: '' },
    interactionTarget: null,
    host: { dataset: {} },
    raycaster: new THREE.Raycaster(),
    showcase: {
      open(object) {
        selected = object;
        return false;
      },
    },
  });
  for (const name of [
    'brick-polaroid-keepsake',
    'casio-calculator-keepsake',
    'sony-a7c-ii-keepsake',
    'fuji-xt50-keepsake',
  ]) {
    const target = cabinet.getObjectByName(name);
    const pointer = new THREE.Box3()
      .setFromObject(target, true)
      .getCenter(new THREE.Vector3())
      .project(selectionCamera);
    selection.raycaster.setFromCamera(
      new THREE.Vector2(pointer.x, pointer.y),
      selectionCamera,
    );
    selection.activateExhibit('cabinet');
    assert.equal(
      selected,
      target,
      `${name} 的实际选择逻辑不会被水晶球亮片抢占`,
    );
  }
  assert.equal(selection.pointerGestureVersion, 4, '四次实际展柜选择均经过真实指针清理');
  const controllerElement = pointerElement();
  const controllerControls = { enabled: true, target: new THREE.Vector3() };
  Object.assign(controller, {
    showcase,
    camera,
    previewTouches: new Map(),
    activePointer: -1,
    pointerDragged: false,
    previewPinch: 0,
    pointerGestureVersion: 0,
    roomLook: new lookExports.RoomLookControls(controllerElement, camera, controllerControls, () => true, () => true),
    pointerStart: new THREE.Vector2(),
    showcasePointer: new THREE.Vector2(),
    currentFocus: { busy: false },
    host: { dataset: {} },
    renderer: { domElement: controllerElement },
  });
  const click = () => {
    pointer = pointerTo(lid);
    const event = {
      pointerId: 1,
      isPrimary: true,
      pointerType: 'mouse',
      button: 0,
      clientX: (pointer.x + 1) * 500,
      clientY: (1 - pointer.y) * 500,
    };
    controller.onPointerDown(event);
    controller.onPointerUp(event);
  };
  click();
  assert.equal(controller.host.dataset.giftDetailOpen, 'true');
  showcase.update(0.06);
  const intermediateAngle =
    clone.getObjectByName('pig-hat-lid-pivot').rotation.x;
  assert(
    intermediateAngle < 0 && intermediateAngle > -1.72,
    '帽盖平滑打开而非瞬移',
  );
  showcase.update(1, true);
  assert(
    clone.getObjectByName('pig-hat-diamond-ring').visible,
    '打开后露出镶钻戒指',
  );
  assert.equal(
    source.getObjectByName('pig-hat-diamond-ring').visible,
    false,
    '放大详情不会改变柜内原始物件',
  );
  assert.equal(source.getObjectByName('pig-hat-lid-pivot').rotation.x, 0);
  click();
  assert.equal(showcase.detailOpen, false, '再次点击打开的帽盖可关闭');
  showcase.update(1, true);
  controller.pointerDragged = true;
  controller.onPointerUp({ clientX: 500, clientY: 500 });
  assert.equal(showcase.detailOpen, false, '拖动旋转不被当作开帽点击');
  controller.onGiftKey({
    key: 'Enter',
    repeat: false,
    target: null,
    preventDefault() {},
  });
  assert.equal(showcase.detailOpen, true, '键盘也能打开帽盖');
  controller.onGiftKey({
    key: 'Enter',
    repeat: true,
    target: null,
    preventDefault() {},
  });
  assert.equal(showcase.detailOpen, true, '按键长按不重复切换帽盖');
  showcase.close();
  showcase.update(1, true);
  assert(!showcase.active, '详情完整收起');
  showcase.open(source, source.userData.inspectName);
  showcase.update(1, true);
  assert.equal(showcase.detailOpen, false, '重开详情恢复闭盖');
  showcase.dispose();

  const crystal = cabinet.getObjectByName('pooh-crystal-keepsake');
  let originalGlitter;
  crystal.traverse(object => {
    if (object instanceof THREE.Points) originalGlitter = object;
  });
  const originalOpacity = originalGlitter.material.opacity;
  const crystalView = new GiftShowcase();
  camera.add(crystalView.root);
  crystalView.open(crystal, crystal.userData.inspectName);
  crystalView.update(0.03);
  let clonedGlitter;
  crystalView.root.traverse(object => {
    if (object instanceof THREE.Points) clonedGlitter = object;
  });
  assert(
    clonedGlitter.material !== originalGlitter.material,
    '亮片材质独立克隆',
  );
  assert(
    clonedGlitter.material.opacity > 0 &&
      clonedGlitter.material.opacity < originalOpacity,
    '水晶球亮片随整体渐显',
  );
  assert.equal(
    originalGlitter.material.opacity,
    originalOpacity,
    '详情渐显不改变柜内亮片',
  );
  crystalView.dispose();

  setPigHatOpen(source, 1);
  cabinet.updateMatrixWorld(true);
  const openedBounds = new THREE.Box3().setFromObject(source, true);
  assert(
    openedBounds.max.y < 1.84 && openedBounds.min.z > -0.22,
    '即便柜内开帽也不穿上层或背板',
  );
  setPigHatOpen(source, 0);
  selection.roomLook.dispose();
  controller.roomLook.dispose();
  console.log(
    JSON.stringify(
      { result: '七件纪念物展位与帽盖真实交互通过', placement },
      null,
      2,
    ),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
