import * as THREE from 'three';

const applied = new WeakMap<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();

/** 原道路中心保留压实雪；边缘共享实际雪地表面，不增加透明层或纹理对象。 */
export function applySnowTrailBlend(material: THREE.MeshStandardMaterial, snow: THREE.MeshStandardMaterial) {
  const existingSnow = applied.get(material);
  if (existingSnow) {
    if (existingSnow !== snow) throw new Error('雪径已绑定另一雪地材质');
    return material;
  }
  if (material.map || material.roughnessMap || material.bumpMap !== snow.bumpMap
    || material.normalMap || snow.normalMap) throw new Error('雪径混合需要原无颜色图/粗糙图且共享雪凹凸的道路材质');
  const previousCompile = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey;
  const snowCompile = snow.onBeforeCompile;
  const snowKey = snow.customProgramCacheKey;
  const centerBumpScale = material.bumpScale;
  const enabled = { value: 1 };
  material.map = snow.map;
  material.roughnessMap = snow.roughnessMap;
  material.bumpMap = snow.bumpMap;
  material.bumpScale = snow.bumpScale;
  material.userData.snowTrailBlend = { enabled };
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile.call(material, shader, renderer);
    shader.uniforms.snowTrailBlendEnabled = enabled;
    shader.uniforms.snowTrailColor = { value: snow.color };
    shader.uniforms.snowTrailRoughness = { value: snow.roughness };
    shader.uniforms.snowTrailBumpScale = { value: snow.bumpScale };
    shader.uniforms.snowTrailCenterBumpScale = { value: centerBumpScale };
    shader.vertexShader = 'attribute vec2 snowTrailCross;\nvarying vec2 vSnowTrailCross;\nvarying vec3 vSnowTrailWorld;\n'
      + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
vSnowTrailCross = snowTrailCross;
vSnowTrailWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    shader.fragmentShader = `varying vec2 vSnowTrailCross;
varying vec3 vSnowTrailWorld;
uniform float snowTrailBlendEnabled;
uniform vec3 snowTrailColor;
uniform float snowTrailRoughness;
uniform float snowTrailBumpScale;
uniform float snowTrailCenterBumpScale;
` + shader.fragmentShader
      .replace('#include <map_fragment>', `
vec3 snowTrailCenterDiffuse = diffuseColor.rgb;
float snowTrailEdgeDistance = vSnowTrailCross.y - abs(vSnowTrailCross.x);
float snowTrailNoise = 0.015 * sin(vSnowTrailWorld.x * 2.3 + vSnowTrailWorld.z * 1.7)
  * sin(vSnowTrailWorld.z * 3.1 - vSnowTrailWorld.x * 0.9);
float snowTrailCompaction = mix(1.0, smoothstep(0.02, 0.14, snowTrailEdgeDistance + snowTrailNoise),
  clamp(snowTrailBlendEnabled, 0.0, 1.0));
#include <map_fragment>
vec3 snowTrailDiffuse = snowTrailColor;
#ifdef USE_MAP
  snowTrailDiffuse *= sampledDiffuseColor.rgb;
#endif
diffuseColor.rgb = mix(snowTrailDiffuse, snowTrailCenterDiffuse, snowTrailCompaction);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float snowTrailSnowRoughness = snowTrailRoughness;
#ifdef USE_ROUGHNESSMAP
  snowTrailSnowRoughness *= texelRoughness.g;
#endif
roughnessFactor = mix(snowTrailSnowRoughness, roughness, snowTrailCompaction);`)
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace(
        'dHdxy_fwd()', 'dHdxy_fwd() * mix(snowTrailBumpScale, snowTrailCenterBumpScale, snowTrailCompaction) / max(abs(bumpScale), 0.000001)'));
    // 雪地hook保留其世界尺度的粗糙度/凹凸采样；原雪材质本身不改动。
    snowCompile.call(material, shader, renderer);
  };
  material.customProgramCacheKey = () => {
    // Three默认key读取当前hook；显式保留替换前的hook文本，避免把本包装器当作原key。
    const originalKey = previousKey === THREE.Material.prototype.customProgramCacheKey
      ? previousCompile.toString() : previousKey.call(material);
    return `${originalKey}:${snowKey.call(snow)}:snow-trail-blend-v2`;
  };
  material.needsUpdate = true;
  applied.set(material, snow);
  return material;
}
