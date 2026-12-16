import * as THREE from 'three';
import { ImprovedNoise } from 'three/examples/jsm/math/ImprovedNoise.js';

const noise = new ImprovedNoise();
const palette = [
  ['#3a4650', '#c3cbce'],
  ['#566878', '#b9c7d0'],
  ['#778993', '#b8c8d4'],
];

/** 宏观山体的独立试验：保留拓扑，以米级岩脊和坡度积雪替代光滑坡面。 */
export function refineMountainRockRelief(geometry: THREE.BufferGeometry, layer: number) {
  const p = geometry.getAttribute('position'), color = geometry.getAttribute('color');
  if (!palette[layer] || p?.count !== 2626 || color?.count !== p.count || geometry.index?.count !== 15000)
    throw new Error('岩脊试验需要原三层100×25网格');
  let maximum = 0, displacement = 0;
  for (let i = 0; i < p.count; i++) maximum = Math.max(maximum, p.getY(i) + 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), t = THREE.MathUtils.clamp((z + 25) / 50, 0, 1);
    const envelope = Math.pow(Math.max(0, Math.sin(t * Math.PI)), 1.4);
    const height = THREE.MathUtils.smoothstep((p.getY(i) + 2) / maximum, .12, .55);
    const ridge = noise.noise(x * .095, z * .13, layer * 3.7 + 1.9);
    const cut = noise.noise(x * .18, z * .08, layer * 2.9 + 8.1);
    const delta = (ridge * 3.4 + cut * 1.5) * envelope * height;
    p.setY(i, p.getY(i) + delta);
    displacement = Math.max(displacement, Math.abs(delta));
  }
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal');
  const rock = new THREE.Color(palette[layer][0]), snow = new THREE.Color(palette[layer][1]);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const exposure = THREE.MathUtils.smoothstep(normals.getY(i), .42, .90);
    const weather = noise.noise(x * .10, z * .11, layer * 2.8 + 4.1) * .09;
    const altitude = THREE.MathUtils.smoothstep((y + 2) / maximum + weather, .25, .64);
    const shade = .86 + .14 * THREE.MathUtils.smoothstep(normals.getY(i), .1, .9);
    const c = rock.clone().lerp(snow, altitude * exposure).multiplyScalar(shade);
    color.setXYZ(i, c.r, c.g, c.b);
  }
  p.needsUpdate = color.needsUpdate = true;
  geometry.boundingBox = geometry.boundingSphere = null;
  geometry.userData.mountainRockRelief = { layer, displacement, addedVertices: 0, addedTextures: 0, candidateOnly: true };
  return geometry;
}
