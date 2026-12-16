export const PHOTO_PRINT_DEPTH = {
  paperThickness: 0.002,
  back: -0.004,
  picture: 0.006,
  tape: 0.014,
} as const;

export const NATURAL_PHOTO_TAPE = {
  width: 0.2,
  height: 0.055,
  topOffset: 0.02,
} as const;

export type PhotoPrintSize = { width: number; height: number };
type Placement = {
  recordIndex: number;
  index: number;
  x: number;
  y: number;
  z: number;
  rotation: number;
  scale: number;
};
type Rectangle = { x: number; y: number; width: number; height: number };

/** 已有少量照片的印刷副本继续兼容原场景预设。 */
function legacyPhotoCollageLayout(memoryCount: number) {
  const count = Math.max(0, Math.floor(memoryCount));
  if (!count) return [];
  const copies = Math.min(6, Math.ceil(24 / count));
  const total = count * copies;
  const rows = Math.max(2, Math.ceil(total / 6));
  const rowCounts = Array.from(
    { length: rows },
    (_, row) => Math.floor(total / rows) + Number(row < total % rows),
  );
  // 相邻层的照片数不同，错开竖向接缝；纸张不按同一列对齐。
  if (rowCounts[0] > 3) {
    rowCounts[0]--;
    rowCounts[1]++;
  }
  const spacingY = 2.1 / rows;
  let index = 0;
  const layout = rowCounts.flatMap((rowCount, row) => {
    const spacingX = 3.65 / rowCount;
    const baseScale = Math.min(
      (spacingX * 0.9) / 0.79,
      (spacingY * 1.08) / 1.05,
    );
    return Array.from({ length: rowCount }, (_, column) => {
      const printIndex = index++;
      const rotation = Math.sin(printIndex * 2.19 + 0.7) * 0.255;
      const scale =
        baseScale * (0.83 + (0.5 + Math.sin(printIndex * 1.73) * 0.5) * 0.34);
      const halfX =
        (0.43 * Math.abs(Math.cos(rotation)) +
          0.55 * Math.abs(Math.sin(rotation))) *
        scale;
      const halfY =
        (0.55 * Math.abs(Math.cos(rotation)) +
          0.43 * Math.abs(Math.sin(rotation))) *
        scale;
      const rawX =
        0.175 +
        spacingX * (column + 0.5) +
        Math.sin(printIndex * 2.73 + row) * 0.085;
      const rawY =
        3.08 -
        spacingY * row +
        Math.cos(printIndex * 2.41 + column * 0.35) * 0.135;
      return {
        recordIndex: printIndex % count,
        index: printIndex,
        x: Math.max(0.09 + halfX, Math.min(3.91 - halfX, rawX)),
        y: Math.max(1.12 + halfY, Math.min(3.47 - halfY, rawY)),
        z: -3.405,
        rotation,
        scale,
      };
    });
  });
  // 同一张照片的背纸、相纸、图像、胶带占据完整薄层。仅相交的纸件
  // 递增深度秩，既避免后层图片穿过前层纸张，也不让整面墙浮出木框。
  const bounds = layout.map(placement => {
    const c = Math.abs(Math.cos(placement.rotation));
    const s = Math.abs(Math.sin(placement.rotation));
    return {
      halfX: (0.43 * c + 0.55 * s) * placement.scale,
      halfY: (0.55 * c + 0.43 * s) * placement.scale,
    };
  });
  const ranks: number[] = [];
  const step =
    (PHOTO_PRINT_DEPTH.tape - PHOTO_PRINT_DEPTH.back) *
      Math.max(...layout.map(placement => placement.scale)) +
    0.003;
  layout.forEach((placement, index) => {
    let rank = 0;
    for (let previous = 0; previous < index; previous++) {
      if (
        Math.abs(placement.x - layout[previous].x) <
          bounds[index].halfX + bounds[previous].halfX &&
        Math.abs(placement.y - layout[previous].y) <
          bounds[index].halfY + bounds[previous].halfY
      ) {
        rank = Math.max(rank, ranks[previous] + 1);
      }
    }
    ranks.push(rank);
    placement.z += rank * step;
  });
  return layout;
}

