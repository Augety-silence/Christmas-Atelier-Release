import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type FoodSection = [radius: number, y: number];
type Point = { x: number; y: number; z: number; radius: number; angle: number; row: number };

/** 共用极点的闭合食物曲面；扇面封住切口，正反面均有真实厚度。 */
export function foodVolume(profile: FoodSection[], color: (point: Point) => THREE.Color,
  deform?: (point: Point) => void, start = 0, end = Math.PI * 2, segments = 64) {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [], rings: number[][] = [];
  const closed = Math.abs(end - start - Math.PI * 2) < 0.00001;
  for (let row = 0; row < profile.length; row++) {
    const [radius, y] = profile[row], ring: number[] = [];
    const count = radius === 0 ? 1 : segments + (closed ? 0 : 1);
    for (let i = 0; i < count; i++) {
      const angle = start + i / segments * (end - start);
      const point = { x: Math.sin(angle) * radius, y, z: Math.cos(angle) * radius, radius, angle, row };
      deform?.(point);
      ring.push(positions.length / 3); positions.push(point.x, point.y, point.z);
      const tint = color(point); colors.push(tint.r, tint.g, tint.b);
    }
    rings.push(ring);
  }
  for (let row = 0; row < rings.length - 1; row++) for (let i = 0; i < segments; i++) {
    const a = rings[row], b = rings[row + 1], next = closed ? (i + 1) % segments : i + 1;
    if (a.length === 1) indices.push(a[0], b[next], b[i]);
    else if (b.length === 1) indices.push(a[i], a[next], b[0]);
    else indices.push(a[i], a[next], b[i], a[next], b[next], b[i]);
  }
  if (!closed) {
    const triangles = THREE.ShapeUtils.triangulateShape(profile.map(([r, y]) => new THREE.Vector2(r, y)), []);
    for (const side of [0, segments]) for (const triangle of triangles) {
      const vertices = triangle.map(row => rings[row][rings[row].length === 1 ? 0 : side]);
      const cap = side === 0 ? vertices.slice().reverse() : vertices;
      // 径向切口朝半体之外，与周边曲面维持一致绕序；调用者无需再翻面。
      indices.push(cap[0], cap[2], cap[1]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices); geometry.computeVertexNormals(); geometry.computeBoundingBox();
  return geometry;
}

export function constantFoodColor(color: string) { const tint = new THREE.Color(color); return () => tint; }

export function mergeFood(parts: THREE.BufferGeometry[]) {
  const geometries = parts.map(part => {
    let result = part.index ? part.toNonIndexed() : part;
    result.deleteAttribute('uv');
    if (!result.getAttribute('color')) {
      const color = new Float32Array(result.getAttribute('position').count * 3); color.fill(1);
      result.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    }
    return result;
  });
  const result = mergeGeometries(geometries, false);
  for (const part of geometries) part.dispose();
  for (const part of parts) if (!geometries.includes(part)) part.dispose();
  if (!result) throw new Error('家庭食物合批失败');
  result.computeBoundingBox(); result.computeBoundingSphere();
  return result;
}

export function tintFood(geometry: THREE.BufferGeometry, color: string) {
  const tint = new THREE.Color(color), values: number[] = [];
  for (let i = 0; i < geometry.getAttribute('position').count; i++) values.push(tint.r, tint.g, tint.b);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(values, 3));
  return geometry;
}

export function foodMesh(root: THREE.Group, name: string, geometry: THREE.BufferGeometry, material: THREE.Material) {
  if (material instanceof THREE.MeshStandardMaterial && (material.bumpMap || material.roughnessMap) && !geometry.getAttribute('uv')) {
    // 薄瓷盘和煎蛋表面沿实际桌面坐标铺纹；保持原索引和封闭几何。
    const points = geometry.getAttribute('position'), uv = new Float32Array(points.count * 2);
    for (let i = 0; i < points.count; i++) {
      uv[i * 2] = points.getX(i) * 48;
      uv[i * 2 + 1] = points.getZ(i) * 48;
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  const mesh = new THREE.Mesh(geometry, material); mesh.name = name;
  mesh.castShadow = mesh.receiveShadow = true; root.add(mesh); return mesh;
}

export function foodPlate(radius: number) {
  const factor = radius / 0.177;
  return foodVolume([[0, 0.006], [0.080 * factor, 0.006], [0.086 * factor, 0],
    [0.094 * factor, 0], [0.102 * factor, 0.008], [0.151 * factor, 0.017],
    [radius - 0.003, 0.028], [radius, 0.033], [radius - 0.004, 0.035],
    [0.147 * factor, 0.020], [0.135 * factor, 0.013], [0.10 * factor, 0.013], [0, 0.013]],
  point => new THREE.Color('#efe9d9').lerp(new THREE.Color('#8eaa93'), point.row > 5 && point.row < 10 ? 0.20 : 0.015));
}

export function bottomSupportedMatrix(geometry: THREE.BufferGeometry, position: THREE.Vector3,
  rotation: THREE.Euler, surface: number, scale = new THREE.Vector3(1, 1, 1)) {
  const pose = new THREE.Object3D(); pose.rotation.copy(rotation); pose.scale.copy(scale); pose.updateMatrix();
  const points = geometry.getAttribute('position'); let bottom = Infinity;
  for (let i = 0; i < points.count; i++) bottom = Math.min(bottom,
    new THREE.Vector3().fromBufferAttribute(points, i).applyMatrix4(pose.matrix).y);
  pose.position.set(position.x, surface - bottom, position.z); pose.updateMatrix(); return pose.matrix.clone();
}
