import * as THREE from 'three';

const installedMeshes = new WeakSet<THREE.Mesh>();
const TILE_METRES = 0.64;

/** R保存低幅雪粒高度，G保存高粗糙度；同一张线性图不改变雪的底色。 */
function snowRelief() {
  const size = 128, pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * Math.PI * 2, v = y / size * Math.PI * 2;
    const grain = Math.sin(u * 19 + Math.sin(v * 3) * .55) * Math.sin(v * 17 + Math.sin(u * 4) * .55);
    const soft = Math.cos(u * 4 + v * 3) * Math.cos(v * 5 - u * 2), i = (y * size + x) * 4;
    pixels[i] = Math.round(128 + grain * 11 + soft * 4);
    pixels[i + 1] = Math.round(247 + grain * 3 + soft * 2);
    pixels[i + 2] = 128; pixels[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.name = 'roof-snow-world-micro-relief';
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true; texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter; texture.anisotropy = 4; texture.needsUpdate = true;
  return texture;
}

/** 只替换主屋顶雪材质；独立于地面/雪路脚印hook，归还后释放自有材质和一张图。 */
export function installSnowMicroSurface(mesh: THREE.Mesh) {
  if (installedMeshes.has(mesh)) throw new Error('屋顶雪微表面已经安装。');
  const original = mesh.material;
  if (mesh.name !== 'chalet-roof-snow' || Array.isArray(original) || !(original instanceof THREE.MeshStandardMaterial)
      || original.bumpMap || original.normalMap || original.roughnessMap)
    throw new Error('雪微表面只接受原主屋顶无微表面贴图的单一标准雪材质。');
  installedMeshes.add(mesh);
  let texture: THREE.DataTexture, material: THREE.MeshStandardMaterial;
  try {
    texture = snowRelief();
    try { material = original.clone(); } catch (cause) { texture.dispose(); throw cause; }
  } catch (cause) { installedMeshes.delete(mesh); throw cause; }
  const geometry = mesh.geometry, compile = original.onBeforeCompile, key = original.customProgramCacheKey;
  const flags = [mesh.castShadow, mesh.receiveShadow];
  let compilations = 0, released = false, finished = false;
  material.name = 'chalet-roof-snow-micro-surface';
  material.bumpMap = material.roughnessMap = texture;
  material.bumpScale = .0012; material.roughness = .98;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    const tokens = ['#include <project_vertex>', '#include <bumpmap_pars_fragment>', '#include <roughnessmap_fragment>'];
    if (shader.vertexShader.split(tokens[0]).length !== 2 || tokens.slice(1).some(t => shader.fragmentShader.split(t).length !== 2))
      throw new Error('屋顶雪微表面需要唯一世界坐标与PBR插入点。');
    shader.vertexShader = 'varying vec2 vRoofSnowMicroUv;\n' + shader.vertexShader.replace(tokens[0], `${tokens[0]}
vec4 roofSnowWorld = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  roofSnowWorld = instanceMatrix * roofSnowWorld;
#endif
vRoofSnowMicroUv = (modelMatrix * roofSnowWorld).xz / ${TILE_METRES.toFixed(2)};`);
    shader.fragmentShader = 'varying vec2 vRoofSnowMicroUv;\n' + shader.fragmentShader
      .replace(tokens[1], THREE.ShaderChunk.bumpmap_pars_fragment.replaceAll('vBumpMapUv', 'vRoofSnowMicroUv'))
      .replace(tokens[2], THREE.ShaderChunk.roughnessmap_fragment.replaceAll('vRoughnessMapUv', 'vRoofSnowMicroUv'));
    compilations++;
  };
  material.customProgramCacheKey = () => `${key.call(original)}:roof-snow-world-micro-v1`;
  material.needsUpdate = true;
  type Report = { restored: boolean; pending: boolean; released: boolean; materialOriginal: boolean; conflicts: string[] };
  let report: Report;
  const restore = (options: { throwOnConflict?: boolean } = {}): Report => {
    if (finished) return report;
    const conflicts: string[] = [];
    try {
      if (mesh.material === material) mesh.material = original;
      else if (mesh.material !== original) conflicts.push('第三方已替换屋顶材质，保留第三方修改');
    } catch (cause) { conflicts.push('归还屋顶材质失败: ' + String(cause)); }
    const pending = mesh.material === material;
    if (!pending && !released) {
      released = true;
      try { material.dispose(); } catch (cause) { conflicts.push('释放自有雪材质异常: ' + String(cause)); }
      try { texture.dispose(); } catch (cause) { conflicts.push('释放自有雪微表面图异常: ' + String(cause)); }
    }
    finished = !pending && released;
    if (finished) installedMeshes.delete(mesh);
    report = { restored: mesh.material === original && finished, pending, released,
      materialOriginal: mesh.material === original, conflicts };
    if ((pending || conflicts.length) && options.throwOnConflict !== false) {
      const error = new Error(conflicts.join('；') || '屋顶雪微表面尚未归还。');
      Object.assign(error, { report, restore }); throw error;
    }
    return report;
  };
  try {
    mesh.material = material;
    if (mesh.material !== material || mesh.geometry !== geometry || mesh.castShadow !== flags[0] || mesh.receiveShadow !== flags[1])
      throw new Error('雪微表面安装时目标资源被替换。');
  } catch (cause) {
    const rollback = restore({ throwOnConflict: false });
    if (cause instanceof Error) Object.assign(cause, { snowMicroRollback: rollback, restore });
    throw cause;
  }
  return { material, original, texture, restore,
    stats: () => ({ compilations, released, tileMetres: TILE_METRES, bumpScale: material.bumpScale,
      roughness: material.roughness, texturePixels: 128, addedTextures: 1, clonedMaterials: 1,
      addedDraws: 0, addedTriangles: 0, addedLights: 0, geometryPreserved: mesh.geometry === geometry }) };
}