/** 相纸、背纸和胶带的实际旋转包围盒；不再把横竖照片都当成大方格。 */
function printBounds(size: PhotoPrintSize, rotation: number) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const add = (width: number, height: number, x: number, y: number, angle: number) => {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const px = x + sx * width / 2 * Math.cos(angle) - sy * height / 2 * Math.sin(angle);
      const py = y + sx * width / 2 * Math.sin(angle) + sy * height / 2 * Math.cos(angle);
      const rx = px * Math.cos(rotation) - py * Math.sin(rotation);
      const ry = px * Math.sin(rotation) + py * Math.cos(rotation);
      minX = Math.min(minX, rx); maxX = Math.max(maxX, rx);
      minY = Math.min(minY, ry); maxY = Math.max(maxY, ry);
    }
  };
  add(size.width, size.height, 0, 0, 0);
  add(size.width + 0.01, size.height + 0.005, 0.022, -0.018, -0.035);
  for (const side of [-1, 1])
    add(NATURAL_PHOTO_TAPE.width, NATURAL_PHOTO_TAPE.height,
      side * size.width * 0.29, size.height / 2 + NATURAL_PHOTO_TAPE.topOffset,
      side === 1 ? 0.17 : -0.13);
  return { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY };
}

function contains(a: Rectangle, b: Rectangle) {
  return b.x >= a.x && b.y >= a.y &&
    b.x + b.width <= a.x + a.width + 1e-8 &&
    b.y + b.height <= a.y + a.height + 1e-8;
}

function splitFreeRectangles(free: Rectangle[], used: Rectangle) {
  const next: Rectangle[] = [];
  for (const rectangle of free) {
    const right = rectangle.x + rectangle.width;
    const bottom = rectangle.y + rectangle.height;
    const usedRight = used.x + used.width;
    const usedBottom = used.y + used.height;
    if (used.x >= right || usedRight <= rectangle.x || used.y >= bottom || usedBottom <= rectangle.y) {
      next.push(rectangle);
      continue;
    }
    if (used.x > rectangle.x) next.push({ ...rectangle, width: used.x - rectangle.x });
    if (usedRight < right) next.push({ ...rectangle, x: usedRight, width: right - usedRight });
    if (used.y > rectangle.y) next.push({ ...rectangle, height: used.y - rectangle.y });
    if (usedBottom < bottom) next.push({ ...rectangle, y: usedBottom, height: bottom - usedBottom });
  }
  return next.filter((rectangle, index) => !next.some((other, j) =>
    index !== j && contains(other, rectangle) && (!contains(rectangle, other) || j < index)));
}

