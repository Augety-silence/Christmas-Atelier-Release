import * as THREE from 'three';

export const SNOW_SHUTTER_SECONDS = 1 / 90;
const pointSizeLine = 'gl_PointSize = clamp(radius * viewportHeight / max(0.4, -view.z), 1.0, 16.0);';
const alphaLine = 'float alpha = exp(-radius * radius * 3.8) * (1.0 - smoothstep(0.55, 1.0, radius)) * opacity;';
const single = (source: string, token: string) => source.split(token).length === 2;

/** 世界速度在当前透视镜头上的一阶短曝光投影；不改变粒子输运。 */
export function snowProjectedShutter(view: THREE.Vector3, velocity: THREE.Vector3,
  projection: THREE.Matrix4, viewportHeight: number, diameterPixels: number) {
  if (![...view.toArray(), ...velocity.toArray(), ...projection.elements, viewportHeight, diameterPixels].every(Number.isFinite)
    || viewportHeight <= 0 || diameterPixels <= 0 || view.z >= -.4) return null;
  const depth = -view.z, focal = viewportHeight * projection.elements[5] * .5;
  const x = focal * (velocity.x * depth + view.x * velocity.z) / (depth * depth) * SNOW_SHUTTER_SECONDS;
  const y = focal * (velocity.y * depth + view.y * velocity.z) / (depth * depth) * SNOW_SHUTTER_SECONDS;
  const fullLength = Math.hypot(x, y), length = Math.min(fullLength, 8);
  const coreDiameter = THREE.MathUtils.clamp(diameterPixels, 1, 16);
  const diameter = THREE.MathUtils.clamp(coreDiameter + length, 1, 24);
  const scale = fullLength > 0 ? length / fullLength : 0;
  return { x: x * scale / diameter, y: y * scale / diameter,
    coreFraction: Math.max(.05, coreDiameter / diameter), diameter, length };
}

/** 仅匹配已核对的现有雪shader，保留全部位置、风场、相位、密度与透明边缘。 */
export function patchSnowShutterCandidate(vertexShader: string, fragmentShader: string) {
  if (!single(vertexShader, 'varying vec3 tint;') || !single(fragmentShader, 'varying vec3 tint;')
    || !single(vertexShader, pointSizeLine) || !single(fragmentShader, alphaLine)
    || !vertexShader.includes('t * 0.18 + (0.16 / 0.23) * (1.0 - cos(t * 0.23))')
    || !vertexShader.includes('(0.06 / 0.19) * (1.0 - cos(t * 0.19))')
    || /snowShutterTrail|snowShutterCore/.test(vertexShader + fragmentShader))
    throw new Error('短曝光雪候选需要未改写的当前共享风场shader。');
  const projected = `
    float snowShutterCorePixels = clamp(radius * viewportHeight / max(0.4, -view.z), 1.0, 16.0);
    vec2 snowShutterPixels = vec2(0.0);
    if (snow > 0.5 && -view.z > 0.4) {
      vec3 snowShutterVelocity = vec3(0.18 + 0.16 * sin(t * 0.23)
        + 0.084 * cos(t * 0.7 + seed.x * 6.28), -(0.32 + seed.y * 0.82), 0.06 * sin(t * 0.19));
      vec3 snowShutterViewVelocity = (modelViewMatrix * vec4(snowShutterVelocity, 0.0)).xyz;
      float snowShutterDepth = -view.z;
      float snowShutterFocal = viewportHeight * projectionMatrix[1][1] * 0.5;
      snowShutterPixels = snowShutterFocal * (snowShutterViewVelocity.xy * snowShutterDepth
        + view.xy * snowShutterViewVelocity.z) / (snowShutterDepth * snowShutterDepth) * ${SNOW_SHUTTER_SECONDS};
    }
    float snowShutterLength = length(snowShutterPixels);
    snowShutterPixels *= min(1.0, 8.0 / max(snowShutterLength, 0.00001));
    gl_PointSize = clamp(snowShutterCorePixels + min(snowShutterLength, 8.0), 1.0, 24.0);
    snowShutterTrail = snowShutterPixels / gl_PointSize;
    snowShutterCore = max(0.05, snowShutterCorePixels / gl_PointSize);
  `;
  const convolution = `
    vec2 snowShutterPoint = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y) * 2.0;
    float snowShutterR0 = length(snowShutterPoint) / snowShutterCore;
    float snowShutterR1 = length(snowShutterPoint - snowShutterTrail * 0.7745966692) / snowShutterCore;
    float snowShutterR2 = length(snowShutterPoint + snowShutterTrail * 0.7745966692) / snowShutterCore;
    float snowShutterA0 = exp(-snowShutterR0 * snowShutterR0 * 3.8) * (1.0 - smoothstep(0.55, 1.0, snowShutterR0));
    float snowShutterA1 = exp(-snowShutterR1 * snowShutterR1 * 3.8) * (1.0 - smoothstep(0.55, 1.0, snowShutterR1));
    float snowShutterA2 = exp(-snowShutterR2 * snowShutterR2 * 3.8) * (1.0 - smoothstep(0.55, 1.0, snowShutterR2));
    float alpha = (snowShutterA0 * 0.4444444444 + (snowShutterA1 + snowShutterA2) * 0.2777777778) * opacity;
  `;
  const varying = 'varying vec3 tint;\nvarying vec2 snowShutterTrail;\nvarying float snowShutterCore;';
  return { vertexShader: vertexShader.replace('varying vec3 tint;', varying).replace(pointSizeLine, projected),
    fragmentShader: fragmentShader.replace('varying vec3 tint;', varying).replace(alphaLine, convolution) };
}

/** 临时材质使用原uniform对象；seek、密度、reduced-motion和雪中心继续由原系统拥有。 */
export function installSnowShutterCandidate(points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>) {
  const original = points.material;
  if (!original?.isShaderMaterial || original.uniforms.snow?.value !== 1
    || points.name !== 'winter-layered-snow') throw new Error('短曝光候选只接当前室外雪层。');
  const patched = patchSnowShutterCandidate(original.vertexShader, original.fragmentShader);
  const material = original.clone();
  material.name = 'snow-short-exposure-candidate'; material.uniforms = original.uniforms;
  material.vertexShader = patched.vertexShader; material.fragmentShader = patched.fragmentShader;
  points.material = material;
  let restored = false;
  return { material, stats: { shutterSeconds: SNOW_SHUTTER_SECONDS, quadratureSamples: 3,
    maximumTrailPixels: 8, maximumPointPixels: 24, addedDraws: 0, addedTextures: 0,
    addedGeometries: 0, addedTemporaryMaterials: 1, perFrameBufferWrites: 0,
    scope: '固定短曝光的三点近似卷积；不模拟镜头运动或完整光学，不改变世界输运。未默认。' },
    restore() {
      if (restored) return;
      try {
        if (points.material === material) points.material = original;
        else if (points.material !== original) throw new Error('雪材质已由第三方替换，保留其更改。');
      } finally { material.dispose(); restored = true; }
    } };
}
