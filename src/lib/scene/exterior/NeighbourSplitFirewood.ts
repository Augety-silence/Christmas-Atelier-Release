import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Triple = [number, number, number];
export type TimberPart = { size: Triple; position: Triple; angle?: number };
export const LOG_LAYER_STEP = .074 * (1 - (.01 - .006) / (.095 - .006));

/** 窄平顶的闭合劈柴；截面有硬边，切面与纵向木纹使用独立坐标。 */
export function splitFirewoodGeometry() {
  const cross: [number, number][] = [[-.095, -.037], [.095, -.037], [.006, .037], [-.006, .037]];
  const positions: number[] = [], uv: number[] = [], masks: number[] = [], coords: number[] = [];
  const triangle = (points: Triple[], end: number) => {
    for (const [x, y, z] of points) {
      positions.push(x, y, z); masks.push(end); coords.push(x, y);
      uv.push(end ? x / .19 + .5 : z / .23 + .5, y / .074 + .5);
    }
  };
  const p = (i: number, z: number): Triple => [...cross[i], z];
  triangle([p(0, .115), p(1, .115), p(2, .115)], 1);
  triangle([p(0, .115), p(2, .115), p(3, .115)], 1);
  triangle([p(2, -.115), p(1, -.115), p(0, -.115)], 1);
  triangle([p(3, -.115), p(2, -.115), p(0, -.115)], 1);
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4;
    triangle([p(i, -.115), p(next, -.115), p(next, .115)], 0);
    triangle([p(i, -.115), p(next, .115), p(i, .115)], 0);
  }
  const geometry = new THREE.BufferGeometry(); geometry.name = 'closed-neighbour-split-firewood';
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('neighbourLogEnd', new THREE.Float32BufferAttribute(masks, 1));
  geometry.setAttribute('neighbourLogCoords', new THREE.Float32BufferAttribute(coords, 2));
  geometry.computeVertexNormals(); return geometry;
}

function withEndgrain(source: THREE.Material) {
  const material = source.clone(); material.name = 'neighbour-timber-with-cut-endgrain';
  const previous = source.onBeforeCompile, key = source.customProgramCacheKey.bind(source);
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.vertexShader = 'attribute float neighbourLogEnd;\nattribute vec2 neighbourLogCoords;\nvarying float vNeighbourLogEnd;\nvarying vec2 vNeighbourLogCoords;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvNeighbourLogEnd = neighbourLogEnd;\nvNeighbourLogCoords = neighbourLogCoords;');
    shader.fragmentShader = 'varying float vNeighbourLogEnd;\nvarying vec2 vNeighbourLogCoords;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float logRadius = length(vNeighbourLogCoords + vec2(0.012, 0.043));
      float logPhase = logRadius * 700.0 + sin(vNeighbourLogCoords.x * 95.0) * 0.25;
      float logResolution = 1.0 - smoothstep(0.65, 2.0, fwidth(logPhase));
      float logRing = sin(logPhase) * logResolution;
      vec3 logCutColor = vec3(0.47, 0.325, 0.19) * (1.0 + logRing * 0.14);
      diffuseColor.rgb = mix(diffuseColor.rgb, logCutColor, vNeighbourLogEnd);`);
  };
  material.customProgramCacheKey = () => `${key()}:neighbour-cut-endgrain-v1`;
  return material;
}

/** 木构件和9根劈柴合为原来的一批，不增加透明排序、纹理或实时灯。 */
export function addNeighbourTimberDetails(root: THREE.Group, box: THREE.BoxGeometry,
  source: THREE.Material, parts: TimberPart[], rackX: number) {
  const geometries: THREE.BufferGeometry[] = [], dummy = new THREE.Object3D();
  for (const part of parts) {
    dummy.position.set(...part.position); dummy.scale.set(...part.size);
    dummy.rotation.set(0, 0, part.angle || 0); dummy.updateMatrix();
    const geometry = box.toNonIndexed().applyMatrix4(dummy.matrix);
    const count = geometry.attributes.position.count;
    geometry.setAttribute('neighbourLogEnd', new THREE.Float32BufferAttribute(new Float32Array(count), 1));
    geometry.setAttribute('neighbourLogCoords', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
    geometries.push(geometry);
  }
  const log = splitFirewoodGeometry(), centres: Triple[] = [];
  for (let layer = 0; layer < 3; layer++) for (let column = 0; column < 4 - layer; column++) {
    const seed = Math.sin((layer * 4 + column + 1) * 2.43);
    const centre: Triple = [rackX + (column - (3 - layer) / 2) * .21,
      .399 + layer * LOG_LAYER_STEP, 2.267 + seed * .012];
    const piece = log.clone(), coords = piece.attributes.neighbourLogCoords;
    for (let i = 0; i < coords.count; i++) coords.setX(i, coords.getX(i) + seed * .009);
    centres.push(centre); geometries.push(piece.translate(...centre));
  }
  log.dispose();
  const geometry = mergeGeometries(geometries, false); geometries.forEach(part => part.dispose());
  if (!geometry) throw Error('近邻木构与劈柴合批失败');
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, withEndgrain(source)); mesh.name = 'neighbour-timber-details';
  mesh.receiveShadow = true;
  Object.assign(mesh.userData, { splitLogCentres: centres, originalTimberParts: parts,
    baseVertexCount: parts.length * 36, logTriangles: 108, addedRealtimeLights: 0 });
  root.add(mesh); return mesh;
}
