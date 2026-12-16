import * as THREE from 'three';

type Point = { x: number; y: number; z: number };
type Node = { x: number; z: number; mt: number; mb: number; pt: number; pb: number };
type Layer = 'main' | 'porch';
type Height = 'mt' | 'mb' | 'pt' | 'pb';
const pitch = 1.5 / 2.55, porchSlope = .28 / 1.04;
const porchCos = Math.cos(Math.atan(porchSlope));
const porchSin = Math.sin(Math.atan(porchSlope));
// 主木顶外缘为±3.05/±2.75；雪壳外挑7mm，让外封面不再与木侧面共面。
const MAIN_X = 3.057, MAIN_Z = 2.757, PORCH_X = 2.91;
const PORCH_Z0 = 2.87 + .0695 * porchSin - .66 * porchCos - .0225 * porchSin;
const PORCH_Z1 = 2.87 + .0695 * porchSin + .66 * porchCos + .0225 * porchSin;
const QUANTIZATION = 1e-6;
const smooth = (a: number, b: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const edgeDrop = (distance: number, radius: number, depth: number) => {
  const q = THREE.MathUtils.clamp(distance / radius, 0, 1);
  return depth * (1 - Math.sqrt(Math.max(0, 1 - (1 - q) ** 2)));
};

/** 连续高度场只描述每个真实薄壳；中央两层之间的空气不能填成实心。 */
export function chaletSnowShellHeights(x: number, z: number) {
  const roundedRidge = Math.sqrt(x * x + .08 * .08);
  const drift = .042 + .009 * Math.cos(z * .75 + x * .17) + .003 * Math.sin(x * .9 - z * .35);
  const baseMain = 4.72 - roundedRidge * pitch + drift;
  const porchPlaneTop = 2.87 - (z - 2.87) * porchSlope + .092 / porchCos + .008;
  // 约60cm宽肩部沿门廊后缘渐入；越过门廊外侧仍延续到主檐，避免独立小雪块。
  const d = porchPlaneTop - baseMain;
  const positive = .5 * (d + Math.sqrt(d * d + .055 * .055));
  // 门廊真实木顶止于±2.875。覆盖其雪壳保持到±2.91，再向外檐渐降，
  // 避免把门廊高度维持到主檐而产生整条平直厚侧带。
  const edgeTaper = 1 - smooth(PORCH_X + .004, MAIN_X, Math.abs(x));
  const shoulder = smooth(1.60, PORCH_Z0 + .12, z) * positive * edgeTaper;
  const mainDistance = Math.min(MAIN_X - Math.abs(x), MAIN_Z - Math.abs(z));
  const porchDistance = Math.min(PORCH_X - Math.abs(x), z - PORCH_Z0, PORCH_Z1 - z);
  return {
    mt: baseMain + shoulder - edgeDrop(mainDistance, .10, .020),
    // 外缘底面只升到真实主木顶上表面下3mm，仍接触支承，减少可见长侧带。
    mb: 4.64 - Math.abs(x) * pitch + .027 * (1 - smooth(0, .10, mainDistance)),
    pt: porchPlaneTop - edgeDrop(porchDistance, .075, .010),
    pb: 2.87 - (z - 2.87) * porchSlope + .047 / porchCos,
  };
}

function coordinates(start: number, end: number, critical: number[], spacing: number) {
  const all = [start, end, ...critical.filter(x => x > start && x < end)];
  const segments = Math.ceil((end - start) / spacing);
  for (let i = 1; i < segments; i++) all.push(start + (end - start) * i / segments);
  return [...new Set(all.map(x => Math.round(x * 1e8) / 1e8))].sort((a, b) => a - b);
}

function clip(polygon: Point[], distance: (p: Point) => number): Point[] {
  const output: Point[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const da = distance(a), db = distance(b);
    if (da >= -1e-10) output.push(a);
    if ((da < -1e-10) !== (db < -1e-10)) {
      const t = da / (da - db);
      output.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  return output;
}

/**
 * 解析薄壳并集：共享三角网内裁除另一壳内部的面，只创建外边界。
 * 不继承旧的304/8882体素分块内面；主屋与门廊各自的底面重建，中央空气保留。
 */
export function createChaletSnowShellCandidate(source: THREE.BufferGeometry) {
  if (source.userData.chaletSnowShellCandidate) throw new Error('完整雪壳候选不能重复安装。');
  const sourcePosition = source.getAttribute('position');
  if (!sourcePosition || sourcePosition.itemSize !== 3) throw new Error('原雪盖缺少三维位置。');
  const sourceCount = source.index?.count ?? sourcePosition.count;
  if (sourceCount % 3) throw new Error('原雪盖三角形不完整。');
  const xCritical = [0, .04, .08, .16, 2.40, 2.55, 2.65, 2.75, 2.825, 2.875, 2.895, PORCH_X, 2.935, 2.965, 2.985, 3.015, 3.04, 3.05];
  const xs = coordinates(-MAIN_X, MAIN_X, xCritical.flatMap(x => x === 0 ? [0] : [-x, x]), .30);
  const zs = coordinates(-MAIN_Z, PORCH_Z1, [-2.75, -2.74, -2.725, -2.70, -2.685, 1.60, 1.80, 2.0, 2.15,
    PORCH_Z0, PORCH_Z0 + .01, PORCH_Z0 + .03, PORCH_Z0 + .05, 2.40, 2.55, 2.65, 2.685, 2.70, 2.725, 2.74, 2.75, MAIN_Z,
    2.90, 3.10, 3.30, PORCH_Z1 - .05, PORCH_Z1 - .03, PORCH_Z1 - .01], .30);
  const nodes = xs.map(x => zs.map(z => ({ x, z, ...chaletSnowShellHeights(x, z) })));
  const positions: number[] = [], indices: number[] = [], vertexMap = new Map<string, number>();
  const tags: Array<{ layer: Layer; surface: 'top' | 'bottom' | 'wall' }> = [];
  let clippedSurfaces = 0, removedInteriorSurfaces = 0, skippedDegenerateTriangles = 0;
  const snap = (x: number) => Math.round(x / QUANTIZATION) * QUANTIZATION;
  const vertex = (p: Point) => {
    const xyz = [snap(p.x), snap(p.y), snap(p.z)], key = xyz.join(',');
    const old = vertexMap.get(key); if (old !== undefined) return old;
    const id = positions.length / 3; positions.push(...xyz); vertexMap.set(key, id); return id;
  };
  const emit = (polygon: Point[], layer: Layer, surface: 'top' | 'bottom' | 'wall') => {
    if (polygon.length < 3) return;
    for (let i = 1; i + 1 < polygon.length; i++) {
      const a = vertex(polygon[0]), b = vertex(polygon[i]), c = vertex(polygon[i + 1]);
      const pa = new THREE.Vector3(...positions.slice(a * 3, a * 3 + 3));
      const pb = new THREE.Vector3(...positions.slice(b * 3, b * 3 + 3));
      const pc = new THREE.Vector3(...positions.slice(c * 3, c * 3 + 3));
      if (new THREE.Triangle(pa, pb, pc).getArea() < 1e-11) { skippedDegenerateTriangles++; continue; }
      indices.push(a, b, c); tags.push({ layer, surface });
    }
  };
  const at = (n: Node, height: Height): Point => ({ x: n.x, y: n[height], z: n.z });
  const plane = (triangle: Node[], height: Height) => {
    const [a, b, c] = triangle;
    const den = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
    const dx = ((b[height] - a[height]) * (c.z - a.z) - (c[height] - a[height]) * (b.z - a.z)) / den;
    const dz = ((b.x - a.x) * (c[height] - a[height]) - (c.x - a.x) * (b[height] - a[height])) / den;
    return (p: Point) => a[height] + dx * (p.x - a.x) + dz * (p.z - a.z);
  };
  const visible = (polygon: Point[], layer: Layer, surface: 'top' | 'bottom' | 'wall',
    otherTop?: (p: Point) => number, otherBottom?: (p: Point) => number) => {
    if (!otherTop || !otherBottom) { emit(polygon, layer, surface); return; }
    const above = clip(polygon, p => p.y - otherTop(p));
    const below = clip(polygon, p => otherBottom(p) - p.y);
    if (above.length < 3 && below.length < 3) removedInteriorSurfaces++;
    else if (above.length !== polygon.length || below.length !== polygon.length) clippedSurfaces++;
    emit(above, layer, surface); emit(below, layer, surface);
  };
  for (let xi = 0; xi + 1 < xs.length; xi++) for (let zi = 0; zi + 1 < zs.length; zi++) {
    const xm = (xs[xi] + xs[xi + 1]) / 2, zm = (zs[zi] + zs[zi + 1]) / 2;
    const hasMain = zm < MAIN_Z, hasPorch = Math.abs(xm) < PORCH_X && zm > PORCH_Z0;
    if (!hasMain && !hasPorch) continue;
    const a = nodes[xi][zi], b = nodes[xi + 1][zi], c = nodes[xi + 1][zi + 1], d = nodes[xi][zi + 1];
    for (const triangle of [[a, b, c], [a, c, d]]) for (const layer of ['main', 'porch'] as const) {
      if (!(layer === 'main' ? hasMain : hasPorch)) continue;
      const top: Height = layer === 'main' ? 'mt' : 'pt', bottom: Height = layer === 'main' ? 'mb' : 'pb';
      const other = layer === 'main' ? hasPorch : hasMain;
      const ot = other ? plane(triangle, layer === 'main' ? 'pt' : 'mt') : undefined;
      const ob = other ? plane(triangle, layer === 'main' ? 'pb' : 'mb') : undefined;
      visible([at(triangle[0], top), at(triangle[2], top), at(triangle[1], top)], layer, 'top', ot, ob);
      visible(triangle.map(n => at(n, bottom)), layer, 'bottom', ot, ob);
    }
    // 仅真实平面域外缘建墙；网格内边从不创建封墙。
    const edges: Array<[Node, Node, boolean, boolean]> = [
      [a, b, Math.abs(zs[zi] + MAIN_Z) < 1e-7, Math.abs(zs[zi] - PORCH_Z0) < 1e-7],
      [b, c, Math.abs(xs[xi + 1] - MAIN_X) < 1e-7, Math.abs(xs[xi + 1] - PORCH_X) < 1e-7],
      [c, d, Math.abs(zs[zi + 1] - MAIN_Z) < 1e-7, Math.abs(zs[zi + 1] - PORCH_Z1) < 1e-7],
      [d, a, Math.abs(xs[xi] + MAIN_X) < 1e-7, Math.abs(xs[xi] + PORCH_X) < 1e-7],
    ];
    for (const [u, v, mainBoundary, porchBoundary] of edges) for (const layer of ['main', 'porch'] as const) {
      if (!(layer === 'main' ? hasMain && mainBoundary : hasPorch && porchBoundary)) continue;
      const top: Height = layer === 'main' ? 'mt' : 'pt', bottom: Height = layer === 'main' ? 'mb' : 'pb';
      const other = layer === 'main' ? hasPorch : hasMain;
      const heightAlongEdge = (h: Height) => (p: Point) => {
        const dx = v.x - u.x, dz = v.z - u.z;
        const t = ((p.x - u.x) * dx + (p.z - u.z) * dz) / (dx * dx + dz * dz);
        return u[h] + (v[h] - u[h]) * t;
      };
      visible([at(u, top), at(v, top), at(v, bottom), at(u, bottom)], layer, 'wall',
        other ? heightAlongEdge(layer === 'main' ? 'pt' : 'mt') : undefined,
        other ? heightAlongEdge(layer === 'main' ? 'pb' : 'mb') : undefined);
    }
  }
  // 域边界墙与另一壳上下表面的裁线，会把同一直边分成不同段。
  // 统一所有已存在的共线交点，消除T接头；不增加封面或隐藏原内部面。
  let repairedBoundaryTriangles = 0;
  for (let pass = 0; pass < 4; pass++) {
    const counts = new Map<string, number>();
    for (let i = 0; i < indices.length; i += 3) for (let j = 0; j < 3; j++) {
      const a = indices[i + j], b = indices[i + (j + 1) % 3], key = a < b ? a + ':' + b : b + ':' + a;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const hanging = new Set([...counts.entries()].filter(([, count]) => count === 1).map(([key]) => key));
    if (!hanging.size) break;
    const used = [...new Set(indices)], output: number[] = [], outputTags: typeof tags = [];
    let changed = 0;
    const point = (id: number) => new THREE.Vector3(...positions.slice(id * 3, id * 3 + 3));
    for (let i = 0; i < indices.length; i += 3) {
      const face = indices.slice(i, i + 3), boundary: number[] = [];
      for (let j = 0; j < 3; j++) {
        const a = face[j], b = face[(j + 1) % 3], key = a < b ? a + ':' + b : b + ':' + a;
        boundary.push(a); if (!hanging.has(key)) continue;
        const start = point(a), direction = point(b).sub(start), length = direction.lengthSq();
        const interior = used.filter(id => id !== a && id !== b).map(id => {
          const p = point(id), t = p.clone().sub(start).dot(direction) / length;
          return { id, t, distance: p.distanceTo(start.clone().addScaledVector(direction, t)) };
        }).filter(p => p.t > 1e-7 && p.t < 1 - 1e-7 && p.distance <= 1.5e-6).sort((a, b) => a.t - b.t);
        boundary.push(...interior.map(p => p.id));
      }
      if (boundary.length === 3) { output.push(...face); outputTags.push(tags[i / 3]); continue; }
      const center = point(face[0]).add(point(face[1])).add(point(face[2])).multiplyScalar(1 / 3);
      const middle = vertex(center);
      for (let j = 0; j < boundary.length; j++) {
        output.push(middle, boundary[j], boundary[(j + 1) % boundary.length]); outputTags.push(tags[i / 3]);
      }
      changed++;
    }
    indices.length = 0; indices.push(...output); tags.length = 0; tags.push(...outputTags);
    repairedBoundaryTriangles += changed;
    if (!changed) break;
  }
  const geometry = new THREE.BufferGeometry();
  try {
    geometry.name = 'chalet-continuous-closed-snow-shell-candidate';
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices); geometry.computeVertexNormals(); geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    const edges = new Map<string, { count: number; balance: number }>();
    let signedVolume = 0;
    const pos = geometry.attributes.position;
    for (let i = 0; i < indices.length; i += 3) {
      const face = indices.slice(i, i + 3);
      const points = face.map(id => new THREE.Vector3().fromBufferAttribute(pos, id));
      signedVolume += points[0].dot(points[1].clone().cross(points[2])) / 6;
      for (let j = 0; j < 3; j++) {
        const a = face[j], b = face[(j + 1) % 3], key = a < b ? a + ':' + b : b + ':' + a;
        const edge = edges.get(key) ?? { count: 0, balance: 0 };
        edge.count++; edge.balance += a < b ? 1 : -1; edges.set(key, edge);
      }
    }
    const badEdges = [...edges.values()].filter(e => e.count !== 2 || e.balance !== 0).length;
    const triangles = indices.length / 3;
    const stats = { candidateVersion: 2, candidateApproach: 'analytic-thin-shell-boundary-union', sourceTriangles: sourceCount / 3,
      candidateTriangles: triangles, addedTriangles: triangles - sourceCount / 3, candidateTriangleBudget: 15000,
      addedDraws: 0, addedMaterials: 0, addedTextures: 0, badEdges, edgeQuantization: QUANTIZATION, signedVolume,
      vertexCount: positions.length / 3, grid: { x: xs.length, z: zs.length }, clippedSurfaces, removedInteriorSurfaces,
      badEdgeSamples: [...edges.entries()].filter(([, e]) => e.count !== 2 || e.balance !== 0).slice(0, 40).map(([key, e]) => ({
        ...e, points: key.split(':').map(id => positions.slice(Number(id) * 3, Number(id) * 3 + 3)),
      })),
      skippedDegenerateTriangles, repairedBoundaryTriangles, inheritedOriginalFaces: 0, preservedOriginalInternalFaces: false,
      projectedDomain: { main: [-MAIN_X, MAIN_X, -MAIN_Z, MAIN_Z], porch: [-PORCH_X, PORCH_X, PORCH_Z0, PORCH_Z1] },
      parameters: { mainDriftBase: .042, mainEdgeRadius: .10, mainEdgeDepth: .020, mainBottomEdgeRise: .027,
        mainWoodPenetrationAtEdge: .003, mainEdgeOverhang: .007, shoulderOuterTaper: [PORCH_X + .004, MAIN_X],
        porchExtraLift: .008, porchEdgeRadius: .075, porchEdgeDepth: .010 },
      scope: 'v2完整解析薄壳联合；肩部在门廊木顶外侧向主檐渐降，薄圆雪缘和底面保持真实主木顶下3mm接触；主雪檐外挑7mm分离木侧共面。旧内面不继承，中央两层空气保留。' };
    geometry.userData.chaletSnowShellCandidate = true;
    geometry.userData.chaletSnowShellStats = stats;
    if (triangles > 15000 || badEdges || !(signedVolume > 0)) throw new Error('完整雪壳约束失败：' + JSON.stringify(stats));
    return { geometry, stats, audit: { faceTags: tags, gridX: xs, gridZ: zs } };
  } catch (error) { geometry.dispose(); throw error; }
}

const installedSnowShellMeshes = new WeakSet<THREE.Mesh>();

/** 原子安装；第三方替换期间只释放已脱离目标的自有候选，不覆盖其它人的geometry。 */
export function installChaletSnowShellCandidate(mesh: THREE.Mesh) {
  if (installedSnowShellMeshes.has(mesh)) throw new Error('同一雪盖不能重复安装完整雪壳。');
  const original = mesh.geometry, material = mesh.material;
  const cast = mesh.castShadow, receive = mesh.receiveShadow;
  // 在分配/赋值之前持守卫，防止同步属性setter重入。
  installedSnowShellMeshes.add(mesh);
  let candidate: ReturnType<typeof createChaletSnowShellCandidate>;
  try { candidate = createChaletSnowShellCandidate(original); }
  catch (cause) { installedSnowShellMeshes.delete(mesh); throw cause; }
  type RestoreReport = { restored: boolean; pending: boolean; ownedGeometryDisposeAttempted: boolean;
    geometryOriginal: boolean; materialOriginal: boolean; flagsOriginal: boolean; conflicts: string[] };
  let disposed = false, finished = false, report: RestoreReport | undefined;
  const status = (): RestoreReport => report ?? { restored: false, pending: true, ownedGeometryDisposeAttempted: disposed,
    geometryOriginal: mesh.geometry === original, materialOriginal: mesh.material === material,
    flagsOriginal: mesh.castShadow === cast && mesh.receiveShadow === receive, conflicts: [] };
  const restore = (options: { throwOnConflict?: boolean } = {}): RestoreReport => {
    if (finished) return report!;
    const conflicts: string[] = [];
    let attached = true, geometryOriginal = false;
    try {
      if (mesh.geometry === candidate.geometry) mesh.geometry = original;
      else if (mesh.geometry !== original) conflicts.push('第三方已替换雪壳geometry，保留第三方修改');
      attached = mesh.geometry === candidate.geometry; geometryOriginal = mesh.geometry === original;
    } catch (cause) { conflicts.push('归还雪壳geometry失败: ' + String(cause)); }
    // 归还setter失败时保留仍在目标上的有效几何；调用者解除故障后可重试。
    if (!attached && !disposed) {
      disposed = true;
      try { candidate.geometry.dispose(); }
      catch (cause) { conflicts.push('释放自有雪壳geometry异常: ' + String(cause)); }
    }
    finished = !attached && disposed;
    if (finished) installedSnowShellMeshes.delete(mesh);
    report = { restored: geometryOriginal && finished, pending: !finished, ownedGeometryDisposeAttempted: disposed,
      geometryOriginal, materialOriginal: mesh.material === material,
      flagsOriginal: mesh.castShadow === cast && mesh.receiveShadow === receive, conflicts };
    if ((report.pending || conflicts.length) && options.throwOnConflict !== false) {
      const error = new Error((conflicts.join('；') || '雪壳尚未归还') + '。');
      Object.assign(error, { report, restore }); throw error;
    }
    return report;
  };
  try {
    mesh.geometry = candidate.geometry;
    if (mesh.geometry !== candidate.geometry || mesh.material !== material || mesh.castShadow !== cast || mesh.receiveShadow !== receive) {
      throw new Error('雪壳安装期间材质、标记或几何被替换。');
    }
  } catch (cause) {
    const rollback = restore({ throwOnConflict: false });
    if (rollback.pending) {
      const error = new Error('雪壳安装失败，归还尚未完成。', { cause });
      Object.assign(error, { report: rollback, restore }); throw error;
    }
    if (cause instanceof Error) Object.assign(cause, { chaletSnowShellRollback: rollback });
    throw cause;
  }
  return { ...candidate, status, restore };
}
