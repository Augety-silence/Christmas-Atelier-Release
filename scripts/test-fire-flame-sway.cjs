const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const f = Math.fround;

(async () => {
  const { load } = await createSceneLoader();
  const fireplace = load('src/lib/scene/fireplace.ts').createFireplace();
  const flames = fireplace.root.getObjectByName('firebox-flames'), material = flames.children[0].material;
  const expression = 'sin(p.y*5.0-flameSway)', legacyExpression = 'sin(p.y*5.0-time*1.4)';
  assert.equal(material.fragmentShader.split(expression).length - 1, 1);
  assert(material.fragmentShader.includes('p.y*3.2-time*1.35'));
  assert(material.fragmentShader.includes('p.y*7.0-time*2.15'), '燃烧纹理的既有时间逻辑保持');
  const oldShader = material.fragmentShader.replace(expression, legacyExpression);
  const gpuCenter = (shader, uniforms, y) => {
    assert(shader.includes(expression) || shader.includes(legacyExpression));
    const angle = shader.includes(expression) ? f(uniforms.flameSway.value) : f(f(uniforms.time.value) * f(1.4));
    return .5 + Math.sin(f(f(f(y) * f(5)) - angle)) * y * .11;
  };
  const numeric = [];
  for (const baseSeconds of [0, 72000, 2592000, 31536000]) {
    let originalMaxPositionError = 0, boundedMaxPositionError = 0;
    for (let frame = 0; frame < 600; frame++) {
      const time = baseSeconds + frame / 60;
      fireplace.update(time);
      assert.equal(material.uniforms.time.value, time);
      assert(Math.abs(material.uniforms.flameSway.value) < Math.PI * 2);
      for (let i = 0; i <= 64; i++) {
        const y = i / 64, reference = .5 + Math.sin(y * 5 - time * 1.4) * y * .11;
        originalMaxPositionError = Math.max(originalMaxPositionError, Math.abs(gpuCenter(oldShader, material.uniforms, y) - reference));
        boundedMaxPositionError = Math.max(boundedMaxPositionError, Math.abs(gpuCenter(material.fragmentShader, material.uniforms, y) - reference));
      }
    }
    assert(boundedMaxPositionError < 1e-7, '角周期的Float32位置误差保持小于0.1微米');
    if (baseSeconds >= 72000) assert(originalMaxPositionError > .0005, '真实旧Shader表达式在同一取样中被位置误差检查拒绝');
    numeric.push({ baseSeconds, frames: 600, heights: 65, originalMaxPositionError, boundedMaxPositionError });
  }
  fireplace.update(72000.123);
  const phase = material.uniforms.flameSway.value;
  fireplace.update(500, true);
  assert.equal(material.uniforms.time.value, 0); assert.equal(material.uniforms.flameSway.value, 0);
  fireplace.update(72000.123); assert.equal(material.uniforms.flameSway.value, phase, '恢复与摄影定位不累加帧步长');
  for (const time of [NaN, Infinity, -Infinity]) {
    fireplace.update(time); assert.equal(material.uniforms.flameSway.value, 0);
  }
  assert.equal(flames.children.length, 5);
  assert(flames.children.every(mesh => mesh.material === material && mesh.geometry.index.count / 3 === 2));
  console.log(JSON.stringify({ ok: true, numeric, reducedMotionAndSeekRestore: true, layers: 5,
    addedMeshes: 0, addedTextures: 0, addedLights: 0,
    scope: '横向摆动数值模拟；燃烧噪声仍使用原时间，实际GPU及新预览待复验。' }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
