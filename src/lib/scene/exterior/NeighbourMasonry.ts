import * as THREE from 'three';

/** 近邻石基、踏步与烟囱复用米制砌缝，不增加纹理或独立材质。 */
export function addNeighbourMasonry(material: THREE.MeshStandardMaterial) {
  const compile = material.onBeforeCompile, cacheKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.vertexShader = 'varying vec3 vNeighbourStonePosition;\n' + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vNeighbourStonePosition = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
      vNeighbourStonePosition.y += modelMatrix[3].y;
    `);
    shader.fragmentShader = 'varying vec3 vNeighbourStonePosition;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float masonryRow = (vNeighbourStonePosition.y + 0.013) / 0.14;
      float masonryColumn = (vNeighbourStonePosition.x + vNeighbourStonePosition.z) / 0.28 + mod(floor(masonryRow), 2.0) * 0.5;
      vec2 masonryEdge = min(fract(vec2(masonryRow, masonryColumn)), 1.0 - fract(vec2(masonryRow, masonryColumn)));
      vec2 masonryFootprint = max(fwidth(vec2(masonryRow, masonryColumn)), vec2(0.001));
      float masonryMortar = min(smoothstep(0.019, 0.019 + masonryFootprint.x, masonryEdge.x),
        smoothstep(0.012, 0.012 + masonryFootprint.y, masonryEdge.y));
      float masonryFade = smoothstep(0.15, 0.75, max(masonryFootprint.x, masonryFootprint.y));
      vec3 masonryFace = cross(dFdx(vNeighbourStonePosition), dFdy(vNeighbourStonePosition));
      float masonryWall = 1.0 - abs(masonryFace.y) / max(length(masonryFace), 0.000001);
      float masonryBlock = fract(sin(dot(floor(vec2(masonryRow, masonryColumn)), vec2(12.9898, 78.233))) * 43758.5453);
      float masonryTone = mix(mix(0.75, 1.08, masonryMortar) * (0.97 + masonryBlock * 0.06), 1.015, masonryFade);
      diffuseColor.rgb *= mix(1.0, masonryTone, masonryWall);
      float masonryRelief = (masonryMortar - 0.5) * 0.0012 * masonryWall * (1.0 - masonryFade);
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      vec3 masonrySigmaX = dFdx(-vViewPosition), masonrySigmaY = dFdy(-vViewPosition);
      vec3 masonryR1 = cross(masonrySigmaY, normal), masonryR2 = cross(normal, masonrySigmaX);
      float masonryDet = dot(masonrySigmaX, masonryR1);
      vec3 masonryGradient = sign(masonryDet) * (dFdx(masonryRelief) * masonryR1 + dFdy(masonryRelief) * masonryR2);
      normal = normalize(max(abs(masonryDet), 0.000001) * normal - masonryGradient);
    `);
  };
  material.customProgramCacheKey = () => `${cacheKey()}:neighbour-masonry-metric-v1`;
}
