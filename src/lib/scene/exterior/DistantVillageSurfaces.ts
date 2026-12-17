import type * as THREE from 'three';

/** 静态实体表面的板缝与砖缝使用局部坐标，斜顶变化不会让图案漂移。 */
export function addDistantVillageSurfaces(shader: THREE.WebGLProgramParametersWithUniforms, glassMap?: THREE.Texture) {
  shader.uniforms.villageGlassMap = { value: glassMap ?? null };
  shader.vertexShader = 'attribute float villageSurface;\nvarying float vVillageSurface;\nvarying vec3 vVillagePosition;\n' + shader.vertexShader;
  shader.vertexShader = 'varying vec2 vVillageGlassUv;\n' + shader.vertexShader;
  shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\nvVillageSurface = villageSurface;\nvVillagePosition = position;\nvVillageGlassUv = uv;');
  shader.fragmentShader = 'varying float vVillageSurface;\nvarying vec3 vVillagePosition;\n' + shader.fragmentShader;
  shader.fragmentShader = 'uniform sampler2D villageGlassMap;\nvarying vec2 vVillageGlassUv;\n' + shader.fragmentShader;
  shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
    float villageU = vVillagePosition.x + vVillagePosition.z;
    if (vVillageSurface > 0.5 && vVillageSurface < 1.5) {
      float row = vVillagePosition.y / 0.055;
      float edge = min(fract(row), 1.0 - fract(row));
      float footprint = max(fwidth(row), 0.001);
      float seam = smoothstep(0.014, 0.014 + footprint, edge);
      // 板缝小于一个像素时渐变到面积平均值，避免整栋木墙变暗和远景闪线。
      float timberTone = mix(mix(0.68, 1.0, seam), 0.991, smoothstep(0.12, 0.5, footprint));
      float grainPhase = villageU * 173.0 + sin(vVillagePosition.y * 41.0) * 2.0;
      float grain = 0.97 + 0.03 * sin(grainPhase) * max(0.0, 1.0 - fwidth(grainPhase));
      diffuseColor.rgb *= timberTone * grain;
    } else if (vVillageSurface > 1.5 && vVillageSurface < 2.5) {
      float row = vVillagePosition.y / 0.065;
      float column = villageU / 0.085 + mod(floor(row), 2.0) * 0.5;
      float horizontal = min(fract(row), 1.0 - fract(row));
      float vertical = min(fract(column), 1.0 - fract(column));
      float grout = min(smoothstep(0.025, 0.025 + max(fwidth(row), 0.001), horizontal),
        smoothstep(0.04, 0.04 + max(fwidth(column), 0.001), vertical));
      float brickTone = mix(mix(0.52, 1.05, grout), 0.98,
        smoothstep(0.15, 0.6, max(fwidth(row), fwidth(column))));
      diffuseColor.rgb *= brickTone;
    } else if (vVillageSurface > 2.5 && vVillageSurface < 3.5) {
      // 同一封闭屋面包含木檐和薄雪边。接触底面仍沿真实山墙斜率。
      float snowEdgeHeight = vVillagePosition.y - (0.98 - abs(vVillagePosition.x) * 0.64);
      float snowCap = smoothstep(0.036, 0.054, snowEdgeHeight);
      float fasciaGrain = 0.94 + 0.06 * sin(vVillagePosition.z * 37.0);
      diffuseColor.rgb *= mix(vec3(0.16, 0.12, 0.095) * fasciaGrain, vec3(1.0), snowCap);
    } else if (vVillageSurface > 3.5 && vVillageSurface < 4.5) {
      // 宽缓雪纹只改变表面明暗，远景不引入微小高频闪线。
      float snowDrift = sin(vVillagePosition.z * 6.0 + vVillagePosition.x * 3.0);
      diffuseColor.rgb *= 0.965 + 0.035 * snowDrift;
    } else if (vVillageSurface > 4.5) {
      // 暗玻璃复用现有窗帘图集的明暗与窗棂，只保留冷色反射和帘后层次。
      float tile = mod(floor((vVillageSurface - 5.0) * 100.0 + 0.5), 4.0);
      vec2 atlasUv = (vVillageGlassUv * 31.0 + 0.5) / 64.0 +
        vec2(mod(tile, 2.0), floor(tile / 2.0)) * 0.5;
      vec3 curtain = texture2D(villageGlassMap, atlasUv).rgb;
      float luminance = dot(curtain, vec3(0.2126, 0.7152, 0.0722));
      diffuseColor.rgb *= 0.45 + luminance * 1.35;
    }
  `);
}
