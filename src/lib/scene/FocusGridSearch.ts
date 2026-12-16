export interface FocusGridSearch {
  columns: number;
  rows: number;
  starts: readonly number[];
  goals: ReadonlySet<number>;
  legal(index: number): boolean;
  straight(from: number, to: number): boolean;
}

export interface FocusGridResult {
  found: number;
  previous: Int32Array;
  expanded: number;
  peakFrontier: number;
  bufferBytes: number;
}

/** 有界八向A*；净空与连续边检查由原导航器提供，每次调用重新搜索。 */
export function searchFocusGrid(options: FocusGridSearch): FocusGridResult | null {
  const { columns, rows, starts, goals, legal, straight } = options;
  const total = columns * rows;
  if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns <= 0 || rows <= 0 ||
      !Number.isSafeInteger(total) || total > 100000 || !starts.length || !goals.size) return null;
  const valid = (index: number) => Number.isInteger(index) && index >= 0 && index < total;
  const destinations = new Set([...goals].filter(valid));
  if (!destinations.size) return null;
  let minColumn = columns, maxColumn = -1, minRow = rows, maxRow = -1;
  for (const index of destinations) {
    const column = index % columns, row = Math.floor(index / columns);
    minColumn = Math.min(minColumn, column); maxColumn = Math.max(maxColumn, column);
    minRow = Math.min(minRow, row); maxRow = Math.max(maxRow, row);
  }
  // 到包含全部终点的矩形的八向距离是乐观下界；不假定矩形内部可通行。
  const heuristic = (index: number) => {
    const column = index % columns, row = Math.floor(index / columns);
    const dx = Math.max(minColumn - column, column - maxColumn, 0);
    const dz = Math.max(minRow - row, row - maxRow, 0);
    return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
  };
  const previous = new Int32Array(total).fill(-2);
  const cost = new Float64Array(total).fill(Infinity);
  const estimate = new Float64Array(total);
  const heap = new Int32Array(total), positions = new Int32Array(total).fill(-1);
  let size = 0, peakFrontier = 0, expanded = 0;
  const less = (a: number, b: number) => {
    const ha = estimate[a], hb = estimate[b], fa = cost[a] + ha, fb = cost[b] + hb;
    return fa < fb || (fa === fb && (ha < hb || (ha === hb && a < b)));
  };
  const swap = (a: number, b: number) => {
    const index = heap[a]; heap[a] = heap[b]; heap[b] = index;
    positions[heap[a]] = a; positions[heap[b]] = b;
  };
  const enqueue = (index: number) => {
    let position = positions[index];
    if (position < 0) {
      estimate[index] = heuristic(index);
      position = size++; heap[position] = index; positions[index] = position;
      peakFrontier = Math.max(peakFrontier, size);
    }
    while (position > 0) {
      const parent = Math.floor((position - 1) / 2);
      if (!less(heap[position], heap[parent])) break;
      swap(position, parent); position = parent;
    }
  };
  const dequeue = () => {
    const index = heap[0]; size--;
    if (size) {
      heap[0] = heap[size]; positions[heap[0]] = 0;
      let position = 0;
      while (true) {
        const left = position * 2 + 1;
        if (left >= size) break;
        const right = left + 1, child = right < size && less(heap[right], heap[left]) ? right : left;
        if (!less(heap[child], heap[position])) break;
        swap(position, child); position = child;
      }
    }
    positions[index] = -2;
    return index;
  };
  for (const index of starts) {
    if (!valid(index) || cost[index] === 0 || !legal(index)) continue;
    previous[index] = -1; cost[index] = 0; enqueue(index);
  }
  let found = -1;
  while (size) {
    const index = dequeue(); expanded++;
    if (destinations.has(index)) { found = index; break; }
    const column = index % columns, row = Math.floor(index / columns);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dz === 0) continue;
      const nextX = column + dx, nextZ = row + dz;
      if (nextX < 0 || nextX >= columns || nextZ < 0 || nextZ >= rows) continue;
      const next = nextZ * columns + nextX;
      const nextCost = cost[index] + (dx && dz ? Math.SQRT2 : 1);
      if (positions[next] === -2 || nextCost >= cost[next] || !legal(next)) continue;
      // 与原BFS相同：斜向不切两侧家具角，随后检查真实连续线段。
      if (dx && dz && (!legal(row * columns + nextX) || !legal(nextZ * columns + column))) continue;
      if (!straight(index, next)) continue;
      previous[next] = index; cost[next] = nextCost; enqueue(next);
    }
  }
  return { found, previous, expanded, peakFrontier,
    bufferBytes: previous.byteLength + cost.byteLength + estimate.byteLength + heap.byteLength + positions.byteLength };
}
