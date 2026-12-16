const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

// 抽取实际类方法，保留真实切层和光照代码；不创建 WebGLRenderer。
function method(name, context) {
  const file = ts.createSourceFile(
    'engine.ts',
    fs.readFileSync('src/lib/scene/engine.ts', 'utf8'),
    ts.ScriptTarget.ES2022,
    true,
  );
  const scene = file.statements.find(
    node => ts.isClassDeclaration(node) && node.name?.text === 'ChristmasScene',
  );
  const member = scene.members.find(node => node.name?.getText(file) === name);
  assert(member?.body, `${name} 实际方法存在`);
  const module = { exports: undefined };
  vm.runInNewContext(
    ts.transpileModule(
      `module.exports = function(${member.parameters.map(parameter => parameter.getText(file)).join(', ')}) ${member.body.getText(file)}`,
      {
        compilerOptions: { target: ts.ScriptTarget.ES2022 },
      },
    ).outputText,
    { module, ...context },
  );
  return module.exports;
}

(async () => {
  const { load, THREE } = await createSceneLoader();
  const basement = load('src/lib/scene/Basement.ts').createBasement();
  const root = basement.root;
  root.updateWorldMatrix(true, true);
  const worldBounds = object => new THREE.Box3().setFromObject(object, true);
  const localBounds = object =>
    worldBounds(object).applyMatrix4(
      object.parent.matrixWorld.clone().invert(),
    );
  const direction = (object, vector = new THREE.Vector3(0, 0, 1)) =>
    vector.applyQuaternion(object.getWorldQuaternion(new THREE.Quaternion()));
  const required = name => {
    const object = root.getObjectByName(name);
    assert(object, `${name} 存在`);
    return object;
  };
  const screen = required('bedroom-zootopia-projection');
  const screenCenter = screen.getWorldPosition(new THREE.Vector3());
  assert(!root.getObjectByName('bedroom-projection-partition'), '不新造投影墙');
  assert(
    !root.getObjectByName('bedroom-projection-wall'),
    '不保留旧隔断碰撞组',
  );
  assert(direction(screen).z < -0.999, '南墙画面朝向床和休息区');
  assert(screenCenter.z > 5.9 && screenCenter.z < 5.96);
  const screenCorners = [];
  for (const x of [-1, 1])
    for (const y of [-1, 1])
      screenCorners.push(
        screen.localToWorld(
          new THREE.Vector3(
            (x * screen.geometry.parameters.width) / 2,
            (y * screen.geometry.parameters.height) / 2,
            0,
          ),
        ),
      );
  const structuralMeshes = root.children.filter(
    object =>
      object.isMesh && object !== screen && !object.name.includes('beam'),
  );
  const wallRay = new THREE.Raycaster();
  for (const point of [screenCenter, ...screenCorners]) {
    wallRay.set(point, new THREE.Vector3(0, 0, 1));
    wallRay.far = 0.035;
    const hit = wallRay.intersectObjects(structuralMeshes, false)[0];
    assert(hit, '画面中心和四角后面均有楼梯门旁的既有南墙');
    assert(
      hit.distance >= 0.002 && hit.distance <= 0.02,
      '投影贴原墙且无共面频闪',
    );
  }
  const imageBounds = worldBounds(screen);
  assert(imageBounds.min.y > 1.08, '投影在原木墙裙之上');
  assert(imageBounds.max.y < basement.ceilingHeight - 0.3);
  const bed = required('basement-bed');
  const bedCenter = bed.getWorldPosition(new THREE.Vector3());
  const towardScreen = screenCenter.clone().sub(bedCenter).setY(0).normalize();
  assert(
    direction(bed).dot(towardScreen) > 0.999,
    '床尾面向投影，躺下不反向扭头',
  );
  assert(bed.scale.x >= 0.99 && bed.scale.z >= 0.99, '床恢复完整尺度');
  const headrest = required('basement-upholstered-headrest');
  assert(worldBounds(bed).max.y < 1.2, '床头板降低，入口视角不会被大板遮住');
  assert(localBounds(headrest).max.y < 1.1, '柔软靠背保持低矮、贴合床头框');
  const pillows = bed.children.filter(
    object => object.name === 'basement-bed-pillow',
  );
  assert.equal(pillows.length, 2);
  const pillowBounds = pillows.map(localBounds);
  for (const [index, pillow] of pillows.entries()) {
    const bounds = pillowBounds[index];
    assert(
      bounds.min.x >= -1.23 && bounds.max.x <= 1.23,
      '枕头在床垫横向范围内',
    );
    assert(bounds.min.z >= -1.6 && bounds.max.z < -0.5, '枕头留在床头');
    assert(pillow.getWorldPosition(new THREE.Vector3()).z < bedCenter.z);
    assert(bounds.min.y >= 0.65 && bounds.min.y <= 0.67, '枕头贴薄床单上表面，留出真实布厚');
  }
  assert(
    pillowBounds[0].max.x < pillowBounds[1].min.x ||
      pillowBounds[1].max.x < pillowBounds[0].min.x,
    '两个枕头相互独立、无叠穿',
  );
  const duvet = required('basement-soft-duvet');
  const duvetBounds = localBounds(duvet);
  assert(duvetBounds.min.y > 0.34 && duvetBounds.min.y < 0.64,
    '被体沿床边自然垂下且止于床框之上');
  const throwCloth = required('basement-bed-throw');
  const clothBody = throwCloth.getObjectByName('blanket-folded-cloth');
  const vertices = clothBody.geometry.attributes.position;
  const clothRay = new THREE.Raycaster();
  let clothSamples = 0;
  let greatestClothGap = -Infinity;
  for (let index = 0; index < vertices.count; index += 61) {
    const vertex = new THREE.Vector3().fromBufferAttribute(vertices, index);
    if (vertex.z > throwCloth.userData.supportRegion.maxZ - 0.05) continue;
    const world = clothBody.localToWorld(vertex);
    clothRay.set(
      world.clone().add(new THREE.Vector3(0, 0.08, 0)),
      new THREE.Vector3(0, -1, 0),
    );
    clothRay.far = 0.2;
    const hit = clothRay.intersectObject(duvet, true)[0];
    assert(hit, '毛毯平铺区每个采样点下方都有被子');
    const gap = hit.distance - 0.08;
    assert(gap >= -0.02 && gap <= 0.05, '折叠毛毯贴住被面，无明显悬空或陷入');
    greatestClothGap = Math.max(greatestClothGap, gap);
    clothSamples++;
  }
  assert(clothSamples >= 20, '实际毛毯顶点覆盖多个折叠位置');
  const floorBoards = root.children.find(
    object =>
      object.isInstancedMesh && object.geometry.parameters?.height === 0.02,
  );
  assert(floorBoards, '实际地板板面存在');
  const floorY = worldBounds(floorBoards).max.y;
  const softGround = [];
  for (const name of [
    'basement-reading-sofa',
    'basement-lazy-chaise',
    'basement-floor-nest',
  ]) {
    const bottom = worldBounds(required(name)).min.y;
    assert(bottom >= floorY - 0.001, `${name} 不陷入地板`);
    assert(bottom - floorY <= 0.005, `${name} 无腿软座实际底面接地`);
    softGround.push({ name, clearance: +(bottom - floorY).toFixed(5) });
  }
  const wardrobe = required('basement-wardrobe');
  const library = required('basement-low-library');
  const readingShelf = required('basement-reading-shelf');
  const desk = required('basement-writing-desk');
  const chair = required('basement-writing-chair');
  assert(direction(wardrobe).x > 0.99, '西墙衣柜门朝房间');
  assert(direction(library).x > 0.99, '西墙低书柜开口朝房间');
  const chaise = required('basement-lazy-chaise');
  const chaiseToScreen = screenCenter
    .clone()
    .sub(chaise.position)
    .setY(0)
    .normalize();
  assert(
    direction(chaise).dot(chaiseToScreen) > 0.98,
    '卧榻背靠入口、脚朝电影墙',
  );
  assert(direction(readingShelf).x < -0.99, '东墙书架开口朝房间');
  const chairToDesk = desk.position
    .clone()
    .sub(chair.position)
    .setY(0)
    .normalize();
  assert(direction(chair).dot(chairToDesk) > 0.99, '办公椅正面朝办公桌');
  assert(direction(desk).dot(chairToDesk) < -0.99, '桌前工作面面向椅子');
  let supportedBooks = 0;
  for (const child of readingShelf.children) {
    if (child.name !== 'basement-shelf-book') continue;
    const bounds = localBounds(child);
    assert(
      Math.abs(bounds.min.y - child.userData.supportY) < 0.002,
      '书本底面贴实际层板',
    );
    assert(
      bounds.min.z > -0.24 && bounds.max.z < 0.28,
      '书本不穿书架背板或超层板',
    );
    supportedBooks++;
  }
  assert.equal(supportedBooks, 40);
  const lamps = [];
  const lights = [];
  root.traverse(object => {
    if (object.userData.lamp) lamps.push(object);
    if (object.isPointLight && object.intensity > 0) lights.push(object);
  });
  let matchedBulbs = 0;
  for (const light of lights) {
    assert(light.intensity <= 1.2, '局部暖光不过曝');
    if (!light.parent.userData.lamp) continue;
    const bulb = light.parent.getObjectByName('lamp-bulb');
    assert(bulb);
    assert(
      bulb
        .getWorldPosition(new THREE.Vector3())
        .distanceTo(light.getWorldPosition(new THREE.Vector3())) < 1e-6,
      '实际灯泡与光源位置完全一致',
    );
    assert(
      worldBounds(light.parent.getObjectByName('lamp-shade')).containsPoint(
        bulb.getWorldPosition(new THREE.Vector3()),
      ),
    );
    assert(bulb.material.emissiveIntensity > 0);
    matchedBulbs++;
  }
  assert(matchedBulbs >= 3, '床边、沙发和办公灯均有可见灯泡');
  const guideLight = required('basement-stair-guide-light');
  const guideBulb = required('basement-stair-guide-bulb');
  assert(
    guideLight
      .getWorldPosition(new THREE.Vector3())
      .distanceTo(guideBulb.getWorldPosition(new THREE.Vector3())) < 0.05,
  );
  assert(
    guideBulb.material.emissiveIntensity > 0 ||
      guideBulb.material.isMeshBasicMaterial,
  );
  const southWallFixtures = root.children.filter(
    object =>
      object.isGroup &&
      object.position.z > 5 &&
      !object.getObjectByName(screen.name),
  );
  for (const lamp of [...lamps, ...southWallFixtures]) {
    const bounds = worldBounds(lamp);
    const overlapX =
      Math.min(bounds.max.x, imageBounds.max.x) -
      Math.max(bounds.min.x, imageBounds.min.x);
    const overlapY =
      Math.min(bounds.max.y, imageBounds.max.y) -
      Math.max(bounds.min.y, imageBounds.min.y);
    assert(
      overlapX <= 0 || overlapY <= 0 || bounds.max.z < 4.5,
      '原墙灯具避开投影画幅',
    );
  }
  const context = {
    THREE,
    CustomEvent,
    IDLE_INTERACTION: load('src/lib/scene/interactionState.ts').IDLE_INTERACTION,
    BASEMENT_BOUNDS: basement.bounds,
    UPPER_BOUNDS: { minX: -5.65, maxX: 5.65, minZ: -4.27, maxZ: 5.12 },
  };
  const lookExports = {};
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync('src/lib/scene/RoomLookControls.ts', 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      exports: lookExports,
      require: () => THREE,
      window: { addEventListener() {}, removeEventListener() {} },
      document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    },
  );
  const captures = new Set();
  const element = {
    addEventListener() {}, removeEventListener() {},
    setPointerCapture: pointer => captures.add(pointer),
    hasPointerCapture: pointer => captures.has(pointer),
    releasePointerCapture: pointer => captures.delete(pointer),
  };
  const camera = new THREE.PerspectiveCamera();
  const controls = { enabled: true, target: new THREE.Vector3() };
  const rig = {
    underground: false,
    scene: new THREE.Scene(),
    ambient: new THREE.HemisphereLight(),
    keyLight: new THREE.DirectionalLight(),
    renderer: { domElement: element, shadowMap: {}, toneMappingExposure: 0 },
    bloom: {},
    exhibitFocus: { clear() {}, cancel() {} },
    basementFocus: { clear() {}, cancel() {} },
    roomLook: new lookExports.RoomLookControls(element, camera, controls, () => true, () => true),
    previewTouches: new Map([[18, new THREE.Vector2(100, 100)]]),
    previewPinch: 12, activePointer: 17, pointerDragged: false, pointerGestureVersion: 0,
    walking: { clear() {}, setInteriorObstacles() {} },
    camera,
    controls,
    showcase: { resize() {} },
    host: { clientWidth: 1200, dataset: {}, dispatchEvent() {} },
    interaction: { phase: 'approaching', name: '床边', actionLabel: '' },
    interactionTarget: { id: 'basement-bed' },
    interior: { root: new THREE.Group() },
    basement,
  };
  Object.defineProperty(rig, 'currentFocus', { get: method('currentFocus', context) });
  rig.cancelInteraction = method('cancelInteraction', context);
  rig.publishInteraction = method('publishInteraction', context);
  rig.applyInteriorLighting = method('applyInteriorLighting', context);
  rig.clearPointerGesture = method('clearPointerGesture', context);
  const switchFloor = method('switchFloor', context);
  const lighting = () => [
    rig.ambient.intensity,
    rig.scene.environmentIntensity,
    rig.renderer.toneMappingExposure,
  ];
  rig.roomLook.down({ pointerId: 17, isPrimary: true, pointerType: 'touch', button: 0, clientX: 100, clientY: 100 });
  element.setPointerCapture(18);
  switchFloor.call(rig, false);
  assert.equal(rig.interaction.phase, 'idle', '切层使用真实生命周期清理撤销互动提示');
  assert.equal(rig.interactionTarget, null);
  assert.equal(rig.host.dataset.exhibitState, '');
  assert.equal(rig.activePointer, -1, '真实切层清理主指针');
  assert.equal(rig.pointerGestureVersion, 1, '切层使旧捕获结束回调失效');
  assert.equal(rig.previewTouches.size, 0, '切层清理详情触点');
  assert.equal(rig.previewPinch, 0);
  assert.equal(captures.size, 0, '真实转头和详情触点均释放捕获');
  const upper = lighting();
  const transitions = [];
  for (const underground of [true, false, true, false]) {
    switchFloor.call(rig, underground);
    const actual = lighting();
    if (underground) {
      assert(actual[0] > upper[0] && actual[0] <= upper[0] * 2);
      assert(actual[1] > upper[1] && actual[1] <= upper[1] * 2);
      assert(actual[2] > upper[2] && actual[2] <= upper[2] * 1.15);
    } else assert.deepEqual(actual, upper, '返回上层恢复原低照度');
    assert.equal(rig.basement.root.visible, underground);
    assert.equal(rig.interior.root.visible, !underground);
    transitions.push({ underground, lighting: actual });
  }
  console.log(
    JSON.stringify(
      {
        result: '地下室细节与切层光照深审计通过',
        floorY,
        softGround,
        supportedBooks,
        clothSamples,
        greatestClothGap: +greatestClothGap.toFixed(5),
        matchedBulbs,
        transitions,
      },
      null,
      2,
    ),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
