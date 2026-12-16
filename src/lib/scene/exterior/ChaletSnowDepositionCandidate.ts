import * as THREE from 'three';

const pitch = 1.5 / 2.55;
const porchSlope = .28 / 1.04;
const porchCosine = Math.cos(Math.atan(porchSlope));
const mainTop = (x: number) => 4.72 - Math.abs(x) * pitch;
const porchTop = (z: number) => 2.87 - (z - 2.87) * porchSlope + .092 / porchCosine;
const smooth = (a: number, b: number, value: number) => THREE.MathUtils.smootherstep(value, a, b);
const gaussian = (x: number, z: number, cx: number, cz: number, sx: number, sz: number) =>
  Math.exp(-.5 * (((x - cx) / sx) ** 2 + ((z - cz) / sz) ** 2));

/** 非周期的宽雪枕与风向偏移；边界沉降到原雪盖，底面及交接带不动。 */
export function chaletSnowDepositionLift(x: number, y: number, z: number) {
  if (z <= 2.75001) {
    const layer = y - mainTop(x);
    if (layer <= -.07999 || layer > .00002) return 0;
    const edge = smooth(-3.05, -2.15, x) * (1 - smooth(2.15, 3.05, x));
    const end = smooth(-2.75, -1.8, z) * (1 - smooth(1.35, 2.7, z));
    const junction = 1 - smooth(1.4, 2.35, Math.abs(x)) * smooth(.6, 1.9, z);
    // 风积主雪枕沿斜向缓慢偏移，宽尺度为0.85–1.5m；没有周期正弦纹。
    const leeCenter = 1.4 + .12 * z;
    const lee = .108 * gaussian(x, z, leeCenter, -.2, .85, 1.5);
    const windward = .055 * gaussian(x, z, -1, -.65, 1.1, 1.5);
    // 以肩部积雪填平原尖屋脊附近的坡折；只有抬升，没有向木顶下削。
    const radius = .18;
    const ridgeBlanket = pitch * (Math.abs(x) + radius - Math.sqrt(x * x + radius * radius))
      * Math.exp(-.5 * (x / .9) ** 2);
    const amount = .006 + lee + windward + ridgeBlanket;
    return amount * edge * end * junction * smooth(-.08, 0, layer);
  }
  const layer = y - porchTop(z), thickness = .045 / porchCosine;
  if (layer <= -thickness + .00001 || layer > .00002) return 0;
  const side = 1 - smooth(1.5, 2.35, Math.abs(x));
  const t = THREE.MathUtils.clamp((z - 2.8) / .686, 0, 1);
  // 单一紧支撑C2雪枕贯穿可变形门廊面，避免两条急收边把normal插值成斜折。
  const pillow = 64 * (t * (1 - t)) ** 3;
  const amount = .008 + .04 * Math.exp(-.5 * ((x - .5) / 1.05) ** 2)
    + .012 * Math.exp(-.5 * ((x + 1.1) / 1) ** 2);
  return amount * side * pillow * smooth(-thickness, 0, layer);
}

type Vertex = { point: THREE.Vector3; normal: THREE.Vector3 };
type Face = { vertices: [Vertex, Vertex, Vertex]; kind?: 'main' | 'porch'; side: number };
const pointKey = (point: THREE.Vector3) => [point.x, point.y, point.z].map(value => Math.round(value * 1e5)).join(',');
const edgeKey = (a: THREE.Vector3, b: THREE.Vector3) => [pointKey(a), pointKey(b)].sort().join('|');

