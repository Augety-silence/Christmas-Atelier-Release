const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
const THREE = require('three');
function load(path, reduced) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    require: name => name === 'three' ? THREE : ['./JourneyMotion', './VisibleSceneMatrices'].includes(name)
      ? load(require('node:path').resolve(require('node:path').dirname(path), name + '.ts'), reduced) : {},
    window: { matchMedia: () => ({ matches: reduced }) },
    document: {
      createElement: () => ({ style: {}, setAttribute() {}, remove() {} }),
    },
    CustomEvent: class {
      constructor(type, options) {
        this.type = type;
        this.detail = options?.detail;
      }
    },
  });
  return exports;
}
for (const reduced of [false, true]) {
  const { FloorJourney } = load('src/lib/scene/FloorJourney.ts', reduced);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(-0.8, 1.68, 2.3);
  const upper = camera.position.clone();
  const controls = {
    target: new THREE.Vector3(0, 1.5, -2),
    enabled: true,
    autoRotate: false,
  };
  const upperTarget = controls.target.clone();
  const events = [];
  const host = {
    dataset: {},
    appendChild() {},
    dispatchEvent(e) {
      events.push(e);
    },
  };
  let underground = false;
  const spawn = new THREE.Vector3(0, 1.68, 3.35);
  const target = new THREE.Vector3(-1.6, 1.4, -1.95);
  const journey = new FloorJourney({
    host,
    camera,
    controls,
    underground: () => underground,
    switchFloor: value => {
      underground = value;
    },
    downstairsPosition: spawn,
    downstairsTarget: target,
    upperEntrancePosition: new THREE.Vector3(5.83, 0, 3),
  });
  journey.request(true);
  journey.request(true);
  assert(!controls.enabled);
  assert.equal(events.filter(e => e.type === 'floor-start').length, 1);
  journey.update(reduced ? 0.03 : 0.3);
  if (!reduced) assert(controls.target.x > 2.4, '下楼视线转向扩建后的右墙入口');
  assert(!underground);
  journey.update(reduced ? 0.02 : 0.36);
  assert(underground && journey.busy, '跨层门槛保留一次切换');
  journey.update(reduced ? 0.08 : 0.43);
  if (!reduced) assert(journey.busy, '门槛后保留0.45秒淡出');
  journey.update(0.02);
  assert(!journey.busy, '默认1.1秒完成上下层过渡');
  journey.update(2);
  assert(underground);
  assert(!journey.busy);
  assert(controls.enabled);
  assert(camera.position.distanceTo(spawn) < 1e-6);
  assert(controls.target.distanceTo(target) < 1e-6);
  assert.equal(host.dataset.level, 'basement');
  journey.request(false);
  journey.update(2);
  assert(!underground);
  assert(camera.position.distanceTo(upper) < 1e-6);
  assert(controls.target.distanceTo(upperTarget) < 1e-6);
  assert.equal(events.filter(e => e.type === 'level-change').length, 2);
  assert.equal(events.filter(e => e.type === 'floor-end').length, 2);
  journey.dispose();
}
const { canWalkAt } = load('src/lib/scene/WalkControls.ts', false);
assert(
  canWalkAt(5, 2, true, [], {
    minX: -6.65,
    maxX: 6.65,
    minZ: -5.65,
    maxZ: 5.6,
  }),
  '地下室不能沿用客厅小边界',
);
assert(
  !canWalkAt(7, 2, true, [], {
    minX: -6.65,
    maxX: 6.65,
    minZ: -5.65,
    maxZ: 5.6,
  }),
);
const { ChristmasScene } = load('src/lib/scene/engine.ts', false);
const camera = new THREE.PerspectiveCamera();
const steps = [];
const renderer = {
  xr: { isPresenting: false },
  autoClear: true,
  clearDepth() {
    steps.push('depth');
  },
  render() {
    assert.equal(camera.layers.mask, 2);
    steps.push('gift');
  },
};
const fake = {
  renderer,
  camera,
  scene: new THREE.Scene(),
  composer: {
    render() {
      steps.push('background');
    },
  },
  showcase: { active: true },
  warmup: { start() {} },
  defocus: { setActive() {} },
};
ChristmasScene.prototype.renderScene.call(fake);
assert.deepEqual(steps, ['background', 'depth', 'gift']);
assert.equal(camera.layers.mask, 1);
assert(renderer.autoClear);
renderer.render = () => {
  throw new Error('mock render failure');
};
assert.throws(() => ChristmasScene.prototype.renderScene.call(fake));
assert.equal(camera.layers.mask, 1);
assert(renderer.autoClear);
console.log(
  '上下楼两阶段、慢帧、重复触发、恢复相机、地下室边界和前景礼物独立深度层验证通过',
);

