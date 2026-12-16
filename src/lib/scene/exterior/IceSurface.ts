import * as THREE from 'three';

/** 冻结溪面：米制细裂与局部薄霜，沿用不透明PBR和静态原几何。 */
export function applyIceFrost(material: THREE.MeshStandardMaterial) {
  const previousCompile = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey();
  material.metalness = 0;
  material.roughness = 0.36;
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile.call(material, shader, renderer);
    shader.vertexShader = 'varying vec2 vFrozenIcePoint;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nvFrozenIcePoint = transformed.xz;');
    shader.fragmentShader = `varying vec2 vFrozenIcePoint;
vec2 frozenIceSeed(vec2 cell) {
  return fract(sin(vec2(dot(cell, vec2(127.1, 311.7)),
    dot(cell, vec2(269.5, 183.3)))) * 43758.5453);
}
vec2 frozenIceField(vec2 point) {
  vec2 p = point / 1.65;
  p += 0.13 * sin(p.yx * 1.7 + vec2(0.3, 2.7));
  vec2 cell = floor(p), local = fract(p);
  float first = 8.0, second = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 neighbor = vec2(float(x), float(y));
    vec2 site = neighbor + 0.12 + 0.76 * frozenIceSeed(cell + neighbor) - local;
    float distanceSq = dot(site, site);
    second = min(second, max(first, distanceSq));
    first = min(first, distanceSq);
  }
  return vec2((sqrt(second) - sqrt(first)) * 1.65, sqrt(first));
}
` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
vec2 frozenIce = frozenIceField(vFrozenIcePoint);
float iceAA = max(fwidth(frozenIce.x), 0.0015);
float iceCrack = (1.0 - smoothstep(0.004, 0.004 + iceAA, frozenIce.x))
  / (1.0 + iceAA * 24.0);
float iceCloud = 0.5 + 0.5 * sin(vFrozenIcePoint.x * 0.83 + vFrozenIcePoint.y * 0.46)
  * sin(vFrozenIcePoint.y * 0.77 - vFrozenIcePoint.x * 0.31);
float iceFrost = smoothstep(0.59, 0.92, iceCloud) * 0.14;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.67, 0.71), iceFrost + iceCrack * 0.25);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + iceFrost * 0.6 + iceCrack * 0.14, 0.30, 0.58);`);
  };
  material.customProgramCacheKey = () => `${previousKey}:frozen-ice-frost-v1`;
  material.needsUpdate = true;
}
