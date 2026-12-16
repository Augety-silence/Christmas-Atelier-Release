import * as THREE from 'three';

const snowMaterials = new WeakMap<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();

/** 仅岸石增加静态残雪色过渡；世界朝上法线沿用Three的实例法线变换。 */
export function createBankStoneSnow(source: THREE.MeshStandardMaterial, snowColor: THREE.Color) {
  const cached = snowMaterials.get(source);
  if (cached) return cached;
  const material = source.clone();
  material.name = 'exploration-bank-stone-residual-snow';
  const previousCompile = source.onBeforeCompile;
  const previousCacheKey = source.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    // clone不复制hook；原石材的世界微表面和PBR参数继续生效。
    previousCompile.call(material, shader, renderer);
    shader.uniforms.bankStoneSnowColor = { value: snowColor };
    shader.vertexShader = 'varying vec3 vBankSnowWorld;\n' + shader.vertexShader.replace(
      '#include <project_vertex>', `#include <project_vertex>
vec4 bankSnowWorld = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  bankSnowWorld = instanceMatrix * bankSnowWorld;
#endif
vBankSnowWorld = (modelMatrix * bankSnowWorld).xyz;`);
    shader.fragmentShader = 'varying vec3 vBankSnowWorld;\nuniform vec3 bankStoneSnowColor;\n'
      + shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
// nonPerturbedNormal已包含实例随机旋转、非均匀缩放和normalMatrix。
vec3 bankSnowWorldNormal = inverseTransformDirection(nonPerturbedNormal, viewMatrix);
float bankSnowUp = max(bankSnowWorldNormal.y, 0.0);
float bankSnowPatch = 0.5 + 0.5 * sin(vBankSnowWorld.x * 3.1 + vBankSnowWorld.z * 1.7)
  * sin(vBankSnowWorld.z * 2.4 - vBankSnowWorld.x * 1.3);
float bankSnowCoverage = smoothstep(0.40, 0.82, bankSnowUp)
  * smoothstep(0.18, 0.65, bankSnowPatch) * 0.68;
diffuseColor.rgb = mix(diffuseColor.rgb, bankStoneSnowColor, bankSnowCoverage);
roughnessFactor = mix(roughnessFactor, 0.98, bankSnowCoverage);`);
  };
  material.customProgramCacheKey = () => `${previousCacheKey.call(source)}:bank-stone-snow-v1`;
  material.needsUpdate = true;
  // 当前工厂重复取用同一源材质或已生成材质，不叠加hook/材质。
  snowMaterials.set(source, material);
  snowMaterials.set(material, material);
  return material;
}
