const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const world = load('src/lib/scene/landscape.ts').createLandscape(), addition = world.exploration;
  assert(addition?.root === world.root.getObjectByName('winter-exploration-world'));
  world.root.updateMatrixWorld(true);
  const meshes = [], materials = new Set(), textures = new Set(); let triangles = 0, lights = 0, transparent = 0;
  addition.root.traverse(mesh => {
    if (mesh.isLight) lights++;
    if (!mesh.isMesh || mesh.material.visible === false) return;
    meshes.push(mesh);
    triangles += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3 * (mesh.isInstancedMesh ? mesh.count : 1);
    const p = mesh.geometry.attributes.position, n = mesh.geometry.attributes.normal;
    assert(p.count === n.count);
    for (let i = 0; i < p.count; i++) {
      assert([p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i)].every(Number.isFinite));
      assert(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-5, '实体曲面具有有效平滑法线');
    }
    materials.add(mesh.material); if (mesh.material.transparent) transparent++;
    for (const value of Object.values(mesh.material)) if (value?.isTexture) textures.add(value);
  });
  assert.equal(meshes.length, 7); assert.equal(lights, 0); assert.equal(transparent, 0);
  assert.equal(triangles, 21456 + 512, '仅木屋连接路追加512三角，原溪流／桥／岸石预算保持');
  const trails = addition.root.getObjectByName('exploration-two-bank-walking-trails').geometry;
  assert.equal(trails.attributes.position.count, 650 + 325, '原两岸650顶点后追加木屋连接路325顶点');
  assert.equal(trails.index.count, 3072 + 1536, '三段雪路保持原单网格合批');
  assert(addition.cabinTrail.getLength() > 13.7 && addition.cabinTrail.getLength() < 13.8,
    '实际木屋门廊至西桥路约13.76米');
  assert.equal(materials.size, 5, '冰、路、雪、桥石和独立残雪岸石保持五种可见材质');
  assert(textures.size <= 2, '新增桥石材质不增加贴图');
  const originalTextures = new Set();
  for (const material of [world.snowMaterial, world.root.getObjectByName('landscape-snow-side-stones').material])
    for (const value of Object.values(material)) if (value?.isTexture) originalTextures.add(value);
  for (const texture of textures) assert(originalTextures.has(texture), '新增世界只复用原雪／石贴图');
  assert.equal(addition.root.userData.cameraObstacle, true, '新实体允许精确采集；冰雪面在各自节点排除');

  const creek = addition.root.getObjectByName('exploration-frozen-meandering-creek');
  const p = creek.geometry.attributes.position, n = creek.geometry.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    assert(Math.abs(p.getY(i) - world.terrainHeight(p.getX(i), p.getZ(i)) - .042) < 1e-6,
      '冻结溪流全部实体采样沿原雪地真实三角面落地');
    assert(n.getY(i) > .8, '冰面法线向上且不折成陡峭棱角');
    assert(p.getX(i) < -7.4, '溪流与主木屋、礼盒及原东侧雪路保留净空');
  }
  assert(addition.creek.getLength() > 35 && addition.creek.getLength() < 50);
  let minIceGap = Infinity, maxIceGap = -Infinity;
  const riverIndex = creek.geometry.index;
  for (let i = 0; i < riverIndex.count; i += 3) {
    const ids = [riverIndex.getX(i), riverIndex.getX(i + 1), riverIndex.getX(i + 2)];
    const x = ids.reduce((sum, k) => sum + p.getX(k), 0) / 3, z = ids.reduce((sum, k) => sum + p.getZ(k), 0) / 3;
    const y = ids.reduce((sum, k) => sum + p.getY(k), 0) / 3, gap = y - world.terrainHeight(x, z);
    minIceGap = Math.min(minIceGap, gap); maxIceGap = Math.max(maxIceGap, gap);
  }
  assert(minIceGap > .015 && maxIceGap < .08, '冰面真实三角面内部保持贴地净距，不穿入原雪地或高悬');
  const banks = addition.root.getObjectByName('exploration-continuous-sculpted-snowbanks').geometry.attributes.position;
  let maxBankHeight = 0;
  for (let i = 0; i < banks.count; i++) {
    const rise = banks.getY(i) - world.terrainHeight(banks.getX(i), banks.getZ(i));
    assert(rise >= .049999 && rise <= .461, '两岸雪脊低伏且沿地形承托'); maxBankHeight = Math.max(maxBankHeight, rise);
  }
  assert(maxBankHeight > .35);

  const deck = addition.root.getObjectByName('exploration-low-arch-stone-bridge-deck');
  const down = new THREE.Vector3(0, -1, 0), bridge = addition.bridge;
  function verifyWalkSurface() {
    let count = 0, maxGap = 0;
    for (let i = 0; i <= 100; i++) for (const v of [-.65, 0, .65]) {
      const point = bridge.toWorld((i / 100 * 2 - 1) * (bridge.halfSpan - .002), v);
      const ray = new THREE.Raycaster(new THREE.Vector3(point.x, 4, point.z), down);
      const hits = ray.intersectObject(deck, false); assert(hits.length, '桥面横向三条连续路线都有真实承托');
      const surfaces = ray.intersectObjects([deck, addition.root.getObjectByName('exploration-continuous-sculpted-snowbanks'),
        addition.root.getObjectByName('exploration-grounded-riverbank-stones')], false);
      assert(surfaces[0].object === deck, '真实雪岸与岸石不能穿过可通行桥面');
      const gap = Math.abs(world.groundHeight(point.x, point.z) - hits[0].point.y);
      assert(gap < 2e-6, '行走高度必须来自实际桥面三角网格'); maxGap = Math.max(maxGap, gap); count++;
    }
    return { count, maxGap };
  }
  const walking = verifyWalkSurface();
  deck.position.y += .015; deck.updateMatrixWorld(true);
  assert.throws(verifyWalkSurface, /行走高度必须来自实际桥面三角网格/, '真实桥面错移15毫米必须被行走承托检查拒绝');
  deck.position.y -= .015; deck.updateMatrixWorld(true);
  let maxSlope = 0, last;
  for (let i = 0; i <= 200; i++) {
    const point = bridge.toWorld((i / 200 * 2 - 1) * bridge.halfSpan, 0), y = world.groundHeight(point.x, point.z);
    if (last) maxSlope = Math.max(maxSlope, Math.abs(y - last.y) / Math.hypot(point.x - last.x, point.z - last.z));
    last = { ...point, y };
  }
  assert(maxSlope < .38, '桥面坡度保持步行连续，低于约21度');
  for (const u of [-bridge.halfSpan, bridge.halfSpan]) {
    const point = bridge.toWorld(u, 0);
    assert(Math.abs(world.groundHeight(point.x, point.z) - world.terrainHeight(point.x, point.z) - .072) < 1e-6,
      '两端低台阶接地，没有悬浮桥头');
  }
  let outsideSamples = 0;
  for (let x = -22; x <= 22; x += .7) for (let z = -16; z <= 25; z += .7) {
    if (bridge.contains(x, z)) continue;
    assert.equal(world.groundHeight(x, z), world.terrainHeight(x, z), '桥面以外的行走高度逐点保持原地形'); outsideSamples++;
  }
  for (const name of ['exploration-low-arch-stone-bridge-deck', 'exploration-rounded-stone-bridge-parapets', 'exploration-snow-capped-bridge-parapets']) {
    const g = addition.root.getObjectByName(name).geometry, index = g.index, edges = new Map();
    for (let i = 0; i < index.count; i += 3) for (let j = 0; j < 3; j++) {
      const a = index.getX(i + j), b = index.getX(i + (j + 1) % 3), key = a < b ? `${a}:${b}` : `${b}:${a}`;
      const pair = edges.get(key) ?? { count: 0, direction: 0 }; pair.count++; pair.direction += a < b ? 1 : -1; edges.set(key, pair);
    }
    assert([...edges.values()].every(edge => edge.count === 2 && edge.direction === 0), '桥体与积雪盖顶具有定向闭合厚度');
  }
  const stones = addition.root.getObjectByName('exploration-grounded-riverbank-stones'), matrix = new THREE.Matrix4();
  for (let i = 0; i < stones.count; i++) {
    stones.getMatrixAt(i, matrix); let low = Infinity; const p = stones.geometry.attributes.position;
    for (let k = 0; k < p.count; k++) low = Math.min(low, new THREE.Vector3().fromBufferAttribute(p, k).applyMatrix4(matrix).y);
    assert(Math.abs(low - addition.root.userData.exploration.stoneSupports[i][1] + .025) < 1e-6, '每块岸石真实最低点嵌入雪地2.5厘米');
  }
  const versions = new Map([...textures].map(texture => [texture, texture.version]));
  for (let frame = 0; frame < 120; frame++) addition.root.updateMatrixWorld(true);
  for (const [texture, version] of versions) assert.equal(texture.version, version, '静态外部世界不重新上传纹理');
  console.log(JSON.stringify({ ok: true, meshes: meshes.length, drawCalls: meshes.length, triangles, materials: materials.size,
    addedTextures: 0, addedLights: lights, transparent, creekLengthMeters: addition.creek.getLength(), maxBankHeight,
    bridgeCenter: bridge.center.toArray(), bridgeClearWidth: bridge.halfWidth * 2, maxSlope, walking, outsideSamples,
    cabinTrailLengthMeters: addition.cabinTrail.getLength(), cabinTrailAddedTriangles: 512,
    riverSupportSamples: p.count, minIceGap, maxIceGap, riverbankStones: stones.count }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
