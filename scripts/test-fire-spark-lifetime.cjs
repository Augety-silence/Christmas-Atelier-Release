const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { attachFireSparkLifetime } = load('src/lib/scene/FireSparkLifetime.ts');
  const cachedGeometry = new THREE.BufferGeometry().setAttribute('position',
    new THREE.Float32BufferAttribute(new Float32Array(3), 3));
  const cachedMaterial = new THREE.PointsMaterial();
  let variant = 'first', priorCalls = 0;
  cachedMaterial.customProgramCacheKey = () => variant;
  cachedMaterial.onBeforeCompile = function () { assert.equal(this, cachedMaterial); priorCalls++; };
  const priorHookKey = cachedMaterial.onBeforeCompile.toString();
  const beforeVersion = cachedMaterial.version;
  attachFireSparkLifetime(cachedGeometry, cachedMaterial);
  assert(cachedMaterial.version > beforeVersion, '附加寿命程序使已有材质主动重新编译');
  assert.equal(cachedMaterial.customProgramCacheKey(), `first:${priorHookKey}:fire-spark-lifetime-v2`);
  variant = 'second';
  assert.equal(cachedMaterial.customProgramCacheKey(), `second:${priorHookKey}:fire-spark-lifetime-v2`, '保留原动态程序变体键');
  cachedMaterial.onBeforeCompile({ vertexShader: THREE.ShaderLib.points.vertexShader,
    fragmentShader: THREE.ShaderLib.points.fragmentShader, uniforms: {} }, {});
  assert.equal(priorCalls, 1, '原编译回调保留材质上下文');
  const firstDefault = new THREE.PointsMaterial(), secondDefault = new THREE.PointsMaterial();
  firstDefault.onBeforeCompile = function (program) { program.uniforms.firstVariant = { value: 1 }; };
  secondDefault.onBeforeCompile = function (program) { program.uniforms.secondVariant = { value: 2 }; };
  attachFireSparkLifetime(cachedGeometry, firstDefault);
  attachFireSparkLifetime(cachedGeometry, secondDefault);
  assert.notEqual(firstDefault.customProgramCacheKey(), secondDefault.customProgramCacheKey(), '不同原回调沿用默认程序键仍保持区分');
  firstDefault.dispose(); secondDefault.dispose();
  cachedGeometry.dispose(); cachedMaterial.dispose();
  const fireplace = load('src/lib/scene/fireplace.ts').createFireplace();
  const sparks = fireplace.root.getObjectByName('firebox-sparks');
  const flame = fireplace.root.getObjectByName('firebox-flames');
  const geometry = sparks.geometry, material = sparks.material;
  const position = geometry.getAttribute('position'), offset = geometry.getAttribute('fireSparkOffset');
  assert.equal(position.count, 54); assert.equal(offset.count, 54);
  const positionArray = position.array, offsetArray = offset.array, texture = material.map;
  const offsetVersion = offset.version, textureVersion = texture.version;
  assert.equal(offsetArray.byteLength, 216, '只增加54项静态寿命偏移，不新增逐帧属性上传');
  assert.equal(material.size, .022); assert.equal(material.opacity, .8);
  assert.equal(material.blending, THREE.AdditiveBlending); assert.equal(material.depthWrite, false);
  assert.equal(material.transparent, true);
  let meshes = 0, points = 0, lights = 0;
  fireplace.root.traverse(object => { meshes += Number(Boolean(object.isMesh));
    points += Number(Boolean(object.isPoints)); lights += Number(Boolean(object.isLight)); });
  // 羊毛袜四个实例批次与后续授权枝束一批次独立审计，原37个壁炉mesh和火星结构保持。
  let stockingMeshes = 0;
  fireplace.root.getObjectByName('mantel-wool-stockings')?.traverse(object => {
    stockingMeshes += Number(Boolean(object.isMesh));
  });
  assert.equal(stockingMeshes, 4);
  let evergreenMeshes = 0;
  fireplace.root.getObjectByName('mantel-resting-evergreen')?.traverse(object => {
    evergreenMeshes += Number(Boolean(object.isMesh));
    assert(!object.isLight && !object.isPoints, '已授权常青枝束只增加静态网格');
  });
  assert.equal(evergreenMeshes, 1);
  assert.equal(meshes - stockingMeshes - evergreenMeshes, 37); assert.equal(points, 1); assert.equal(lights, 1, '原壁炉网格、火星批次和灯保持');
  const shader = { vertexShader: THREE.ShaderLib.points.vertexShader,
    fragmentShader: THREE.ShaderLib.points.fragmentShader, uniforms: {} };
  material.onBeforeCompile(shader, {});
  assert(shader.vertexShader.includes('attribute float fireSparkOffset;'));
  assert(shader.vertexShader.includes('fract( fireSparkCycle + fireSparkOffset )'), '寿命使用CPU有界相位且与原绝对时间轨迹同相');
  assert(shader.fragmentShader.includes('diffuseColor.a *= vFireSparkLife;'), '真实Points程序衰减每个火星的透明度');
  assert(shader.fragmentShader.indexOf('diffuseColor.a *=') < shader.fragmentShader.indexOf('#include <alphatest_fragment>'));
  assert(shader.fragmentShader.includes('#include <map_particle_fragment>'), '保留原softParticle贴图');
  assert(material.customProgramCacheKey().includes(':fire-spark-lifetime-v2'));
  const body = shader.vertexShader.match(/float fireSparkLifetime\(\s*float age\s*\)\s*\{([\s\S]*?)\}/)?.[1];
  assert(body, '读取实际注入的GLSL寿命函数，不另外实现一份衰减公式');
  const lifetime = new Function('age', 'smoothstep', body);
  const weight = (time, i) => {
    const phase = Math.fround(Math.fround((time * .22) % 1) + offset.getX(i));
    return material.opacity * lifetime(phase - Math.floor(phase), (a, b, x) => THREE.MathUtils.smoothstep(x, a, b));
  };
  for (let age = 0; age <= 1; age += .001) {
    const alpha = lifetime(age, (a, b, x) => THREE.MathUtils.smoothstep(x, a, b));
    assert(alpha >= 0 && alpha <= 1, '寿命透明度有界');
  }
  assert.equal(weight(0, 0), 0); assert.equal(weight(2, 0), .8, '中段保留原亮度');
  const vector = i => new THREE.Vector3(position.getX(i), position.getY(i), position.getZ(i));
  let maximumWrapDistance = 0, maximumWeightedWrap = 0;
  for (const hz of [30, 60, 120]) for (let i = 0; i < 54; i++) {
    const wrap = (1 + Math.floor(i * .173) - i * .173) / .22;
    const beforeTime = wrap - 1 / (2 * hz), afterTime = wrap + 1 / (2 * hz);
    fireplace.update(beforeTime); const before = vector(i);
    fireplace.update(afterTime); const distance = before.distanceTo(vector(i));
    const weighted = distance * Math.max(weight(beforeTime, i), weight(afterTime, i));
    maximumWrapDistance = Math.max(maximumWrapDistance, distance);
    maximumWeightedWrap = Math.max(maximumWeightedWrap, weighted);
    assert(distance > 1.58, '位置轨迹保留真实回收位移');
    assert.equal(weighted, 0, '30/60/120Hz回收前已熄灭，出生帧仍透明');
    assert.throws(() => assert(distance * material.opacity < .001), '同一加权位移标准拒绝原固定透明度回收闪跳');
  }
  let maximumLongPhaseError = 0, maximumOldLongPhaseError = 0;
  const circular = (a, b) => Math.abs(((a - b + 1.5) % 1) - .5);
  for (const base of [20 * 3600, 30 * 86400, 365 * 86400]) {
    for (const dt of [0, .011, .037, .113, .499, .997]) for (let i = 0; i < 54; i++) {
      const seconds = base + dt;
      fireplace.update(seconds);
      const cycle = shader.uniforms.fireSparkCycle.value;
      assert(cycle >= 0 && cycle < 1, '长期秒数仅保留在CPU，GPU相位始终有界');
      const expected = (seconds * .22 + i * .173) % 1;
      const gpu = Math.fround(Math.fround(cycle) + offset.getX(i)) % 1;
      const oldGpu = Math.fround(Math.fround(Math.fround(seconds) * Math.fround(.22)) + Math.fround(i * .173)) % 1;
      maximumLongPhaseError = Math.max(maximumLongPhaseError, circular(gpu, expected));
      maximumOldLongPhaseError = Math.max(maximumOldLongPhaseError, circular(oldGpu, expected));
    }
  }
  assert(maximumLongPhaseError < 1e-6, '20小时至一年相位与原CPU轨迹误差低于百万分之一周期');
  assert(maximumOldLongPhaseError > .01, '相同长期样本确实检出旧GPU秒数精度损失');
  // 普通递增与乱序摄影seek都直接消费同一绝对时间，不额外累积一个寿命时钟。
  for (const time of [0, 2, 4.5, 36000, 12, 90, 12]) {
    fireplace.update(time);
    assert.equal(shader.uniforms.fireSparkTime.value, time);
    for (let i = 0; i < 54; i++) {
      const t = (time * .22 + i * .173) % 1;
      const expected = [Math.sin(i * 7 + t) * .46 * (1 - t), .35 + t * 1.6, .3 + Math.cos(i) * .15];
      assert.deepEqual(vector(i).toArray(), expected.map(Math.fround), '原位置轨迹逐分量字节精度保持');
      assert(Number.isFinite(weight(time, i)) && weight(time, i) >= 0 && weight(time, i) <= .8);
    }
    assert.equal(sparks.geometry, geometry); assert.equal(sparks.material, material);
    assert.equal(position.array, positionArray); assert.equal(offset.array, offsetArray);
    assert.equal(offset.version, offsetVersion, '静态寿命偏移无重复上传');
    assert.equal(material.map, texture); assert.equal(texture.version, textureVersion);
  }
  fireplace.update(12); const beforeOff = position.array.slice();
  fireplace.setBurning(false); fireplace.update(20);
  assert(!sparks.visible && !flame.visible && !fireplace.light.visible);
  assert.deepEqual(position.array, beforeOff, '熄火不推进原火星位置缓冲');
  assert.equal(shader.uniforms.fireSparkTime.value, 20);
  fireplace.setBurning(true); fireplace.update(21);
  assert(sparks.visible && flame.visible && fireplace.light.visible);
  assert.equal(shader.uniforms.fireSparkTime.value, 21, '重新点火立即与真实火焰时间同步');
  assert.equal(flame.children.length, 5, '不改变原火焰网格');

  // 复用真实beginFilmCapture及原restore fixture，只追加寿命uniform快照。
  const fixturePath = path.resolve('scripts/test-film-phase-restore.cjs');
  let fixture = fs.readFileSync(fixturePath, 'utf8');
  const anchor = "  const sparks = fireplace.root.getObjectByName('firebox-sparks');";
  assert(fixture.includes(anchor));
  fixture = fixture.replace(anchor, anchor + `
  const lifetimeShader = { vertexShader: THREE.ShaderLib.points.vertexShader,
    fragmentShader: THREE.ShaderLib.points.fragmentShader, uniforms: {} };
  sparks.material.onBeforeCompile(lifetimeShader, {});`);
  assert(fixture.includes('      sparks: sparks.geometry.attributes.position.array.slice(),'));
  fixture = fixture.replace('      sparks: sparks.geometry.attributes.position.array.slice(),',
    '      sparkLifetime: lifetimeShader.uniforms.fireSparkTime.value, sparks: sparks.geometry.attributes.position.array.slice(),');
  const fixtureProcess = { exitCode: 0 }; let filmReport;
  await vm.runInNewContext(fixture, { require: createRequire(fixturePath), Blob,
    process: fixtureProcess, console: { error: (...args) => console.error(...args),
      log: value => { filmReport = JSON.parse(value); } } }, { filename: fixturePath });
  assert.equal(fixtureProcess.exitCode, 0); assert.equal(filmReport.reports.length, 3);
  assert(filmReport.reports.every(item => item.restoredElapsed === 12 && item.frozenParticlePhase === 10),
    '真实film close与立即capture在reducedMotion=true时恢复寿命uniform及原缓冲，不消费冻结相位');
  console.log(JSON.stringify({ ok: true, particles: 54, addedStaticBytes: 216, addedMeshes: 0,
    addedTextures: 0, maximumWrapDistance, maximumWeightedWrap, maximumLongPhaseError, maximumOldLongPhaseError, oldConstantAlphaNegative: true,
    originalTrajectoryPreserved: true, staticOffsetVersion: offset.version,
    seekAndBurningPreserved: true, actualFilmRestoreZones: filmReport.reports.length,
    gpuVisualAcceptance: '待父负责人真实浏览器确认' }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
