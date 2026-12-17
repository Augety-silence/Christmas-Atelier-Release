const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const chalet = load('src/lib/scene/chalet.ts').createChalet().root;
  const { installSnowMicroSurface } = load('src/lib/scene/exterior/SnowMicroSurface.ts');
  const { installScopedMaterialFinish } = load('src/lib/scene/ScopedMaterialFinish.ts');
  const roof = chalet.getObjectByName('chalet-roof-snow'), originalSnow = roof.material;
  const geometry = roof.geometry, flags = [roof.castShadow, roof.receiveShadow];
  const matrices = new Map(), sourceMaterials = new Map();
  chalet.updateWorldMatrix(true, true);
  chalet.traverse(object => { matrices.set(object, object.matrix.clone()); if (object.isMesh) sourceMaterials.set(object, object.material); });
  let baseCalls = 0;
  originalSnow.onBeforeCompile = shader => { baseCalls++; shader.uniforms.originalSnowHook = { value: 7 }; };
  const micro = installSnowMicroSurface(roof), finish = installScopedMaterialFinish(chalet);
  assert.deepEqual(JSON.parse(JSON.stringify(finish.stats())), { meshes: 210, clonedMaterials: 4, releasedMaterials: 0,
    woodMaterials: 3, brassMaterials: 1, addedTextures: 0, addedDraws: 0, addedTriangles: 0, addedLights: 0 });
  assert.equal(roof.geometry, geometry); assert.deepEqual([roof.castShadow, roof.receiveShadow], flags);
  assert(micro.material.color.equals(originalSnow.color)); assert.equal(micro.material.map, originalSnow.map);
  assert.equal(micro.material.bumpMap, micro.texture); assert.equal(micro.material.roughnessMap, micro.texture);
  assert.equal(micro.texture.colorSpace, THREE.NoColorSpace); assert.equal(micro.texture.generateMipmaps, true);
  const pixels = micro.texture.image.data;
  let heightMin = 255, heightMax = 0, roughMin = 255, roughMax = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    heightMin = Math.min(heightMin, pixels[i]); heightMax = Math.max(heightMax, pixels[i]);
    roughMin = Math.min(roughMin, pixels[i + 1]); roughMax = Math.max(roughMax, pixels[i + 1]);
  }
  assert(heightMax > heightMin && (heightMax - heightMin) / 255 * micro.material.bumpScale < .0002);
  assert(roughMin / 255 * micro.material.roughness > .92);
  const shader = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} };
  micro.material.onBeforeCompile(shader, {});
  assert.equal(baseCalls, 1); assert.equal(shader.uniforms.originalSnowHook.value, 7);
  assert(shader.vertexShader.includes('(modelMatrix * roofSnowWorld).xz / 0.64'));
  assert(shader.fragmentShader.includes('texture2D( bumpMap, vRoofSnowMicroUv )'));
  assert(shader.fragmentShader.includes('texture2D( roughnessMap, vRoofSnowMicroUv )'));
  assert.throws(() => installSnowMicroSurface(roof)); assert.throws(() => installScopedMaterialFinish(chalet));
  for (const [source, material] of finish.materials) {
    assert(material.color.equals(source.color)); assert.equal(material.map, source.map);
    assert.equal(material.bumpMap, source.bumpMap); assert.equal(material.roughnessMap, source.roughnessMap);
    assert.equal(material.onBeforeCompile, source.onBeforeCompile); assert.equal(material.metalness, source.metalness);
  }
  let materialDisposals = 0, textureDisposals = 0;
  micro.material.addEventListener('dispose', () => materialDisposals++);
  micro.texture.addEventListener('dispose', () => textureDisposals++);
  for (const material of finish.materials.values()) material.addEventListener('dispose', () => materialDisposals++);
  assert.equal(finish.restore().restored, true); assert.equal(micro.restore().restored, true);
  finish.restore(); micro.restore(); assert.equal(materialDisposals, 5); assert.equal(textureDisposals, 1);
  for (const [object, matrix] of matrices) assert(object.matrix.equals(matrix));
  for (const [mesh, material] of sourceMaterials) assert.equal(mesh.material, material);
  const restoredMicro = installSnowMicroSurface(roof), thirdParty = new THREE.MeshStandardMaterial();
  roof.material = thirdParty;
  assert.equal(restoredMicro.restore({ throwOnConflict: false }).restored, false);
  assert.equal(roof.material, thirdParty); assert.equal(restoredMicro.stats().released, true); roof.material = originalSnow;
  const clone = originalSnow.clone;
  originalSnow.clone = () => { throw new Error('clone fault'); };
  assert.throws(() => installSnowMicroSurface(roof)); originalSnow.clone = clone;
  const afterFault = installSnowMicroSurface(roof); assert.equal(afterFault.restore().restored, true);
  console.log(JSON.stringify({ roofShaderHookCalls: baseCalls, roofGeometryPreserved: true,
    worldTileMetres: .64, texturePixels: 128, reliefMicrometres: (heightMax - heightMin) / 255 * .0012 * 1e6,
    roughnessRange: [roughMin / 255 * .98, roughMax / 255 * .98], woodMaterials: 3, brassMaterials: 1,
    meshes: finish.stats().meshes, ownedMaterialDisposals: materialDisposals, ownedTextureDisposals: textureDisposals,
    lifecycleChecks: ['restore-twice', 'third-party-material-preserved', 'clone-failure-retry'] }));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
