const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
const THREE = require('three');
function load(file) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    require: name => name === './JourneyMotion'
      ? load(require('node:path').resolve(require('node:path').dirname(file), name + '.ts')) : THREE,
    window: global.window,
    document: global.document,
    CustomEvent: class {
      constructor(type, options) {
        this.type = type;
        this.detail = options?.detail;
      }
    },
  });
  return exports;
}
global.document = {
  createElement: () => ({
    style: {},
    setAttribute() {},
    remove() {},
    getContext() {
      return {
        createRadialGradient() {
          return { addColorStop() {} };
        },
        fillRect() {},
      };
    },
  }),
};
for (const reduced of [false, true]) {
  global.window = { matchMedia: () => ({ matches: reduced }) };
  const { createCabinDoor } = load('src/lib/scene/CabinDoor.ts');
  const { RoomJourney } = load('src/lib/scene/RoomJourney.ts');
  const material = new THREE.MeshStandardMaterial();
  const exterior = createCabinDoor(material, material);
  const interior = createCabinDoor(material, material, 1);
  exterior.root.position.set(5.6, 0.52, -2.4);
  interior.root.position.set(0, 0.05, 5.4);
  interior.root.rotation.y = Math.PI;
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(2, 4, 14);
  const original = camera.position.clone();
  const controls = {
    target: new THREE.Vector3(2, 2, -1),
    enabled: true,
    update() {},
  };
  const events = [];
  const host = {
    dataset: {},
    appendChild() {},
    dispatchEvent(event) {
      events.push(event);
    },
  };
  let inside = false;
  const journey = new RoomJourney({
    host,
    camera,
    controls,
    exterior,
    interior,
    interiorRestPosition: new THREE.Vector3(0, 2.05, 4.4),
    interiorRestTarget: new THREE.Vector3(0, 1.55, -2.9),
    inside: () => inside,
    switchRoom(value) {
      inside = value;
    },
  });
  journey.hoverDoor(true);
  journey.update(0.04);
  assert(exterior.openness > 0 && exterior.openness <= 0.27);
  assert(exterior.leaf.rotation.y < 0, '屋外木门向外拉开');
  journey.hoverDoor(false);
  journey.update(0.04);
  assert(exterior.openness < 0.27);
  journey.request(true);
  journey.request(true);
  assert.equal(events.filter(e => e.type === 'room-start').length, 1);
  assert.equal(inside, false, '点击后不能直接换场景');
  assert.equal(controls.enabled, false);
  journey.update(reduced ? 0.07 : 0.77);
  assert(!inside && journey.busy, '门槛前保留缓缓开门');
  journey.update(0.02);
  assert(inside && journey.busy, '0.78秒门槛只触发一次房间/音效切换');
  journey.update(reduced ? 0.1 : 0.6);
  if (!reduced) assert(journey.busy, '1.39秒仍保留最后的入屋缓动');
  journey.update(0.02);
  assert(!journey.busy, '正常1.4秒完成，减少动态0.2秒完成');
  for (let i = 0; i < 70; i++) journey.update(0.04);
  assert.equal(inside, true);
  assert.equal(journey.busy, false);
  assert.equal(controls.enabled, true);
  assert.equal(events.filter(e => e.type === 'room-change').length, 1);
  assert.equal(host.dataset.journey, 'idle');
  assert.equal(host.dataset.room, 'interior');
  assert(camera.position.distanceTo(new THREE.Vector3(0, 2.05, 4.4)) < 0.01);
  journey.pushDoor();
  assert(
    camera.position.z > 3.7 && camera.position.z < 3.8,
    '拉门位置随扩建正门移动',
  );
  assert(controls.target.z > 5.4, '视线对准新门洞');
  for (let i = 0; i < 30; i++) journey.update(0.04);
  assert(interior.openness > 0.97);
  assert(interior.leaf.rotation.y > 0, '室内旋转后的铰链必须向屋外开门');
  journey.request(false);
  for (let i = 0; i < 70; i++) journey.update(0.04);
  assert.equal(inside, false);
  assert.equal(events.filter(e => e.type === 'room-change').length, 2);
  assert(camera.position.distanceTo(original) < 0.01, '出屋恢复原室外视角');
  assert.equal(host.dataset.doorHeld, 'false');
  journey.request(true);
  journey.update(0.3);
  if (!reduced) assert.equal(inside, false, '慢帧经过时间未到门槛时仍在屋外');
  journey.update(2);
  assert.equal(inside, true, '慢帧累计2.3秒应完成进屋');
  assert.equal(journey.busy, false, '动画不可因帧数少而拖长');
  assert.equal(events.filter(e => e.type === 'room-change').length, 3);
  journey.dispose();
}
console.log('门铰链、悬停、重复点击、进出阶段与减少动态效果验证通过');

