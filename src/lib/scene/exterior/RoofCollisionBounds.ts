import * as THREE from 'three';

const shared = new WeakMap<THREE.BufferGeometry, Map<number, THREE.Box3[]>>();

/** 从真实屋顶三角形裁出紧致碰撞条带，保留原可见几何。 */
export function roofCollisionBounds(geometry: THREE.BufferGeometry, bands = 12) {
  const cached = shared.get(geometry)?.get(bands);
  if (cached) return cached;
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  if (!bounds || bounds.isEmpty()) throw new Error('屋顶碰撞需要有效实际几何');
  const position = geometry.getAttribute('position'), index = geometry.getIndex();
  const count = index?.count ?? position.count;
  const clip = (polygon: THREE.Vector3[], plane: number, keepAbove: boolean) => {
    const output: THREE.Vector3[] = [];
    for (let vertex = 0; vertex < polygon.length; vertex++) {
      const current = polygon[vertex], next = polygon[(vertex + 1) % polygon.length];
      const currentInside = keepAbove ? current.x >= plane : current.x <= plane;
      const nextInside = keepAbove ? next.x >= plane : next.x <= plane;
      if (currentInside) output.push(current);
      if (currentInside !== nextInside) {
        const fraction = (plane - current.x) / (next.x - current.x);
        output.push(current.clone().lerp(next, fraction));
      }
    }
    return output;
  };
  const slabs = Array.from({ length: bands }, () => new THREE.Box3());
  const width = (bounds.max.x - bounds.min.x) / bands;
  for (let triangle = 0; triangle < count; triangle += 3) {
    const vertices = [0, 1, 2].map(offset => new THREE.Vector3().fromBufferAttribute(position,
      index ? index.getX(triangle + offset) : triangle + offset));
    const low = Math.max(0, Math.min(bands - 1, Math.floor((Math.min(...vertices.map(vertex => vertex.x)) - bounds.min.x) / width)));
    const high = Math.max(0, Math.min(bands - 1, Math.floor((Math.max(...vertices.map(vertex => vertex.x)) - bounds.min.x) / width)));
    for (let band = low; band <= high; band++) {
      const left = bounds.min.x + band * width, right = bounds.min.x + (band + 1) * width;
      const polygon = clip(clip(vertices, left, true), right, false);
      for (const vertex of polygon) slabs[band].expandByPoint(vertex);
    }
  }
  const result = slabs.filter(slab => !slab.isEmpty());
  const byBands = shared.get(geometry) || new Map<number, THREE.Box3[]>();
  byBands.set(bands, result); shared.set(geometry, byBands);
  return result;
}
