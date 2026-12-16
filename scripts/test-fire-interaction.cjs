const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const fireplace = load('src/lib/scene/fireplace.ts').createFireplace();
  const fire = fireplace.root.getObjectByName('firebox-flames');
  const sparks = fireplace.root.getObjectByName('firebox-sparks');
  assert(fire && sparks);
  assert(
    fire.visible && sparks.visible && fireplace.light.visible,
    '首次进入场景默认有火',
  );
  assert.equal(fireplace.root.userData.burning, true);
  fireplace.update(3);
  assert(fireplace.light.intensity > 0, '默认火光随 CPU 更新正常');

  // 直接执行实际拾取与点击代码，省去与此故障无关的 WebGL 初始化。
  const source = fs.readFileSync('src/lib/scene/engine.ts', 'utf8');
  const parsed = ts.createSourceFile(
    'engine.ts',
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const definition = parsed.statements.find(
    node => ts.isClassDeclaration(node) && node.name.text === 'ChristmasScene',
  );
  const names = new Set([
    'pickAction',
    'pickExhibit',
    'pickVisibleRoomHit',
    'onPointerDown',
    'onPointerUp',
    'setFireBurning',
  ]);
  const members = definition.members.filter(
    node => node.name && names.has(node.name.getText(parsed)),
  );
  assert.equal(members.length, names.size);
  const harness = `export class Controller { ${members.map(node => node.getText(parsed)).join('\n')} }`;
  const exports = {};
  class CustomEvent {
    constructor(type, options = {}) {
      this.type = type;
      this.detail = options.detail;
    }
  }
  vm.runInNewContext(
    ts.transpileModule(harness, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    { exports, THREE, CustomEvent },
  );
  const controller = new exports.Controller();
  const chalet = load('src/lib/scene/chalet.ts').createChalet();
  const events = [];
  Object.assign(controller, {
    inside: true,
    world: { chalet },
    explorationEnabled: true,
    presentation: { blocked: false },
    underground: false,
    activePointer: -1,
    pointerDragged: false,
    pointerGestureVersion: 0,
    pointerStart: new THREE.Vector2(),
    showcasePointer: new THREE.Vector2(),
    previewTouches: new Map(),
    raycaster: new THREE.Raycaster(),
    interior: {
      fireplace,
      door: { root: new THREE.Group() },
      wall: { root: new THREE.Group() },
      root: new THREE.Group(),
    },
    basementAccess: new THREE.Group(),
    journey: { busy: false },
    floorJourney: { busy: false },
    showcase: { active: false },
    exhibitFocus: { busy: false },
    currentFocus: { busy: false },
    pendingGift: '',
    host: { dataset: {}, dispatchEvent: event => events.push(event.type) },
    renderer: { shadowMap: {} },
    pickMemory: () => null,
    pickRoomFocus: () => null,
  });
  fireplace.root.updateMatrixWorld(true);
  for (const [name, x, y] of [
    ['左墙砖', -1.02, 1],
    ['右墙砖', 1.02, 1],
    ['上方砖体', 0.3, 2.1],
    ['烟管', 0, 3.5],
    ['炉口', 0, 0.84],
  ]) {
    controller.raycaster.set(
      new THREE.Vector3(x, y, 3),
      new THREE.Vector3(0, 0, -1),
    );
    assert(
      controller.raycaster.intersectObject(fireplace.root, true).length > 0,
      `${name} 射线实际命中壁炉`,
    );
    assert.equal(controller.pickAction(), null, `${name} 不变成熄火操作`);
    const down = { pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0, clientX: 100, clientY: 100 };
    controller.onPointerDown(down);
    assert.equal(controller.activePointer, 1, '实际按下进入主指针点击路径');
    controller.onPointerUp(down);
    assert.equal(controller.activePointer, -1, '实际释放完成主指针点击路径');
    controller.onPointerDown(down);
    controller.onPointerUp({ ...down, clientX: 104, clientY: 103 });
    assert.equal(
      fireplace.root.userData.burning,
      true,
      `${name} 点按或轻微拖动仍保持火焰`,
    );
  }
  assert(!events.includes('fire-toggle'), '近景探索不会误派发熄火事件');

  // 明确控制仍可开关火，状态、实体火焰、火星和暖光同时更新。
  controller.setFireBurning(false);
  assert.equal(chalet.burning, false, '室内熄火同时停止室外烟囱');
  assert.equal(chalet.root.getObjectByName('chalet-chimney-smoke').visible, false,
    '烟囱关闭无需等待下一动画帧');
  assert.equal(fireplace.root.userData.burning, false);
  assert(!fire.visible && !sparks.visible && !fireplace.light.visible);
  controller.setFireBurning(true);
  assert.equal(chalet.burning, true, '重新点火恢复室外烟囱状态');
  assert.equal(chalet.root.getObjectByName('chalet-chimney-smoke').visible, true);
  fireplace.update(4);
  assert(fire.visible && sparks.visible && fireplace.light.visible);
  assert.equal(fireplace.root.userData.burning, true);
  const pageSource = fs.readFileSync('src/routes/page.tsx', 'utf8');
  const pageAst = ts.createSourceFile(
    'page.tsx',
    pageSource,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let toggle;
  function find(node) {
    if (
      ts.isVariableDeclaration(node) &&
      node.name.getText(pageAst) === 'toggleFire'
    )
      toggle = node.initializer;
    ts.forEachChild(node, find);
  }
  find(pageAst);
  assert(toggle, '明确图标的控制回调保留');
  let started = 0;
  let stopped = 0;
  const marked = [];
  const ui = {
    fireOn: true,
    inside: true,
    ambient: { enabled: true },
    journal: { mark: id => marked.push(id) },
    sceneRef: { current: controller },
    campfire: {
      start: () => {
        started++;
        return Promise.resolve();
      },
      stop: () => stopped++,
    },
    notify() {},
  };
  ui.setFireOn = value => {
    ui.fireOn = value;
  };
  const code = ts.transpileModule(
    `const clickFire = ${toggle.getText(pageAst)}; clickFire;`,
    {
      compilerOptions: {
        module: ts.ModuleKind.None,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const clickFire = vm.runInNewContext(code, ui);
  clickFire();
  assert.equal(ui.fireOn, false);
  assert.equal(fireplace.root.userData.burning, false);
  assert.equal(stopped, 1, '主动熄火同步停篝火声');
  assert.deepEqual(marked, [], '熄火不重复解锁壁炉足迹');
  clickFire();
  assert.equal(ui.fireOn, true);
  assert.equal(fireplace.root.userData.burning, true);
  assert.equal(started, 1, '主动点火在已启用音效时同步启动篝火声');
  assert.deepEqual(marked, ['fireplace'], '室内主动点火沿用真实足迹事件');
  console.log(
    '壁炉默认燃烧、砖体/烟管/炉口点按与轻微拖动不误关火、明确控制开关同步验证通过。',
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
