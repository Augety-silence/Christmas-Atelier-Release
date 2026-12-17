const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const THREE = require('three');
const warmupExports = {};
vm.runInNewContext(
  ts.transpileModule(fs.readFileSync('src/lib/scene/SceneWarmup.ts', 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText,
  { exports: warmupExports, require: () => THREE },
);
const { SceneWarmup, createWarmupTarget } = warmupExports;

function fixtures() {
  const root = new THREE.Group();
  root.visible = false;
  const material = new THREE.MeshStandardMaterial();
  const textures = Array.from(
    { length: 8 },
    () => new THREE.Texture({ width: 16, height: 16 }),
  );
  material.map = textures[0];
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  for (let i = 0; i < 80; i++) root.add(new THREE.Mesh(geometry, material));
  root.add(new THREE.InstancedMesh(geometry, material, 1));
  for (let i = 1; i < 8; i++)
    root.add(
      new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({ map: textures[i] }),
      ),
    );
  const lamp = new THREE.PointLight('#ffc577', 2);
  lamp.position.set(2, 1, 3);
  root.add(lamp);
  const hidden = new THREE.Group();
  hidden.visible = false;
  hidden.add(new THREE.PointLight());
  const hiddenTexture = new THREE.Texture({ width: 16, height: 16 });
  const hiddenMaterial = new THREE.MeshStandardMaterial({ map: hiddenTexture });
  for (let i = 0; i < 512; i++) hidden.add(new THREE.Mesh(geometry, hiddenMaterial));
  root.add(hidden);
  const ambient = new THREE.HemisphereLight();
  const key = new THREE.DirectionalLight();
  key.castShadow = true;
  const env = new THREE.Texture();
  const target = createWarmupTarget(root, [ambient, key], env, scene => {
    scene.children
      .filter(light => light.isDirectionalLight)
      .forEach(light => {
        light.castShadow = false;
        light.intensity = 0;
      });
  });
  assert.equal(
    target.children.filter(light => light.isLight).length,
    3,
    '隐藏根包含活动房间灯，但不包含隐藏子树灯',
  );
  assert.equal(target.children.filter(light => light.isPointLight).length, 1);
  assert.equal(target.children.find(light => light.isPointLight).position.x, 2);
  assert.equal(
    target.children.find(light => light.isDirectionalLight).castShadow,
    false,
    '室内预期阴影变体',
  );
  assert(key.castShadow && !root.visible, '预热配置不修改实际灯光/房间显隐');
  assert.equal(target.environment, env);
  assert.equal(target.fog, null);
  return { root, target, textures, geometry };
}

function harness(room, extra = {}) {
  const tasks = [];
  const uploads = [];
  const compiles = [];
  const pending = [];
  let clock = 0;
  let active = true;
  const originalTarget = new THREE.WebGLRenderTarget(1, 1);
  const compileTarget = new THREE.WebGLRenderTarget(1, 1);
  let activeTarget = originalTarget;
  const renderer = {
    getRenderTarget() {
      return activeTarget;
    },
    setRenderTarget(value) {
      activeTarget = value;
    },
    initTexture(texture) {
      uploads.push(texture);
      clock += 3;
    },
    compileAsync(facade, camera, target) {
      assert.equal(
        activeTarget,
        compileTarget,
        '预编译匹配composer实际线性色域目标',
      );
      const objects = [];
      facade.traverse(object => {
        if (object.material) objects.push(object);
      });
      const lights = [];
      facade.traverseVisible(object => {
        if (object.isLight) lights.push(object);
      });
      assert.equal(lights.length, 0, '编译入口不会重复收集房间灯光');
      assert.equal(facade.children.length, 0, '不重挂或复制任何模型');
      assert(
        objects.every(
          object =>
            object.parent === room.root && object.geometry === room.geometry,
        ),
        '使用实际模型/几何引用',
      );
      assert.equal(target, room.target);
      assert(objects.length <= 6, '单次shader提交最多6个变体');
      compiles.push(objects);
      return new Promise((resolve, reject) =>
        pending.push({ resolve, reject, facade }),
      );
    },
  };
  const warmup = new SceneWarmup(renderer, new THREE.PerspectiveCamera(), {
    rooms: [{ id: 'interior', root: room.root }],
    renderTarget: () => compileTarget,
    targetScene: () => room.target,
    canRun: () => active,
    budgetMs: 2,
    now: () => clock,
    schedule(task) {
      const handle = { active: true, task };
      tasks.push(handle);
      return () => {
        handle.active = false;
      };
    },
    ...extra,
  });
  const tick = () => {
    const next = tasks.find(handle => handle.active);
    if (!next) return false;
    next.active = false;
    next.task();
    assert.equal(
      activeTarget,
      originalTarget,
      '同步提交后立即归还renderTarget',
    );
    return true;
  };
  return {
    warmup,
    uploads,
    compiles,
    pending,
    tasks,
    tick,
    setActive(value) {
      active = value;
    },
  };
}

(async () => {
  const room = fixtures();
  const h = harness(room);
  h.warmup.start();
  h.warmup.start();
  assert.equal(h.warmup.status.phase, 'queued');
  assert.equal(h.uploads.length, 0, '启动不阻塞首屏');
  assert.equal(
    h.tasks.filter(task => task.active).length,
    1,
    '重复启动不重复排队',
  );
  h.setActive(false);
  h.tick();
  assert.equal(h.uploads.length, 0);
  assert.equal(h.compiles.length, 0, '旅程或后台忙碌时不争抢帧');
  assert(h.warmup.status.blocked);
  for (let frame = 0; frame < 600; frame++) h.warmup.start();
  assert.equal(h.tasks.filter(task => task.active).length, 0,
    '永久禁止预热的软件渲染路径与长时间后台没有循环idle/rAF排队');
  assert.equal(h.tick(), false);
  h.setActive(true);
  h.warmup.start();
  assert(!h.warmup.status.blocked);
  h.tick();
  assert.equal(h.warmup.status.phase, 'scanning', '大量节点扫描分帧');
  let previous = 0;
  while (!h.compiles.length) {
    assert(h.tick());
    assert(
      h.uploads.length - previous <= 1,
      '2ms预算遇到3ms单张上传便停止该帧',
    );
    previous = h.uploads.length;
  }
  assert.equal(h.uploads.length, 8, '80个模型的共享贴图只上传一次');
  assert.equal(new Set(h.uploads).size, 8);
  assert.equal(
    h.tasks.filter(task => task.active).length,
    0,
    'shader轮询未就绪时不并行提交',
  );
  h.pending.shift().resolve(new THREE.Group());
  await Promise.resolve();
  h.setActive(false);
  h.tick();
  assert(h.warmup.status.blocked);
  assert.equal(h.compiles.length, 1, '中途观察详情暂停后续编译');
  h.setActive(true);
  h.warmup.start();
  while (h.tick()) {
    if (h.pending.length) break;
  }
  assert.equal(
    h.compiles.length,
    2,
    '共享材质合并，但普通与实例化保留不同变体',
  );
  const types = h.compiles.flat().map(object => object.type);
  assert(
    types.includes('Mesh') &&
      types.includes('Mesh') &&
      h.compiles.flat().some(object => object.isInstancedMesh),
  );
  h.pending.shift().resolve(new THREE.Group());
  await Promise.resolve();
  for (let i = 0; i < 6 && h.tick(); i++) {}
  assert.equal(h.warmup.status.phase, 'complete');
  assert(!room.root.visible);
  assert.equal(h.warmup.status.textureCount, 8);
  assert.equal(h.warmup.status.batchCount, 2);
  const cancelled = harness(fixtures());
  cancelled.warmup.start();
  cancelled.warmup.cancel();
  cancelled.tick();
  assert.equal(cancelled.uploads.length, 0);
  assert.equal(cancelled.warmup.status.phase, 'cancelled', '取消已排队任务');
  const inFlight = harness(fixtures());
  inFlight.warmup.start();
  while (!inFlight.pending.length) inFlight.tick();
  let settled = false;
  const disposal = inFlight.warmup.cancel().then(() => {
    settled = true;
  });
  await Promise.resolve();
  assert(!settled, '提供GPU清理等待当前Three内部编译的边界');
  inFlight.pending.shift().resolve(new THREE.Group());
  await disposal;
  assert(settled && inFlight.warmup.status.phase === 'cancelled');
  assert.equal(
    inFlight.tasks.filter(task => task.active).length,
    0,
    '取消后shader完成不再排下一批',
  );
  const failure = harness(fixtures());
  failure.warmup.start();
  while (!failure.pending.length) failure.tick();
  failure.pending.shift().reject(new Error('optional warmup failed'));
  await Promise.resolve();
  assert(
    failure.tasks.some(task => task.active),
    '可选编译失败不会挡住后续任务或进入按钮',
  );
  failure.warmup.cancel();
  const blockedCancellation = harness(fixtures());
  blockedCancellation.setActive(false);
  blockedCancellation.warmup.start();
  blockedCancellation.tick();
  assert(blockedCancellation.warmup.status.blocked);
  await blockedCancellation.warmup.cancel();
  blockedCancellation.setActive(true);
  blockedCancellation.warmup.start();
  assert.equal(blockedCancellation.tick(), false, '已取消的暂停任务不会因恢复绘制复活');
  console.log(
    '首屏后分帧扫描、2ms贴图预算/去重、准确室内灯光变体、串行编译、600帧禁止预热零空转、分阶段暂停恢复、取消与失败继续通过。',
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
