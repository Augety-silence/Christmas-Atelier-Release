const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { applyNeighbourSnowSurface } = load('src/lib/scene/exterior/NeighbourSnowSurface.ts');
  const world = load('src/lib/scene/landscape.ts').createLandscape();
  const snow = world.snowMaterial;
  const sourcePath = 'src/lib/scene/exterior/Neighbourhood.ts';
  const source = fs.readFileSync(sourcePath, 'utf8');
  const call = '  applyNeighbourSnowSurface(path, snow);\n';
  assert.equal(source.split(call).length, 2, '原工厂仅去掉一次候选调用');
  const baseline = {};
  vm.runInNewContext(ts.transpileModule(source.replace(call, ''), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: baseline, Float32Array, Uint8Array,
    require: name => name === 'three' ? THREE : load(path.resolve(path.dirname(sourcePath), name + '.ts')) });
  const original = baseline.createNeighbourhood(world.terrainHeight, snow);
  const trail = original.getObjectByName('neighbour-snow-footpath');
  const currentTrail = world.root.getObjectByName(trail.name);
  const material = trail.material;
  const digest = array => crypto.createHash('sha256').update(Buffer.from(array.buffer, array.byteOffset, array.byteLength)).digest('hex');
  const attributes = () => Object.fromEntries(['position', 'normal', 'uv'].map(name => [name, digest(trail.geometry.attributes[name].array)]));
  const originalAttributes = attributes(), originalIndex = digest(trail.geometry.index.array);
  assert.deepEqual(originalAttributes, Object.fromEntries(['position', 'normal', 'uv'].map(name => [name, digest(currentTrail.geometry.attributes[name].array)])));
  const bounds = () => {
    trail.geometry.computeBoundingBox(); trail.geometry.computeBoundingSphere(); trail.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(trail, true);
    return { local: [trail.geometry.boundingBox.min.toArray(), trail.geometry.boundingBox.max.toArray()],
      sphere: { center: trail.geometry.boundingSphere.center.toArray(), radius: trail.geometry.boundingSphere.radius },
      world: [box.min.toArray(), box.max.toArray()] };
  };
  const originalBounds = bounds(), originalMap = material.map;
  const originalMapState = { repeat: originalMap.repeat.toArray(), matrix: originalMap.matrix.toArray(), version: originalMap.version };
  const positionReference = trail.geometry.attributes.position;
  let hookCalls = 0, keySuffix = 'A';
  material.onBeforeCompile = shader => {
    hookCalls++;
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
      'diffuseColor.rgb *= vec3(0.8);\n#include <map_fragment>');
  };
  material.customProgramCacheKey = () => 'pre-map-tint-' + keySuffix;
  const snowBefore = { color: snow.color.toArray(), map: snow.map, roughnessMap: snow.roughnessMap,
    bumpMap: snow.bumpMap, hook: snow.onBeforeCompile, version: snow.version, mapVersion: snow.map.version };
  applyNeighbourSnowSurface(trail, snow);
  assert.deepEqual(attributes(), originalAttributes); assert.equal(digest(trail.geometry.index.array), originalIndex);
  assert.equal(trail.geometry.attributes.position, positionReference); assert.deepEqual(bounds(), originalBounds);
  assert.equal(material.map, originalMap);
  assert.deepEqual({ repeat: originalMap.repeat.toArray(), matrix: originalMap.matrix.toArray(), version: originalMap.version }, originalMapState);
  assert.deepEqual(snowBefore, { color: snow.color.toArray(), map: snow.map, roughnessMap: snow.roughnessMap,
    bumpMap: snow.bumpMap, hook: snow.onBeforeCompile, version: snow.version, mapVersion: snow.map.version });
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader, {});
  assert.equal(hookCalls, 1);
  const tintAt = shader.fragmentShader.indexOf('diffuseColor.rgb *= vec3(0.8)'), mapAt = shader.fragmentShader.indexOf('#include <map_fragment>');
  const captureAt = shader.fragmentShader.indexOf('vec3 neighbourCenterDiffuse = diffuseColor.rgb;');
  const mixAt = shader.fragmentShader.indexOf('diffuseColor.rgb = mix');
  assert(tintAt >= 0 && tintAt < mapAt && mapAt < captureAt && captureAt < mixAt, '前置改色和原中心采样之后保存中心结果');
  assert(material.customProgramCacheKey().startsWith('pre-map-tint-A:'));
  keySuffix = 'B'; assert(material.customProgramCacheKey().startsWith('pre-map-tint-B:'), '动态原key仍参与缓存');
  assert.equal(shader.uniforms.neighbourSnowColor.value, snow.color);
  assert.equal(shader.uniforms.neighbourSnowMap.value, snow.map);
  assert.equal(shader.uniforms.neighbourSnowMapMatrix.value, snow.map.matrix);
  assert.equal(material.roughnessMap, snow.roughnessMap); assert.equal(material.bumpMap, snow.bumpMap);
  assert(shader.fragmentShader.includes('vLandscapeMicroUv'));
  assert(shader.fragmentShader.includes('dHdxy_fwd() * (1.0 - neighbourCompaction)'));
  const mix = (a, b, t) => Array.isArray(a) ? a.map((v, i) => v * (1 - t) + b[i] * t) : a * (1 - t) + b * t;
  const expression = shader.fragmentShader.match(/diffuseColor.rgb = (mix[^;]*);/)[1];
  const roughExpression = shader.fragmentShader.match(/roughnessFactor = (mix[^;]*);/)[1];
  const evaluate = (expr, bindings) => Function(...Object.keys(bindings), 'mix', `return (${expr});`)(...Object.values(bindings), mix);
  const centerSample = [.7, .8, .9], edgeSample = [.6, .7, .8];
  const originalTintedAndMapped = material.color.toArray().map((v, i) => v * .8 * centerSample[i]);
  const themes = [];
  for (const tint of ['#edf1ee', '#dce7e9']) {
    snow.color.set(tint);
    const edge = snow.color.toArray().map((v, i) => v * edgeSample[i]);
    const bindings = { neighbourSnowDiffuse: edge, neighbourCenterDiffuse: originalTintedAndMapped, neighbourCompaction: 1 };
    assert.deepEqual(evaluate(expression, bindings), originalTintedAndMapped, '中心保留前置改色与原中心纹理采样');
    assert.deepEqual(evaluate(expression, { ...bindings, neighbourCompaction: 0 }), edge, '边缘响应实际雪色主题引用');
    assert.deepEqual(evaluate(expression, { ...bindings, neighbourCompaction: .5 }), mix(edge, originalTintedAndMapped, .5));
    themes.push({ tint, edge, center: evaluate(expression, bindings) });
  }
  snow.color.fromArray(snowBefore.color);
  assert.equal(evaluate(roughExpression, { neighbourSnowSurfaceRoughness: .76, roughness: material.roughness, neighbourCompaction: 1 }), material.roughness);
  assert.equal(evaluate(roughExpression, { neighbourSnowSurfaceRoughness: .76, roughness: material.roughness, neighbourCompaction: 0 }), .76);
  const state = material.userData.neighbourSnowSurface, version = material.version, cross = trail.geometry.attributes.neighbourTrailCross;
  state.enabled.value = 0; assert.equal(shader.uniforms.neighbourSnowEnabled.value, 0);
  assert.equal(applyNeighbourSnowSurface(trail, snow), trail);
  assert.equal(material.version, version); assert.equal(trail.geometry.attributes.neighbourTrailCross, cross);
  assert.equal(shader.uniforms.neighbourSnowEnabled, state.enabled); state.enabled.value = 1;
  const disposeEvents = { centerMap: 0, snowMap: 0, microMap: 0, snowMaterial: 0, probeMaterial: 0 };
  assert.equal(snow.roughnessMap, snow.bumpMap);
  const tracked = { centerMap: originalMap, snowMap: snow.map, microMap: snow.bumpMap, snowMaterial: snow, probeMaterial: material };
  for (const [name, object] of Object.entries(tracked)) object.addEventListener('dispose', () => disposeEvents[name]++);
  world.root.add(original);
  load('src/lib/scene/materials.ts').disposeObject(world.root);
  assert.deepEqual(disposeEvents, { centerMap: 1, snowMap: 1, microMap: 1, snowMaterial: 1, probeMaterial: 1 });
  console.log(JSON.stringify({ ok: true, originalFactoryCallRemovedOnly: true, vertices: 130, extraCrossBytes: cross.array.byteLength,
    originalAttributes, originalIndex, geometryBoundsPreserved: true, originalBounds, originalMapState,
    preMapHookExecutedOnce: hookCalls === 1, hookThenOriginalMapThenCaptureThenMix: true,
    dynamicOriginalKeyPreserved: true, originalTintedAndMapped, themes,
    snowMaterialUnchangedAtApplication: true, samplerAndMatrixReferencePreserved: true,
    liveEnabledAndIdempotence: true, disposeEvents, trackedTextureObjects: new Set([originalMap, snow.map, snow.bumpMap]).size,
    resourceScope: '实际disposeObject完整world加原工厂probe；雪sampler由共享snow材质拥有，不推断GPU纹理上传数。',
    numericScope: '执行实际最终shader颜色/粗糙度表达式的JS Number oracle，不是GPU像素。',
    sourceSha256: Object.fromEntries(['src/lib/scene/exterior/NeighbourSnowSurface.ts', sourcePath, 'src/lib/scene/landscape.ts']
      .map(name => [name, crypto.createHash('sha256').update(fs.readFileSync(name)).digest('hex')])) }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
