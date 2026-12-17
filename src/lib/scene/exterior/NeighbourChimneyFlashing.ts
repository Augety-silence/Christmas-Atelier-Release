import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
type Triple = [number, number, number];
let shared: THREE.BufferGeometry | undefined;

/** 金属裙边贴斜屋面，竖直收口伸出雪层；三户共享实体几何及原金属材质。 */
export function addNeighbourChimneyFlashing(root: THREE.Group, metal: THREE.Material) {
  const slope = 1.4 / 2.38;
  const roofY = (x: number) => 4 + x * slope;
  if (!shared) {
    const parts: THREE.BufferGeometry[] = [];
    const add = (size: Triple, x: number, z: number, lift: number) => {
      const g = new THREE.BoxGeometry(...size), p = g.attributes.position;
      // 把剪切烘焙到实体顶点并重新计算法线，避免实例法线假定正交矩阵。
      for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + slope * p.getX(i));
      g.translate(x, roofY(x) + lift, z); g.computeVertexNormals(); parts.push(g);
    };
    for (const side of [-1, 1]) {
      add([.12, .012, .50], -1.2 + side * .275, -.5, .004);
      add([.69, .012, .12], -1.2, -.5 + side * .29, .004);
    }
    for (const side of [-1, 1]) {
      add([.012, .22, .50], -1.2 + side * .225, -.5, .10);
      add([.47, .22, .012], -1.2, -.5 + side * .24, .10);
    }
    const merged = mergeGeometries(parts, false); parts.forEach(g => g.dispose());
    if (!merged) throw new Error('烟囱金属收口几何无法合并');
    merged.name = 'neighbour-sloped-chimney-flashing';
    merged.computeBoundingBox(); merged.computeBoundingSphere(); shared = merged;
  }
  const mesh = new THREE.Mesh(shared, metal); mesh.name = 'neighbour-chimney-flashing';
  mesh.receiveShadow = true; root.add(mesh);
  return { parts: 8, triangles: 96, apronParts: 4, upstandParts: 4, slope };
}
