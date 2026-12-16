import * as THREE from 'three';
import { textileSurface } from '../materials';

/** 收好的羊毛毯沿螺旋截面卷起，端面可见六圈厚布，独立于座上垂毯。 */
export function createRolledBlanket() {
  const root = new THREE.Group();
  root.name = 'basement-basket-spare-blanket';
  root.userData.textile = 'rolled-blanket';
  root.userData.weaveFinish = 'rolled-oatmeal-wool';
  const nx = 22, nt = 248, layer = (nx + 1) * (nt + 1);
  const positions: number[] = [], uv: number[] = [], colors: number[] = [], indices: number[] = [];
  const oatmeal = new THREE.Color('#bba787'), edge = new THREE.Color('#867664');
  for (const side of [1, -1]) {
    for (let j = 0; j <= nt; j++) for (let i = 0; i <= nx; i++) {
      const u = i / nx, v = j / nt, angle = v * Math.PI * 12;
      const radius = 0.204 - v * 0.182 + side * 0.008;
      const mouth = THREE.MathUtils.smoothstep(Math.abs(u - 0.5), 0.39, 0.5);
      const relaxed = radius * (1 - 0.017 * mouth * Math.sin(angle * 1.1 + u));
      const x = (u - 0.5) * 0.384 + 0.003 * Math.sin(angle) * mouth;
      const y = relaxed * Math.sin(angle) + 0.003 * Math.sin(u * Math.PI * 3) * (1 - mouth);
      const z = relaxed * Math.cos(angle);
      positions.push(x, y, z);
      uv.push(u * 0.384 / 0.08, v * 4.12 / 0.08);
      const tint = i < 2 || i > nx - 2 ? edge : oatmeal;
      colors.push(tint.r, tint.g, tint.b);
    }
    const offset = side === 1 ? 0 : layer;
    for (let j = 0; j < nt; j++) for (let i = 0; i < nx; i++) {
      const a = offset + j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      indices.push(a, side === 1 ? b : c, side === 1 ? c : b,
        b, side === 1 ? d : c, side === 1 ? c : d);
    }
  }
  const rim: number[] = [];
  for (let i = 0; i < nx; i++) rim.push(i);
  for (let j = 0; j < nt; j++) rim.push(j * (nx + 1) + nx);
  for (let i = nx; i > 0; i--) rim.push(nt * (nx + 1) + i);
  for (let j = nt; j > 0; j--) rim.push(j * (nx + 1));
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i], b = rim[(i + 1) % rim.length];
    indices.push(a, a + layer, b, b, a + layer, b + layer);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals(); geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  const body = new THREE.Mesh(geometry, textileSurface('#ffffff', 'wool', true));
  body.name = 'rolled-blanket-continuous-six-turn-cloth';
  body.castShadow = body.receiveShadow = true;
  root.add(body);
  root.userData.rollTurns = 6;
  root.userData.clothThickness = 0.016;
  return root;
}
