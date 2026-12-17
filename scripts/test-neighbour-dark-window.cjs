const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const root = load('src/lib/scene/landscape.ts').createLandscape().root
    .getObjectByName('winter-neighbourhood');
  const panes = [], geometries = new Set(), materials = new Set(), textures = new Set();
  let meshes = 0, triangles = 0, lights = 0;
  root.traverse(object => {
    if (object.isLight) lights++;
    if (!object.isMesh) return;
    meshes++; geometries.add(object.geometry); materials.add(object.material);
    triangles += (object.geometry.index?.count || object.geometry.attributes.position.count) / 3
      * (object.geometry.instanceCount || (object.isInstancedMesh ? object.count : 1));
    for (const value of Object.values(object.material)) if (value?.isTexture) textures.add(value);
    if (object.name === 'unlit-window') panes.push(object);
  });
  assert.equal(panes.length, 2);
  const material = panes[0].material;
  assert.equal(panes[1].material, material, '暗窗共用同一材质');
  const warmWindow = root.getObjectByName('lit-window').material;
  assert.equal(material.map, warmWindow.map, '复用原窗后纹理');
  assert.notEqual(material, root.getObjectByName('timber-house').material, '暗窗与墙板有独立表面');
  assert.equal(material.emissiveMap, null);
  assert.equal(material.emissiveIntensity, 0);
  assert.equal(material.emissive.getHex(), 0);
  assert.equal(material.transparent, false);
  assert.equal(material.depthWrite, true);
  assert.equal(material.opacity, 1);
  assert.equal(material.metalness, 0);
  assert(material.roughness >= .5 && material.roughness <= .8);
  const shader = { vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} };
  material.onBeforeCompile(shader, {});
  assert(shader.vertexShader.includes('vNeighbourWindowView = vec3('));
  assert(shader.fragmentShader.includes('float windowRecess ='));
  assert(shader.fragmentShader.includes('float windowCurtainShade'));
  assert(shader.fragmentShader.includes('float curtainFootprint = fwidth('));
  assert.equal((shader.fragmentShader.match(/texture2D\(map, windowDepthUv\)/g) || []).length, 1);
  for (const pane of panes) {
    assert.equal(pane.geometry, root.getObjectByName('lit-window').geometry);
    assert.deepEqual(pane.scale.toArray(), [.88, .95, .025]);
    assert.deepEqual([pane.position.y, pane.position.z], [1.62, 2.197]);
  }
  assert.equal(meshes, 113);
  const flashingTriangles = root.children.filter(o => o.name.startsWith('neighbour-house-')).reduce((sum, home) => sum + home.getObjectByName('neighbour-crafted-details').userData.chimneyFlashing.triangles, 0);
  assert.equal(flashingTriangles, 288); const postboxTriangles = root.children.filter(o => o.name.startsWith('neighbour-house-')).reduce((sum, home) => sum + home.getObjectByName('neighbour-crafted-details').userData.postbox.triangles, 0);
  assert.equal(postboxTriangles, 324); assert.equal(triangles - flashingTriangles - postboxTriangles, 23190);
  assert.equal(geometries.size, 16); assert.equal(materials.size, 20);
  assert.equal(lights, 0);
  console.log(JSON.stringify({ panes: panes.length, meshes, triangles,
    geometries: geometries.size, materials: materials.size, textures: textures.size,
    lights, transparentLayers: 0, addedTextures: 0, gpuValidation: 'requires deployed browser' }));
})().catch(error => { console.error(error); process.exitCode = 1; });
