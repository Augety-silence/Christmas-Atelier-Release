const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load } = await createSceneLoader();
  const { searchFocusGrid } = load('src/lib/scene/FocusGridSearch.ts');
  // 独立Dijkstra对照：小地图直接排序开放集，不复用生产堆或启发式。
  const oracle = options => {
    const { columns, rows, starts, goals, legal, straight } = options, distances = new Map(), open = [], closed = new Set();
    for (const start of starts) if (legal(start) && !distances.has(start)) { distances.set(start, 0); open.push(start); }
    while (open.length) {
      open.sort((a, b) => distances.get(a) - distances.get(b)); const current = open.shift();
      if (closed.has(current)) continue; closed.add(current);
      if (goals.has(current)) return distances.get(current);
      const x = current % columns, z = Math.floor(current / columns);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, nz = z + dz;
        if ((!dx && !dz) || nx < 0 || nx >= columns || nz < 0 || nz >= rows) continue;
        const next = nz * columns + nx;
        if (!legal(next) || (dx && dz && (!legal(z * columns + nx) || !legal(nz * columns + x))) || !straight(current, next)) continue;
        const distance = distances.get(current) + (dx && dz ? Math.SQRT2 : 1);
        if (distance < (distances.get(next) ?? Infinity)) { distances.set(next, distance); open.push(next); }
      }
    }
    return Infinity;
  };
  let seed = 2741, maps = 0, reachable = 0;
  const random = () => { seed = Math.imul(seed, 1664525) + 1013904223 >>> 0; return seed / 2 ** 32; };
  for (let sample = 0; sample < 64; sample++) {
    const columns = 7 + sample % 3, rows = 8, total = columns * rows;
    const blocked = new Set(Array.from({ length: total }, (_, i) => i).filter(() => random() < .26));
    const starts = [0, columns - 1], goals = new Set([total - 1, total - columns]);
    for (const index of [...starts, ...goals]) blocked.delete(index);
    const forbidden = new Set();
    for (let i = 0; i < total - 1; i++) if (random() < .04) forbidden.add(`${i}:${i + 1}`);
    const options = { columns, rows, starts, goals, legal: index => !blocked.has(index),
      straight: (a, b) => !forbidden.has(`${Math.min(a, b)}:${Math.max(a, b)}`) };
    const result = searchFocusGrid(options), expected = oracle(options); maps++;
    assert(result.expanded <= total && result.peakFrontier <= total);
    assert.equal(result.bufferBytes, total * 28);
    if (!Number.isFinite(expected)) { assert.equal(result.found, -1); continue; }
    reachable++; assert(goals.has(result.found));
    let distance = 0, current = result.found; const visited = new Set();
    while (result.previous[current] >= 0) {
      assert(!visited.has(current)); visited.add(current);
      const prior = result.previous[current], dx = current % columns - prior % columns,
        dz = Math.floor(current / columns) - Math.floor(prior / columns);
      assert(Math.abs(dx) <= 1 && Math.abs(dz) <= 1 && (dx || dz));
      assert(options.legal(prior) && options.legal(current) && options.straight(prior, current));
      if (dx && dz) assert(options.legal(Math.floor(prior / columns) * columns + current % columns)
        && options.legal(Math.floor(current / columns) * columns + prior % columns));
      distance += dx && dz ? Math.SQRT2 : 1; current = prior;
    }
    assert(starts.includes(current)); assert(Math.abs(distance - expected) < 1e-10, '实际路线代价匹配独立Dijkstra最短距离');
  }
  const blocked = new Set(), options = { columns: 6, rows: 6, starts: [0], goals: new Set([35]),
    legal: index => !blocked.has(index), straight: () => true };
  assert(searchFocusGrid(options).found >= 0);
  for (let z = 0; z < 6; z++) blocked.add(z * 6 + 3);
  assert.equal(searchFocusGrid(options).found, -1, '新增整列障碍立即使新规划失效，无跨调用occupancy缓存');
  blocked.clear(); assert(searchFocusGrid(options).found >= 0);
  assert.equal(searchFocusGrid({ ...options, columns: 100001, rows: 1 }), null);
  assert.equal(searchFocusGrid({ ...options, columns: NaN }), null);
  assert.equal(searchFocusGrid({ ...options, starts: [] }), null);
  console.log(JSON.stringify({ ok: true, maps, reachable, independentDijkstraOptimal: true,
    allReturnedSegmentsLegal: true, boundedFrontierAndExpansion: true, dynamicObstacleReplanned: true }));
})().catch(error => { console.error(error); process.exitCode = 1; });
