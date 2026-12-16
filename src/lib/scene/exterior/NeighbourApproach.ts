import * as THREE from 'three';

type GroundHeight = (x: number, z: number) => number;
export interface NeighbourApproachJoin {
  centre: THREE.Vector3;
  tangent: THREE.Vector3;
  halfWidth: number;
}

/** 以原row16双侧顶点读取第二控制点与跨向；原边缘自身不重算。 */
export function readNeighbourApproachJoin(geometry: THREE.BufferGeometry): NeighbourApproachJoin {
  const positions = geometry.getAttribute('position');
  if (positions?.count !== 130 || positions.itemSize !== 3) throw new Error('门廊分叉需要原65行双列雪路');
  const left = new THREE.Vector3().fromBufferAttribute(positions, 32);
  const right = new THREE.Vector3().fromBufferAttribute(positions, 33);
  const centre = left.clone().add(right).multiplyScalar(.5); centre.y = 0;
  const across = right.clone().sub(left); across.y = 0;
  const halfWidth = across.length() / 2;
  if (centre.distanceTo(new THREE.Vector3(11.7, 0, -3.8)) > .00001 || halfWidth < .4 || halfWidth > .48)
    throw new Error('门廊分叉需保留原第二控制点与道路跨向');
  across.normalize();
  return { centre, tangent: new THREE.Vector3(across.z, 0, -across.x), halfWidth };
}

/** 共用原主木屋到溪桥的前段，在原第二控制点恢复近邻雪路。 */
export function createNeighbourApproachCurve(join?: NeighbourApproachJoin) {
  const point = (x: number, z: number) => new THREE.Vector3(x, 0, z);
  const curve = new THREE.CurvePath<THREE.Vector3>();
  curve.add(new THREE.CubicBezierCurve3(point(4.35, 2.4), point(5.6, 2.6), point(7.6, 2.6), point(8.8, 2.4)));
  const end = join?.centre.clone() ?? point(11.7, -3.8);
  const tangent = join?.tangent.clone() ?? new THREE.Vector3(.642912, 0, -.76594).normalize();
  curve.add(new THREE.CubicBezierCurve3(point(8.8, 2.4), point(10, 2.2), end.clone().addScaledVector(tangent, -1), end));
  return curve;
}

/** 只更新原65行双列道路的前16行；原row16接缝、尾段、索引和UV保持。 */
export function refineNeighbourApproachGeometry(geometry: THREE.BufferGeometry, groundHeight: GroundHeight) {
  const positions = geometry.getAttribute('position');
  const join = readNeighbourApproachJoin(geometry), curve = createNeighbourApproachCurve(join);
  for (let row = 0; row < 16; row++) {
    const t = row / 16, point = curve.getPointAt(t), tangent = curve.getTangentAt(t);
    const halfWidth = .34 + Math.sin(t * .25 * Math.PI) * .14;
    for (const side of [-1, 1]) {
      const x = point.x - tangent.z * halfWidth * side, z = point.z + tangent.x * halfWidth * side;
      positions.setXYZ(row * 2 + (side === -1 ? 0 : 1), x, groundHeight(x, z) + .027, z);
    }
  }
  positions.needsUpdate = true;
  geometry.boundingBox = null;
  geometry.boundingSphere = null;
  return geometry;
}
