import * as THREE from 'three';

/** 复用原火星轨迹与贴图，只在回收前熄灭、出生后逐渐显现。 */
export function attachFireSparkLifetime(
  geometry: THREE.BufferGeometry,
  material: THREE.PointsMaterial,
) {
  const offsets = new Float32Array(geometry.getAttribute('position').count);
  for (let i = 0; i < offsets.length; i++) offsets[i] = (i * 0.173) % 1;
  geometry.setAttribute('fireSparkOffset', new THREE.BufferAttribute(offsets, 1));
  const time = { value: 0 };
  // 先以CPU双精度取周期；秒数仍保留供摄影恢复与诊断使用。
  const cycle = { get value() {
    const seconds = Number.isFinite(time.value) ? time.value : 0;
    return ((seconds * .22) % 1 + 1) % 1;
  } };
  const previousCompile = material.onBeforeCompile;
  const previousCacheKey = material.customProgramCacheKey;
  const previousHookKey = previousCompile.toString();
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile.call(material, shader, renderer);
    shader.uniforms.fireSparkTime = time;
    shader.uniforms.fireSparkCycle = cycle;
    shader.vertexShader = `attribute float fireSparkOffset;
uniform float fireSparkCycle;
varying float vFireSparkLife;
float fireSparkLifetime( float age ) {
  return smoothstep( 0.012, 0.075, age ) *
    ( 1.0 - smoothstep( 0.84, 0.96, age ) );
}
` + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
vFireSparkLife = fireSparkLifetime( fract( fireSparkCycle + fireSparkOffset ) );`);
    shader.fragmentShader = 'varying float vFireSparkLife;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.a *= vFireSparkLife;`);
  };
  material.customProgramCacheKey = () => `${previousCacheKey.call(material)}:${previousHookKey}:fire-spark-lifetime-v2`;
  material.needsUpdate = true;
  return time;
}
