import * as THREE from 'three';

type Triple = [number, number, number];
type Part = { size: Triple; position: Triple; angle?: number; pitch?: number };

/** 无花箱窗台的承托木板与双斜撑，追加到原窗套实例批次。 */
export function addNeighbourWindowSillParts(parts: Part[], homeIndex: number) {
  const windowX = homeIndex === 1 ? 1.18 : -1.18, firstInstance = parts.length;
  parts.push({ size: [1.12, .035, .25], position: [windowX, 1.036, 2.23] });
  for (const side of [-1, 1]) {
    const x = windowX + side * .34;
    parts.push({ size: [.032, .12, .10], position: [x, .9585, 2.136] });
    const from = new THREE.Vector3(x, .9185, 2.117), to = new THREE.Vector3(x, 1.0185, 2.323);
    const middle = from.clone().add(to).multiplyScalar(.5);
    parts.push({ size: [.032, from.distanceTo(to), .024], position: middle.toArray() as Triple,
      pitch: Math.atan2(to.z - from.z, to.y - from.y) });
  }
  return { windowX, firstInstance, parts: 5, triangles: 60 };
}
