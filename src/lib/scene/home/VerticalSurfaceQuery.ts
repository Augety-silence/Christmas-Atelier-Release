import * as THREE from 'three';

/** 仅为装配时的竖直承托射线筛选三角形；命中仍由Three的原Mesh.raycast计算。 */
export function createVerticalSurfaceQuery(root: THREE.Object3D, recursive: boolean, bounds: THREE.Box3) {
  const cellSize = Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z, .01) / 24;
  type Part = { source: THREE.Mesh; material: THREE.Material; indices: number[]; proxy?: THREE.Mesh };
  const cells = new Map<string, Part[]>(), temporary: THREE.BufferGeometry[] = [];
  const stats = { queries: 0, selectedTriangles: 0, fullTriangles: 0 };
  let disposed = false, unsupported = false;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const visit = (object: THREE.Object3D) => {
    if (!(object instanceof THREE.Mesh)) return;
    if (object.raycast !== THREE.Mesh.prototype.raycast || object.morphTargetInfluences ||
        (object as THREE.SkinnedMesh).isSkinnedMesh) { unsupported = true; return; }
    const geometry = object.geometry as THREE.BufferGeometry, position = geometry.attributes.position, index = geometry.index;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const count = index?.count ?? position.count;
    const sections = Array.isArray(object.material) ? geometry.groups.map(g => ({
      start: g.start, count: g.count, material: (object.material as THREE.Material[])[g.materialIndex ?? 0],
    })) : [{ start: 0, count, material: object.material }];
    for (const section of sections) {
      if (!section.material) continue;
      const local = new Map<string, Part>();
      const start = Math.max(0, section.start, geometry.drawRange.start);
      const end = Math.min(count, section.start + section.count, geometry.drawRange.start + geometry.drawRange.count);
      for (let i = start; i < end; i += 3) {
        const ia = index?.getX(i) ?? i, ib = index?.getX(i + 1) ?? i + 1, ic = index?.getX(i + 2) ?? i + 2;
        a.fromBufferAttribute(position, ia).applyMatrix4(object.matrixWorld);
        b.fromBufferAttribute(position, ib).applyMatrix4(object.matrixWorld);
        c.fromBufferAttribute(position, ic).applyMatrix4(object.matrixWorld);
        const minX = Math.floor((Math.min(a.x, b.x, c.x) - 1e-8) / cellSize);
        const maxX = Math.floor((Math.max(a.x, b.x, c.x) + 1e-8) / cellSize);
        const minZ = Math.floor((Math.min(a.z, b.z, c.z) - 1e-8) / cellSize);
        const maxZ = Math.floor((Math.max(a.z, b.z, c.z) + 1e-8) / cellSize);
        for (let z = minZ; z <= maxZ; z++) for (let x = minX; x <= maxX; x++) {
          const key = `${x}:${z}`;
          let part = local.get(key);
          if (!part) {
            part = { source: object, material: section.material, indices: [] }; local.set(key, part);
            const list = cells.get(key); if (list) list.push(part); else cells.set(key, [part]);
          }
          part.indices.push(ia, ib, ic);
        }
      }
      stats.fullTriangles += (end - start) / 3;
    }
  };
  if (recursive) root.traverse(visit); else visit(root);
  const first = (ray: THREE.Raycaster): THREE.Intersection | undefined => {
    if (disposed) throw new Error('承托查询已释放');
    stats.queries++;
    if (unsupported || Math.abs(ray.ray.direction.x) > 1e-10 || Math.abs(ray.ray.direction.z) > 1e-10)
      return ray.intersectObject(root, recursive)[0];
    const parts = cells.get(`${Math.floor(ray.ray.origin.x / cellSize)}:${Math.floor(ray.ray.origin.z / cellSize)}`);
    const hits: THREE.Intersection[] = [];
    for (const part of parts ?? []) {
      if (!part.source.layers.test(ray.layers)) continue;
      if (!part.proxy) {
        const geometry = new THREE.BufferGeometry();
        for (const [name, attribute] of Object.entries(part.source.geometry.attributes)) geometry.setAttribute(name, attribute);
        geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(part.indices), 1));
        geometry.boundingBox = part.source.geometry.boundingBox;
        geometry.boundingSphere = part.source.geometry.boundingSphere;
        part.proxy = new THREE.Mesh(geometry, part.material);
        part.proxy.matrixWorld.copy(part.source.matrixWorld);
        temporary.push(geometry);
      }
      stats.selectedTriangles += part.indices.length / 3;
      part.proxy.raycast(ray, hits);
    }
    let nearest: THREE.Intersection | undefined;
    for (const hit of hits) if (!nearest || hit.distance < nearest.distance) nearest = hit;
    return nearest;
  };
  return { first, stats, dispose() {
    if (disposed) return; disposed = true;
    for (const geometry of temporary) geometry.dispose();
    temporary.length = 0; cells.clear();
  } };
}
