type Triple = [number, number, number];
type Part = { size: Triple; position: Triple };

/** 侧墙黄铜信箱留出真实投信口，板件和锁孔沿用原金属与暗色实例批次。 */
export function addNeighbourPostboxParts(metal: Part[], seam: Part[]) {
  const firstMetal = metal.length, firstSeam = seam.length;
  const add = (size: Triple, position: Triple) => metal.push({ size, position });
  add([.012, .26, .34], [2.081, 1.25, 1.44]); // 墙面背板
  add([.11, .010, .34], [2.133, 1.115, 1.44]); // 底板
  for (const side of [-1, 1])
    add([.11, .26, .012], [2.133, 1.25, 1.44 + side * .164]);
  add([.012, .224, .34], [2.187, 1.232, 1.44]); // 正面下板
  add([.012, .014, .34], [2.187, 1.375, 1.44]); // 上沿，留24毫米投信口
  add([.134, .020, .36], [2.134, 1.39, 1.44]); // 防雨顶盖
  add([.008, .026, .025], [2.196, 1.25, 1.44]); // 锁座嵌入前板
  seam.push({ size: [.002, .012, .005], position: [2.2005, 1.25, 1.44] });
  return { firstMetal, metalParts: metal.length - firstMetal, firstSeam, seamParts: seam.length - firstSeam,
    triangles: 108, slotY: [1.344, 1.368], centerZ: 1.44 };
}
