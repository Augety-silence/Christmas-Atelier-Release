import * as THREE from 'three';

const applied = new WeakMap<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();

/** 原中心纹理仍表示压实雪；边缘按真实雪地的世界尺度融合，保持原路面几何。 */
export function applyNeighbourSnowSurface(path: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>,
  snow: THREE.MeshStandardMaterial) {
  const material = path.material, existing = applied.get(material);
  if (existing) {
    if (existing !== snow) throw new Error('近邻雪路已绑定另一雪面');
    return path;
  }
  if (!material.map || !snow.map || material.map.source !== snow.map.source || material.bumpMap || material.normalMap || snow.normalMap)
    throw new Error('近邻过渡需要原同源雪色图且无原凹凸/法线图');
  const positions = path.geometry.attributes.position;
  if (positions.count !== 130) throw new Error('近邻过渡需要原65行双列道路');
  const across: number[] = [];
  for (let row = 0; row < positions.count / 2; row++) {
    const left = row * 2, right = left + 1;
    const halfWidth = Math.hypot(positions.getX(left) - positions.getX(right), positions.getZ(left) - positions.getZ(right)) / 2;
    across.push(-halfWidth, halfWidth, halfWidth, halfWidth);
  }
  path.geometry.setAttribute('neighbourTrailCross', new THREE.Float32BufferAttribute(across, 2));
  const previousCompile = material.onBeforeCompile, previousKey = material.customProgramCacheKey;
  const enabled = { value: 1 }, snowCompile = snow.onBeforeCompile, snowKey = snow.customProgramCacheKey;
  snow.map.updateMatrix();
  material.roughnessMap = snow.roughnessMap;
  material.bumpMap = snow.bumpMap;
  material.bumpScale = snow.bumpScale;
  material.userData.neighbourSnowSurface = { enabled };
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile.call(material, shader, renderer);
    shader.uniforms.neighbourSnowEnabled = enabled;
    shader.uniforms.neighbourSnowColor = { value: snow.color };
    shader.uniforms.neighbourSnowRoughness = { value: snow.roughness };
    shader.uniforms.neighbourSnowMapMatrix = { value: snow.map!.matrix };
    shader.uniforms.neighbourSnowMap = { value: snow.map };
    shader.vertexShader = 'attribute vec2 neighbourTrailCross;\nvarying vec2 vNeighbourTrailCross;\nvarying vec3 vNeighbourTrailWorld;\n'
      + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
vNeighbourTrailCross = neighbourTrailCross;
vNeighbourTrailWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    shader.fragmentShader = `varying vec2 vNeighbourTrailCross;
varying vec3 vNeighbourTrailWorld;
uniform float neighbourSnowEnabled;
uniform vec3 neighbourSnowColor;
uniform float neighbourSnowRoughness;
uniform mat3 neighbourSnowMapMatrix;
uniform sampler2D neighbourSnowMap;
` + shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
vec3 neighbourCenterDiffuse = diffuseColor.rgb;
float neighbourEdgeDistance = vNeighbourTrailCross.y - abs(vNeighbourTrailCross.x);
float neighbourNoise = 0.015 * sin(vNeighbourTrailWorld.x * 2.3 + vNeighbourTrailWorld.z * 1.7)
  * sin(vNeighbourTrailWorld.z * 3.1 - vNeighbourTrailWorld.x * 0.9);
float neighbourCompaction = mix(1.0, smoothstep(0.02, 0.14, neighbourEdgeDistance + neighbourNoise),
  clamp(neighbourSnowEnabled, 0.0, 1.0));
vec2 neighbourWorldMapUv = (neighbourSnowMapMatrix * vec3((vNeighbourTrailWorld.x + 90.0) / 180.0,
  (90.0 - vNeighbourTrailWorld.z) / 180.0, 1.0)).xy;
vec3 neighbourSnowDiffuse = neighbourSnowColor * texture2D(neighbourSnowMap, neighbourWorldMapUv).rgb;
diffuseColor.rgb = mix(neighbourSnowDiffuse, neighbourCenterDiffuse, neighbourCompaction);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float neighbourSnowSurfaceRoughness = neighbourSnowRoughness;
#ifdef USE_ROUGHNESSMAP
  neighbourSnowSurfaceRoughness *= texelRoughness.g;
#endif
roughnessFactor = mix(neighbourSnowSurfaceRoughness, roughness, neighbourCompaction);`)
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace(
        'dHdxy_fwd()', 'dHdxy_fwd() * (1.0 - neighbourCompaction)'));
    snowCompile.call(material, shader, renderer);
  };
  material.customProgramCacheKey = () => {
    const key = previousKey === THREE.Material.prototype.customProgramCacheKey ? previousCompile.toString() : previousKey.call(material);
    return `${key}:${snowKey.call(snow)}:neighbour-snow-surface-v1`;
  };
  material.needsUpdate = true;
  applied.set(material, snow);
  return path;
}
