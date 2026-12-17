type Triple = [number, number, number];
type Part = { size: Triple; position: Triple; angle?: number };

/** 窄窗板由三条实体木板组成，墙面和窗套承接金属铰链。 */
export function addNeighbourShutterParts(timber: Part[], trim: Part[], metal: Part[], index: number) {
  const firstTimber = timber.length, firstTrim = trim.length, firstMetal = metal.length;
  const shutters: { x: number; towardsWindow: number }[] = [];
  if (index === 1) return { firstTimber, firstTrim, firstMetal, shutters, extraTriangles: 0 };
  const windowX = index === 0 ? -1.18 : 1.18;
  for (const side of [-1, 1]) {
    const x = windowX + side * .65, towardsWindow = -side;
    shutters.push({ x, towardsWindow });
    // 背面嵌墙2mm，窄缝和厚度在斜视近景中保留真实板材轮廓。
    for (const column of [-1, 0, 1]) timber.push({ size: [.05, 1.02, .055],
      position: [x + column * .053, 1.61, 2.1255] });
    for (const y of [1.25, 1.97]) {
      trim.push({ size: [.166, .04, .020], position: [x, y, 2.160] });
      // 铰链跨过板边，末端进入窗套，后表面嵌入木板1.5mm。
      metal.push({ size: [.095, .028, .020], position: [x + towardsWindow * .058, y, 2.1615] });
    }
    const start: Triple = [x - .059, 1.27, 2.160], end: Triple = [x + .059, 1.95, 2.160];
    trim.push({ size: [Math.hypot(end[0] - start[0], end[1] - start[1]), .022, .020],
      position: [x, 1.61, 2.160], angle: Math.atan2(end[1] - start[1], end[0] - start[0]) });
  }
  // 替换原每片三件平板/横撑；每片增加五件，继续沿用三种原批次。
  return { firstTimber, firstTrim, firstMetal, shutters, extraTriangles: 120 };
}
