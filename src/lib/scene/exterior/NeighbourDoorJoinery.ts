import * as THREE from 'three';

type Triple = [number, number, number];
type Part = { size: Triple; position: Triple; angle?: number };

/** 门板沿竖向取木纹，三户共用一件几何和已有外墙木材。 */
export function neighbourDoorGeometry(box: THREE.BoxGeometry) {
  const geometry = box.clone(), p = geometry.attributes.position, n = geometry.attributes.normal;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const across = Math.abs(n.getX(i)) > .5 ? p.getZ(i) * .045 : p.getX(i) * .69;
    const along = Math.abs(n.getY(i)) > .5 ? p.getZ(i) * .045 : p.getY(i) * 1.9;
    uv.setXY(i, along / 3.2 + .49, (across + .39) / 3.68);
  }
  geometry.name = 'neighbour-vertical-grain-door';
  return geometry;
}

/** 两块凹入门板由实体边框围住，追加原窗套实例批次。 */
export function addNeighbourDoorJoineryParts(trim: Part[]) {
  const firstInstance = trim.length;
  const add = (size: Triple, position: Triple) => trim.push({ size, position });
  for (const x of [-.31, .31]) add([.07, 1.9, .02], [x, 1.2, 2.1575]);
  for (const [y, height] of [[.285, .07], [1.305, .07], [2.115, .07]])
    add([.55, height, .02], [0, y, 2.1575]);
  const panels = [{ bottom: .32, top: 1.27 }, { bottom: 1.34, top: 2.08 }];
  for (const { bottom, top } of panels) {
    for (const x of [-.265, .265])
      add([.02, top - bottom - .04, .014], [x, (bottom + top) / 2, 2.1585]);
    for (const y of [bottom + .015, top - .015])
      add([.55, .03, .014], [0, y, 2.1585]);
  }
  return { firstInstance, parts: trim.length - firstInstance, triangles: (trim.length - firstInstance) * 12,
    panelFace: 2.1525, frameFace: 2.1675, panels };
}