(async () => {
  const { createSceneLoader } = require('./scene-test-loader.cjs');
  const { load: loadScene } = await createSceneLoader();
  const room = loadScene('src/lib/scene/interior.ts').createInterior({
    loadAssets: false,
  });
  const { createBasement, createBasementAccess, BASEMENT_ACCESS_POSITION } =
    loadScene('src/lib/scene/Basement.ts');
  const basement = createBasement();
  room.root.add(createBasementAccess());
  const { ExhibitFocus } = loadScene('src/lib/scene/ExhibitFocus.ts');
  const { canWalkAt } = loadScene('src/lib/scene/WalkControls.ts');
  const { FloorJourney } = load('src/lib/scene/FloorJourney.ts', false);
  const bounds = [
    { minX: -5.65, maxX: 5.65, minZ: -4.27, maxZ: 5.12 },
    { minX: -6.65, maxX: 6.65, minZ: -5.65, maxZ: 5.6 },
  ];
  const obstacles = [room.root, basement.root].map(root => {
    const result = [];
    root.updateWorldMatrix(true, true);
    root.traverse(o => {
      if (!o.userData.walkObstacle) return;
      const b = new THREE.Box3().setFromObject(o);
      result.push({
        minX: b.min.x,
        maxX: b.max.x,
        minZ: b.min.z,
        maxZ: b.max.z,
      });
    });
    return result;
  });
  const safe = (level, x, z) =>
    canWalkAt(x, z, true, obstacles[Number(level)], bounds[Number(level)]);
  for (const start of [
    [0, 2.05, 4.4],
    [2.2, 1.85, -2.56],
    [2.55, 1.62, -3.91],
  ]) {
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(...start);
    const controls = {
      target: new THREE.Vector3(0, 1.5, -2),
      enabled: true,
      update() {},
    };
    let level = false;
    const focuses = bounds.map(
      (b, i) =>
        new ExhibitFocus(camera, controls, (x, z) => safe(i === 1, x, z), b),
    );
    const journey = new FloorJourney({
      host: { dataset: {}, appendChild() {}, dispatchEvent() {} },
      camera,
      controls,
      underground: () => level,
      switchFloor: value => {
        level = value;
      },
      downstairsPosition: basement.spawnPosition,
      downstairsTarget: basement.spawnTarget,
      upperEntrancePosition: BASEMENT_ACCESS_POSITION,
      planRoute: (from, to) => focuses[Number(level)].planPath(from, to),
    });
    for (const destination of [true, false]) {
      journey.request(destination);
      assert(journey.busy, '门前存在真实家具避让路径');
      for (let frame = 0; frame < 200; frame++) {
        journey.update(1 / 60);
        assert(
          safe(level, camera.position.x, camera.position.z),
          '上下楼每一帧都保留人物净空',
        );
      }
      assert.equal(level, destination);
      assert(!journey.busy);
    }
    assert(
      camera.position.distanceTo(new THREE.Vector3(...start)) < 1e-6,
      '返回原安全站位',
    );
    journey.dispose();
  }
  console.log(
    '门厅、照片墙、Mac书桌到地下室往返，真实家具下每帧净空与原位恢复通过',
  );
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
