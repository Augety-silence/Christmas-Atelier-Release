const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), crypto = require('node:crypto'), path = require('node:path');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const reportPath = 'docs/exploration/focus-astar-cross-audit.json';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const oldQueue = `    const previous = new Int32Array(total).fill(-2);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;
    for (const index of starts) {
      previous[index] = -1;
      queue[tail++] = index;
    }
    let found = -1;
    while (head < tail) {
      const index = queue[head++];
      if (goals.has(index)) {
        found = index;
        break;
      }
      const column = index % columns;
      const row = Math.floor(index / columns);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dz === 0) continue;
          const nextX = column + dx;
          const nextZ = row + dz;
          if (nextX < 0 || nextX >= columns || nextZ < 0 || nextZ >= rows)
            continue;
          const next = nextZ * columns + nextX;
          if (previous[next] !== -2 || !legal(next)) continue;
          // 斜向不能切过两侧家具角，随后再做连续线段采样。
          if (
            dx &&
            dz &&
            (!legal(row * columns + nextX) || !legal(nextZ * columns + column))
          )
            continue;
          if (!this.straight(pointAt(index), pointAt(next))) continue;
          previous[next] = index;
          queue[tail++] = next;
        }
      }
    }
    if (found < 0) return null;`;
const newQueue = `    const search = searchFocusGrid({ columns, rows, starts, goals, legal,
      straight: (from, to) => this.straight(pointAt(from), pointAt(to)) });
    if (!search || search.found < 0) return null;
    const { found, previous } = search;`;
const finalReview = `    // 压缩采样相位可能擦过家具角；最终更细复验，必要时沿安全格点绕行。
    if (this.routeClear(compressed)) return compressed;
    return this.routeClear(route) ? route : null;
  }
  private routeClear(route: readonly Point[]) {
    for (let index = 1; index < route.length; index++) {
      const a = route[index - 1], b = route[index];
      const count = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.008));
      for (let step = 0; step <= count; step++) {
        const t = step / count;
        if (!this.safe({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }))
          return false;
      }
    }
    return true;
  }`;
const sourceFiles = ['src/lib/scene/ExhibitFocus.ts', 'src/lib/scene/FocusGridSearch.ts',
  'src/lib/scene/WalkControls.ts', 'src/lib/scene/interior.ts', 'src/lib/scene/home/HomeLayout.ts', 'src/lib/scene/interiorDetails.ts'];
