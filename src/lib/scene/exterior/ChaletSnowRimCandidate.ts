import * as THREE from 'three';

const pitch = 1.5 / 2.55;
const mainTop = (x: number) => 4.72 - Math.abs(x) * pitch;
const porchSlope = .28 / 1.04;
const porchCosine = Math.cos(Math.atan(porchSlope));
const porchTop = (z: number) => 2.87 - (z - 2.87) * porchSlope + .092 / porchCosine;
const mainEdge = 2.75, mainDepth = .05, porchDepth = .045;
const smooth = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);

function roundCut(distance: number, depth: number, height: number) {
  if (distance < -.00001 || distance >= depth) return 0;
  const q = 1 - THREE.MathUtils.clamp(distance / depth, 0, 1);
  return height * (1 - Math.sqrt(Math.max(0, 1 - q * q)));
}

/** 仅下削暴露的上缘；原交接带、底面及xz足迹不动。 */
function cut(point: THREE.Vector3, porchEdge: number, apexRadius: number) {
  const { x, y, z } = point;
  const mainLayer = y - mainTop(x), porchLayer = y - porchTop(z);
  if (z <= mainEdge + .00001 && mainLayer >= -.08002 && mainLayer <= .00002) {
    const distance = mainEdge - z;
    const guard = 1 - smooth(2.1, 2.35, Math.abs(x));
    const rim = roundCut(distance, mainDepth, .022 + .002 * Math.cos(x * .9 + .3));
    const roundedAbs = Math.abs(x) < apexRadius ? (x * x / apexRadius + apexRadius) / 2 : Math.abs(x);
    const apex = Math.max(0, roundedAbs - Math.abs(x)) * pitch
      * (1 - smooth(0, mainDepth, Math.max(0, distance)));
    return (rim + apex) * guard * smooth(-.08, 0, mainLayer);
  }
  const porchThickness = .045 / porchCosine;
  if (z > mainEdge && porchLayer >= -porchThickness - .00002 && porchLayer <= .00002) {
    const radius = .015 + .003 * (.5 + .5 * Math.sin(x * .9 + .8));
    return roundCut(porchEdge - z, porchDepth, radius) * smooth(-porchThickness, 0, porchLayer);
  }
  return 0;
}

function split(polygon: THREE.Vector3[], axis: 'x' | 'z', value: number) {
  const distances = polygon.map(p => p[axis] - value);
  if (!distances.some(v => v < -1e-9) || !distances.some(v => v > 1e-9)) return [polygon];
  const halves: THREE.Vector3[][] = [[], []];
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length], da = a[axis] - value, db = b[axis] - value;
    if (da <= 1e-9) halves[0].push(a);
    if (da >= -1e-9) halves[1].push(a);
    if ((da < -1e-9 && db > 1e-9) || (da > 1e-9 && db < -1e-9)) {
      const edge = a.clone().lerp(b, da / (da - db)); edge[axis] = value;
      halves[0].push(edge); halves[1].push(edge);
    }
  });
  return halves;
}

