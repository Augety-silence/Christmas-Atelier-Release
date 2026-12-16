import * as THREE from 'three';
import { ImprovedNoise } from 'three/examples/jsm/math/ImprovedNoise.js';

const noise = new ImprovedNoise();
const profiles = [
  { base: 3, peaks: [[-77, 22, 13], [-39, 20, 22], [43, 23, 20], [89, 24, 12]], rock: '#354557', snow: '#8f9ea8' },
  { base: 5, peaks: [[-65, 25, 25], [27, 23.4, 29], [79, 29, 21]], rock: '#4b6071', snow: '#abb7c0' },
  { base: 8, peaks: [[-30, 34, 29], [42, 26, 34], [96, 36, 26]], rock: '#647789', snow: '#bac4cb' },
];

/** 仅重塑原三层山体；分开的尖峰、侧脊和坡度雪线保留原网格拓扑。 */
export function refineMountainMassif(geometry: THREE.BufferGeometry, layer: number) {
  const profile = profiles[layer];
  const positions = geometry.getAttribute('position'), colors = geometry.getAttribute('color');
  if (!profile || positions?.count !== 2626 || colors?.count !== positions.count || geometry.index?.count !== 15000)
    throw new Error('宏观山体候选需要原100×25层网格与顶点色');
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), z = positions.getZ(i), t = (z + 25) / 50;
    const peaks = profile.peaks.map(([center, width, height]) =>
      height * Math.exp(-Math.pow(Math.abs((x - center) / width), 1.5)));
    const crest = profile.base + Math.max(...peaks)
      + noise.noise(x * .065, layer * 3.7, 5) * 1.5
      + noise.noise(x * .15, layer * 1.9, 2) * .6;
    const envelope = Math.pow(Math.max(0, Math.sin(t * Math.PI)), 1.4);
    const sideRidge = noise.noise(x * .045, z * .07, layer * 2.3 + 7) * 1.3
      + noise.noise(x * .11, z * .09, layer * 3.1 + 3) * .5;
    positions.setY(i, (crest + sideRidge) * envelope - 2);
  }
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal'), rock = new THREE.Color(profile.rock), snow = new THREE.Color(profile.snow);
  const upper = profile.base + Math.max(...profile.peaks.map(peak => peak[2]));
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
    const exposure = THREE.MathUtils.smoothstep(normals.getY(i), .52, .88);
    const weather = noise.noise(x * .11, z * .13, layer * 3.9) * .12;
    const accumulation = THREE.MathUtils.smoothstep((y + 2) / upper + weather, .13, .72) * exposure;
    const shade = .91 + .09 * THREE.MathUtils.smoothstep(normals.getY(i), .2, 1);
    const color = rock.clone().lerp(snow, accumulation).multiplyScalar(shade);
    colors.setXYZ(i, color.r, color.g, color.b);
  }
  positions.needsUpdate = colors.needsUpdate = true;
  geometry.boundingBox = geometry.boundingSphere = null;
  geometry.userData.mountainMassif = { layer, originalTopology: true, addedVertices: 0, addedTextures: 0 };
  return geometry;
}