const fingerprints = () => Object.fromEntries(sourceFiles.map(file => [file, hash(fs.readFileSync(file))]));
const percentile = (values, fraction) => [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * fraction) - 1)];
(async () => {
  const sourceBefore = fingerprints(), { load, THREE } = await createSceneLoader();
  const moduleFile = 'src/lib/scene/ExhibitFocus.ts', source = fs.readFileSync(moduleFile, 'utf8');
  assert.equal(source.split(newQueue).length - 1, 1);
  assert.equal(source.split(finalReview).length - 1, 1);
  const oldSource = source.replace("import { searchFocusGrid } from './FocusGridSearch';\n", '').replace(newQueue, oldQueue)
    .replace(finalReview, '    return compressed;\n  }');
  const oldSha = hash(oldSource);
  assert.equal(oldSha, '540ba69426c267b0e8aa745c847e59e5b9ae809dc23bc4a51692a599f0f43c56', '恢复完整旧模块SHA，不能重写基线算法');
  const oldApi = {};
  vm.runInNewContext(ts.transpileModule(oldSource, { compilerOptions: { module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022 } }).outputText, { exports: oldApi,
    require: name => name === 'three' ? THREE : load(path.resolve(path.dirname(moduleFile), `${name}.ts`)) });
  const searchApi = load('src/lib/scene/FocusGridSearch.ts'), actualSearch = searchApi.searchFocusGrid;
  let lastSearch;
  searchApi.searchFocusGrid = options => { const result = actualSearch(options); lastSearch = result ? {
    expanded: result.expanded, peakFrontier: result.peakFrontier, bufferBytes: result.bufferBytes } : null; return result; };
  const Current = load(moduleFile).ExhibitFocus, Prior = oldApi.ExhibitFocus;
  const room = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false });
  await room.readyPromise; room.root.visible = true; room.root.updateMatrixWorld(true);
  const obstacles = [], bounds = { minX: -5.65, maxX: 5.65, minZ: -4.27, maxZ: 5.12 };
  room.root.traverse(object => { if (object.userData.walkObstacle) {
    const box = new THREE.Box3().setFromObject(object); if (!box.isEmpty()) obstacles.push({ minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z });
  } });
  const { canWalkAt, canWalkSafelyAt } = load('src/lib/scene/WalkControls.ts');
  let calls = 0;
  const canWalk = (x, z) => { calls++; return canWalkAt(x, z, true, obstacles, bounds); };
  const camera = new THREE.PerspectiveCamera(65, 1.5, .1, 180);
  const controls = { target: new THREE.Vector3(), enabled: true, update() {} };
  const before = new Prior(camera, controls, canWalk, bounds), after = new Current(camera, controls, canWalk, bounds);
  const desk = room.root.getObjectByName('arc-memory-desk').userData.roomFocus;
  const laptop = room.root.getObjectByName('arc-desk-mac-laptop').userData.roomFocus;
  const routes = [
    { name: '入口休息点→书桌', from: [0, 2.05, 4.4], to: desk.position.toArray() },
    { name: '入口休息点→照片墙', from: [0, 2.05, 4.4], to: [2.2, 1.85, -2.56] },
    { name: '入口休息点→笔记本', from: [0, 2.05, 4.4], to: laptop.position.toArray() },
    { name: '入口休息点→展柜', from: [0, 2.05, 4.4], to: [3.9, 1.45, -1.4] },
    { name: '书架前→书桌', from: [-4.9, 1.7, -3.15], to: desk.position.toArray() },
  ];
  let segmentSamples = 0;
  const auditSegments = (route, label) => {
    for (let i = 1; i < route.length; i++) {
      const count = Math.ceil(route[i - 1].distanceTo(route[i]) / .008);
      for (let sample = 0; sample <= count; sample++) {
        const q = route[i - 1].clone().lerp(route[i], sample / Math.max(1, count));
        assert(canWalkSafelyAt(q.x, q.z, true, obstacles, bounds),
          `每8毫米路径段保留真实人物净空：${label} segment=${i} sample=${sample}/${count} point=${q.toArray()}`); segmentSamples++;
      }
    }
  };
  const measurements = [];
  for (const route of routes) {
    const from = new THREE.Vector3(...route.from), to = new THREE.Vector3(...route.to);
    assert(canWalk(from.x, from.z) && canWalk(to.x, to.z));
    const runs = { old: [], new: [] }, paths = {};
    for (let cycle = 0; cycle < 6; cycle++) for (const [mode, focus] of [['old', before], ['new', after]]) {
      calls = 0; lastSearch = null; const start = performance.now(), result = focus.planPath(from, to), ms = performance.now() - start;
      assert(result && result.length >= 2);
      const record = { cycle, ms, canWalkCalls: calls, points: result.length,
        length: result.slice(1).reduce((sum, q, i) => sum + q.distanceTo(result[i]), 0),
        pathSha256: hash(JSON.stringify(result.map(q => q.toArray()))), search: mode === 'new' ? lastSearch : null };
      runs[mode].push(record); paths[mode] = result;
    }
    for (const mode of ['old', 'new']) {
      assert.equal(new Set(runs[mode].map(run => run.pathSha256)).size, 1, '同输入重复规划稳定');
      auditSegments(paths[mode], `${route.name}/${mode}`); assert.equal(paths[mode][0].x, from.x); assert.equal(paths[mode][0].z, from.z);
      assert.equal(paths[mode].at(-1).x, to.x); assert.equal(paths[mode].at(-1).z, to.z);
    }
    const finalRouteChecks = [], originalReview = after.routeClear;
    after.routeClear = function(points) { const clear = originalReview.call(this, points); finalRouteChecks.push({ points: points.length, clear }); return clear; };
    const checked = after.planPath(from, to); after.routeClear = originalReview;
    assert.equal(hash(JSON.stringify(checked.map(q => q.toArray()))), runs.new[0].pathSha256);
    assert(finalRouteChecks.length > 0 && finalRouteChecks.at(-1).clear);
    const oldP50 = percentile(runs.old.slice(1).map(run => run.ms), .5), newP50 = percentile(runs.new.slice(1).map(run => run.ms), .5);
    measurements.push({ ...route, runs, oldP50Ms: oldP50, newP50Ms: newP50,
      oldP95Ms: percentile(runs.old.slice(1).map(run => run.ms), .95), newP95Ms: percentile(runs.new.slice(1).map(run => run.ms), .95),
      p50Reduction: 1 - newP50 / oldP50, finalRouteChecks,
      gridFallbackUsed: finalRouteChecks.length === 2, oldPath: paths.old.map(q => q.toArray()), newPath: paths.new.map(q => q.toArray()) });
  }
  const failures = [];
  const from = new THREE.Vector3(0, 2.05, 4.4), to = desk.position.clone();
  for (const [name, start, goal] of [
    ['非法起点', new THREE.Vector3(NaN, 1.7, 0), to], ['非法目标', from, new THREE.Vector3(NaN, 1.7, 0)],
    ['越界目标', from, new THREE.Vector3(bounds.maxX + .1, 1.7, 0)],
    ['家具内目标', from, new THREE.Vector3((obstacles[0].minX + obstacles[0].maxX) / 2, 1.7, (obstacles[0].minZ + obstacles[0].maxZ) / 2)],
  ]) { assert.equal(before.planPath(start, goal), null); assert.equal(after.planPath(start, goal), null); failures.push(name); }
  obstacles.push({ minX: bounds.minX, maxX: bounds.maxX, minZ: 0, maxZ: .06 });
  assert.equal(before.planPath(from, to), null); assert.equal(after.planPath(from, to), null); failures.push('整室断路');
  obstacles.pop(); assert(before.planPath(from, to)); assert(after.planPath(from, to));
  const flightChecks = [];
  for (const [mode, Focus] of [['old', Prior], ['new', Current]]) {
    camera.position.copy(from); controls.target.set(0, 1.55, -2.9); controls.enabled = true;
    const focus = new Focus(camera, controls, canWalk, bounds);
    assert.equal(focus.request('desk', to, desk.target), 'moving');
    for (let frame = 0; frame < 180 && focus.busy; frame++) {
      focus.update(1 / 60); assert(canWalkSafelyAt(camera.position.x, camera.position.z, true, obstacles, bounds));
    }
    assert(!focus.busy && controls.enabled && camera.position.distanceTo(to) < 1e-8);
    assert.equal(focus.request('desk', to, desk.target), 'detail');
    focus.clear(); camera.position.copy(from); controls.target.set(0, 1.55, -2.9);
    assert.equal(focus.request('desk', to, desk.target), 'moving'); focus.update(.05); focus.cancel();
    const stopped = camera.position.clone(); focus.update(9); assert(camera.position.equals(stopped) && !focus.busy && controls.enabled);
    camera.position.copy(from); assert.equal(focus.request('desk', to, desk.target), 'moving');
    obstacles.push({ minX: bounds.minX, maxX: bounds.maxX, minZ: 0, maxZ: .06 }); focus.update(9); obstacles.pop();
    assert(!focus.busy && controls.enabled && camera.position.equals(from), '慢帧遇到新障碍取消，不能跳过净空复验');
    flightChecks.push({ mode, arrivedAtExactGoal: true, secondClickDetail: true, cancellationStopsMovement: true, dynamicObstacleStopsSlowFrame: true });
  }
  const sourceAfter = fingerprints(); assert.deepEqual(sourceBefore, sourceAfter);
  const report = { ok: true, sourceBefore, sourceAfter, sameSources: true,
    originalModuleSha256: oldSha, sourceDifference: '导入新有界搜索模块，把原BFS队列/扩展替换为A*；追加最终8mm净空复验，压缩路径失败时回退同样复验的原格点路径。safe/straight/nearby/原0.08m网格/0.02m采样/原压缩算法/更新与中断代码不变；精确移除这两处及导入后，完整旧模块SHA匹配。',
    scope: '当前真实createInterior(loadAssets:false)同20障碍，完整旧模块与真实新模块交替测量；每路线6次/版本，首轮仅热身，5次计入P50/P95。',
    measurements, obstacleCount: obstacles.length, segmentSamples, segmentSamplingMeters: .008,
    allOldAndNewSegmentsLegal: true, allRepeatedPathsStable: true, exactPlanEndpoints: true, failures, flightChecks,
    occupancyCacheAcrossRequests: false, searchMaximumCells: 100000, frontierMaximumEntriesPerCell: 1,
    pathCost: 'cardinal=1，diagonal=√2；目标矩形的octile距离为乐观启发式。',
    preFixRegression: { route: '书架前→书桌', oldBaselinePasses: true, newCompressedFails: true,
      point: [1.0469369369369363, 1.7, -1.54063063063063], segment: 3, sample: '98/111',
      equalEightWayCostAlsoFailed: true, finalFix: '保持原检查与压缩算法；最终8mm净空复验失败时回退已复验格点路径。' },
    searchBufferBytesPerCell: { old: 8, new: 28 }, unchangedOccupancyBytesPerCell: 1,
    limitations: ['Node沙箱CPU不等于Mac前台耗时、GPU或FPS。', 'A*允许改变绕行路线；保留原净空及压缩，但不要求旧新路径顶点相同。',
      '有界堆、cost、positions与每格启发式每次重建，搜索数组由8增至28字节/格；没有跨请求障碍缓存。',
      '最终8mm复验是有限采样，并非对任意障碍形状的连续碰撞证明。压缩失败的安全格点回退会增加路径顶点。',
      '外部资产未加载，未操作浏览器或build。'],
    command: 'node scripts/audit-focus-astar-cross.cjs', scriptSha256: hash(fs.readFileSync(__filename)) };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ok: true, report: reportPath, originalModuleSha256: oldSha,
    measurements: measurements.map(row => ({ name: row.name, oldP50Ms: row.oldP50Ms, newP50Ms: row.newP50Ms,
      oldP95Ms: row.oldP95Ms, newP95Ms: row.newP95Ms, reduction: row.p50Reduction,
      oldCalls: row.runs.old[1].canWalkCalls, newCalls: row.runs.new[1].canWalkCalls, search: row.runs.new[1].search,
      oldLength: row.runs.old[1].length, newLength: row.runs.new[1].length })), segmentSamples, failures, sameSources: true }));
})().catch(error => { console.error(error); process.exitCode = 1; });