export function createChaletSnowRimCandidate(source: THREE.BufferGeometry, apexRadius = .02) {
  if (!Number.isFinite(apexRadius) || apexRadius <= 0 || apexRadius > .06)
    throw new Error('雪尖圆角半径必须在0到6cm内。');
  if (source.userData.chaletSnowRimCandidate || source.userData.chaletSnowVolumeCandidate) {
    throw new Error('雪唇候选需要原始主屋门廊并集，不能重复处理候选。');
  }
  if (Object.keys(source.attributes).some(name => name !== 'position' && name !== 'normal')) {
    throw new Error('雪唇候选只支持原并集的位置与法线属性。');
  }
  const position = source.getAttribute('position'), index = source.getIndex();
  const count = index ? index.count : position?.count;
  if (!position || position.itemSize !== 3 || !count || count % 3 !== 0) throw new Error('原雪并集三角形不完整。');
  const read = (i: number) => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(i) : i);
  const bounds = new THREE.Box3();
  for (let i = 0; i < count; i++) {
    const p = read(i); if (![p.x, p.y, p.z].every(Number.isFinite)) throw new Error('原雪并集含无效坐标。');
    bounds.expandByPoint(p);
  }
  if (Math.abs(bounds.min.x + 3.05) > .00001 || Math.abs(bounds.max.x - 3.05) > .00001
    || bounds.max.z < 3.5 || bounds.max.z > 3.55 || count < 600) {
    throw new Error('候选要求真实主屋与门廊薄雪并集范围。');
  }
  const porchEdge = bounds.max.z;
  const arcDistances = (depth: number) => Array.from({ length: 4 }, (_, i) => depth * (1 - Math.cos((i + 1) * Math.PI / 8)));
  const zPlanes = [...arcDistances(mainDepth).map(d => mainEdge - d), ...arcDistances(porchDepth).map(d => porchEdge - d)];
  const vertices: number[] = [], topVertices: Array<{ i: number; original: THREE.Vector3; kind: 'main' | 'porch'; side: number }> = [];
  const domainTriangles: Array<{ points: THREE.Vector3[]; kind?: 'main' | 'porch'; side: number }> = [];
  let changedVertices = 0, maxCut = 0;
  const append = (point: THREE.Vector3, kind?: 'main' | 'porch', side = 1) => {
    const delta = cut(point, porchEdge, apexRadius); maxCut = Math.max(maxCut, delta); if (delta > 1e-7) changedVertices++;
    const i = vertices.length / 3; vertices.push(point.x, point.y - delta, point.z);
    if (kind) topVertices.push({ i, original: point, kind, side });
  };
  for (let face = 0; face < count; face += 3) {
    const triangle = [read(face), read(face + 1), read(face + 2)];
    const kind = triangle.every(p => p.z <= mainEdge + .00001 && Math.abs(p.y - mainTop(p.x)) < .00002) ? 'main'
      : triangle.every(p => Math.abs(p.y - porchTop(p.z)) < .00002) ? 'porch' : undefined;
    const side = Math.sign(triangle.reduce((sum, p) => sum + p.x, 0)) || 1;
    let polygons = [triangle];
    for (const z of zPlanes) polygons = polygons.flatMap(p => split(p, 'z', z));
    polygons = polygons.flatMap(p => {
      const zMin = Math.min(...p.map(v => v.z)), zMax = Math.max(...p.map(v => v.z));
      let pieces = [p];
      if (zMin >= mainEdge - mainDepth - 1e-8 && zMax <= mainEdge + 1e-8) {
        for (const x of [-2.35, -2.225, -2.1, -apexRadius, -apexRadius / 2, apexRadius / 2, apexRadius, 2.1, 2.225, 2.35]) pieces = pieces.flatMap(q => split(q, 'x', x));
      } else if (zMin >= porchEdge - porchDepth - 1e-8) {
        for (let i = 1; i < 12; i++) pieces = pieces.flatMap(q => split(q, 'x', -2.885 + 5.77 * i / 12));
      }
      return pieces;
    });
    for (const polygon of polygons) for (let i = 1; i + 1 < polygon.length; i++) {
      if (polygon[i].clone().sub(polygon[0]).cross(polygon[i + 1].clone().sub(polygon[0])).lengthSq() < 1e-16) continue;
      domainTriangles.push({ points: [polygon[0], polygon[i], polygon[i + 1]], kind, side });
    }
  }
  // 先在原坐标域统一相邻面的共边节点，再应用同一cut，避免局部x切分形成T接头。
  // 原模型顶点优先，保持保护带与底面的精确坐标；只合并浮点插值造成的微小差异。
  const tolerance = 0.000002, toleranceSq = tolerance * tolerance;
  const canonicalPoints: THREE.Vector3[] = [], buckets = new Map<string, THREE.Vector3[]>();
  const canonical = (point: THREE.Vector3) => {
    const cell = [point.x, point.y, point.z].map(v => Math.floor(v / tolerance));
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const candidates = buckets.get(`${cell[0] + dx},${cell[1] + dy},${cell[2] + dz}`);
      const existing = candidates?.find(p => p.distanceToSquared(point) <= toleranceSq);
      if (existing) return existing;
    }
    const key = cell.join(','); const points = buckets.get(key) ?? []; points.push(point); buckets.set(key, points);
    canonicalPoints.push(point); return point;
  };
  for (let i = 0; i < count; i++) canonical(read(i));
  for (const face of domainTriangles) face.points = face.points.map(canonical);
  const domainKey = (point: THREE.Vector3) => [point.x, point.y, point.z].map(v => Math.round(v * 1e5)).join(',');
  const edgeKey = (a: THREE.Vector3, b: THREE.Vector3) => [domainKey(a), domainKey(b)].sort().join('|');
  const edgeCounts = new Map<string, number>();
  for (const face of domainTriangles) for (let i = 0; i < 3; i++) {
    const key = edgeKey(face.points[i], face.points[(i + 1) % 3]); edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
  }
  // 原并集包含重合的内部封面；已经偶数配对的原边保持，补齐局部切分新增的裸边。
  const unmatchedDomainEdges = [...edgeCounts.values()].filter(n => n < 2 || n % 2 !== 0).length;
  let splitEdges = 0, insertedEdgeVertices = 0;
  for (const face of domainTriangles) {
    let pieces = [face.points];
    for (let edge = 0; edge < 3; edge++) {
      const a = face.points[edge], b = face.points[(edge + 1) % 3], direction = b.clone().sub(a), lengthSq = direction.lengthSq();
      const matches = edgeCounts.get(edgeKey(a, b)) ?? 0;
      if (matches >= 2 && matches % 2 === 0) continue;
      if (lengthSq <= toleranceSq) continue;
      const interior = canonicalPoints.flatMap(point => {
        if (point === a || point === b) return [];
        const t = point.clone().sub(a).dot(direction) / lengthSq;
        if (t <= 0 || t >= 1 || point.distanceToSquared(a) <= toleranceSq || point.distanceToSquared(b) <= toleranceSq) return [];
        if (a.clone().addScaledVector(direction, t).distanceToSquared(point) > toleranceSq) return [];
        return [{ point, t }];
      }).sort((left, right) => left.t - right.t).map(value => value.point);
      if (!interior.length) continue;
      const selected = pieces.findIndex(triangle => triangle.some((point, i) =>
        (point === a && triangle[(i + 1) % 3] === b) || (point === b && triangle[(i + 1) % 3] === a)));
      if (selected < 0) throw new Error('雪唇共边切分丢失原边。');
      const triangle = pieces[selected];
      const offset = triangle.findIndex((point, i) =>
        (point === a && triangle[(i + 1) % 3] === b) || (point === b && triangle[(i + 1) % 3] === a));
      const start = triangle[offset], end = triangle[(offset + 1) % 3], opposite = triangle[(offset + 2) % 3];
      const chain = [start, ...(start === a ? interior : [...interior].reverse()), end];
      pieces.splice(selected, 1, ...chain.slice(1).map((point, i) => [chain[i], point, opposite]));
      splitEdges++; insertedEdgeVertices += interior.length;
    }
    for (const triangle of pieces) {
      if (triangle[1].clone().sub(triangle[0]).cross(triangle[2].clone().sub(triangle[0])).lengthSq() < 1e-16) continue;
      for (const point of triangle) append(point, face.kind, face.side);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.name = 'chalet-exposed-snow-rounded-rim-candidate';
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal'), epsilon = .0002;
  for (const vertex of topVertices) {
    const point = vertex.original;
    const height = (x: number, z: number) => {
      const y = vertex.kind === 'main' ? mainTop(x) : porchTop(z);
      return y - cut(new THREE.Vector3(x, y, z), porchEdge, apexRadius);
    };
    const apexBlend = 1 - smooth(0, mainDepth, Math.max(0, mainEdge - point.z));
    const centerX = vertex.kind === 'main' && Math.abs(point.x) < epsilon && apexBlend < .999 ? vertex.side * epsilon : point.x;
    const x0 = Math.max(bounds.min.x, centerX - epsilon), x1 = Math.min(bounds.max.x, centerX + epsilon);
    const zMax = vertex.kind === 'main' ? mainEdge : porchEdge;
    const z0 = Math.max(bounds.min.z, point.z - epsilon), z1 = Math.min(zMax, point.z + epsilon);
    const dx = (height(x1, point.z) - height(x0, point.z)) / Math.max(.00001, x1 - x0);
    const dz = (height(centerX, z1) - height(centerX, z0)) / Math.max(.00001, z1 - z0);
    const n = new THREE.Vector3(-dx, 1, -dz).normalize(); normals.setXYZ(vertex.i, n.x, n.y, n.z);
  }
  geometry.computeBoundingBox(); geometry.computeBoundingSphere(); geometry.userData.chaletSnowRimCandidate = true;
  const finalPosition = geometry.getAttribute('position');
  const finalKeys = Array.from({ length: finalPosition.count }, (_, i) =>
    [finalPosition.getX(i), finalPosition.getY(i), finalPosition.getZ(i)].map(v => Math.round(v * 1e5)).join(','));
  const finalEdges = new Map<string, number>();
  for (let i = 0; i < finalKeys.length; i += 3) for (let edge = 0; edge < 3; edge++) {
    const key = [finalKeys[i + edge], finalKeys[i + (edge + 1) % 3]].sort().join('|');
    finalEdges.set(key, (finalEdges.get(key) ?? 0) + 1);
  }
  const unmatchedFinalEdges = [...finalEdges.values()].filter(n => n < 2 || n % 2 !== 0).length;
  const stats = { sourceTriangles: count / 3, candidateTriangles: vertices.length / 9, addedTriangles: vertices.length / 9 - count / 3,
    changedVertices, maxCut, mainDepth, porchDepth, apexRadius, porchEdge, addedDraws: 0, addedTextures: 0,
    topologyVersion: 3, domainTrianglesBeforeConformance: domainTriangles.length, unmatchedDomainEdges, splitEdges, insertedEdgeVertices,
    closedEdgeQuantization: 1e-5, finalEdgeCount: finalEdges.size, unmatchedFinalEdges,
    scope: '只削圆暴露上缘与前部尖点；原底面、交接带、xz足迹保留。预算是新增三角，不等于GPU零成本。' };
  if (stats.candidateTriangles > 2000) { geometry.dispose(); throw new Error(`雪唇候选超过2000三角预算，实际${stats.candidateTriangles}三角。`); }
  if (unmatchedFinalEdges) { geometry.dispose(); throw new Error(`雪唇候选必须闭合无裸边，仍有${unmatchedFinalEdges}条未配对边。`); }
  return { geometry, stats };
}

/** 临时安装只交换geometry；restore幂等，失败时仍释放自有候选。 */
export function installChaletSnowRimCandidate(mesh: THREE.Mesh) {
  if (!mesh.userData.joinedPorchRoof) throw new Error('安装需要原始主屋门廊并集mesh。');
  const original = mesh.geometry, candidate = createChaletSnowRimCandidate(original);
  mesh.geometry = candidate.geometry;
  let restored = false;
  return { ...candidate, restore() {
    if (restored) return;
    try {
      if (mesh.geometry === candidate.geometry) mesh.geometry = original;
      else if (mesh.geometry !== original) throw new Error('雪唇候选期间geometry已由其他工作替换，保留其更改。');
    } finally { candidate.geometry.dispose(); restored = true; }
  } };
}
