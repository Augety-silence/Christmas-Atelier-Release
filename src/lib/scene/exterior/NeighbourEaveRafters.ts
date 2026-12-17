import * as THREE from 'three';

type Triple = [number, number, number];
type Part = { size: Triple; position: Triple; angle?: number };

/** 露出檐下的椽尾嵌入斜屋面，内端接住墙顶，沿用原窗套实例批次。 */
export function addNeighbourEaveRaftersParts(parts: Part[]) {
  const firstInstance = parts.length, slope = 1.4 / 2.38;
  const tilt = Math.atan(slope), thickness = .15;
  const roofNormal = new THREE.Vector3(slope, 1, 0).normalize();
  const centreX = 2.09;
  const centreY = 3.85 - centreX * slope - (thickness / 2 - .002) / roofNormal.y;
  for (const side of [-1, 1]) for (let index = 0; index < 10; index++) {
    parts.push({ size: [.36, thickness, .085], position: [side * centreX, centreY, -2.04 + index * 4.08 / 9],
      angle: -side * tilt });
  }
  return { firstInstance, parts: 20, triangles: 240, roofEmbed: .002 };
}