/** 已验v3为基线；同一共边的所有相邻面同时二分，避免局部细分产生T接头。 */
export function createChaletSnowDepositionCandidate(source: THREE.BufferGeometry) {
  if (!source.userData.chaletSnowRimCandidate || source.userData.chaletSnowDepositionCandidate)
    throw new Error('风积候选要求已验v3雪盖，不能重复处理候选。');
  const position = source.getAttribute('position'), normal = source.getAttribute('normal'), index = source.index;
  if (!position || !normal || position.itemSize !== 3 || normal.itemSize !== 3 || position.count !== normal.count
      || Object.keys(source.attributes).some(name => name !== 'position' && name !== 'normal'))
    throw new Error('风积候选要求完整v3位置与法线属性。');
  const count = index ? index.count : position.count;
  if (count !== 1972 * 3) throw new Error('风积候选固定使用1972tri已验v3。');
  const read = (i: number): Vertex => {
    const id = index ? index.getX(i) : i;
    const point = new THREE.Vector3().fromBufferAttribute(position, id);
    const n = new THREE.Vector3().fromBufferAttribute(normal, id);
    if (![point.x, point.y, point.z, n.x, n.y, n.z].every(Number.isFinite)) throw new Error('v3含无效坐标或法线。');
    return { point, normal: n };
  };
  let faces: Face[] = [];
  for (let i = 0; i < count; i += 3) {
    const vertices: [Vertex, Vertex, Vertex] = [read(i), read(i + 1), read(i + 2)];
    const kind = vertices.every(({ point }) => point.z <= 2.75001 && Math.abs(point.y - mainTop(point.x)) < .00002) ? 'main'
      : vertices.every(({ point }) => Math.abs(point.y - porchTop(point.z)) < .00002) ? 'porch' : undefined;
    faces.push({ vertices, kind, side: Math.sign(vertices.reduce((sum, v) => sum + v.point.x, 0)) || 1 });
  }
  const sourceEdges = new Map<string, number>();
  for (const face of faces) for (let edge = 0; edge < 3; edge++) {
    const key = edgeKey(face.vertices[edge].point, face.vertices[(edge + 1) % 3].point);
    sourceEdges.set(key, (sourceEdges.get(key) ?? 0) + 1);
  }
  if ([...sourceEdges.values()].some(value => value < 2 || value % 2 !== 0)) throw new Error('v3基线必须满足原闭合标准。');

  // 把零位移保护带切成独立区域，禁止宽三角把带外雪枕插值进门廊交线。
  // 每个切点按共边与切平面缓存；相邻面只共享位置，各自保留原法线。
  const cutPoints = new Map<string, THREE.Vector3>();
  const split = (polygon: Vertex[], axis: 'x' | 'z', value: number) => {
    const tolerance = .000002;
    const distances = polygon.map(vertex => vertex.point[axis] - value);
    if (!distances.some(distance => distance < -tolerance) || !distances.some(distance => distance > tolerance)) return [polygon];
    const halves: Vertex[][] = [[], []];
    polygon.forEach((a, i) => {
      const b = polygon[(i + 1) % polygon.length], da = a.point[axis] - value, db = b.point[axis] - value;
      if (da <= tolerance) halves[0].push(a);
      if (da >= -tolerance) halves[1].push(a);
      if ((da < -tolerance && db > tolerance) || (da > tolerance && db < -tolerance)) {
        const t = da / (da - db), key = `${axis}:${value}:${edgeKey(a.point, b.point)}`;
        let point = cutPoints.get(key);
        if (!point) { point = a.point.clone().lerp(b.point, t); point[axis] = value; cutPoints.set(key, point); }
        const vertex = { point, normal: a.normal.clone().lerp(b.normal, t).normalize() };
        halves[0].push(vertex); halves[1].push(vertex);
      }
    });
    return halves;
  };
  faces = faces.flatMap(face => {
    let polygons: Vertex[][] = [face.vertices];
    for (const [axis, value] of [['x', -2.35], ['x', 2.35], ['z', 1.9], ['z', 2.8]] as const)
      polygons = polygons.flatMap(polygon => split(polygon, axis, value));
    return polygons.flatMap(polygon => polygon.slice(2).flatMap((vertex, i) => {
      const vertices: [Vertex, Vertex, Vertex] = [polygon[0], polygon[i + 1], vertex];
      if (vertices[1].point.clone().sub(vertices[0].point).cross(vertices[2].point.clone().sub(vertices[0].point)).lengthSq() < 1e-16) return [];
      return [{ ...face, vertices }];
    }));
  });
  const trianglesAfterProtectionCuts = faces.length;

  let refinementPasses = 0, sharedEdgesSplit = 0;
  const midpointCache = new Map<string, THREE.Vector3>();
  for (let pass = 0; pass < 20; pass++) {
    const selected = new Set<string>();
    for (const face of faces) {
      if (!face.kind) continue;
      const points = face.vertices.map(vertex => vertex.point);
      const center = points.reduce((sum, point) => sum.add(point), new THREE.Vector3()).multiplyScalar(1 / 3);
      // 只细分有风积体积的上雪面；v3窄雪唇、底面和保护带由共边传播最少必要切分。
      if (chaletSnowDepositionLift(center.x, center.y, center.z) < .00001) continue;
      const nearRidge = face.kind === 'main' && Math.min(...points.map(point => Math.abs(point.x))) < .24;
      const nearGuardOrEave = Math.max(...points.map(point => Math.abs(point.x))) > 2.1;
      const target = face.kind === 'porch' ? .26 : nearRidge ? .18 : nearGuardOrEave ? .32 : .46;
      const lengths = points.map((point, edge) => point.distanceTo(points[(edge + 1) % 3]));
      const longest = lengths.indexOf(Math.max(...lengths));
      if (lengths[longest] > target) selected.add(edgeKey(points[longest], points[(longest + 1) % 3]));
    }
    if (!selected.size) break;
    if (pass === 19) throw new Error('风积共边细分未收敛。');
    refinementPasses++; sharedEdgesSplit += selected.size;
    const next: Face[] = [];
    for (const face of faces) {
      const v = face.vertices;
      const middle = v.map((a, edge) => {
        const b = v[(edge + 1) % 3], key = edgeKey(a.point, b.point);
        if (!selected.has(key)) return undefined;
        let point = midpointCache.get(key);
        if (!point) { point = a.point.clone().add(b.point).multiplyScalar(.5); midpointCache.set(key, point); }
        return { point, normal: a.normal.clone().add(b.normal).normalize() };
      });
      const amount = middle.filter(Boolean).length;
      const append = (a: Vertex, b: Vertex, c: Vertex) => next.push({ ...face, vertices: [a, b, c] });
      if (amount === 0) next.push(face);
      else if (amount === 3) {
        const [ab, bc, ca] = middle as Vertex[];
        append(v[0], ab, ca); append(ab, v[1], bc); append(ca, bc, v[2]); append(ab, bc, ca);
      } else if (amount === 1) {
        const edge = middle.findIndex(Boolean), a = v[edge], b = v[(edge + 1) % 3], c = v[(edge + 2) % 3];
        append(a, middle[edge]!, c); append(middle[edge]!, b, c);
      } else {
        const missing = middle.findIndex(value => !value);
        const a = v[(missing + 1) % 3], b = v[(missing + 2) % 3], c = v[missing];
        const ab = middle[(missing + 1) % 3]!, bc = middle[(missing + 2) % 3]!;
        append(b, bc, ab); append(a, ab, c); append(ab, bc, c);
      }
    }
    faces = next;
    if (faces.length > 9000) throw new Error(`风积候选超过9000tri预算，实际${faces.length}。`);
  }
  const vertices: number[] = [], normals: number[] = [];
  let changedVertices = 0, maxLift = 0;
  const epsilon = .0005;
  for (const face of faces) for (const vertex of face.vertices) {
    const { point } = vertex;
    const lift = chaletSnowDepositionLift(point.x, point.y, point.z);
    if (lift > 1e-7) changedVertices++;
    maxLift = Math.max(maxLift, lift);
    vertices.push(point.x, point.y + lift, point.z);
    let n = vertex.normal;
    if (face.kind && lift > 1e-7) {
      const height = (x: number, z: number) => {
        const y = face.kind === 'main' ? mainTop(x) : porchTop(z);
        return y + chaletSnowDepositionLift(x, y, z);
      };
      const ends = smooth(-2.75, -2.15, point.z) * (1 - smooth(2.05, 2.7, point.z));
      const centerX = face.kind === 'main' && Math.abs(point.x) < epsilon && ends < .999
        ? face.side * epsilon : point.x;
      const dx = (height(centerX + epsilon, point.z) - height(centerX - epsilon, point.z)) / (2 * epsilon);
      const dz = (height(centerX, point.z + epsilon) - height(centerX, point.z - epsilon)) / (2 * epsilon);
      n = new THREE.Vector3(-dx, 1, -dz).normalize();
    }
    normals.push(n.x, n.y, n.z);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.name = 'chalet-low-frequency-snow-deposition-candidate';
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  geometry.userData.chaletSnowDepositionCandidate = true;
  const p = geometry.getAttribute('position');
  const keys = Array.from({ length: p.count }, (_, i) => pointKey(new THREE.Vector3().fromBufferAttribute(p, i)));
  const edges = new Map<string, number>();
  for (let i = 0; i < keys.length; i += 3) for (let edge = 0; edge < 3; edge++) {
    const key = [keys[i + edge], keys[i + (edge + 1) % 3]].sort().join('|');
    edges.set(key, (edges.get(key) ?? 0) + 1);
  }
  const badEdges = [...edges.values()].filter(value => value < 2 || value % 2 !== 0).length;
  const stats = { candidateVersion: 2, sourceTriangles: count / 3, candidateTriangles: faces.length,
    addedTriangles: faces.length - count / 3, triangleBudget: 9000, trianglesAfterProtectionCuts, refinementPasses, sharedEdgesSplit,
    changedVertices, maxLift, minLift: 0, finalEdgeCount: edges.size, badEdges, closedEdgeQuantization: 1e-5,
    mainSurfaceSpacing: .46, ridgeSurfaceSpacing: .18, porchSurfaceSpacing: .26, guardAndEaveSpacing: .32,
    addedDraws: 0, addedMaterials: 0, addedTextures: 0,
    scope: 'v2：两片宽雪枕与局部肩部积雪，C2连续宽沉降过渡；单一门廊雪枕；底面、足迹、交带和窄v3雪唇保留。' };
  if (badEdges || maxLift > .24) { geometry.dispose(); throw new Error(`风积候选闭合或体积越界：badEdges=${badEdges}, lift=${maxLift}。`); }
  return { geometry, stats };
}

export function installChaletSnowDepositionCandidate(mesh: THREE.Mesh) {
  if (!mesh.userData.joinedPorchRoof) throw new Error('风积安装需要真实主屋门廊并集mesh。');
  const original = mesh.geometry, candidate = createChaletSnowDepositionCandidate(original);
  mesh.geometry = candidate.geometry;
  let restored = false;
  return { ...candidate, restore() {
    if (restored) return;
    try {
      if (mesh.geometry === candidate.geometry) mesh.geometry = original;
      else if (mesh.geometry !== original) throw new Error('风积期间geometry由第三方替换，保留其更改。');
    } finally { candidate.geometry.dispose(); restored = true; }
  } };
}