/** 用真实横竖比例填满布面；压缩白边占位，让相纸轻轻叠在一起。 */
export function photoCollageLayout(
  input: number | readonly PhotoPrintSize[],
  options: { reserveStories?: boolean } = {},
): Placement[] {
  if (typeof input === 'number') return legacyPhotoCollageLayout(input);
  const sizes = input;
  if (sizes.length < 24) return legacyPhotoCollageLayout(sizes.length);
  const left = 0.13, top = 3.46, width = 3.74;
  const height = top - (options.reserveStories ? 1.14 : 0.94);
  const gap = 0;
  const items = sizes.map((size, index) => {
    const rotation = Math.sin(index * 2.13 + 0.3) * 0.065;
    const variation = 0.94 + (Math.sin(index * 1.93) * 0.5 + 0.5) * 0.12;
    const bounds = printBounds(size, rotation);
    return { index, rotation, variation, bounds };
  });
  const orders = [
    [...items].sort((a, b) => b.bounds.width * b.bounds.height - a.bounds.width * a.bounds.height),
    [...items].sort((a, b) => b.bounds.height - a.bounds.height || b.bounds.width - a.bounds.width),
    [...items].sort((a, b) => Math.max(b.bounds.width, b.bounds.height) - Math.max(a.bounds.width, a.bounds.height)),
    [...items].sort((a, b) => b.bounds.width - a.bounds.width || b.bounds.height - a.bounds.height),
    [...items].sort((a, b) => b.bounds.width / b.bounds.height - a.bounds.width / a.bounds.height),
    [...items].sort((a, b) => a.bounds.width / a.bounds.height - b.bounds.width / b.bounds.height),
  ];
  const pack = (scale: number, order: typeof items, strategy: number) => {
    let free: Rectangle[] = [{ x: 0, y: 0, width: width + gap, height: height + gap }];
    const placements: Placement[] = [];
    for (const item of order) {
      const localScale = scale * item.variation;
      // 压缩的部分来自白边和背纸，图像本身仍保持完整原生比例。
      const overlapX = Math.min(0.07, item.bounds.width * 0.13) * localScale;
      const overlapY = Math.min(0.10, item.bounds.height * 0.15) * localScale;
      const w = item.bounds.width * localScale - overlapX + gap;
      const h = item.bounds.height * localScale - overlapY + gap;
      let chosen: Rectangle | undefined;
      let best = Infinity;
      for (const rectangle of free) {
        if (w > rectangle.width + 1e-8 || h > rectangle.height + 1e-8) continue;
        const remainingX = rectangle.width - w;
        const remainingY = rectangle.height - h;
        const score = strategy === 0
          ? Math.min(remainingX, remainingY) * 100 + Math.max(remainingX, remainingY) + rectangle.y * 0.001
          : strategy === 1
            ? rectangle.y * 100 + rectangle.x + Math.min(remainingX, remainingY) * 0.001
            : rectangle.width * rectangle.height - w * h + rectangle.y * 0.001;
        if (score < best) { best = score; chosen = { x: rectangle.x, y: rectangle.y, width: w, height: h }; }
      }
      if (!chosen) return null;
      placements.push({ recordIndex: item.index, index: item.index,
        x: left + chosen.x - item.bounds.minX * localScale - overlapX / 2,
        y: top - chosen.y - item.bounds.maxY * localScale + overlapY / 2,
        z: -3.405, rotation: item.rotation, scale: localScale });
      free = splitFreeRectangles(free, chosen);
    }
    return { placements: placements.sort((a, b) => a.index - b.index),
      largestHole: Math.max(0, ...free.map(rectangle => rectangle.width * rectangle.height)) };
  };
  let low = 0, high = 0.9;
  let result: Placement[] = [];
  for (let iteration = 0; iteration < 15; iteration++) {
    const scale = (low + high) / 2;
    let candidate: ReturnType<typeof pack> = null;
    for (const order of orders) {
      for (const strategy of [0, 1, 2]) {
        candidate = pack(scale, order, strategy);
        if (candidate) break;
      }
      if (candidate) break;
    }
    if (candidate) { low = scale; result = candidate.placements; }
    else high = scale;
  }
  // 最大尺寸常在局部留下孤立空洞；在近似同等照片面积下，优先让空白均匀分散。
  let bestHole = Infinity;
  for (const fraction of [1, 0.996, 0.992, 0.984, 0.976, 0.968, 0.96]) {
    const scale = low * fraction;
    for (const order of orders) for (const strategy of [0, 1, 2]) {
      const candidate = pack(scale, order, strategy);
      if (!candidate) continue;
      const score = candidate.largestHole + (1 - (scale / low) ** 2) * width * height * 0.08;
      if (score < bestHole) { bestHole = score; result = candidate.placements; }
    }
  }
  // 把装箱留下的集中空白拆成细小呼吸间距。只在已有空闲空间内平移，
  // 保持压缩后的白边占位不相交，照片尺寸、顺序和图像比例都保持不变。
  const footprints = result.map(placement => {
    const bounds = items[placement.index].bounds;
    const overlapX = Math.min(0.07, bounds.width * 0.13) * placement.scale;
    const overlapY = Math.min(0.10, bounds.height * 0.15) * placement.scale;
    return { x: placement.x + bounds.minX * placement.scale + overlapX / 2 - left,
      y: placement.y + bounds.minY * placement.scale + overlapY / 2 - (top - height),
      width: bounds.width * placement.scale - overlapX,
      height: bounds.height * placement.scale - overlapY };
  });
  // 相纸轮廓不随平移改变，缓存采样参数，避免候选位置重复计算三角函数。
  const sampling = result.map(placement => {
    const item = items[placement.index], size = sizes[placement.index];
    const halfWidth = size.width * placement.scale / 2, halfHeight = size.height * placement.scale / 2;
    const c = Math.cos(placement.rotation), s = Math.sin(placement.rotation);
    return { halfWidth, halfHeight, c, s,
      offsetX: -item.bounds.minX * placement.scale - Math.min(0.07, item.bounds.width * 0.13) * placement.scale / 2,
      offsetY: -item.bounds.minY * placement.scale - Math.min(0.10, item.bounds.height * 0.15) * placement.scale / 2,
      halfX: halfWidth * Math.abs(c) + halfHeight * Math.abs(s),
      halfY: halfWidth * Math.abs(s) + halfHeight * Math.abs(c) };
  });
  const emptyScore = (rectangles: Rectangle[]) => {
    const columns = 80, rows = 54;
    const filled = new Uint8Array(columns * rows);
    rectangles.forEach((rectangle, index) => {
      const { halfWidth, halfHeight, c, s, offsetX, offsetY, halfX, halfY } = sampling[index];
      const cx = rectangle.x + offsetX, cy = rectangle.y + offsetY;
      const minColumn = Math.max(0, Math.ceil((cx - halfX) / width * columns - 0.5));
      const maxColumn = Math.min(columns - 1, Math.floor((cx + halfX) / width * columns - 0.5));
      const minRow = Math.max(0, Math.ceil((cy - halfY) / height * rows - 0.5));
      const maxRow = Math.min(rows - 1, Math.floor((cy + halfY) / height * rows - 0.5));
      for (let row = minRow; row <= maxRow; row++) for (let column = minColumn; column <= maxColumn; column++) {
        const dx = (column + 0.5) * width / columns - cx;
        const dy = (row + 0.5) * height / rows - cy;
        if (Math.abs(dx * c + dy * s) <= halfWidth && Math.abs(-dx * s + dy * c) <= halfHeight)
          filled[row * columns + column] = 1;
      }
    });
    const histogram = new Uint8Array(columns);
    let largest = 0, concentration = 0;
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++)
        histogram[column] = filled[row * columns + column] ? 0 : histogram[column] + 1;
      const stack: number[] = [];
      for (let column = 0; column <= columns; column++) {
        const current = column < columns ? histogram[column] : 0;
        while (stack.length && histogram[stack[stack.length - 1]] > current) {
          const h = histogram[stack.pop()!];
          const w = column - (stack.length ? stack[stack.length - 1] + 1 : 0);
          const area = h * w;
          largest = Math.max(largest, area);
          concentration += area * area;
        }
        stack.push(column);
      }
    }
    return largest + concentration / (columns * rows) * 0.025;
  };
  let empty = emptyScore(footprints);
  for (let pass = 0; pass < 12; pass++) {
    let improvement: { index: number; axis: 'x' | 'y'; delta: number; score: number } | undefined;
    footprints.forEach((rectangle, index) => {
      for (const axis of ['x', 'y'] as const) {
        const extent = axis === 'x' ? 'width' : 'height';
        const otherAxis = axis === 'x' ? 'y' : 'x';
        const otherExtent = axis === 'x' ? 'height' : 'width';
        let before = -rectangle[axis];
        let after = (axis === 'x' ? width : height) - rectangle[axis] - rectangle[extent];
        footprints.forEach((other, j) => {
          if (index === j || rectangle[otherAxis] >= other[otherAxis] + other[otherExtent] - 1e-8 ||
            other[otherAxis] >= rectangle[otherAxis] + rectangle[otherExtent] - 1e-8) return;
          if (other[axis] + other[extent] <= rectangle[axis] + 1e-8)
            before = Math.max(before, other[axis] + other[extent] - rectangle[axis]);
          if (other[axis] >= rectangle[axis] + rectangle[extent] - 1e-8)
            after = Math.min(after, other[axis] - rectangle[axis] - rectangle[extent]);
        });
        for (const travel of [before, after]) for (const fraction of [0.5, 1]) {
          const delta = travel * fraction;
          if (Math.abs(delta) < 0.008) continue;
          const moved = footprints.map((item, j) => j === index ? { ...item, [axis]: item[axis] + delta } : item);
          const score = emptyScore(moved);
          if (score < (improvement?.score ?? empty) - 1e-7) improvement = { index, axis, delta, score };
        }
      }
    });
    if (!improvement) break;
    const move: { index: number; axis: 'x' | 'y'; delta: number; score: number } = improvement;
    footprints[move.index][move.axis] += move.delta;
    result[move.index][move.axis] += move.delta;
    empty = move.score;
  }
  // 对相交纸件做图着色，整套相纸/图片/胶带共享薄层。仅相交的
  // 纸件需要不同层，不把 50 张照片按编号积成一摞厚板。
  const rectangles = result.map(placement => {
    const bounds = items[placement.index].bounds;
    return { x: placement.x + bounds.minX * placement.scale,
      y: placement.y + bounds.minY * placement.scale,
      width: bounds.width * placement.scale, height: bounds.height * placement.scale };
  });
  const intersects = (a: Rectangle, b: Rectangle) =>
    a.x < b.x + b.width - 1e-8 && a.x + a.width > b.x + 1e-8 &&
    a.y < b.y + b.height - 1e-8 && a.y + a.height > b.y + 1e-8;
  const neighbours = rectangles.map((rectangle, i) => rectangles.flatMap((other, j) =>
    i !== j && intersects(rectangle, other) ? [j] : []));
  const ranks = Array.from({ length: result.length }, () => -1);
  const order = result.map((_, i) => i).sort((a, b) => neighbours[b].length - neighbours[a].length || a - b);
  for (const index of order) {
    const occupied = new Set(neighbours[index].map(j => ranks[j]));
    let rank = 0;
    while (occupied.has(rank)) rank++;
    ranks[index] = rank;
  }
  const step = (PHOTO_PRINT_DEPTH.tape - PHOTO_PRINT_DEPTH.back) *
    Math.max(0, ...result.map(placement => placement.scale)) + 0.003;
  result.forEach((placement, index) => { placement.z += ranks[index] * step; });
  return result;
}
