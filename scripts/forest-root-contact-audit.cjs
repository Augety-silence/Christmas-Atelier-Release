const assert = require('node:assert/strict');

// 根影随基线树位重算；验证真实工厂产物后才允许比较时归一到基线几何。
function auditForestRootContact(world, load, THREE) {
  world.root.updateWorldMatrix(true, true);
  const actual = world.root.getObjectByName('forest-root-soft-contact-shadows');
  const trunks = world.root.getObjectByName('landscape-fir-trunks');
  const ground = world.root.getObjectByName('landscape-snow-ground');
  assert(actual?.isMesh && trunks?.isInstancedMesh && ground?.isMesh, '真实根影/树干/雪地必须齐全');
  const expected = load('src/lib/scene/exterior/ForestRootContact.ts').createForestRootContact(trunks, ground);
  assert.deepEqual(Object.keys(actual.geometry.attributes), Object.keys(expected.geometry.attributes));
  for (const name of Object.keys(expected.geometry.attributes))
    assert.deepEqual(actual.geometry.attributes[name].array, expected.geometry.attributes[name].array,
      `根影${name}必须由当前基线真实树干矩阵重建`);
  assert.deepEqual(actual.geometry.index?.array, expected.geometry.index?.array);
  assert.deepEqual(actual.matrix.toArray(), expected.matrix.toArray());
  for (const name of ['castShadow', 'receiveShadow', 'matrixAutoUpdate']) assert.equal(actual[name], expected[name]);
  assert.equal(actual.userData.cameraObstacle, false);
  assert.equal(actual.raycast.toString(), expected.raycast.toString());
  const materialFields = ['name', 'transparent', 'opacity', 'depthWrite', 'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits'];
  for (const name of materialFields) assert.equal(actual.material[name], expected.material[name]);
  assert.deepEqual(actual.material.color.toArray(), expected.material.color.toArray());
  assert.equal(actual.material.customProgramCacheKey(), expected.material.customProgramCacheKey());
  const compile = material => {
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.basic.vertexShader,
      fragmentShader: THREE.ShaderLib.basic.fragmentShader };
    material.onBeforeCompile(shader, {}); return [shader.vertexShader, shader.fragmentShader];
  };
  assert.deepEqual(compile(actual.material), compile(expected.material));
  const state = actual.userData.forestRootContact, reference = expected.userData.forestRootContact;
  for (const name of ['version', 'enabled', 'lift', 'candidateOpacity', 'attachTo', 'roots',
    'skippedOutsideReceiver', 'triangles', 'addedTextures', 'addedLights', 'draws'])
    assert.deepEqual(state[name], reference[name], `根影${name}与基线树位的真实产物一致`);
  assert.equal(state.roots.length, 58, '保留58根真实树干接地');
  expected.geometry.dispose(); expected.material.dispose();
  return { mesh: actual, triangles: state.triangles, roots: state.roots.length };
}

module.exports = { auditForestRootContact };
