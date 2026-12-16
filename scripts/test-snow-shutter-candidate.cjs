const fs = require('node:fs'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const api = load('src/lib/scene/exterior/SnowShutterCandidate.ts');
  const atmosphere = new (load('src/lib/scene/AtmosphereParticles.ts').AtmosphereParticles)(new THREE.Scene(), new THREE.Group(), new THREE.Group());
  const points = atmosphere.exterior, original = points.material, geometry = points.geometry;
  const attributes = Object.fromEntries(Object.entries(geometry.attributes));
  const patched = api.patchSnowShutterCandidate(original.vertexShader, original.fragmentShader);
  assert(patched.vertexShader.includes('snowShutterViewVelocity'));
  for (const [vertex, fragment] of [[original.vertexShader.replace('t * 0.18', 't * 0.19'), original.fragmentShader],
    [patched.vertexShader, patched.fragmentShader], [original.vertexShader, original.fragmentShader + original.fragmentShader]])
    assert.throws(() => api.patchSnowShutterCandidate(vertex, fragment));
  const candidate = api.installSnowShutterCandidate(points);
  assert.equal(candidate.material.uniforms, original.uniforms);
  assert.equal(points.geometry, geometry);
  for (const [name, value] of Object.entries(attributes)) assert.equal(points.geometry.attributes[name], value);
  for (const time of [0, 3, 8, 16, 36000, 3]) {
    atmosphere.seek(time, 0, 35, true, { x: 4, z: -3 });
    assert.equal(candidate.material.uniforms.time.value, time);
    assert.equal(points.geometry.drawRange.count, 1120);
    assert.equal(candidate.material.uniforms.snowCenter, original.uniforms.snowCenter);
  }
  let disposals = 0; candidate.material.addEventListener('dispose', () => disposals++);
  candidate.restore(); candidate.restore(); assert.equal(points.material, original); assert.equal(disposals, 1);
  const conflict = api.installSnowShutterCandidate(points), third = original.clone(); points.material = third;
  assert.throws(() => conflict.restore(), /第三方/); assert.equal(points.material, third); third.dispose(); points.material = original;
  assert.throws(() => api.installSnowShutterCandidate(atmosphere.interior));
  const camera = new THREE.PerspectiveCamera(43, 1470 / 695, .1, 100);
  camera.position.set(8, 3, 12); camera.lookAt(0, 3, 0); camera.updateMatrixWorld(true);
  const velocity = new THREE.Vector3(.29, -.83, .04).transformDirection(camera.matrixWorldInverse);
  const worldVelocity = new THREE.Vector3(.29, -.83, .04);
  velocity.copy(worldVelocity).applyMatrix3(new THREE.Matrix3().setFromMatrix4(camera.matrixWorldInverse));
  let maxError = 0, samples = 0;
  for (let i = 0; i < 100; i++) {
    const point = new THREE.Vector3(-2 + i % 10 * .4, 1 + Math.floor(i / 10) * .2, -4);
    const view = point.clone().applyMatrix4(camera.matrixWorldInverse), epsilon = 1e-5;
    const start = point.clone().addScaledVector(worldVelocity, -epsilon).project(camera);
    const end = point.clone().addScaledVector(worldVelocity, epsilon).project(camera);
    const pixels = [1470, 695].map((size, axis) => (end.getComponent(axis) - start.getComponent(axis)) * size / (4 * epsilon) * api.SNOW_SHUTTER_SECONDS);
    const result = api.snowProjectedShutter(view, velocity, camera.projectionMatrix, 695, 4);
    assert(result && result.length < 8);
    const error = Math.max(Math.abs(result.x * result.diameter - pixels[0]), Math.abs(result.y * result.diameter - pixels[1]));
    maxError = Math.max(maxError, error); samples++;
  }
  assert(maxError < 1e-7, '短曝光投影必须匹配独立相机投影差分');
  assert.equal(api.snowProjectedShutter(new THREE.Vector3(0, 0, -1), worldVelocity, camera.projectionMatrix, NaN, 4), null);
  const report = { ok: true, sourceSha256: crypto.createHash('sha256').update(fs.readFileSync('src/lib/scene/exterior/SnowShutterCandidate.ts')).digest('hex'),
    projectionSamples: samples, maxPixelDerivativeError: maxError, uniformsShared: true, originalAttributesPreserved: true,
    originalSeekAndDensityPreserved: true, materialDisposedOnce: true, thirdPartyMaterialPreserved: true,
    scope: '纯CPU透视差分与真实AtmosphereParticles资源/seek恢复；三点近似卷积的视觉和实际shader编译仍待验，不是FPS。' };
  fs.writeFileSync('docs/exploration/snow-shutter-candidate-qa.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
})().catch(error => { console.error(error); process.exitCode = 1; });
