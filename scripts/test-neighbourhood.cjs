const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const world = load('src/lib/scene/landscape.ts').createLandscape();
  world.root.updateMatrixWorld(true);
  const neighbourhood = world.root.getObjectByName('winter-neighbourhood');
  assert(neighbourhood, '远处邻居进入真实世界场景');
  const homes = neighbourhood.children.filter(o => o.name.startsWith('neighbour-house-'));
  assert.equal(homes.length, 3);
  let lights = 0, triangles = 0, windows = 0, meshes = 0, decorationTriangles = 0;
  let distantJoineryTriangles = 0;
  let distantCanopyTriangles = 0;
  const geometry = new Set(), materials = new Set();
  const originalGeometry = new Set(), originalMaterials = new Set();
  neighbourhood.traverse(o => {
    if (o.isLight) lights++;
    if (!o.isMesh) return;
    meshes++;
    assert(!o.castShadow, '远景装饰不增加阴影投射');
    geometry.add(o.geometry); materials.add(o.material);
    if (o.parent?.name !== 'neighbour-roof-dormer' && !['neighbour-chimney-wisps', 'neighbour-timber-details', 'unlit-window', 'neighbour-door-evergreen', 'neighbour-chimney-flashing', 'neighbour-window-details', 'neighbour-eave-light-bulbs'].includes(o.name)) {
      if (o.name !== 'neighbour-pine-details') originalGeometry.add(o.geometry);
      originalMaterials.add(o.material);
    }
    triangles += (o.geometry.index?.count || o.geometry.attributes.position.count) / 3 * (o.geometry.instanceCount || (o.isInstancedMesh ? o.count : 1));
    const joinery = o.geometry.attributes.villageWindowJoinery;
    if (joinery) distantJoineryTriangles += Array.from(joinery.array).filter(tag => tag > 0).length / 3 * (o.isInstancedMesh ? o.count : 1);
    const doorParts = o.geometry.attributes.villageDoorPart;
    if (doorParts) distantCanopyTriangles += Array.from(doorParts.array).filter(tag => tag > 1).length / 3 * (o.isInstancedMesh ? o.count : 1);
    if (o.name === 'neighbour-door-evergreen') decorationTriangles += o.geometry.attributes.position.count / 3 * o.count;
    if (['lit-window', 'side-lit-window', 'neighbour-right-lit-window', 'attic-window'].includes(o.name)) {
      assert(o.material.emissiveIntensity > 0, '可见暖光有实体窗来源');
      windows++;
    }
    assert([...o.geometry.attributes.position.array].every(Number.isFinite));
  });
  assert.equal(lights, 0, '邻居远景不增加实时灯');
  assert(windows >= 9);
  assert(originalGeometry.size <= 11 && originalMaterials.size <= 15, '原10几何加一件共享竖纹门板几何，15材质预算保持');
  const lanternMaterials = new Set(homes.map(home => home.getObjectByName('neighbour-window-details').material));
  assert.equal(lanternMaterials.size, 1, '三户暖玻璃共享一个新增材质');
  const stringBulbs = neighbourhood.getObjectByName('neighbour-eave-light-bulbs');
  assert(stringBulbs?.isInstancedMesh && stringBulbs.count === 72 && !stringBulbs.castShadow);
  assert(geometry.size <= 18 + 1 + 2 && materials.size <= 20 + lanternMaterials.size + 1, '原几何材质与灯泡/暖玻璃/老虎窗分别核算');
  assert.equal(decorationTriangles, 1224);
  const sillTriangles = homes.reduce((sum, home) => sum + home.getObjectByName('neighbour-crafted-details').userData.windowSillSupport.triangles, 0);
  assert.equal(sillTriangles, 180);
  const drainTriangles = homes.reduce((sum, home) => sum + home.getObjectByName('neighbour-crafted-details').userData.roofDrain.triangles, 0);
  assert.equal(drainTriangles, 1800);
  const flashingTriangles = homes.reduce((sum, home) => sum + home.getObjectByName('neighbour-crafted-details').userData.chimneyFlashing.triangles, 0);
  assert.equal(flashingTriangles, 288);
  const postboxTriangles = homes.reduce((sum, home) => sum + home.getObjectByName('neighbour-crafted-details').userData.postbox.triangles, 0);
  assert.equal(postboxTriangles, 324);
  const doorTriangles = homes.reduce((sum, home) => sum + home.getObjectByName('neighbour-crafted-details').userData.doorJoinery.triangles, 0);
  assert.equal(doorTriangles, 468);
  const planterTriangles = homes.reduce((sum, home) => sum + home.getObjectByName('neighbour-crafted-details').userData.planter.extraTriangles, 0);
  assert.equal(planterTriangles, 9108);
  const eaveTriangles = homes.reduce((sum, home) => sum + home.getObjectByName('neighbour-crafted-details').userData.eaveRafters.triangles, 0);
  assert.equal(eaveTriangles, 720);
  const shutterTriangles = homes.reduce((sum, home) => sum + home.getObjectByName('neighbour-crafted-details').userData.shutters.extraTriangles, 0);
  assert.equal(shutterTriangles, 240);
  assert.equal(distantJoineryTriangles, 11760);
  assert.equal(distantCanopyTriangles,4032);
  const lanternTriangles = homes.reduce((sum, home) => sum + home.getObjectByName('neighbour-crafted-details').userData.lanternHousing.extraTriangles, 0);
  assert.equal(lanternTriangles, 180);
  const stringTriangles = homes.reduce((sum, home) => sum + home.getObjectByName('neighbour-crafted-details').userData.stringLights.extraFrameTriangles, 0) + stringBulbs.geometry.index.count / 3 * stringBulbs.count;
  assert.equal(stringTriangles, 5832);
  const dormer = homes[2].getObjectByName('neighbour-roof-dormer');
  assert(dormer && dormer.children.length === 4 && dormer.userData.extraTriangles === 256);
  const dormerTriangles = dormer.userData.extraTriangles;
  assert(triangles - dormerTriangles - stringTriangles - lanternTriangles - distantCanopyTriangles - distantJoineryTriangles - decorationTriangles - sillTriangles - drainTriangles - flashingTriangles - postboxTriangles - doorTriangles - planterTriangles - eaveTriangles - shutterTriangles < 20000 && meshes - 1 - dormer.children.length <= 113, '原近邻和远村保持20000三角，各新增装饰独立核算');
  for (const home of homes) {
    assert(Math.hypot(home.position.x, home.position.z) > 26, '让圣诞树和主木屋保持双核心');
    const roof = home.getObjectByName('neighbour-roof');
    const snow = home.getObjectByName('neighbour-roof-snow');
    assert(snow.position.y < 0.15, '雪层与屋面接触');
    assert.notEqual(snow.geometry, roof.geometry,'软边雪层使用独立封闭实体');
    assert.equal(snow.geometry.name,'neighbour-closed-soft-snow-roof');
  }
  const terrain = world.root.children.find(o => o.isMesh && o.geometry.parameters?.width === 180);
  const supportRay = new THREE.Raycaster();
  let supportSamples = 0;
  for (const home of homes) {
    const footing = home.getObjectByName('stone-footing');
    const step = home.getObjectByName('doorstep');
    const footingBounds = new THREE.Box3().setFromObject(footing);
    const wall = home.getObjectByName('timber-house');
    const wallBottom = wall.position.y - wall.scale.y / 2;
    for (const x of [-2.08, 0, 2.08]) for (const z of [-2.1, 0, 2.1]) {
      const point = home.localToWorld(new THREE.Vector3(x, wallBottom, z));
      supportRay.set(new THREE.Vector3(point.x, 20, point.z), new THREE.Vector3(0, -1, 0));
      const hit = supportRay.intersectObject(terrain)[0];
      assert(hit && point.y - hit.point.y > 0.04, '四角与中心木墙不能被山坡穿入');
      assert(footingBounds.min.y < hit.point.y - 0.035, '石基延伸到坡底，四角不会悬空');
      assert(Math.abs(footingBounds.max.y - point.y) < 1e-6, '石基顶面承托木墙');
      supportSamples++;
    }
    const stepBounds = new THREE.Box3().setFromObject(step);
    for (const x of [-0.61, 0.61]) for (const z of [2.03, 2.75]) {
      const point = home.localToWorld(new THREE.Vector3(x, 0.25, z));
      supportRay.set(new THREE.Vector3(point.x, 20, point.z), new THREE.Vector3(0, -1, 0));
      const hit = supportRay.intersectObject(terrain)[0];
      assert(hit && stepBounds.min.y < hit.point.y - 0.035, '门口踏步石基落地');
      assert(stepBounds.max.y > hit.point.y + 0.035, '地形不穿进踏步顶面');
      supportSamples++;
    }
  }
  const path = neighbourhood.getObjectByName('neighbour-snow-footpath');
  assert.equal(path.userData.cameraObstacle, false, '薄雪路不会生成巨大相机障碍盒');
  assert.equal(terrain.userData.cameraObstacle, false, '地形由最低眼高校正处理');
  assert.equal(world.root.getObjectByName('snow-footprints').userData.cameraObstacle, false,
    '脚印是地表痕迹，不是实体墙');
  const p = path.geometry.attributes.position;
  const ray = new THREE.Raycaster();
  let groundSamples = 0;
  for (let i = 0; i < p.count; i += 6) {
    ray.set(new THREE.Vector3(p.getX(i), 20, p.getZ(i)), new THREE.Vector3(0, -1, 0));
    const hit = ray.intersectObject(terrain)[0];
    assert(hit && Math.abs(world.groundHeight(p.getX(i), p.getZ(i)) - hit.point.y) < 1e-6,
      '对外返回的地面高度与真实三角网格射线一致');
    assert(hit && p.getY(i) > hit.point.y && p.getY(i) - hit.point.y < 0.075,
      '雪路贴合地形并保留微小净空，避免频闪');
    groundSamples++;
  }
  const forest = world.root.children.find(o => o.isInstancedMesh && o.count === 58 &&
    !(o.geometry instanceof THREE.CylinderGeometry));
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3();
  const config = load('src/lib/scene/exterior/Neighbourhood.ts').NEIGHBOUR_HOMES;
  for (let i = 0; i < forest.count; i++) {
    forest.getMatrixAt(i, matrix); position.setFromMatrixPosition(matrix);
    assert(config.every(home => Math.hypot(position.x - home.x, position.z - home.z) > 5.3 * home.scale),
      '森林不会穿入邻居屋顶与窗户');
  }
  const distant = neighbourhood.getObjectByName('distant-village');
  assert(distant?.isGroup, '360度实体远村进入真实场景');
  const bodies = distant.getObjectByName('distant-village-solid-houses');
  const footings = distant.getObjectByName('distant-village-stone-footings');
  const panes = distant.getObjectByName('distant-village-warm-windows');
  assert.equal(distant.children.length, 3, '远村只使用屋体、石基、暖窗3批次');
  assert.equal(bodies.count, 42); assert.equal(footings.count, 42);
  assert(panes.count >= 126 && panes.count <= 210, '每户有3至5扇实际窗光，保持预算');
  assert.equal(new Set(distant.children.map(o => o.geometry)).size, 3);
  assert.equal(new Set(distant.children.map(o => o.material)).size, 2);
  assert.equal(bodies.material, footings.material, '屋体和石基共用顶点色材质');
  for (const mesh of distant.children) {
    assert(mesh.isInstancedMesh);
    assert(mesh.material instanceof THREE.MeshBasicMaterial, '静态明暗与窗光不依赖实时灯');
    assert(!mesh.material.transparent && mesh.material.opacity === 1 && mesh.material.depthWrite && mesh.material.depthTest,
      '实体和暖窗全部不透明、写深度，不使用半透明幽灵屋影');
    assert.equal(mesh.userData.cameraObstacle, false, '远景批次不会成为巨大相机障碍盒');
    assert(!mesh.castShadow && !mesh.receiveShadow, '远村不增加阴影成本');
  }
  assert(bodies.material.vertexColors && bodies.material.fog, '屋体以烘焙顶点色融入原有雪雾');
  assert(panes.material.fog && panes.material.toneMapped,
    '暖窗与实体屋体使用同一雾衰减与色调映射，不把窗芯留在雾前');
  const fogShaders = distant.children.map(mesh => {
    const shader = { vertexShader: THREE.ShaderLib.basic.vertexShader,
      fragmentShader: THREE.ShaderLib.basic.fragmentShader, uniforms: {} };
    mesh.material.onBeforeCompile(shader, {});
    const expression = shader.fragmentShader.match(/fogDensity \* fogDensity \* ([\d.]+) \* vFogDepth/);
    assert(expression, '实际实例材质的雾 shader 使用共同密度，不仅检查材质标签');
    return { densitySquaredScale: Number(expression[1]), cacheKey: mesh.material.customProgramCacheKey() };
  });
  assert(fogShaders.every(shader => Math.abs(shader.densitySquaredScale - 0.49) < 1e-8),
    '屋体、雪顶、基础与暖窗都使用0.7倍远景雾密度，保持实体生活感');
  const fogViews = [];
  const density = 0.025;
  for (const depth of [31, 46, 60, 72]) {
    const transmissions = fogShaders.map(shader => Math.exp(-(density ** 2) * shader.densitySquaredScale * depth ** 2));
    assert(transmissions.every(value => Math.abs(value - transmissions[0]) < 1e-12),
      '前向、背向与不同距离的房体/窗芯具有同一透射率');
    assert(transmissions[0] > 0.19, '最远72米仍保留至少19%实体与窗色，不把整片村落调暗');
    assert(transmissions[0] > Math.exp(-(density ** 2) * depth ** 2), '共同薄雾保留实体轮廓，窗芯没有独立绕过雾');
    fogViews.push({ depth, transmission: transmissions[0] });
  }
  const windowTint = new THREE.Color();
  let minimumWindowWarmth = Infinity, maximumWindowWarmth = 0;
  for (let i = 0; i < panes.count; i++) {
    panes.getColorAt(i, windowTint);
    assert(windowTint.r > windowTint.g && windowTint.g > windowTint.b,
      '实际185扇窗的实例颜色保持暖色，所有方位一致');
    minimumWindowWarmth = Math.min(minimumWindowWarmth, windowTint.r);
    maximumWindowWarmth = Math.max(maximumWindowWarmth, windowTint.r);
  }
  assert(maximumWindowWarmth - minimumWindowWarmth > 0.2, '保留各户原有亮度差异');
  assert.equal(panes.material.map.image.width, 64); assert.equal(panes.material.map.image.height, 64);
  const windowTiles = panes.geometry.getAttribute('villageWindowTile');
  assert(windowTiles.isInstancedBufferAttribute && windowTiles.count >= panes.count);
  assert.equal(new Set(Array.from(windowTiles.array).slice(0, panes.count)).size, 4, '185扇窗使用四种帘幕明暗，同一张64px图集');
  const textureVersion = panes.material.map.version;
  const another = load('src/lib/scene/exterior/DistantVillage.ts').createDistantVillage(world.groundHeight);
  for (const mesh of distant.children) {
    const shared = another.getObjectByName(mesh.name);
    assert.equal(shared.geometry, mesh.geometry, '静态几何缓存复用');
    assert.equal(shared.material, mesh.material, '静态材质缓存复用');
  }
  assert.equal(another.getObjectByName(panes.name).material.map, panes.material.map, '全部窗灯复用同一张小纹理');
  assert.equal(panes.material.map.version, textureVersion, '创建第二组实例不重新上传纹理');

  function closedSolid(mesh) {
    const g = mesh.geometry, p = g.attributes.position, edges = new Map();
    const index = g.index?.array;
    let volume = 0, minimumArea = Infinity;
    for (let i = 0; i < (index?.length || p.count); i += 3) {
      const vertices = [0, 1, 2].map(offset => new THREE.Vector3().fromBufferAttribute(p, index ? index[i + offset] : i + offset));
      const [a, b, c] = vertices;
      minimumArea = Math.min(minimumArea, b.clone().sub(a).cross(c.clone().sub(a)).length() / 2);
      volume += a.dot(b.clone().cross(c)) / 6;
      const keys = vertices.map(v => v.toArray().map(value => value.toFixed(5)).join(','));
      for (let e = 0; e < 3; e++) {
        const key = [keys[e], keys[(e + 1) % 3]].sort().join('|');
        edges.set(key, (edges.get(key) || 0) + 1);
      }
    }
    assert(minimumArea > 1e-8, '实体没有退化三角形');
    assert(volume > 0.5, '封闭屋体和石基具有实际体积，无法退回平面');
    assert([...edges.values()].every(count => count >= 2 && count % 2 === 0),
      '各闭合构件没有单边开口，允许构件接触处的重复封闭面');
    g.computeBoundingBox();
    const size = g.boundingBox.getSize(new THREE.Vector3());
    assert(size.x > 0.9 && size.y > 0.9 && size.z > 0.9, '实体具有三个方向的厚度');
    return { volume, minimumArea, weldedEdges: edges.size };
  }
  const closedBody = closedSolid(bodies), closedFooting = closedSolid(footings);
  // 在实际合并几何中识别积雪底面与木山墙，烟囱帽高于屋顶，不计入雪屋面。
  const bp = bodies.geometry.attributes.position, bn = bodies.geometry.attributes.normal, bc = bodies.geometry.attributes.color;
  const snowBottom = [], woodPeak = [], woodEave = [];
  for (let i = 0; i < bp.count; i++) {
    if (bodies.geometry.attributes.villageDoorPart.getX(i) > 1) continue; // 入口雪棚由独立承托专项核验。
    const point = new THREE.Vector3().fromBufferAttribute(bp, i);
    if (bc.getY(i) > 0.4 && point.y < 1.1 && bn.getY(i) < -0.1) snowBottom.push(point);
    if (bc.getY(i) < 0.4 && Math.abs(Math.abs(point.z) - 0.5) < 1e-6) {
      if (Math.abs(point.x) < 1e-6 && point.y > 0.8) woodPeak.push(point.y);
      if (Math.abs(Math.abs(point.x) - 0.5) < 1e-6 && point.y > 0.6 && point.y < 0.8) woodEave.push(point.y);
    }
  }
  assert(snowBottom.length >= 12 && woodPeak.length && woodEave.length, '实际雪底面、木山墙峰和檐角都存在');
  const peak = Math.max(...woodPeak), eave = Math.max(...woodEave), slope = (peak - eave) / 0.5;
  let maximumRoofJoinGap = 0;
  for (const point of snowBottom) {
    const gap = Math.abs(point.y - (peak - slope * Math.abs(point.x)));
    assert(gap < 1e-6, '雪底峰与延伸檐边沿实际木山墙斜面接触，不留悬空缝');
    maximumRoofJoinGap = Math.max(maximumRoofJoinGap, gap);
  }
  assert(snowBottom.some(point => Math.abs(point.x) < 1e-6 && Math.abs(point.y - peak) < 1e-6));
  assert(snowBottom.some(point => point.x < -0.56) && snowBottom.some(point => point.x > 0.56), '两侧积雪都有实际屋檐外伸');
  const joinProbe = new THREE.Mesh(bodies.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  joinProbe.updateMatrixWorld(true);
  const joinRay = new THREE.Raycaster();
  let roofJoinSamples = 0;
  for (const x of [-0.5, -0.375, -0.25, -0.125, 0, 0.125, 0.25, 0.375, 0.5]) for (const z of [-0.49, 0, 0.49]) {
    joinRay.set(new THREE.Vector3(x, 1.4, z), new THREE.Vector3(0, -1, 0));
    const hits = joinRay.intersectObject(joinProbe);
    const snow = hits.find(hit => bc.getY(hit.face.a) > 0.4 && hit.point.y < 1.1 && hit.face.normal.y < -0.1);
    const wood = hits.find(hit => bc.getY(hit.face.a) < 0.4 && hit.point.y < 1.1 && hit.point.y > 0.65 && hit.face.normal.y > 0.1);
    assert(snow && wood, '实际剖面射线同时命中雪底和木山墙上沿');
    const gap = Math.abs(snow.point.y - wood.point.y);
    assert(gap < 1e-6, '左右斜坡、峰和两侧墙面实际贴合，不仅各构件自行封闭');
    maximumRoofJoinGap = Math.max(maximumRoofJoinGap, gap); roofJoinSamples++;
  }
  const sectors = Array(12).fill(0), angles = [], radii = [], widths = [], heights = [];
  const quaternion = new THREE.Quaternion(), scale = new THREE.Vector3();
  const mountains = world.root.children.find(o => o.isGroup && o.children.length === 3 &&
    o.children.every(child => child.geometry?.parameters?.width === 220));
  assert(mountains, '检查真实山脉对远村的遮挡');
  const mountainRay = new THREE.Raycaster(), observer = new THREE.Vector3(0, 2.1, 0);
  let mountainClearWindows = 0, distantSupportSamples = 0;
  const bodyMatrices = [], inverses = [], footingMatrix = new THREE.Matrix4();
  const footingPosition = new THREE.Vector3(), footingScale = new THREE.Vector3();
  const footprintCorners = [];
  for (let i = 0; i < bodies.count; i++) {
    bodies.getMatrixAt(i, matrix); matrix.decompose(position, quaternion, scale);
    bodyMatrices.push(matrix.clone()); inverses.push(matrix.clone().invert());
    footings.getMatrixAt(i, footingMatrix); footingMatrix.decompose(footingPosition, new THREE.Quaternion(), footingScale);
    assert(Math.abs(footingPosition.x - position.x) < 1e-5 && Math.abs(footingPosition.z - position.z) < 1e-5);
    assert(Math.abs(footingScale.x - scale.x) < 1e-5 && Math.abs(footingScale.z - scale.z) < 1e-5,
      '石基覆盖完整木墙底面，不能退回窄支点');
    const footingBottom = footingPosition.y - footingScale.y / 2, footingTop = footingPosition.y + footingScale.y / 2;
    assert(Math.abs(footingTop - position.y) < 1e-5, '石基顶面实际承托木屋底面');
    // 与实现的9×9采样不同，15×15密集复核真实地形插值与基础深度。
    for (let row = 0; row <= 14; row++) for (let column = 0; column <= 14; column++) {
      const point = new THREE.Vector3(-0.5 + column / 14, 0, -0.5 + row / 14).applyMatrix4(matrix);
      const ground = world.groundHeight(point.x, point.z);
      assert(point.y - ground > 0.025, '密集地形不能穿入木墙底面');
      assert(footingBottom < ground - 0.035, '实际石基覆盖低坡，四角和中部不会悬空');
      distantSupportSamples++;
    }
    for (const [x, z] of [[-0.5, -0.5], [-0.5, 0.5], [0.5, -0.5], [0.5, 0.5], [0, 0]]) {
      const point = new THREE.Vector3(x, 0, z).applyMatrix4(matrix);
      supportRay.set(new THREE.Vector3(point.x, 20, point.z), new THREE.Vector3(0, -1, 0));
      const hit = supportRay.intersectObject(terrain)[0];
      assert(hit && point.y - hit.point.y > 0.025 && footingBottom < hit.point.y - 0.035,
        '实体基础支撑与真实地形射线一致');
    }
    footprintCorners.push([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([x, z]) =>
      new THREE.Vector3(x, 0, z).applyMatrix4(matrix)));
    let angle = (Math.atan2(position.z, position.x) + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2);
    sectors[Math.round(angle / (Math.PI / 6)) % 12]++;
    angles.push(angle); radii.push(Math.hypot(position.x, position.z));
    widths.push(scale.x); heights.push(scale.y);
    assert(Math.hypot(position.x, position.z) >= 31 && Math.hypot(position.x, position.z) <= 73,
      '所有远村保持31至73米外，远离主树的近处');
    assert(Math.hypot(position.x - 5.6, position.z + 4.8) > 24, '与主木屋有足够远景距离');
    assert(config.every(home => Math.hypot(position.x - home.x, position.z - home.z) > 5),
      '远村不穿入原有三栋实体邻居');
    const inward = new THREE.Vector3(-position.x, 0, -position.z).normalize();
    assert(new THREE.Vector3(0, 0, 1).transformDirection(matrix).dot(inward) > 0.999,
      '各方位木屋正面朝主场景，前窗朝向主观察区');
    const window = new THREE.Vector3(0, 0.38, 0.502).applyMatrix4(matrix);
    const direction = window.clone().sub(observer);
    mountainRay.set(observer, direction.clone().normalize()); mountainRay.far = direction.length();
    assert.equal(mountainRay.intersectObject(mountains, true).length, 0,
      '真实山体不挡住远村窗灯，北向留在山脉前缘');
    mountainClearWindows++;
  }
  const windowCounts = Array(42).fill(0), windowMatrix = new THREE.Matrix4();
  const windowRay = new THREE.Raycaster(), bodyProbe = new THREE.Mesh(bodies.geometry, bodies.material);
  bodyProbe.matrixAutoUpdate = false;
  let backedWindowSamples = 0, minimumWindowGap = Infinity, maximumWindowGap = 0;
  for (let i = 0; i < panes.count; i++) {
    panes.getMatrixAt(i, windowMatrix);
    const center = new THREE.Vector3().setFromMatrixPosition(windowMatrix);
    const owner = inverses.findIndex(inverse => {
      const p = center.clone().applyMatrix4(inverse);
      return p.y > 0.1 && p.y < 0.9 && Math.abs(p.x) < 0.503 && Math.abs(p.z) < 0.503 &&
        Math.min(Math.abs(Math.abs(p.x) - 0.502), Math.abs(p.z - 0.502)) < 1e-5;
    });
    assert(owner >= 0, '每扇暖窗都属于一栋实际木屋的外墙');
    windowCounts[owner]++;
    bodyProbe.matrix.copy(bodyMatrices[owner]); bodyProbe.updateMatrixWorld(true);
    const normal = new THREE.Vector3(0, 0, 1).transformDirection(windowMatrix);
    for (const [x, y] of [[0, 0], [-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
      const point = new THREE.Vector3(x, y, 0).applyMatrix4(windowMatrix);
      windowRay.set(point.clone().addScaledVector(normal, 0.15), normal.clone().negate());
      const hit = windowRay.intersectObject(bodyProbe).find(hit => bodies.geometry.attributes.villageWindowJoinery.getX(hit.face.a) === 0);
      assert(hit, '窗心与四角背后都有实际封闭外墙');
      const gap = hit.distance - 0.15;
      assert(gap > 0.002 && gap < 0.015, '暖窗贴在外墙外侧，保留毫米净空且不漂浮');
      minimumWindowGap = Math.min(minimumWindowGap, gap); maximumWindowGap = Math.max(maximumWindowGap, gap);
      backedWindowSamples++;
    }
  }
  assert(windowCounts.every(count => count >= 3 && count <= 5), '42栋实体各有3至5扇实际暖窗');
  assert(new Set(windowCounts).size >= 3, '各户窗数有变化，保留聚散层次');
  const bounds = bodies.geometry.boundingBox;
  const roofCorners = bodyMatrices.map(matrix => [
    [bounds.min.x, bounds.min.z], [bounds.max.x, bounds.min.z],
    [bounds.max.x, bounds.max.z], [bounds.min.x, bounds.max.z],
  ].map(([x, z]) => new THREE.Vector3(x, 0, z).applyMatrix4(matrix)));
  function penetration(a, b) {
    let minimum = Infinity;
    for (const corners of [a, b]) for (let edge = 0; edge < 2; edge++) {
      const next = corners[(edge + 1) % 4];
      const axis = new THREE.Vector2(next.z - corners[edge].z, corners[edge].x - next.x).normalize();
      const first = a.map(point => point.x * axis.x + point.z * axis.y);
      const second = b.map(point => point.x * axis.x + point.z * axis.y);
      const overlap = Math.min(Math.max(...first), Math.max(...second)) - Math.max(Math.min(...first), Math.min(...second));
      if (overlap <= 1e-6) return 0;
      minimum = Math.min(minimum, overlap);
    }
    return minimum;
  }
  const collisions = [];
  for (let i = 0; i < 42; i++) for (let j = i + 1; j < 42; j++) {
    const roofOverlap = penetration(roofCorners[i], roofCorners[j]);
    if (roofOverlap > 0) collisions.push({ houses: [i + 1, j + 1], roofOverlap,
      wallOverlap: penetration(footprintCorners[i], footprintCorners[j]) });
  }
  for (const home of homes) {
    const roof = home.getObjectByName('neighbour-roof');
    roof.geometry.computeBoundingBox();
    const b = roof.geometry.boundingBox;
    const corners = [[b.min.x, b.min.z], [b.max.x, b.min.z], [b.max.x, b.max.z], [b.min.x, b.max.z]]
      .map(([x, z]) => new THREE.Vector3(x, 0, z).applyMatrix4(roof.matrixWorld));
    roofCorners.forEach((farRoof, i) => {
      const overlap = penetration(corners, farRoof);
      if (overlap > 0) collisions.push({ houses: [home.name, i + 1], roofOverlap: overlap });
    });
  }
  if (collisions.length) console.error(JSON.stringify({ distantVillageObbCollisions: collisions }, null, 2));
  assert.equal(collisions.length, 0, '42栋远村木墙与雪屋顶OBB不得互相重叠，也不穿入原3近邻屋顶');
  assert(sectors.every(count => count >= 2), '实际实例位置覆盖至少12方位，每向有一簇窗灯');
  assert(new Set(sectors).size >= 3, '每簇户数有变化，不是均匀灯圈');
  angles.sort((a, b) => a - b);
  const gaps = angles.map((angle, i) => (angles[(i + 1) % angles.length] +
    (i === angles.length - 1 ? Math.PI * 2 : 0)) - angle);
  assert(Math.max(...gaps) > 0.18, '簇间保留暗处，避免连续霓虹环');
  assert(Math.max(...radii) - Math.min(...radii) > 30, '前后距离有层次');
  assert(Math.max(...widths) - Math.min(...widths) > 1.5 && Math.max(...heights) - Math.min(...heights) > 1,
    '屋体大小与高度错落');
  assert(triangles - dormerTriangles - stringTriangles - lanternTriangles - distantCanopyTriangles - distantJoineryTriangles - decorationTriangles - sillTriangles - drainTriangles - flashingTriangles - postboxTriangles - doorTriangles - planterTriangles - eaveTriangles - shutterTriangles < 20000 && meshes - 1 - dormer.children.length <= 113, '原近邻和远村保持20000三角与113网格，灯泡独立核算');
  console.log(JSON.stringify({ houses: homes.length, windows, realtimeLights: lights,
    geometries: geometry.size, materials: materials.size, meshes, triangles, dormerTriangles, stringTriangles, lanternTriangles, distantJoineryTriangles, decorationTriangles, sillTriangles, drainTriangles, doorTriangles, planterTriangles, shutterTriangles, groundSamples, supportSamples,
    distantHouses: bodies.count, distantWindows: panes.count, distantBatches: distant.children.length,
    closedBody, closedFooting, roofJoin: { peak, eave, slope, snowBottomVertices: snowBottom.length,
      samples: roofJoinSamples, maximumGap: maximumRoofJoinGap },
    sectors, mountainClearWindows, distantSupportSamples, backedWindowSamples,
    windowGap: [minimumWindowGap, maximumWindowGap], roofObbPairs: 42 * 41 / 2 + 42 * 3, collisions: collisions.length,
    distance: [Math.min(...radii), Math.max(...radii)], largestDarkGapRadians: Math.max(...gaps),
    staticWindowTexture: [panes.material.map.image.width, panes.material.map.image.height],
    matchedFog: fogViews, actualWindowWarmth: [minimumWindowWarmth, maximumWindowWarmth] }));
})().catch(error => { console.error(error); process.exitCode = 1; });
