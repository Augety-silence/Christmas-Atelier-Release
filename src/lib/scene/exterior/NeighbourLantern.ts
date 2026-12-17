type Triple = [number, number, number];
type Part = { size: Triple; position: Triple; angle?: number };

/** 四角灯框和双坡雨帽追加原金属实例批次；玻璃及暖光沿用原灯芯。 */
export function addNeighbourLanternParts(metal: Part[], index: number) {
  const firstInstance = metal.length, x = index === 1 ? -.54 : .54;
  const add = (size: Triple, position: Triple, angle = 0) => metal.push({ size, position, angle });
  // 背板嵌入木墙4mm，挑架从背板内伸出，吊杆落在雨帽屋脊上。
  add([.073, .315, .036], [x, 1.785, 2.114]);
  add([.025, .027, .20], [x, 1.93, 2.209]);
  for (const y of [1.665, 1.823]) add([.13, .023, .13], [x, y, 2.30]);
  for (const side of [-1, 1]) for (const z of [2.249, 2.351])
    add([.012, .135, .012], [x + side * .051, 1.744, z]);
  add([.016, .074, .017], [x, 1.897, 2.30]);
  // 各坡为封闭薄金属板，低檐搭接上框，屋脊盖条覆盖两坡接缝。
  const halfSpan = .065, rise = .043, slope = Math.atan2(rise, halfSpan);
  for (const side of [-1, 1])
    add([Math.hypot(halfSpan, rise), .008, .152], [x + side * halfSpan / 2, 1.8565, 2.30], -side * slope);
  add([.014, .014, .152], [x, 1.879, 2.30]);
  return { firstInstance, parts: metal.length - firstInstance, x, extraTriangles: 60, posts: 4, roofSlopes: 2 };
}
