const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { DEFAULT_DISCOVERIES, discoveryCondition, parseDiscoveries, nearestDiscovery, eventDiscoveries } =
    load('src/lib/keepsakes/discovery.ts');
  const raw = JSON.parse(fs.readFileSync('public/discoveries.json', 'utf8'));
  const plain = value => JSON.parse(JSON.stringify(value));
  const bridgeId = 'frozen-bridge';
  const bridgePoint = DEFAULT_DISCOVERIES.find(point => point.id === bridgeId);
  assert(bridgePoint, '默认足迹必须包含真实溪桥，补足宏观雪路的探索目的地');
  const staticPoint = raw.find(point => point.id === bridgeId);
  assert(staticPoint, '静态配置必须提供同一溪桥地点');
  assert.deepEqual(plain(bridgePoint), staticPoint, '默认回退与静态配置的溪桥内容完全一致');
  const original = [
    { id: 'snow-tree', title: '雪夜', icon: 'tree', zone: 'exterior', position: [0, 1.7, 4], radius: 2, enabled: true },
    { id: 'cabin-porch', title: '门廊', icon: 'home', zone: 'exterior', position: [5.4, 1.7, -.5], radius: 1.7, enabled: true },
    { id: 'fireplace', title: '炉边', icon: 'flame', zone: 'interior', position: [-2.6, 1.7, -1.6], radius: 1.6, event: 'fireplace', enabled: true },
    { id: 'our-album', title: '相册', icon: 'album', zone: 'interior', event: 'album', radius: 1.4, enabled: true },
    { id: '500-days', title: '500天', icon: 'gem', zone: 'interior', event: 'necklace', radius: 1.4, enabled: true },
    { id: 'movie-night', title: '电影夜', icon: 'film', zone: 'basement', position: [-3.7, 1.7, 1], event: 'basement', radius: 2, enabled: true },
    { id: 'reading-corner', title: '书香', icon: 'book', zone: 'interior', position: [-4.5, 1.7, -1.3], radius: 1.5, enabled: true },
    { id: 'home-dinner', title: '晚餐', icon: 'cake', zone: 'interior', position: [-4.2, 1.7, 3.8], radius: 1.4, enabled: true },
  ];
  const conditions = {
    'snow-tree': '走近圣诞树前的雪地，停留片刻。',
    'cabin-porch': '走到木屋门廊，停留片刻；沿雪路向左可到溪桥。',
    fireplace: '在屋内开启炉火，或走近壁炉停留片刻。',
    'our-album': '在屋内打开照片墙，或打开底部「回忆」中的相册。',
    '500-days': '在一楼展柜里，拿起查看珍珠土星环项链。',
    'movie-night': '走下楼梯进入地下室，即可解锁电影夜。',
    'reading-corner': '走到一楼窗边阅读椅旁，停留片刻。',
    'home-dinner': '走近厨房备餐台，停留片刻。',
  };
  assert.deepEqual(plain(DEFAULT_DISCOVERIES.filter(point => point.id !== bridgeId)), original,
    '原八项地点、顺序、图标、坐标、半径及事件逐项保持');
  for (const point of original) {
    assert.deepEqual(raw.find(row => row.id === point.id), { ...point, condition: conditions[point.id] },
      '静态原八项仅更新门廊方向和与真实地点一致的阅读提示');
    assert.equal(discoveryCondition(DEFAULT_DISCOVERIES.find(row => row.id === point.id)), conditions[point.id]);
  }
  assert.equal(discoveryCondition({ ...original.find(point => point.id === 'reading-corner'),
    condition: '走到一楼书架旁，停留片刻。' }), '走到一楼书架旁，停留片刻。',
    '用户自定义完成条件始终优先，不被默认阅读提示覆盖');
  assert.deepEqual(raw.find(point => point.id === 'custom-memory-1'), {
    id: 'custom-memory-1', title: '彩蛋', icon: 'star', zone: 'interior', position: [0, 1.7, 2], radius: 1,
    content: '', enabled: false, condition: '填写这个彩蛋的完成条件。',
  }, '原禁用自定义入口保持');
  assert.equal(DEFAULT_DISCOVERIES.length, 9); assert.equal(raw.length, 10);
  assert.equal(new Set(raw.map(point => point.id)).size, raw.length, '静态配置ID唯一');
  assert.equal(bridgePoint.title, '溪桥'); assert.equal(bridgePoint.icon, 'star', '使用现有足迹图标');
  assert.equal(bridgePoint.zone, 'exterior'); assert.equal(bridgePoint.radius, 2); assert.equal(bridgePoint.enabled, true);
  assert(!bridgePoint.event && !bridgePoint.content && !staticPoint.content, '地点不绑定旧收藏事件，不虚构纪念故事');
  assert.equal(discoveryCondition(bridgePoint), '从门廊沿雪路向左，走到溪桥停留片刻。');
  assert(discoveryCondition(bridgePoint).length <= 30 && conditions['cabin-porch'].length <= 30, '方向条件保持简短');
  const parsed = parseDiscoveries(raw);
  assert.equal(parsed.filter(point => point.enabled).length, 9);
  assert.equal(parseDiscoveries([...raw, { ...staticPoint }]).length, parsed.length, '重复溪桥配置安全去重');
  const beforeConfiguration = JSON.stringify({ defaults: DEFAULT_DISCOVERIES, parsed });

  const world = load('src/lib/scene/landscape.ts').createLandscape();
  world.setWorld('chalet'); world.root.updateWorldMatrix(true, true);
  const tree = load('src/lib/scene/tree.ts').createTree(false); tree.root.updateWorldMatrix(true, true);
  const bridge = world.exploration.bridge, actualCenter = bridge.center;
  const actualY = world.groundHeight(actualCenter.x, actualCenter.z) + 1.7;
  for (const [coordinate, actual] of [[bridgePoint.position[0], actualCenter.x], [bridgePoint.position[1], actualY],
    [bridgePoint.position[2], actualCenter.z]]) assert(Math.abs(coordinate - actual) < 1e-9, '足迹锚定真实桥面及人物观察高度');
  const engine = ts.createSourceFile('engine.ts', fs.readFileSync('src/lib/scene/engine.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const scene = engine.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'ChristmasScene');
  const visibleMethod = scene.members.find(node => node.name?.text === 'isDiscoveryVisible');
  const poseGetter = scene.members.find(node => ts.isGetAccessorDeclaration(node) && node.name?.text === 'discoveryPose');
  assert(visibleMethod?.body && poseGetter?.body, '调用真实engine地点可见性及实际楼层');
  const engineExports = {};
  vm.runInNewContext(ts.transpileModule(`exports.visible = function(position) ${visibleMethod.body.getText(engine)};
    exports.pose = function() ${poseGetter.body.getText(engine)};`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: engineExports, THREE });
  const { canWalkAt } = load('src/lib/scene/WalkControls.ts');
  const obstacles = [{ minX: -2.1, maxX: 2.1, minZ: -1.9, maxZ: 2.15 },
    { minX: 2.35, maxX: 8.95, minZ: -8, maxZ: -2.2 }, ...world.walkObstacles];
  const probe = {
    camera: new THREE.PerspectiveCamera(43, 16 / 9, .1, 180), inside: false, underground: false,
    world, tree, discoveryRay: new THREE.Raycaster(),
  };
  const visible = position => engineExports.visible.call(probe, position);
  const pose = () => engineExports.pose.call(probe);
  function budget() {
    const geometries = new Set(), materials = new Set(), textures = new Set(); let meshes = 0, lights = 0, triangles = 0;
    for (const root of [world.root, tree.root]) root.traverse(object => {
      if (object.isLight) lights++;
      if (!object.isMesh) return;
      meshes++; geometries.add(object.geometry.uuid);
      triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3 * (object.isInstancedMesh ? object.count : 1);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material.uuid);
        for (const value of Object.values(material)) if (value?.isTexture) textures.add(value.uuid);
      }
    });
    return { meshes, lights, triangles, geometries: [...geometries], materials: [...materials], textures: [...textures] };
  }
  const beforeBudget = budget(), samples = [];
  for (const u of [-1.2, 0, 1.2]) for (const eye of [1.2, 1.7, 2.5]) {
    const point = bridge.toWorld(u, 0), surface = world.groundHeight(point.x, point.z);
    probe.camera.position.set(point.x, surface + eye, point.z);
    assert(canWalkAt(point.x, point.z, false, obstacles), '采样位置在实际桥净通路与外景边界内');
    assert(probe.camera.position.y >= surface + .9 && probe.camera.position.y <= surface + 4.3, '眼高位于真实engine行走范围');
    assert(visible(bridgePoint.position), '完整tree与真实外景几何下溪桥地点可见');
    const current = pose(); assert.equal(current.zone, 'exterior');
    for (const points of [DEFAULT_DISCOVERIES, parsed]) {
      assert.equal(nearestDiscovery(points, current.zone, current.position, new Set(), visible)?.id, bridgeId,
        '默认与静态足迹在真实桥上九组位置／眼高均可自然发现');
      assert.equal(nearestDiscovery(points, current.zone, current.position, new Set([bridgeId]), visible), null,
        '已达成溪桥不会再次解锁，其他原地点不会被错误触发');
    }
    samples.push({ bridgeU: u, eyeAboveSurface: eye, visible: true, defaultAndStaticMatch: true });
  }
  probe.camera.position.fromArray(bridgePoint.position); probe.camera.position.y += 2;
  assert(visible(bridgePoint.position));
  assert.equal(nearestDiscovery(DEFAULT_DISCOVERIES, pose().zone, pose().position, new Set(), visible)?.id, bridgeId,
    '真实三维距离恰好2米时仍在范围内');
  probe.camera.position.y += .00001;
  assert.equal(nearestDiscovery(DEFAULT_DISCOVERIES, pose().zone, pose().position, new Set(), visible), null,
    '超过2米的三维范围不会达成');
  probe.camera.position.fromArray(bridgePoint.position);
  for (const [inside, underground, expected] of [[true, false, 'interior'], [true, true, 'basement']]) {
    probe.inside = inside; probe.underground = underground;
    assert.equal(pose().zone, expected);
    assert.equal(nearestDiscovery(DEFAULT_DISCOVERIES, pose().zone, pose().position, new Set(), visible), null,
      '实际屋内及地下楼层不能解锁屋外溪桥');
  }
  probe.inside = false; probe.underground = false;
  assert.equal(nearestDiscovery([{ ...bridgePoint, enabled: false }], pose().zone, pose().position, new Set(), visible), null,
    '禁用地点不触发');
  for (const [event, zone, id] of [['album', 'interior', 'our-album'], ['necklace', 'interior', '500-days'],
    ['fireplace', 'interior', 'fireplace'], ['basement', 'basement', 'movie-night']]) {
    assert.deepEqual(plain(eventDiscoveries(DEFAULT_DISCOVERIES, event, zone).map(point => point.id)), [id],
      '原相册、收藏、炉火及电影事件仍只触发原地点');
    assert.deepEqual(plain(eventDiscoveries(parsed, event, zone).map(point => point.id)), [id]);
  }
  assert.equal(JSON.stringify({ defaults: DEFAULT_DISCOVERIES, parsed }), beforeConfiguration, '反复发现查询不修改地点配置');
  assert.deepEqual(budget(), beforeBudget, '地点查询不新增模型、材质、贴图或灯，保持原场景资源');
  console.log(JSON.stringify({ ok: true, originalPointsPreserved: 8, enabledPoints: 9,
    bridgePosition: bridgePoint.position, eyeSamples: samples, rangeBoundaryMeters: 2,
    actualFloorIsolation: true, collectedAndDuplicateSafe: true, oldEventsPreserved: true,
    addedModels: 0, addedLights: 0, addedTextures: 0, addedSceneDrawCalls: 0 }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
