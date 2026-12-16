const vm = require('node:vm');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const { auditForestRootContact } = require('./forest-root-contact-audit.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const extras = await import('three/examples/jsm/math/ImprovedNoise.js');
  const baselineExports = {};
  const context = new Proxy({}, { get: () => () => {} });
  let baselineSource;
  const baselineRoot = process.env.CHRISTMAS_SUPPLEMENT_ROOT ||
    '/tmp/christmas-workspace-supplement/Christmas-Memorial-Atelier-1.5.6-workspace-supplement';
  const baselineFile = path.join(baselineRoot, 'src/lib/scene/landscape.ts');
  if (fs.existsSync(baselineFile)) baselineSource = fs.readFileSync(baselineFile, 'utf8');
  if (baselineSource) vm.runInNewContext(ts.transpileModule(baselineSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports: baselineExports,
    document: { createElement: () => ({ width: 512, height: 512, getContext: () => context }) },
    require(name) {
      if (name === 'three') return THREE;
      if (name.includes('ImprovedNoise')) return extras;
      return load(`src/lib/scene/${name}.ts`);
    },
  });
  const before = baselineSource ? baselineExports.createLandscape() : null;
  const after = load('src/lib/scene/landscape.ts').createLandscape();
  const find = (world, name, predicate) => {
    const named = name ? world.root.getObjectByName(name) : null;
    const matches = named ? [named] : world.root.children.filter(predicate);
    assert.equal(matches.length, 1, `${name || '类型定位'}必须唯一`);
    assert(predicate(matches[0]), `${name || '类型定位'}保留实际类型`);
    return matches[0];
  };
  const ground = world => find(world, 'landscape-snow-ground', o => o.isMesh && o.geometry?.parameters?.width === 180);
  const forest = world => find(world, 'landscape-frosted-firs', o => o.isInstancedMesh && o.count === 58 && o.geometry.type === 'BufferGeometry');
  const trunk = world => find(world, 'landscape-fir-trunks', o => o.isInstancedMesh && o.count === 58 && o.geometry.type === 'CylinderGeometry');
  const rock = world => find(world, 'landscape-snow-side-stones', o => o.isInstancedMesh && o.count === 18);
  const bank = world => find(world, '', o => o.isInstancedMesh && o.count === 24 && o.geometry.type === 'SphereGeometry');
  const fencePosts = world => {
    const posts = world.root.getObjectByName('landscape-fence-posts');
    assert(posts?.isInstancedMesh && posts.geometry.type === 'CylinderGeometry', '通过实际柱名称和类型定位');
    return posts;
  };
  const fence = world => {
    const group = fencePosts(world).parent;
    assert(group?.isGroup && group.parent === world.root && group.children.length === 2, '原栅栏组恰含柱/栏两层');
    return group;
  };
  const fenceRails = world => {
    const matches = fence(world).children.filter(o => o.isInstancedMesh && o.geometry.type === 'CylinderGeometry' &&
      o.geometry.parameters.radiusTop === .03 && o.geometry.parameters.radiusBottom === .037);
    assert.equal(matches.length, 1, '按实际栏杆圆柱尺寸定位，不依赖children索引或柱数');
    return matches[0];
  };
  const zoneObjects = world => [ground(world), forest(world), trunk(world), rock(world), bank(world), fencePosts(world), fenceRails(world)];
  const zoneTextures = world => new Set(zoneObjects(world).flatMap(o =>
    Object.values(o.material).filter(value => value instanceof THREE.Texture)));
  const zoneTriangles = world => zoneObjects(world).reduce((sum, o) => sum +
    (o.geometry.index?.count || o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1), 0);
  const fingerprint = (world, objects = zoneObjects(world)) => {
    const hash = crypto.createHash('sha256');
    for (const object of objects) {
      hash.update(JSON.stringify([object.position.toArray(), object.quaternion.toArray(), object.scale.toArray(),
        object.castShadow, object.receiveShadow]));
      for (const attribute of [object.geometry.attributes.position, object.geometry.index, object.instanceMatrix])
        if (attribute) hash.update(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));
    }
    for (let x = -87; x < 90; x += 7.5) for (let z = -87; z < 90; z += 7.5)
      hash.update(String((world.terrainHeight ?? world.groundHeight)(x, z)));
    return hash.digest('hex');
  };
  // 保留原版指纹；只在克隆视图恢复授权六树/三石/西端与近邻开口。
  // 无补充包时执行当前真实creator的精确旧布局分支，仍不替代模型算法。
  const currentSource = fs.readFileSync('src/lib/scene/landscape.ts', 'utf8');
  const compileCurrentVariant = source => {
    const exported = {};
    vm.runInNewContext(ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, { exports: exported,
      document: { createElement: () => ({ width: 512, height: 512, getContext: () => context }) },
      require(name) {
        if (name === 'three') return THREE;
        if (name.includes('ImprovedNoise')) return extras;
        return load(`src/lib/scene/${name}.ts`);
      },
    });
    return exported.createLandscape();
  };
  const nearCall = '  clearNeighbourTrail(forest, trunks, root, groundHeight);\n';
  assert.equal(currentSource.split(nearCall).length, 2);
  const beforeNear = compileCurrentVariant(currentSource.replace(nearCall, ''));
  const nearPlan = load('src/lib/scene/exterior/NeighbourTrailClearance.ts').planNeighbourTrailClearance(
    forest(beforeNear), trunk(beforeNear), beforeNear.root, beforeNear.terrainHeight);
  assert.deepEqual(Array.from(nearPlan, move => move.index), [4, 14, 19, 57]);
  const nearExpected = new Map(nearPlan.map(move => [move.index, move]));
  let layoutReference = before;
  if (!layoutReference) {
    let legacySource = currentSource;
    const replacements = [
      ['  clearWestTrail(forest, trunks, exploration.root, groundHeight);\n', ''],
      [nearCall, ''],
      ['  clearNeighbourTrailStones(rocks, root, groundHeight);\n', ''],
      ["  openNeighbourTrailFence(posts, rails, root.getObjectByName('neighbour-snow-footpath') as THREE.Mesh<THREE.BufferGeometry>);\n", ''],
      ['  root.add(createForestRootContact(trunks, ground));\n', ''],
      [/    21,\n  \);\n  posts\.name/, '    22,\n  );\n  posts.name'],
      [/    38,\n  \);\n  let postIndex/, '    40,\n  );\n  let postIndex'],
      [/^\s*if \(i === 0\) continue;\s*$/m, ''],
      [/posts\.setMatrixAt\(postIndex\+\+, dummy\.matrix\)/, 'posts.setMatrixAt(i, dummy.matrix)'],
    ];
    for (const [pattern, replacement] of replacements) {
      assert(typeof pattern === 'string' ? legacySource.split(pattern).length === 2 : pattern.test(legacySource),
        '旧布局分支只撤销已授权变化的实际语句');
      legacySource = legacySource.replace(pattern, replacement);
    }
    const legacyExports = {};
    vm.runInNewContext(ts.transpileModule(legacySource, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, {
      exports: legacyExports,
      document: { createElement: () => ({ width: 512, height: 512, getContext: () => context }) },
      require(name) {
        if (name === 'three') return THREE;
        if (name.includes('ImprovedNoise')) return extras;
        return load(`src/lib/scene/${name}.ts`);
      },
    });
    layoutReference = legacyExports.createLandscape();
  }
  const normalized = new Map(), changedTrees = [];
  for (const getter of [forest, trunk]) {
    const original = getter(layoutReference), current = getter(after), clone = current.clone();
    const changed = [];
    for (let i = 0; i < 58; i++) {
      const oldRow = original.instanceMatrix.array.subarray(i * 16, i * 16 + 16);
      const newRow = current.instanceMatrix.array.subarray(i * 16, i * 16 + 16);
      if (oldRow.every((value, j) => value === newRow[j])) continue;
      changed.push(i);
      assert.deepEqual(Array.from(newRow.subarray(0, 12)), Array.from(oldRow.subarray(0, 12)), '六树旋转/尺度逐字节保持');
      assert.equal(newRow[15], oldRow[15]);
      if ([16, 36].includes(i)) {
        assert.equal(newRow[14], oldRow[14], '西岸两树不改z');
        assert(newRow[12] < oldRow[12], '西岸两树只向西移开');
      } else {
        const expected = nearExpected.get(i); assert(expected, '只允许已授权近邻四树');
        assert.deepEqual(newRow, Float32Array.from((getter === forest ? expected.crown : expected.trunk).elements),
          '近邻四树必须匹配真实道路包络规划的完整矩阵');
      }
      clone.instanceMatrix.array.set(oldRow, i * 16);
    }
    assert.deepEqual(changed, [4, 14, 16, 19, 36, 57], '只允许授权六树改变，其余52实例原字节保持');
    changedTrees.push(changed); normalized.set(current, clone);
  }
  for (const i of changedTrees[0]) {
    const row = object => object.instanceMatrix.array.subarray(i * 16, i * 16 + 16);
    const crown = row(forest(after)), stem = row(trunk(after));
    const oldCrown = row(forest(layoutReference)), oldStem = row(trunk(layoutReference));
    assert.equal(crown[12], stem[12]); assert.equal(crown[14], stem[14], '树干/冠同步移动');
    assert(Math.abs(crown[13] - after.terrainHeight(crown[12], crown[14])) < 2e-6, '树基保留真实地形落点');
    assert(Math.abs((stem[13] - crown[13]) - (oldStem[13] - oldCrown[13])) < 1e-6, '干冠原高度偏移保持');
  }
  const movedStones = [], stoneState = rock(after).userData.neighbourTrailClearance;
  assert.deepEqual(Array.from(stoneState.moves, move => move.index), [5, 9, 17]);
  const stoneOffsets = new Map([[5, [-.75, 1.75]], [9, [.5, -.5]], [17, [0, .5]]]);
  const originalStones = rock(layoutReference), currentStones = rock(after), stoneClone = currentStones.clone();
  for (let i = 0; i < 18; i++) {
    const oldRow = originalStones.instanceMatrix.array.subarray(i * 16, i * 16 + 16);
    const newRow = currentStones.instanceMatrix.array.subarray(i * 16, i * 16 + 16);
    if (oldRow.every((value, j) => value === newRow[j])) continue;
    const offset = stoneOffsets.get(i); assert(offset, '只允许5/9/17号散石改变'); movedStones.push(i);
    assert.deepEqual(newRow.subarray(0, 12), oldRow.subarray(0, 12), '散石旋转/尺度原字节保持');
    assert.equal(newRow[15], oldRow[15]);
    assert.equal(newRow[12], Math.fround(oldRow[12] + offset[0]));
    assert.equal(newRow[14], Math.fround(oldRow[14] + offset[1]));
    const embeddedOffset = oldRow[13] - after.terrainHeight(oldRow[12], oldRow[14]);
    assert.equal(newRow[13], Math.fround(after.terrainHeight(newRow[12], newRow[14]) + embeddedOffset),
      '散石保留原埋雪深度');
    stoneClone.instanceMatrix.array.set(oldRow, i * 16);
  }
  assert.deepEqual(movedStones, [5, 9, 17]); normalized.set(currentStones, stoneClone);
  let removedFenceTriangles = 0;
  const opening = fence(after).userData.neighbourTrailOpening;
  assert.deepEqual(Array.from(opening.removedPosts), [12, 13]);
  assert.deepEqual(Array.from(opening.removedRails), [20, 21, 22, 23, 24, 25]);
  for (const [getter, removed, originalCount, retained, westRemoved] of
    [[fencePosts, 3, 22, opening.retainedPosts, 1], [fenceRails, 8, 40, opening.retainedRails, 2]]) {
    const original = getter(layoutReference), current = getter(after), clone = current.clone();
    assert.equal(original.count, originalCount); assert.equal(current.count, originalCount - removed);
    assert.equal(retained.length, current.count);
    const sourceMatrices = getter === fencePosts ? opening.sourcePostMatrices : opening.sourceRailMatrices;
    assert.deepEqual(Float32Array.from(sourceMatrices.flat()), original.instanceMatrix.array.subarray(westRemoved * 16),
      '近邻开口前仍是原西端删除后的完整围栏矩阵');
    for (let i = 0; i < current.count; i++) {
      const originalIndex = retained[i] + westRemoved;
      assert.deepEqual(current.instanceMatrix.array.subarray(i * 16, i * 16 + 16),
        original.instanceMatrix.array.subarray(originalIndex * 16, originalIndex * 16 + 16),
        '西端与近邻开口之外的每个矩阵逐字节保持');
    }
    assert.deepEqual(current.geometry.attributes.position.array, original.geometry.attributes.position.array);
    assert.deepEqual(current.geometry.index?.array, original.geometry.index?.array);
    assert.equal(current.castShadow, original.castShadow); assert.equal(current.receiveShadow, original.receiveShadow);
    const array = original.instanceMatrix.array.slice();
    for (let i = 0; i < current.count; i++) array.set(current.instanceMatrix.array.subarray(i * 16, i * 16 + 16),
      (retained[i] + westRemoved) * 16);
    clone.instanceMatrix = new THREE.InstancedBufferAttribute(array, 16); clone.count = originalCount;
    normalized.set(current, clone);
    removedFenceTriangles += removed * (current.geometry.index?.count || current.geometry.attributes.position.count) / 3;
  }
  const originalLayoutObjects = zoneObjects(after).map(object => normalized.get(object) || object);
  assert.equal(fingerprint(after, originalLayoutObjects), 'f0f578e022ab021ed762f27013c547231e3c1537cb28009d029bff32550678dd',
    '无Git时仍核对原版真实几何、实例、阴影标记及地形高度');
  for (const getter of before ? [ground, forest, trunk, rock, bank] : []) {
    const a = getter(before), b = getter(after);
    assert(a && b);
    assert.deepEqual(a.geometry.attributes.position.array, b.geometry.attributes.position.array,
      '雪地、林木、岩石与雪堆几何位置不变');
    assert.deepEqual(a.geometry.index?.array, b.geometry.index?.array);
    if (a.isInstancedMesh) assert.deepEqual(a.instanceMatrix.array, (normalized.get(b) || b).instanceMatrix.array,
      '实例数量、落地、分布与朝向完全保留');
    assert.equal(a.castShadow, b.castShadow);
    assert.equal(a.receiveShadow, b.receiveShadow);
  }
  assert.equal(after.root.children.length, 12, '原10个根构件保留，新增冻结溪流/桥组合及一批根影');
  assert.equal(after.root.children.filter(object => object.name === 'winter-exploration-world').length, 1);
  const rootContact = auditForestRootContact(after, load, THREE);
  assert.equal(rootContact.triangles, 442);
  assert.equal(zoneTriangles(after) + removedFenceTriangles, 163032, '原zone预算仅减少授权三柱八栏，根影单列');
  const lightCount = world => { let count = 0; world.root.traverse(o => { if (o.isLight) count++; }); return count; };
  assert.equal(lightCount(after), before ? lightCount(before) : 3, '保留原近邻的三处照明，不增加实时灯');
  if (before) for (let x = -87; x < 90; x += 7.5) for (let z = -87; z < 90; z += 7.5) {
    assert.equal(before.groundHeight(x, z), after.terrainHeight(x, z), '原雪地真实三角面高度保持');
    if (!after.exploration.bridge.contains(x, z))
      assert.equal(before.groundHeight(x, z), after.groundHeight(x, z), '仅真实桥面范围可改变行走高度');
    else assert.equal(after.groundHeight(x, z), after.exploration.bridge.height(x, z));
  }
  const snow = after.snowMaterial, stones = rock(after).material;
  const microSamplers = [];
  for (const material of [snow, stones]) {
    const shader = { vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} };
    material.onBeforeCompile(shader, {});
    assert(shader.vertexShader.includes('vLandscapeMicroUv'), '雪/石实际材质使用世界坐标微表面');
    assert(shader.fragmentShader.includes('dFdx( vLandscapeMicroUv )') &&
      shader.fragmentShader.includes('texture2D( roughnessMap, vLandscapeMicroUv )'),
      '凹凸导数与粗糙度实际读取同一世界采样坐标');
    assert(material.customProgramCacheKey().includes('landscape-world-micro-v1'),
      '自定义shader具有独立缓存键');
    const expression = shader.vertexShader.match(/vLandscapeMicroUv = vec2\( (.*?), (.*?) \) \* \( (.*?) \);/);
    assert(expression);
    // 执行实际回调生成的GLSL标量算式；场景与实例坐标来自真实模型，非硬编码标签。
    microSamplers.push(new Function('landscapeMicroWorld',
      `return [${expression[1]}, ${expression[2]}].map(value => value * (${expression[3]}));`));
  }
  after.root.updateMatrixWorld(true);
  const terrain = ground(after), p = terrain.geometry.attributes.position, uv = terrain.geometry.attributes.uv;
  let worldUvSamples = 0, instanceUvSamples = 0;
  for (let i = 0; i < p.count; i += 257) {
    const point = new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(terrain.matrixWorld);
    const sampled = microSamplers[0](point);
    assert(Math.abs(sampled[0] - uv.getX(i) * 24) < 1e-6 &&
      Math.abs(sampled[1] - uv.getY(i) * 24) < 1e-6, '真实雪地原微表面采样不变');
    worldUvSamples++;
  }
  const commonPoint = new THREE.Vector3(5.6, 0.1, -4.8), expectedUv = microSamplers[0](commonPoint);
  for (const object of [bank(after), rock(after)]) {
    const instance = new THREE.Matrix4(), combined = new THREE.Matrix4();
    for (let i = 0; i < object.count; i++) {
      object.getMatrixAt(i, instance); combined.multiplyMatrices(object.matrixWorld, instance);
      const localPoint = commonPoint.clone().applyMatrix4(combined.clone().invert());
      const worldPoint = localPoint.applyMatrix4(combined);
      const sample = microSamplers[object === rock(after) ? 1 : 0](worldPoint);
      assert(sample.every((value, axis) => Math.abs(value - expectedUv[axis]) < 1e-10),
        '不同旋转/缩放实例在同世界位置读取同一微表面，避免尺寸改变纹理频率');
      const nextPoint = worldPoint.clone().add(new THREE.Vector3(0.75, 0, 0));
      assert(Math.abs(microSamplers[0](nextPoint)[0] - sample[0] - 0.1) < 1e-10,
        '雪堆和石块的0.75米始终对应0.1纹理周期');
      instanceUvSamples++;
    }
  }
  assert.notEqual(snow.map, snow.bumpMap, '雪色不再当作高度');
  assert.equal(snow.map.colorSpace, THREE.SRGBColorSpace);
  assert.equal(snow.bumpMap.colorSpace, THREE.NoColorSpace);
  assert.equal(snow.roughnessMap, snow.bumpMap);
  assert.equal(stones.bumpMap, snow.bumpMap, '石面复用唯一新增线性微表面');
  assert.equal(stones.roughnessMap, snow.bumpMap);
  assert(snow.bumpScale <= .004 && stones.bumpScale <= .003, '微表面幅度克制');
  assert.equal(snow.bumpMap.image.width, 256);
  assert.equal(snow.bumpMap.image.height, 256);
  assert(snow.bumpMap.generateMipmaps && snow.bumpMap.minFilter === THREE.LinearMipmapLinearFilter,
    '远处细纹使用mipmap抑制闪烁');
  let minR = 255, maxR = 0, minG = 255, maxG = 0;
  const bytes = snow.bumpMap.image.data;
  for (let i = 0; i < bytes.length; i += 4) {
    minR = Math.min(minR, bytes[i]); maxR = Math.max(maxR, bytes[i]);
    minG = Math.min(minG, bytes[i + 1]); maxG = Math.max(maxG, bytes[i + 1]);
    assert.equal(bytes[i + 3], 255);
  }
  assert(minR > 110 && maxR < 145 && maxR - minR >= 20, '实际像素为低对比雪粒');
  assert(snow.roughness * minG / 255 > .9 && snow.roughness * maxG / 255 < .96,
    '雪仍为哑光漫反射，避免塑料亮面');
  assert.equal(trunk(after).material.map, fencePosts(after).material.map,
    '树干和栅栏合用树皮GPU纹理');
  if (before) assert.equal(zoneTextures(before).size, 4);
  assert.equal(zoneTextures(after).size, 4, '新增雪粒纹理由减少树皮克隆抵消');
  const foliage = load('src/lib/scene/foliage.ts');
  const pine = foliage.pineSprayTexture(true), natural = foliage.pineSprayTexture(false);
  assert.notEqual(pine, natural, '霜枝与主树自然枝保持独立图像');
  const versions = [pine.version, natural.version, snow.bumpMap.version];
  for (let i = 0; i < 30; i++) {
    assert.equal(foliage.pineSprayTexture(true), pine);
    assert.equal(foliage.pineSprayTexture(false), natural);
  }
  const again = load('src/lib/scene/landscape.ts').createLandscape();
  assert.equal(again.snowMaterial.bumpMap, snow.bumpMap);
  assert.deepEqual([pine.version, natural.version, snow.bumpMap.version], versions,
    '重复创建与缓存命中不重新生成或上传微表面');
  console.log(JSON.stringify({ ok: true, zoneTexturesBefore: 4, zoneTexturesAfter: 4,
    zoneGeometries: new Set(zoneObjects(after).map(o => o.geometry)).size,
    zoneTrianglesBefore: 163032, zoneTrianglesAfter: zoneTriangles(after),
    microTexture: [256, 256], snowHeightChannel: [minR, maxR], snowRoughnessChannel: [minG, maxG],
    terrainAndOriginalLayoutFingerprintPreserved: true, authorizedMovedTreeIndices: changedTrees[0],
    unchangedForestInstances: 52, authorizedMovedStoneIndices: movedStones,
    removedFencePosts: 3, removedFenceRails: 8, removedFenceTriangles,
    rootContact: { roots: rootContact.roots, triangles: rootContact.triangles, reconstructedFromActualTrunks: true },
    remainingFenceMatricesUnchanged: true, actualAfterMaterialsChecked: true,
    lightsAndShadowsUnchanged: true, pineMapsShared: true,
    worldUvSamples, instanceUvSamples, sharedWorldMicroScale: true }));
})().catch(error => { console.error(error); process.exitCode = 1; });
