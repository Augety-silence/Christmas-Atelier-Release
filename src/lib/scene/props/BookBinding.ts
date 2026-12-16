import * as THREE from 'three';

const spineGeometries = new Map<string, THREE.BufferGeometry>();

/** 保留六面原UV和法线，只按外封/内衬合为两次绘制。 */
export function withBookBoardLining(source: THREE.BufferGeometry, innerFace: number) {
  const geometry = source.clone();
  const outer: number[] = [], inner: number[] = [];
  const sourceIndex = source.getIndex();
  for (const group of source.groups) {
    const target = group.materialIndex === innerFace ? inner : outer;
    for (let i = group.start; i < group.start + group.count; i++)
      target.push(sourceIndex ? sourceIndex.getX(i) : i);
  }
  geometry.setIndex([...outer, ...inner]);
  geometry.clearGroups();
  geometry.addGroup(0, outer.length, 0);
  geometry.addGroup(outer.length, inner.length, 1);
  return geometry;
}

/** 外书脊始终在封板外侧；内侧与书头封口使用第二种素色衬纸材质。 */
export function createBookSpineGeometry(width: number, thickness: number, depth: number,
  board: number, bulge = 0.0025) {
  const key = `${width}:${thickness}:${depth}:${board}:${bulge}`;
  const cached = spineGeometries.get(key);
  if (cached) return cached;
  const hinge = -width / 2, radius = (thickness - board * 2) / 2;
  const centerY = thickness / 2, segments = 32;
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i <= segments; i++) {
      const angle = i / segments * Math.PI;
      positions.push(hinge - bulge * Math.sin(angle), centerY - radius * Math.cos(angle),
        (row - 0.5) * depth);
      const normal = new THREE.Vector3(-Math.sin(angle) / bulge, -Math.cos(angle) / radius, 0).normalize();
      normals.push(normal.x, normal.y, normal.z);
      uvs.push(i / segments, 1 - row);
    }
  }
  for (let i = 0; i < segments; i++) {
    const back = i + segments + 1;
    indices.push(i, back, i + 1, i + 1, back, back + 1);
  }
  const outerCount = indices.length;
  for (let row = 0; row < 2; row++) {
    const start = positions.length / 3;
    positions.push(hinge, centerY, (row - 0.5) * depth);
    normals.push(0, 0, row ? 1 : -1); uvs.push(0.5, 0.5);
    for (let i = 0; i <= segments; i++) {
      const angle = i / segments * Math.PI;
      positions.push(hinge - bulge * Math.sin(angle), centerY - radius * Math.cos(angle),
        (row - 0.5) * depth);
      normals.push(0, 0, row ? 1 : -1); uvs.push(i / segments, 1 - row);
    }
    for (let i = 0; i < segments; i++) {
      if (row) indices.push(start, start + i + 2, start + i + 1);
      else indices.push(start, start + i + 1, start + i + 2);
    }
  }
  const inner = positions.length / 3;
  for (const [y, z] of [[board, -depth/2], [thickness-board, -depth/2],
    [board, depth/2], [thickness-board, depth/2]]) {
    positions.push(hinge, y, z); normals.push(1, 0, 0); uvs.push(0, 0);
  }
  indices.push(inner, inner+1, inner+2, inner+1, inner+3, inner+2);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.addGroup(0, outerCount, 0);
  geometry.addGroup(outerCount, indices.length - outerCount, 1);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  spineGeometries.set(key, geometry);
  return geometry;
}

/** 真实装订衬桥连接左右页，低于右页印刷面，不让外书脊印刷伸进书缝。 */
export function createBookBindingLiner(width: number, thickness: number, depth: number,
  board: number, paper: THREE.Material, name: string) {
  const liner = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.0008, depth - 0.006), paper);
  liner.name = name;
  liner.position.set(-width / 2 + 0.0005, thickness - board - 0.0004, 0);
  liner.castShadow = liner.receiveShadow = true;
  return liner;
}
