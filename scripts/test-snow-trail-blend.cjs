const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { applySnowTrailBlend } = load('src/lib/scene/exterior/SnowTrailBlend.ts');
  const landscape = fs.readFileSync('src/lib/scene/landscape.ts', 'utf8'), hooks = {};
  const snippet = landscape.slice(landscape.indexOf('function matchLandscapeMicroScale'), landscape.indexOf('/** 山脊处于更远'));
  vm.runInNewContext(ts.transpileModule(snippet + '\nexports.apply=matchLandscapeMicroScale;',
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: hooks, THREE });
  const micro = new THREE.DataTexture(new Uint8Array([128, 244, 128, 255, 136, 247, 128, 255,
    120, 241, 128, 255, 132, 246, 128, 255]), 2, 2);
  const map = new THREE.DataTexture(new Uint8Array([237, 240, 233, 255, 219, 222, 215, 255,
    225, 228, 221, 255, 230, 233, 226, 255]), 2, 2);
  for (const texture of [map, micro]) {
    texture.repeat.set(24, 24); texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.updateMatrix();
  }
  const snow = new THREE.MeshStandardMaterial({ color: '#dce7e9', map, roughnessMap: micro,
    bumpMap: micro, bumpScale: .004, roughness: .98 });
  hooks.apply(snow);
  const snowBefore = { hook: snow.onBeforeCompile, key: snow.customProgramCacheKey(), color: snow.color.toArray(),
    version: snow.version, map: snow.map, roughnessMap: snow.roughnessMap, bumpMap: snow.bumpMap,
    textureVersions: [map.version, micro.version] };
  const groundHeight = (x, z) => .02 * x + .03 * Math.sin(z), porch = { x: 4, z: 0 };
  const stone = new THREE.MeshStandardMaterial({ bumpMap: micro });
  const sourcePath = 'src/lib/scene/exterior/ExplorationWorld.ts';
  const world = load(sourcePath).createExplorationWorld(groundHeight, snow, stone, porch);
  const trail = world.root.getObjectByName('exploration-two-bank-walking-trails'), material = trail.material;
  const source = fs.readFileSync(sourcePath, 'utf8');
  const oldSource = source.replace('  applySnowTrailBlend(trailMaterial, snow);\n', '')
    .replace("    geometry.setAttribute('snowTrailCross', new THREE.Float32BufferAttribute(trailCross, 2));\n", '');
  assert.notEqual(oldSource, source);
  const oldExport = {}, merge = await import('three/examples/jsm/utils/BufferGeometryUtils.js');
  vm.runInNewContext(ts.transpileModule(oldSource,
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: oldExport, Float32Array, Uint8Array, Uint16Array, Uint32Array, require: name => name === 'three' ? THREE
    : name.endsWith('/BufferGeometryUtils.js') ? merge : load(path.resolve(path.dirname(sourcePath), name + '.ts')) });
  const beforeWorld = oldExport.createExplorationWorld(groundHeight, snow, stone, porch);
  const oldTrail = beforeWorld.root.getObjectByName(trail.name);
  assert.equal(oldTrail.material.map, null); assert.equal(oldTrail.material.roughnessMap, null);
  assert.equal(oldTrail.material.bumpScale, .001);
  const shader = mat => {
    const result = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    mat.onBeforeCompile(result, {}); return result;
  };
  const final = shader(material), original = shader(oldTrail.material);
  assert(material.customProgramCacheKey().includes(THREE.Material.prototype.onBeforeCompile.toString()));
  assert(material.customProgramCacheKey().includes(snow.customProgramCacheKey()));
  const expanded = text => text.replace(/#include <(\w+)>/g, (_, name) => expanded(THREE.ShaderChunk[name]));
  const fragment = expanded(final.fragmentShader), originalFragment = expanded(original.fragmentShader);
  assert(fragment.includes('texture2D( roughnessMap, vLandscapeMicroUv )'));
  assert(fragment.includes('texture2D( bumpMap, vLandscapeMicroUv )'));
  assert(fragment.includes('texture2D( map, vMapUv )'));
  assert(fragment.indexOf('texelRoughness =') < fragment.indexOf('roughnessFactor = mix'));
  assert(originalFragment.includes('texture2D( bumpMap, vBumpMapUv )'));
  assert(!original.fragmentShader.includes('snowTrailCompaction'));
  assert.equal(final.uniforms.snowTrailColor.value, snow.color);
  snow.color.set('#edf1ee'); assert.equal(final.uniforms.snowTrailColor.value.getHexString(), 'edf1ee');
  snow.color.set('#dce7e9');
  const enabled = material.userData.snowTrailBlend.enabled, materialVersion = material.version;
  enabled.value = 0;
  assert.equal(shader(material).uniforms.snowTrailBlendEnabled, enabled);
  assert.equal(applySnowTrailBlend(material, snow), material);
  assert.equal(material.version, materialVersion); assert.equal(material.userData.snowTrailBlend.enabled.value, 0);
  assert.throws(() => applySnowTrailBlend(material, snow.clone()), /绑定另一/);
  enabled.value = 1;
  assert.deepEqual(snowBefore, { hook: snow.onBeforeCompile, key: snow.customProgramCacheKey(), color: snow.color.toArray(),
    version: snow.version, map: snow.map, roughnessMap: snow.roughnessMap, bumpMap: snow.bumpMap,
    textureVersions: [map.version, micro.version] });

  // 数值oracle直接执行实际最终shader的标量表达式，不重写候选混合公式。
  const mix = (a, b, t) => Array.isArray(a) ? a.map((v, i) => v * (1 - t) + b[i] * t) : a * (1 - t) + b * t;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const evaluate = (expression, bindings) => Function(...Object.keys(bindings), 'mix', 'clamp', 'smoothstep', 'sin', 'abs', 'max',
    `return (${expression});`)(...Object.values(bindings), mix, clamp, smoothstep, Math.sin, Math.abs, Math.max);
  const expression = name => final.fragmentShader.match(new RegExp(`float ${name} = ([\\s\\S]*?);`))[1];
  const compaction = (cross, point, value) => {
    const values = { vSnowTrailCross: { x: cross[0], y: cross[1] }, vSnowTrailWorld: { x: point[0], z: point[1] }, snowTrailBlendEnabled: value };
    values.snowTrailEdgeDistance = evaluate(expression('snowTrailEdgeDistance'), values);
    values.snowTrailNoise = evaluate(expression('snowTrailNoise'), values);
    return evaluate(expression('snowTrailCompaction'), values);
  };
  const position = trail.geometry.attributes.position, uv = trail.geometry.attributes.uv, cross = trail.geometry.attributes.snowTrailCross;
  assert.equal(position.count, 975); assert.equal(cross.count, 975);
  let edges = 0, centres = 0, disabled = 0, maxUvDelta = 0, worstUv = null;
  for (let i = 0; i < position.count; i++) {
    const p = [position.getX(i), position.getZ(i)], c = [cross.getX(i), cross.getY(i)];
    const weight = compaction(c, p, 1), column = i % 5;
    if (column === 0 || column === 4) { assert.equal(weight, 0); edges++; }
    if (column === 2) { assert.equal(weight, 1); centres++; }
    assert.equal(compaction(c, p, 0), 1); disabled++;
    const oldUv = [uv.getX(i) * 24, uv.getY(i) * 24], worldUv = [(p[0] + 90) * 24 / 180, (90 - p[1]) * 24 / 180];
    const delta = Math.max(...oldUv.map((v, axis) => Math.abs(v - worldUv[axis])));
    if (delta > maxUvDelta) { maxUvDelta = delta; worstUv = { index: i, oldUv, worldUv }; }
  }
  assert(maxUvDelta < 1e-6, '实际identity三路map与world微表面UV对齐到Float32精度');
  const colorExpression = final.fragmentShader.match(/diffuseColor.rgb = ([^;]*);/)[1];
  const roughExpression = final.fragmentShader.match(/roughnessFactor = (mix[^;]*);/)[1];
  let pbrOracles = 0;
  for (const textureSample of [[.8, .85, .9], [.3, .6, .7]]) for (const roughSample of [.8, .96, 1]) {
    const diffuse = material.color.toArray(), snowy = snow.color.toArray().map((v, i) => v * textureSample[i]);
    assert.deepEqual(evaluate(colorExpression, { snowTrailDiffuse: snowy, snowTrailCenterDiffuse: diffuse, diffuse, snowTrailCompaction: 1 }), diffuse);
    assert.equal(evaluate(roughExpression, { snowTrailSnowRoughness: snow.roughness * roughSample,
      roughness: material.roughness, snowTrailCompaction: 1 }), oldTrail.material.roughness);
    assert.deepEqual(evaluate(colorExpression, { snowTrailDiffuse: snowy, snowTrailCenterDiffuse: diffuse, diffuse, snowTrailCompaction: 0 }), snowy);
    pbrOracles++;
  }
  const normalExpression = final.fragmentShader.match(/dHdxy_fwd\(\) \* ([\s\S]*?)\s*, faceDirection/)[1];
  assert.equal(evaluate(normalExpression, { snowTrailBumpScale: .004, snowTrailCenterBumpScale: .001,
    snowTrailCompaction: 1, bumpScale: .004 }), .25);
  const hash = array => crypto.createHash('sha256').update(Buffer.from(array.buffer, array.byteOffset, array.byteLength)).digest('hex');
  const descriptors = group => { group.updateMatrixWorld(true); const records = [];
    group.traverse(object => { if (!object.isMesh) return;
      records.push({ name: object.name, matrix: object.matrixWorld.toArray(), count: object.isInstancedMesh ? object.count : 1,
        instances: object.isInstancedMesh ? hash(object.instanceMatrix.array) : null,
        attributes: Object.fromEntries(Object.entries(object.geometry.attributes).filter(([name]) => name !== 'snowTrailCross')
          .map(([name, attr]) => [name, hash(attr.array)])), index: object.geometry.index ? hash(object.geometry.index.array) : null });
    }); return records;
  };
  assert.deepEqual(descriptors(world.root), descriptors(beforeWorld.root));
  assert.equal(JSON.stringify(world.walkObstacles), JSON.stringify(beforeWorld.walkObstacles));
  const budget = root => { let meshes = 0, triangles = 0;
    root.traverse(object => { if (!object.isMesh) return; meshes++;
      triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3
        * (object.isInstancedMesh ? object.count : 1); }); return { meshes, triangles };
  };
  const candidateBudget = budget(world.root), originalBudget = budget(beforeWorld.root);
  assert.deepEqual(candidateBudget, originalBudget);
  const { cameraObstacleBoxes } = load('src/lib/scene/CameraCollision.ts');
  const candidateBoxes = cameraObstacleBoxes(world.root), oldBoxes = cameraObstacleBoxes(beforeWorld.root);
  assert.deepEqual(candidateBoxes.map(b => [b.min.toArray(), b.max.toArray()]), oldBoxes.map(b => [b.min.toArray(), b.max.toArray()]));

  // 接口边界探针：先执行原改色hook，再保存中心颜色；雪径边缘仍采用雪色。
  let hookCalls = 0;
  const probe = new THREE.MeshStandardMaterial({ color: '#c6d4d8', bumpMap: micro, bumpScale: .001 });
  probe.onBeforeCompile = s => { hookCalls++; s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>',
    'diffuseColor.rgb *= vec3(0.8);\n#include <map_fragment>'); };
  probe.customProgramCacheKey = () => 'original-probe-key';
  applySnowTrailBlend(probe, snow);
  const probeShader = shader(probe);
  assert.equal(hookCalls, 1); assert(probe.customProgramCacheKey().includes('original-probe-key'));
  assert(probeShader.fragmentShader.indexOf('diffuseColor.rgb *= vec3(0.8)') < probeShader.fragmentShader.indexOf('diffuseColor.rgb = mix'));
  const capture = probeShader.fragmentShader.indexOf('vec3 snowTrailCenterDiffuse = diffuseColor.rgb;');
  assert(probeShader.fragmentShader.indexOf('diffuseColor.rgb *= vec3(0.8)') < capture
    && capture < probeShader.fragmentShader.indexOf('#include <map_fragment>'), '改色后、共享雪图采样前保存原中心颜色');
  const originalTinted = probe.color.toArray().map(v => v * .8);
  const probeColorExpression = probeShader.fragmentShader.match(/diffuseColor.rgb = ([^;]*);/)[1];
  const preserved = evaluate(probeColorExpression,
    { snowTrailDiffuse: snow.color.toArray(), snowTrailCenterDiffuse: originalTinted, diffuse: probe.color.toArray(), snowTrailCompaction: 1 });
  assert.deepEqual(preserved, originalTinted, '实际最终中心mix保留前置hook的0.8改色结果');
  const blendPath = 'src/lib/scene/exterior/SnowTrailBlend.ts';
  const blendSource = fs.readFileSync(blendPath, 'utf8');
  assert.equal(blendSource.split('vec3 snowTrailCenterDiffuse = diffuseColor.rgb;').length, 2);
  assert.equal(blendSource.split('mix(snowTrailDiffuse, snowTrailCenterDiffuse, snowTrailCompaction)').length, 2);
  const legacySource = blendSource.replace('\nvec3 snowTrailCenterDiffuse = diffuseColor.rgb;', '')
    .replace('mix(snowTrailDiffuse, snowTrailCenterDiffuse, snowTrailCompaction)',
      'mix(snowTrailDiffuse, diffuse, snowTrailCompaction)')
    .replace('snow-trail-blend-v2', 'snow-trail-blend-v1');
  const legacyExports = {};
  vm.runInNewContext(ts.transpileModule(legacySource,
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: legacyExports, require: name => { assert.equal(name, 'three'); return THREE; } });
  let legacyHookCalls = 0;
  const legacyProbe = new THREE.MeshStandardMaterial({ color: '#c6d4d8', bumpMap: micro, bumpScale: .001 });
  legacyProbe.onBeforeCompile = s => { legacyHookCalls++; s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>',
    'diffuseColor.rgb *= vec3(0.8);\n#include <map_fragment>'); };
  legacyProbe.customProgramCacheKey = () => 'original-probe-key';
  legacyExports.applySnowTrailBlend(legacyProbe, snow);
  const legacyShader = shader(legacyProbe);
  assert.equal(legacyHookCalls, 1);
  assert(legacyProbe.customProgramCacheKey().includes('snow-trail-blend-v1'));
  assert(probe.customProgramCacheKey().includes('snow-trail-blend-v2'));
  assert.equal(legacyShader.vertexShader, probeShader.vertexShader, 'v1负例不改顶点shader');
  assert.equal(legacyShader.fragmentShader, probeShader.fragmentShader
    .replace('\nvec3 snowTrailCenterDiffuse = diffuseColor.rgb;', '')
    .replace('mix(snowTrailDiffuse, snowTrailCenterDiffuse, snowTrailCompaction)',
      'mix(snowTrailDiffuse, diffuse, snowTrailCompaction)'), 'v1仅回退中心颜色保存，其他最终shader完全一致');
  const legacyColorExpression = legacyShader.fragmentShader.match(/diffuseColor.rgb = ([^;]*);/)[1];
  const legacyOverwritten = evaluate(legacyColorExpression,
    { snowTrailDiffuse: snow.color.toArray(), snowTrailCenterDiffuse: originalTinted,
      diffuse: legacyProbe.color.toArray(), snowTrailCompaction: 1 });
  assert.deepEqual(legacyOverwritten, legacyProbe.color.toArray(), 'v1真实中心结果恢复为未改色的材质diffuse');
  assert.throws(() => assert.deepEqual(legacyOverwritten, originalTinted), assert.AssertionError,
    '旧v1必须无法通过前置改色保留断言');
  assert.deepEqual(evaluate(legacyColorExpression, { snowTrailDiffuse: snow.color.toArray(),
    snowTrailCenterDiffuse: originalTinted, diffuse: legacyProbe.color.toArray(), snowTrailCompaction: 0 }), snow.color.toArray());
  const disposeEvents = { map: 0, micro: 0, snow: 0, trail: 0 };
  map.addEventListener('dispose', () => disposeEvents.map++); micro.addEventListener('dispose', () => disposeEvents.micro++);
  snow.addEventListener('dispose', () => disposeEvents.snow++); material.addEventListener('dispose', () => disposeEvents.trail++);
  world.root.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), snow));
  load('src/lib/scene/materials.ts').disposeObject(world.root);
  assert.deepEqual(disposeEvents, { map: 1, micro: 1, snow: 1, trail: 1 });
  console.log(JSON.stringify({ ok: true, geometryHashesPreservedExceptNewCross: true, collisionsPreserved: true,
    routes: 3, vertices: position.count, edgeVerticesZero: edges, centreVerticesOne: centres, disabledVerticesOne: disabled,
    extraCrossBytes: cross.array.byteLength, addedMeshesMaterialsTextures: 0, pbrOracles,
    candidateBudget, originalBudget, originalAndSnowProgramKeysPreserved: true,
    finalShaderRoughnessUsesWorldUv: true, finalShaderBumpUsesWorldUv: true, finalShaderMapUsesActualWorldEncodedUv: true,
    maximumOldToWorldUvDelta: maxUvDelta, worstUv, disabledBumpSamplingBitExact: maxUvDelta === 0,
    disabledColorAndRoughnessRestoredForCurrentDefaultHook: true, disabledAlphaCondition: '实际雪色图为不透明；通用半透明map不在原道路契约内',
    strictAbRequiresOriginalMaterialReplacement: true, currentRoadOriginalHookDefault: oldTrail.material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile,
    priorHookProbe: { called: true, customKeyPreserved: true, beforeMapColorTintOverwritten: false,
      beforeMapColorTintPreserved: true, originalTinted, preserved, currentRoadAffected: false },
    v1NegativeProbe: { hookExecutedOnce: legacyHookCalls === 1, originalTinted, legacyOverwritten,
      preservationAssertionFails: true, remainingFragmentAndVertexShadersUnchanged: true,
      reconstruction: '仅移除保存变量、中心mix操作数恢复diffuse、cache后缀恢复v1',
      reconstructedSourceSha256: crypto.createHash('sha256').update(legacySource).digest('hex') },
    sharedSnowUnchanged: true, themeColorReferenceFollowsSet: true, repeatedCallIdempotent: true,
    sharedDisposeEvents: disposeEvents, cameraBoxes: candidateBoxes.length, completeLandscapeLoaded: false,
    gpuOrBrowserRunByThisAgent: false, numericalOracleScope: '实际最终shader表达式；不等价于GPU像素测试',
    sourceSha256: Object.fromEntries(['src/lib/scene/exterior/SnowTrailBlend.ts', sourcePath].map(p =>
      [p, crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')])) }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
