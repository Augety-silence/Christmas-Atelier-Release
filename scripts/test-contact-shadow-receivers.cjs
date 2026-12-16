const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { addFurnitureContactShadows } = load('src/lib/scene/ContactShadows.ts');
  const { cameraObstacleBoxes } = load('src/lib/scene/CameraCollision.ts');
  const furnitureNames = new Set(['sofa', 'window-reading-chair', 'memory-floor-nest', 'lazy-chaise', 'reading-leather-ottoman',
    'floor-pouf', 'basement-bed', 'basement-reading-sofa', 'basement-floor-nest', 'basement-reading-chaise',
    'basement-lazy-chaise']);
  // 读取实际拾取过滤函数。候选命中均来自真实阴影和接收面射线，没有伪造几何高度。
  const engine = ts.createSourceFile('engine.ts', fs.readFileSync('src/lib/scene/engine.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const scene = engine.statements.find(n => ts.isClassDeclaration(n) && n.name?.text === 'ChristmasScene');
  const pickMethod = scene.members.find(n => n.name?.text === 'pickVisibleRoomHit');
  assert(pickMethod?.body, '实际engine保留室内遮挡拾取过滤');
  const pickExports = {};
  vm.runInNewContext(ts.transpileModule(`exports.pick = function () ${pickMethod.body.getText(engine)};`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: pickExports, THREE });
  const down = new THREE.Vector3(0, -1, 0), reports = [];
  const boxesSignature = root => JSON.stringify(cameraObstacleBoxes(root).map(b => [b.min.toArray(), b.max.toArray()]));
  function resources(root) {
    const geometries = new Set(), materials = new Set(), textures = new Set(); let meshes = 0, lights = 0;
    root.traverse(o => {
      if (o.isLight) lights++;
      if (!o.isMesh) return;
      meshes++; geometries.add(o.geometry);
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        materials.add(m); for (const value of Object.values(m)) if (value?.isTexture) textures.add(value);
      }
    });
    return { geometries, materials, textures, meshes, lights };
  }
  for (const [zone, room, floor, rugNames] of [
    ['interior', load('src/lib/scene/interior.ts').createInterior({ loadAssets: false }), .033, ['living-woven-rug']],
    ['basement', load('src/lib/scene/Basement.ts').createBasement(), .024, ['bedroom-rug', 'basement-reading-rug']],
  ]) {
    const root = room.root; root.visible = true; root.updateWorldMatrix(true, true);
    const rugs = rugNames.map(name => {
      const rug = root.getObjectByName(name); assert(rug?.isMesh, `${name}必须为真实房间地毯`); return rug;
    });
    const floorMeshes = root.children.filter(o => o.isMesh && !rugs.includes(o) &&
      new THREE.Box3().setFromObject(o, true).max.y <= floor + .00001);
    assert(floorMeshes.length, '覆盖原地板实体及木板接收面');
    const before = resources(root), obstacleBefore = boxesSignature(root);
    addFurnitureContactShadows(root, floor); root.updateWorldMatrix(true, true);
    const shadows = []; root.traverse(o => { if (o.name === 'furniture-soft-contact-shadows') shadows.push(o); });
    assert.equal(shadows.length, 1, '每层家具承托仅一个合并网格');
    const shadow = shadows[0], geometry = shadow.geometry, p = geometry.attributes.position, uv = geometry.attributes.uv;
    assert.equal(geometry.groups.length, 0, '合并几何没有按接收面拆成多绘制组');
    assert(!Array.isArray(shadow.material) && shadow.material.isMeshBasicMaterial, '静态阴影为一次非光照绘制');
    const after = resources(root);
    assert.equal(after.meshes - before.meshes, 1); assert.equal(after.geometries.size - before.geometries.size, 1);
    assert.equal(after.materials.size - before.materials.size, 1); assert.equal(after.textures.size - before.textures.size, 1);
    assert.equal(after.lights, before.lights, '不新增灯或阴影灯');
    for (const texture of before.textures) assert(after.textures.has(texture), '全部原房间纹理仍保持');
    assert(shadow.material.map.image.width <= 128 && shadow.material.map.image.height <= 128, '新增渐隐纹理不超过128平方像素');
    assert.equal(boxesSignature(root), obstacleBefore, '真实cameraObstacleBoxes不增加阴影体积');
    assert.equal(cameraObstacleBoxes(shadow).length, 0, '接触阴影自身不成为实体障碍');
    const triangleCount = geometry.index.count / 3;
    assert(triangleCount > 4 && triangleCount <= 100, '每层切分后的三角预算不超过100');
    const geometryBytes = Object.values(geometry.attributes).reduce((sum, a) => sum + a.array.byteLength, geometry.index.array.byteLength);
    assert(geometryBytes <= 12000, '每层合并阴影几何内存不超过12KB');
    const samples = [];
    for (let i = 0; i < geometry.index.count; i += 3) {
      const ids = [geometry.index.getX(i), geometry.index.getX(i + 1), geometry.index.getX(i + 2)];
      samples.push({ ids });
    }
    function verifySupports() {
      let rugSamples = 0, floorSamples = 0, physicalFloorSamples = 0, minRugGap = Infinity, maxRugGap = -Infinity;
      const coveredRugs = new Set(), pickupCases = [];
      for (const sample of samples) {
        const center = sample.ids.reduce((v, id) => v.add(new THREE.Vector3().fromBufferAttribute(p, id)), new THREE.Vector3()).multiplyScalar(1 / 3);
        const ray = new THREE.Raycaster(new THREE.Vector3(center.x, 1, center.z), down);
        const rugHits = ray.intersectObjects(rugs, false);
        if (rugHits.length) {
          const gap = center.y - rugHits[0].point.y;
          assert(gap > .001 && gap < .006, `${zone}阴影必须位于真实地毯顶面上方1～6毫米，实际净空${gap}`);
          minRugGap = Math.min(minRugGap, gap); maxRugGap = Math.max(maxRugGap, gap);
          rugSamples++; coveredRugs.add(rugHits[0].object.name);
          if (!pickupCases.some(c => c.receiver === rugHits[0].object)) pickupCases.push({ ray, receiver: rugHits[0].object });
        } else {
          assert(Math.abs(center.y - floor - .0035) < 1e-6, '真实地毯以外的阴影仍在原地板基准上方3.5毫米');
          floorSamples++;
          const hits = ray.intersectObjects(floorMeshes, false);
          assert(hits.length, '毯外阴影三角重心有真实地板承托');
          if (hits[0].point.y > .01) {
            assert(center.y - hits[0].point.y > .001 && center.y - hits[0].point.y < .006,
              '实际木板上方保持毫米级净空'); physicalFloorSamples++;
          }
          if (!pickupCases.some(c => c.floor)) pickupCases.push({ ray, receiver: hits[0].object, floor: true });
        }
      }
      assert(rugSamples > 0 && floorSamples > 0, '实际覆盖毯上与毯外两种承托');
      assert.equal(coveredRugs.size, rugs.length, '全部真实房间地毯均被三角重心射线覆盖');
      assert(physicalFloorSamples >= floorSamples * .7, '地板检查实际覆盖木板顶面，避免全部只落在板缝');
      return { rugSamples, floorSamples, physicalFloorSamples, minRugGap, maxRugGap, coveredRugs: [...coveredRugs], pickupCases };
    }
    const support = verifySupports();
    function verifyUV() {
      assert.equal(p.count % 4, 0, '每个真实矩形patch保留四个顶点');
      const groups = [];
      for (let first = 0; first < p.count; first += 4) {
        const ids = [first, first + 1, first + 2, first + 3];
        const extents = f => [Math.min(...ids.map(f)), Math.max(...ids.map(f))];
        const [minX, maxX] = extents(i => p.getX(i)), [minZ, maxZ] = extents(i => p.getZ(i));
        const [minU, maxU] = extents(i => uv.getX(i)), [minV, maxV] = extents(i => uv.getY(i));
        assert(minU >= -1e-6 && maxU <= 1 + 1e-6 && minV >= -1e-6 && maxV <= 1 + 1e-6, '每片UV在同一渐隐图范围');
        assert(maxU > minU && maxV > minV);
        // 从真实顶点反解全局投影范围；不读取receiverPatches或生产代码的计算字段。
        const width = (maxX - minX) / (maxU - minU), depth = (maxZ - minZ) / (maxV - minV);
        const originX = minX - minU * width, originZ = minZ - (1 - maxV) * depth;
        const key = [originX, originZ, width, depth];
        let group = groups.find(g => g.key.every((v, i) => Math.abs(v - key[i]) < 2e-4));
        if (!group) { group = { key, patches: [] }; groups.push(group); }
        for (const id of ids) {
          assert(Math.abs(uv.getX(id) - (p.getX(id) - originX) / width) < 2e-6);
          assert(Math.abs(uv.getY(id) - (1 - (p.getZ(id) - originZ) / depth)) < 2e-6);
        }
        group.patches.push({ minX, maxX, minZ, maxZ, minU, maxU, minV, maxV });
      }
      let furnitureCount = 0; root.traverse(o => { if (furnitureNames.has(o.name)) furnitureCount++; });
      assert.equal(groups.length, furnitureCount, '各家具全部patch共用一个全局UV范围，切片不得重置渐隐');
      let seams = 0;
      const at = (patch, x, z) => [patch.minU + (x - patch.minX) / (patch.maxX - patch.minX) * (patch.maxU - patch.minU),
        patch.maxV - (z - patch.minZ) / (patch.maxZ - patch.minZ) * (patch.maxV - patch.minV)];
      for (const group of groups) {
        const [originX, originZ, width, depth] = group.key;
        const area = group.patches.reduce((sum, patch) => sum + (patch.maxX - patch.minX) * (patch.maxZ - patch.minZ), 0);
        assert(Math.abs(area - width * depth) < 5e-4, '完整渐隐区域按几何面积连续覆盖，没有重叠或缺口');
        for (let i = 0; i < group.patches.length; i++) for (let j = i + 1; j < group.patches.length; j++) {
          const a = group.patches[i], b = group.patches[j]; let edge;
          const z0 = Math.max(a.minZ, b.minZ), z1 = Math.min(a.maxZ, b.maxZ);
          const x0 = Math.max(a.minX, b.minX), x1 = Math.min(a.maxX, b.maxX);
          if (z1 - z0 > 1e-5 && (Math.abs(a.maxX - b.minX) < 1e-5 || Math.abs(b.maxX - a.minX) < 1e-5))
            edge = [Math.abs(a.maxX - b.minX) < 1e-5 ? a.maxX : b.maxX, (z0 + z1) / 2];
          if (x1 - x0 > 1e-5 && (Math.abs(a.maxZ - b.minZ) < 1e-5 || Math.abs(b.maxZ - a.minZ) < 1e-5))
            edge = [(x0 + x1) / 2, Math.abs(a.maxZ - b.minZ) < 1e-5 ? a.maxZ : b.maxZ];
          if (edge) {
            const ua = at(a, ...edge), ub = at(b, ...edge);
            assert(ua.every((v, k) => Math.abs(v - ub[k]) < 2e-6), '跨真实patch边界的全局渐隐UV连续'); seams++;
          }
        }
        assert(group.patches.every(patch => patch.minX >= originX - 1e-4 && patch.minZ >= originZ - 1e-4));
      }
      assert(seams > 0, '覆盖因地毯边界实际切分的拼缝');
      return { furnitureCount, patches: p.count / 4, uvSeams: seams };
    }
    const uvReport = verifyUV();
    const originalUV = uv.array.slice();
    for (let first = 0; first < p.count; first += 4) {
      const xs = [0, 1, 2, 3].map(i => p.getX(first + i)), zs = [0, 1, 2, 3].map(i => p.getZ(first + i));
      for (let i = 0; i < 4; i++) uv.setXY(first + i, (xs[i] - Math.min(...xs)) / (Math.max(...xs) - Math.min(...xs)),
        1 - (zs[i] - Math.min(...zs)) / (Math.max(...zs) - Math.min(...zs)));
    }
    assert.throws(verifyUV, /切片不得重置渐隐/, '各patch局部UV重置的真实负例必须失败');
    uv.array.set(originalUV);
    if (zone === 'interior') {
      const original = p.array.slice();
      for (let i = 0; i < p.count; i++) p.setY(i, .0365);
      assert.throws(verifySupports, /真实地毯顶面/, '原固定0.0365米阴影低于真实0.068米毯顶的负例必须失败');
      p.array.set(original);
    }
    let pickupSamples = 0;
    for (const sample of support.pickupCases) {
      const candidates = [...sample.ray.intersectObject(shadow, false), ...sample.ray.intersectObject(sample.receiver, false)]
        .sort((a, b) => a.distance - b.distance);
      assert.equal(candidates[0]?.object, shadow, '阴影真实命中位于接收面之前，才能验证拾取过滤');
      const probe = { inside: true, underground: zone === 'basement', interior: room, basement: room,
        raycaster: { intersectObject(target, recursive) { assert.equal(target, root); assert(recursive); return candidates; } } };
      const picked = pickExports.pick.call(probe);
      assert.equal(picked?.object, sample.receiver, '实际engine拾取排除阴影，仍返回真实毯面／地板'); pickupSamples++;
    }
    const { pickupCases, ...supportReport } = support;
    reports.push({ zone, triangles: triangleCount, geometryBytes, addedMeshes: 1, addedMaterials: 1, addedTextures: 1,
      addedLights: 0, cameraObstaclesUnchanged: true, pickupSamples, ...supportReport, ...uvReport,
      uvResetNegative: true, oldFixedHeightNegative: zone === 'interior' });
  }
  assert(reports.reduce((sum, report) => sum + report.triangles, 0) <= 160, '两层接触阴影总预算不超过160三角');
  console.log(JSON.stringify({ ok: true, reports }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