const { addChaletJoinery } = load('src/lib/scene/chaletJoinery.ts');
const porch = new THREE.Group();
const m = new THREE.MeshStandardMaterial();
addChaletJoinery(porch, m, m, m, m);
porch.updateMatrixWorld(true);
const braces = porch.children.filter(o => o.name === 'porch-brace');
assert.equal(braces.length, 2);
for (const brace of braces) {
  const bottom = new THREE.Vector3(0, -0.32, 0).applyMatrix4(brace.matrixWorld);
  const top = new THREE.Vector3(0, 0.32, 0).applyMatrix4(brace.matrixWorld);
  assert(Math.abs(Math.abs(bottom.x) - 2.5) < 0.035, '斜撑下端必须落在立柱内');
  assert(Math.abs(top.x) < Math.abs(bottom.x), '斜撑上端向内连接横梁');
  assert(top.y > 2.6 && top.y < 2.76, '斜撑上端必须接触门廊横梁');
}
console.log('门廊斜撑与立柱、横梁的连接位置验证通过');

(async () => {
  const { createSceneLoader } = require('./scene-test-loader.cjs');
  const { load: loadScene } = await createSceneLoader();
  const room = loadScene('src/lib/scene/interior.ts').createInterior({
    loadAssets: false,
  });
  const { canWalkSafelyAt } = loadScene('src/lib/scene/WalkControls.ts');
  const { ExhibitFocus } = loadScene('src/lib/scene/ExhibitFocus.ts');
  const bounds = { minX: -5.65, maxX: 5.65, minZ: -4.27, maxZ: 5.12 };
  room.root.updateWorldMatrix(true, true);
  const obstacles = [];
  room.root.traverse(o => {
    if (!o.userData.walkObstacle) return;
    const b = new THREE.Box3().setFromObject(o);
    obstacles.push({
      minX: b.min.x,
      maxX: b.max.x,
      minZ: b.min.z,
      maxZ: b.max.z,
    });
  });
  const { canWalkAt } = loadScene('src/lib/scene/WalkControls.ts');
  const safe = (x, z) => canWalkSafelyAt(x, z, true, obstacles, bounds);
  global.window = { matchMedia: () => ({ matches: false }) };
  const { RoomJourney } = load('src/lib/scene/RoomJourney.ts');
  const { createCabinDoor } = load('src/lib/scene/CabinDoor.ts');
  const material = new THREE.MeshStandardMaterial();
  for (const start of [
    [2.55, 1.62, -3.91],
    [2.2, 1.85, -2.56],
    [3.15, 1.55, -1.4],
  ]) {
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(2, 4, 14);
    const controls = {
      target: new THREE.Vector3(0, 1.5, 0),
      enabled: true,
      update() {},
    };
    let inside = false;
    const focus = new ExhibitFocus(
      camera,
      controls,
      (x, z) => canWalkAt(x, z, true, obstacles, bounds),
      bounds,
    );
    const journey = new RoomJourney({
      host: { dataset: {}, appendChild() {}, dispatchEvent() {} },
      camera,
      controls,
      exterior: createCabinDoor(material, material),
      interior: room.door,
      inside: () => inside,
      switchRoom: value => {
        inside = value;
      },
      interiorRestPosition: new THREE.Vector3(0, 2.05, 4.4),
      planInteriorRoute: (from, to) => focus.planPath(from, to),
    });
    journey.request(true);
    journey.update(3);
    camera.position.set(...start);
    const heldPosition = camera.position.clone();
    journey.pushDoor();
    assert(camera.position.equals(heldPosition), '室内推门不会瞬移穿过家具');
    journey.request(false);
    assert(journey.busy, '真实门槛路径可规划');
    for (let frame = 0; frame < 200; frame++) {
      journey.update(1 / 60);
      if (inside)
        assert(
          safe(camera.position.x, camera.position.z),
          'Mac/照片墙/展柜出屋每帧都避开家具',
        );
    }
    assert(!inside && !journey.busy);
    journey.dispose();
  }
  console.log('Mac、照片墙、展柜出屋安全路径与原地推门验证通过');
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
