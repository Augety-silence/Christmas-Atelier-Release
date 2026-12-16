import * as THREE from 'three';
import { ImprovedNoise } from 'three/examples/jsm/math/ImprovedNoise.js';

const noise = new ImprovedNoise();
const summits = [[-77, -39, 43, 89], [-65, 27, 79], [-30, 42, 96]];
const palettes = [['#3a4650', '#c3cbce'], ['#566878', '#b9c7d0'], ['#778993', '#b8c8d4']];

/** 从峰顶分出的沟谷只刻入原坡面，不改变三层网格拓扑。 */
export function refineMountainRavines(geometry: THREE.BufferGeometry, layer: number) {
  const p = geometry.getAttribute('position'), colors = geometry.getAttribute('color');
  if (!summits[layer] || p?.count !== 2626 || colors?.count !== p.count || geometry.index?.count !== 15000)
    throw new Error('沟谷试验需要三层原始100×25山坡网格');
  const cuts = new Float32Array(p.count);
  let maximum = 0, maximumCut = 0;
  for (let i = 0; i < p.count; i++) maximum = Math.max(maximum, p.getY(i) + 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), descent = Math.abs(z) / 25;
    const envelope = Math.pow(Math.max(0, Math.sin(Math.PI * descent)), 1.15);
    const altitude = THREE.MathUtils.smoothstep((p.getY(i) + 2) / maximum, .10, .48);
    let carve = 0;
    for (let peak = 0; peak < summits[layer].length; peak++) {
      const center = summits[layer][peak], fan = Math.pow(descent, .8);
      for (let branch = -2; branch <= 2; branch++) {
        const bend = noise.noise(descent * 2.4, peak * 3.7 + branch, layer + (z < 0 ? 7 : 0)) * descent * 1.7;
        const path = center + branch * (7.3 + (peak % 2) * 1.5) * fan + bend;
        const width = 1.9 + descent * 1.3;
        const groove = Math.exp(-Math.pow((x - path) / width, 2));
        const depth = (branch === 0 ? 3.4 : 2.2 + .25 * Math.abs(branch)) * (1 - layer * .08);
        carve = Math.max(carve, groove * depth);
      }
    }
    const cut = carve * envelope * altitude;
    cuts[i] = cut;maximumCut = Math.max(maximumCut, cut);
    p.setY(i, p.getY(i) - cut);
  }
  geometry.computeVertexNormals();
  const normal = geometry.getAttribute('normal'), rock = new THREE.Color(palettes[layer][0]);
  const snow = new THREE.Color(palettes[layer][1]), color = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const exposure = THREE.MathUtils.smoothstep(normal.getY(i), .46, .88);
    const altitude = THREE.MathUtils.smoothstep((p.getY(i) + 2) / maximum, .18, .55);
    const deposited = exposure * altitude;
    // 坡向决定积雪；沟底轻微暗化，只表达几何凹陷，不增加独立绘制层。
    const shade = .92 - .08 * THREE.MathUtils.clamp(cuts[i] / 3.4, 0, 1);
    color.copy(rock).lerp(snow, deposited).multiplyScalar(shade);
    colors.setXYZ(i, color.r, color.g, color.b);
  }
  p.needsUpdate = colors.needsUpdate = true;
  geometry.boundingBox = geometry.boundingSphere = null;
  geometry.userData.mountainRavines = { layer, maximumCut, addedVertices: 0, addedTextures: 0 };
  return geometry;
}
