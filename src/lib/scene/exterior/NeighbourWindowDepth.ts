import * as THREE from 'three';

/** 沿视线偏移窗后纹理，并给玻璃四周保留暗色窗洞；不增加透明层和实时灯。 */
export function addNeighbourWindowDepth(material: THREE.MeshStandardMaterial) {
  const previousCompile = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile.call(material, shader, renderer);
    const sharedWindowMap = !!material.map && material.map === material.emissiveMap;
    shader.vertexShader = 'varying vec3 vNeighbourWindowView;\n' + shader.vertexShader
      .replace('#include <project_vertex>', `#include <project_vertex>
vec3 windowSideLocal = abs(normal.y) < 0.9 ? vec3(normal.z, 0.0, -normal.x) : vec3(1.0, 0.0, 0.0);
vec3 windowUpLocal = cross(normal, windowSideLocal);
vec3 windowEye = -mvPosition.xyz;
vNeighbourWindowView = vec3(
  dot(windowEye, normalize(normalMatrix * windowSideLocal)),
  dot(windowEye, normalize(normalMatrix * windowUpLocal)),
  dot(windowEye, normalize(normalMatrix * normal)));`);
    shader.fragmentShader = 'varying vec3 vNeighbourWindowView;\n' + shader.fragmentShader
      .replace('#include <map_fragment>', `
#ifdef USE_MAP
vec3 windowDirection = normalize(vNeighbourWindowView);
vec2 windowShift = clamp(windowDirection.xy / max(abs(windowDirection.z), 0.35), vec2(-1.6), vec2(1.6)) * 0.035;
vec2 windowDepthUv = clamp(vMapUv - windowShift, vec2(0.01), vec2(0.99));
vec2 windowEdge = min(vMapUv, vec2(1.0) - vMapUv);
float windowReveal = smoothstep(0.0, 0.10, min(windowEdge.x, windowEdge.y));
float windowRecess = 0.32 + 0.68 * windowReveal;
// 上沿宽、下沿收束的帘边；细褶在远景逐渐回到平均亮度，避免明暗闪烁。
float curtainWidth = mix(0.13, 0.27, smoothstep(0.10, 0.95, windowDepthUv.y));
float curtainMask = 1.0 - smoothstep(curtainWidth, curtainWidth + 0.025,
  min(windowDepthUv.x, 1.0 - windowDepthUv.x));
float curtainCoordinate = windowDepthUv.x * 18.0;
float curtainFootprint = fwidth(curtainCoordinate);
float curtainFold = 0.72 + 0.12 * cos(curtainCoordinate * 6.2831853)
  + 0.06 * cos(curtainCoordinate * 12.5663706);
curtainFold = mix(curtainFold, 0.72, smoothstep(0.15, 0.65, curtainFootprint));
float windowCurtainShade = mix(1.0, curtainFold, curtainMask);
windowCurtainShade *= 1.0 - smoothstep(0.92, 1.0, windowDepthUv.y) * 0.18;
vec4 windowTexel = texture2D(map, windowDepthUv);
windowTexel.rgb *= windowRecess * windowCurtainShade;
diffuseColor *= windowTexel;
#endif`)
      .replace('#include <emissivemap_fragment>', `
#ifdef USE_EMISSIVEMAP
${sharedWindowMap ? 'totalEmissiveRadiance *= windowTexel.rgb;' :
  'totalEmissiveRadiance *= texture2D(emissiveMap, windowDepthUv).rgb * windowRecess * windowCurtainShade;'}
#endif`);
  };
  material.customProgramCacheKey = () => `${previousKey()}:neighbour-window-depth-v2:${
    material.map && material.map === material.emissiveMap ? 'shared' : 'separate'}`;
  material.needsUpdate = true;
  return material;
}
