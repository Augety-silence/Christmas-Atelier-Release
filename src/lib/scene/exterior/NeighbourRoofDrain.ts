import * as THREE from 'three';

type Triple = [number, number, number];
type Part = { size: Triple; position: Triple; angle?: number; pitch?: number };

/** 屋檐浅U槽、挂架与方形落水管，追加原金属实例批次。 */
export function addNeighbourRoofDrainParts(parts: Part[]) {
  const firstInstance = parts.length;
  const gutters: { side: number; firstInstance: number; pipeInstance: number }[] = [];
  const box = (size: Triple, position: Triple, angle = 0) => parts.push({ size, position, angle });
  const link = (from: Triple, to: Triple) => {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const direction = b.clone().sub(a);
    box([.06, direction.length(), .06], a.add(b).multiplyScalar(.5).toArray() as Triple,
      Math.atan2(-direction.x, direction.y));
  };
  for (const side of [-1, 1]) {
    const start = parts.length;
    box([.20, .012, 4.86], [side * 2.40, 2.383, 0]);
    for (const edge of [-1, 1]) box([.012, .089, 4.86], [side * 2.40 + edge * .094, 2.4335, 0]);
    for (const end of [-1, 1]) box([.188, .089, .012], [side * 2.40, 2.4335, end * 2.424]);
    for (const z of [-1.95, 0, 1.95]) {
      box([.032, .036, .038], [side * 2.12, 2.4445, z]);
      box([.31, .012, .038], [side * 2.26, 2.4215, z]);
    }
    const pipeInstance = parts.length;
    box([.06, .16, .06], [side * 2.40, 2.297, -1.95]);
    link([side * 2.40, 2.217, -1.95], [side * 2.17, 2.04, -1.95]);
    box([.06, 1.61, .06], [side * 2.17, 1.235, -1.95]);
    link([side * 2.17, .43, -1.95], [side * 2.35, .31, -1.95]);
    for (const y of [.64, 1.96]) {
      box([.084, .038, .05], [side * 2.122, y, -1.95]);
      for (const edge of [-1, 1]) {
        box([.009, .023, .076], [side * 2.17 + edge * .0335, y, -1.95]);
        box([.058, .023, .009], [side * 2.17, y, -1.95 + edge * .0335]);
      }
    }
    gutters.push({ side, firstInstance: start, pipeInstance });
  }
  return { firstInstance, parts: parts.length - firstInstance, triangles: (parts.length - firstInstance) * 12, gutters };
}
