import * as THREE from 'three';

/** 桥身复用原冷灰石材微表面；米制砌缝与低幅块色只存在于独立桥材质。 */
export function createBridgeStone(source: THREE.MeshStandardMaterial, origin: THREE.Vector3,
  along: THREE.Vector3, across: THREE.Vector3) {
  const material = source.clone();
  material.name = 'exploration-metric-bridge-stone';
  const previousCompile = source.onBeforeCompile;
  const previousCacheKey = source.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    // clone不复制自定义回调；显式保留原石的世界微表面采样，不修改共享源材质。
    previousCompile.call(material, shader, renderer);
    shader.uniforms.bridgeStoneOrigin = { value: origin.clone() };
    shader.uniforms.bridgeStoneAlong = { value: along.clone().normalize() };
    shader.uniforms.bridgeStoneAcross = { value: across.clone().normalize() };
    shader.vertexShader = `uniform vec3 bridgeStoneOrigin;
uniform vec3 bridgeStoneAlong;
uniform vec3 bridgeStoneAcross;
varying vec3 vBridgeStonePoint;
varying vec3 vBridgeStoneNormal;
` + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
vec3 bridgeStoneRelative = transformed - bridgeStoneOrigin;
vBridgeStonePoint = vec3( dot( bridgeStoneRelative, bridgeStoneAlong ), transformed.y,
  dot( bridgeStoneRelative, bridgeStoneAcross ) );
vBridgeStoneNormal = vec3( dot( objectNormal, bridgeStoneAlong ), objectNormal.y,
  dot( objectNormal, bridgeStoneAcross ) );`);
    shader.fragmentShader = `varying vec3 vBridgeStonePoint;
varying vec3 vBridgeStoneNormal;
float bridgeStoneHash( vec2 cell ) {
  return fract( sin( dot( cell, vec2( 127.1, 311.7 ) ) ) * 43758.5453123 );
}
vec2 bridgeStoneBlocks( vec2 point, vec2 pitch, float jointWidth ) {
  float row = floor( point.y / pitch.y );
  float width = pitch.x * ( 0.91 + 0.18 * bridgeStoneHash( vec2( row, 17.0 ) ) );
  float offset = mod( row, 2.0 ) * pitch.x * 0.5
    + ( bridgeStoneHash( vec2( row, 41.0 ) ) - 0.5 ) * pitch.x * 0.15;
  float cellX = mod( point.x + offset, width );
  float cellY = mod( point.y + 0.0018 * sin( point.x * 7.1 + row * 0.83 ), pitch.y );
  float edge = min( min( cellX, width - cellX ), min( cellY, pitch.y - cellY ) );
  float aa = max( max( fwidth( point.x ), fwidth( point.y ) ), 0.0002 );
  float seam = 1.0 - smoothstep( jointWidth * 0.5, jointWidth * 0.5 + aa, edge );
  float tone = bridgeStoneHash( vec2( floor( ( point.x + offset ) / width ), row + 11.0 ) );
  return vec2( seam, tone );
}
` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
vec3 bridgeStoneFace = abs( normalize( vBridgeStoneNormal ) );
float bridgeStoneTop = smoothstep( 0.55, 0.85, bridgeStoneFace.y );
float bridgeStoneEnd = smoothstep( 0.65, 0.9, bridgeStoneFace.x );
vec2 bridgeStoneWallPoint = vec2( mix( vBridgeStonePoint.x, vBridgeStonePoint.z, bridgeStoneEnd ),
  vBridgeStonePoint.y );
vec2 bridgeStoneWall = bridgeStoneBlocks( bridgeStoneWallPoint, vec2( 0.52, 0.24 ), 0.011 );
vec2 bridgeStoneDeck = bridgeStoneBlocks( vBridgeStonePoint.xz, vec2( 0.64, 0.48 ), 0.009 );
vec2 bridgeStonePattern = mix( bridgeStoneWall, bridgeStoneDeck, bridgeStoneTop );
// diffuseColor在此为线性RGB；保留Three.js后续色调映射与输出色空间转换。
float bridgeStoneShade = mix( 0.84, 0.982 + 0.052 * ( bridgeStonePattern.y - 0.5 ), 1.0 - bridgeStonePattern.x );
diffuseColor.rgb *= bridgeStoneShade;
float bridgeStoneHeight = -0.0012 * bridgeStonePattern.x;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
#ifdef USE_BUMPMAP
  normal = perturbNormalArb( -vViewPosition, normal,
    vec2( dFdx( bridgeStoneHeight ), dFdy( bridgeStoneHeight ) ), faceDirection );
#endif`);
  };
  material.customProgramCacheKey = () => `${previousCacheKey}:bridge-metric-masonry-v1`;
  return material;
}
