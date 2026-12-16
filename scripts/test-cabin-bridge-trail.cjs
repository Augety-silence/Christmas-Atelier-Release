const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const world = load('src/lib/scene/landscape.ts').createLandscape(), addition = world.exploration;
  const route = addition.cabinTrail;
  assert(route, '木屋最下台阶前沿通过连续雪路接到已存在的西桥路');
  world.root.updateMatrixWorld(true);
  const mesh = addition.root.getObjectByName('exploration-two-bank-walking-trails'), g = mesh.geometry;
  const p = g.attributes.position, n = g.attributes.normal;
  assert.equal(p.count, 975); assert.equal(g.index.count, 4608, '仅延伸一个512三角雪路，原合批保持');
  const oldHash = crypto.createHash('sha256');
  for (const attribute of [p, n, g.attributes.uv]) oldHash.update(Buffer.from(attribute.array.buffer,
    attribute.array.byteOffset, 650 * attribute.itemSize * attribute.array.BYTES_PER_ELEMENT));
  oldHash.update(Buffer.from(g.index.array.buffer, g.index.array.byteOffset, 3072 * g.index.array.BYTES_PER_ELEMENT));
  assert.equal(oldHash.digest('hex'), 'a13c966fdb9b5a516f19236a2e59315955f158e11d5417429e068b155646fcf0', '原两段雪路全部属性和索引逐字节保持');
  assert.equal(crypto.createHash('sha256').update(JSON.stringify(world.walkObstacles)).digest('hex'),
    'ee217ffddbf5b43cfb647ae5bd59f4e4755995539a06d521dc275291dabb28fe', '已稳定96项桥护墙／岸石碰撞接口保持');
  const porch = world.chalet.root.localToWorld(new THREE.Vector3(0, 0, 4.33)), start = route.getPointAt(0), end = route.getPointAt(1);
  assert(Math.hypot(porch.x - start.x, porch.z - start.z) < 1e-6, '连接起点来自实际木屋变换后的最低台阶前沿');
  assert(Math.hypot(end.x - p.getX(2), end.z - p.getZ(2)) < 1e-6, '连接终点与原西桥雪路中心准确对接');
  // 保留原扩展远景视锥；最终默认房树镜位及真实截图由主负责人统一验证。
  const camera = new THREE.PerspectiveCamera(43, 16 / 9, .1, 180);
  camera.position.set(-2.4, 6.2, 23.8); camera.lookAt(-1.8, 2, -2); camera.updateMatrixWorld(true);
  const gifts = new (load('src/lib/scene/GiftBoxes.ts').GiftBoxes)({ loadAssets: false }); gifts.root.updateMatrixWorld(true);
  const giftBounds = gifts.items.map(item => new THREE.Box3().setFromObject(item.root).expandByScalar(.2));
  const { canWalkAt } = load('src/lib/scene/WalkControls.ts');
  const obstacles = [{ minX: -2.1, maxX: 2.1, minZ: -1.9, maxZ: 2.15 },
    { minX: 2.35, maxX: 8.95, minZ: -8, maxZ: -2.2 }, ...world.walkObstacles];
  let inView = 0, minGroundGap = Infinity, maxGroundGap = -Infinity;
  for (let i = 650; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), gap = p.getY(i) - world.terrainHeight(x, z);
    assert(Math.abs(gap - .012) < 1e-6, '整幅新路面贴地12毫米，保留现有暖光池层次');
    assert(n.getY(i) > .9, '雪路曲面法线连续向上');
    assert(canWalkAt(x, z, false, obstacles), '整幅连接雪路避开树、木屋和已注册桥障碍');
    assert(giftBounds.every(b => x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z), '雪路不穿入五件真实礼盒净空');
    const screen = new THREE.Vector3(x, p.getY(i), z).project(camera);
    if (Math.abs(screen.x) < 1 && Math.abs(screen.y) < 1 && screen.z >= -1 && screen.z <= 1) inView++;
  }
  assert(inView > 280, '新路绝大部分进入原扩展远景，提供可读的木屋到桥方向');
  for (let i = 3072; i < g.index.count; i += 3) {
    const ids = [g.index.getX(i), g.index.getX(i + 1), g.index.getX(i + 2)];
    const x = ids.reduce((s, k) => s + p.getX(k), 0) / 3, z = ids.reduce((s, k) => s + p.getZ(k), 0) / 3;
    const y = ids.reduce((s, k) => s + p.getY(k), 0) / 3, gap = y - world.terrainHeight(x, z);
    minGroundGap = Math.min(minGroundGap, gap); maxGroundGap = Math.max(maxGroundGap, gap);
  }
  assert(minGroundGap > .006 && maxGroundGap < .022, '真实路面三角形内部贴地，无穿入雪地或高悬');
  const terrain = world.root.getObjectByName('landscape-snow-ground');
  const lighting = load('src/lib/scene/NightLighting.ts').createNightLighting({ terrain, chalet: world.chalet.root,
    lanterns: [], gifts: gifts.root }); lighting.root.updateMatrixWorld(true);
  const lightBatch = lighting.root.getObjectByName('warm-snow-light-batch'), down = new THREE.Vector3(0, -1, 0);
  function verifyWarmLight() {
    let samples = 0;
    for (let i = 0; i < 100; i++) {
      const point = route.getPointAt(i / 100), ray = new THREE.Raycaster(new THREE.Vector3(point.x, 3, point.z), down);
      const lightHits = ray.intersectObject(lightBatch, false), roadHits = ray.intersectObject(mesh, false);
      assert(roadHits.length, '真实连接路中心线全程有地面承托');
      if (lightHits.length) {
        assert(lightHits[0].point.y > roadHits[0].point.y + .001, '连接路保留现有暖光覆盖，不遮住原地面光池'); samples++;
      }
    }
    assert(samples >= 10, '检查实际门廊暖光与连接雪路的交叠'); return samples;
  }
  const warmLightSamples = verifyWarmLight();
  mesh.position.y += .013; mesh.updateMatrixWorld(true);
  assert.throws(verifyWarmLight, /连接路保留现有暖光覆盖/, '采用旧25毫米高度会遮住暖光的真实负例');
  mesh.position.y -= .013; mesh.updateMatrixWorld(true);
  let triangles = 0, drawCalls = 0;
  addition.root.traverse(m => { if (m.isMesh && m.material.visible) { drawCalls++; triangles +=
    (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3 * (m.isInstancedMesh ? m.count : 1); } });
  assert.equal(drawCalls, 7); assert.equal(triangles, 21968);
  for (const theme of ['chalet', 'forest', 'sunset', 'aurora', 'alpine', 'moonlight']) {
    world.setWorld(theme); assert(addition.root.visible && mesh.visible, '六种外景预设保持连续道路');
  }
  console.log(JSON.stringify({ ok: true, connectorLength: route.getLength(), start: [start.x, start.z], end: [end.x, end.z],
    connectorVertices: 325, connectorTriangles: 512, viewpoint: '原扩展远景，非最终默认入口', visibleInEntry: inView, warmLightSamples,
    minGroundGap, maxGroundGap, drawCalls, triangles, unchangedBridgeObstacles: 96, addedTextures: 0, addedLights: 0 }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
