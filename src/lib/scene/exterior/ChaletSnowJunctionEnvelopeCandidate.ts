import * as THREE from 'three';

const pitch = 1.5 / 2.55, porchSlope = .28 / 1.04, porchCosine = Math.cos(Math.atan(porchSlope));
const mainTop = (x: number) => 4.72 - Math.abs(x) * pitch;
const porchTop = (z: number) => 2.87 - (z - 2.87) * porchSlope + .092 / porchCosine;
const smooth = (a: number, b: number, value: number) => THREE.MathUtils.smootherstep(value, a, b);
const pointKey = (point: THREE.Vector3) => point.toArray().map(value => Math.round(value * 1e5)).join(',');
const edgeKey = (a: THREE.Vector3, b: THREE.Vector3) => [pointKey(a), pointKey(b)].sort().join('|');
type Vertex = { point: THREE.Vector3; normal: THREE.Vector3 };
type Face = { vertices: [Vertex, Vertex, Vertex]; kind?: 'main' | 'porch'; origin: number };

/** 以真实门廊雪顶抬起相邻主坡，形成宽上表面过渡；不删除底面或木侧封口。 */
export function chaletSnowJunctionEnvelopeTarget(x: number, z: number) {
  const a = mainTop(x), gap = Math.max(0, porchTop(z) - a);
  const window = smooth(2.60, 2.78, Math.abs(x)) * (1 - smooth(2.94, 3.05, Math.abs(x)))
    * smooth(2.15, 2.2449, z) * (1 - smooth(2.62, 2.80, z));
  return a + .93 * gap * window;
}

export function chaletSnowJunctionEnvelopeOffset(x: number, y: number, z: number) {
  if (Math.abs(x) < 2.60 || Math.abs(x) > 3.05001 || z < 2.15 || z > 2.80001) return 0;
  const a = mainTop(x);
  // 下层雪底/封边由原位置保护；只抬原主坡及上方雪面，门廊既有高顶不削。
  if (y < a - .00002) return 0;
  return Math.max(0, chaletSnowJunctionEnvelopeTarget(x, z) - y);
}

/** 8882tri的强抬坡实验；上表面目标一致，共边传播细分，内部封面保持并明确限制。 */
export function createChaletSnowJunctionEnvelopeCandidate(source: THREE.BufferGeometry, audit = false) {
  const position = source.getAttribute('position'), normal = source.getAttribute('normal'), index = source.index;
  const count = index?.count ?? position?.count;
  if (!source.userData.chaletSnowDepositionCandidate || source.userData.chaletSnowJunctionEnvelopeCandidate || count !== 8882 * 3
      || !position || !normal || Object.keys(source.attributes).some(name => name !== 'position' && name !== 'normal'))
    throw new Error('交接候选需要完整当前8882tri雪积v2基线。');
  const read = (id: number): Vertex => {
    const i = index ? index.getX(id) : id;
    return { point: new THREE.Vector3().fromBufferAttribute(position, i), normal: new THREE.Vector3().fromBufferAttribute(normal, i) };
  };
  let faces: Face[] = [];
  const protectedBottom = new Set<string>();
  for (let i = 0; i < count; i += 3) {
    const vertices: [Vertex, Vertex, Vertex] = [read(i), read(i + 1), read(i + 2)];
    if (!vertices.every(vertex => [...vertex.point.toArray(), ...vertex.normal.toArray()].every(Number.isFinite)))
      throw new Error('当前雪盖含无效坐标或法线。');
    const points = vertices.map(vertex => vertex.point);
    const faceNormal = new THREE.Triangle(...points as [THREE.Vector3, THREE.Vector3, THREE.Vector3]).getNormal(new THREE.Vector3());
    if (faceNormal.y < -.5) for (const point of points) protectedBottom.add(pointKey(point));
    const kind = faceNormal.y > .3 && points.every(point => point.y >= mainTop(point.x) - .00002 && point.z <= 2.75001) ? 'main'
      : points.every(point => Math.abs(point.y - porchTop(point.z)) < .00002) ? 'porch' : undefined;
    faces.push({ vertices, kind, origin: i / 3 });
  }
  const edgeCounts = (items: Face[]) => {
    const result = new Map<string, number>();
    for (const face of items) for (let edge = 0; edge < 3; edge++) {
      const key = edgeKey(face.vertices[edge].point, face.vertices[(edge + 1) % 3].point);
      result.set(key, (result.get(key) ?? 0) + 1);
    }
    return result;
  };
  const bad = (edges: Map<string, number>) => [...edges.values()].filter(value => value < 2 || value % 2 !== 0).length;
  if (bad(edgeCounts(faces))) throw new Error('原8882tri基线必须通过1e-5闭合标准。');
  const offset = (point: THREE.Vector3) => protectedBottom.has(pointKey(point)) ? 0 : chaletSnowJunctionEnvelopeOffset(point.x, point.y, point.z);
  const midpointCache = new Map<string, THREE.Vector3>();
  let refinementPasses = 0, sharedEdgesSplit = 0, arcEdgesSplit = 0;
  for (let pass = 0; pass < 16; pass++) {
    const selected = new Map<string, THREE.Vector3>();
    for (const face of faces) {
      if (!face.kind) continue;
      const points = face.vertices.map(vertex => vertex.point);
      const samples = [...points, points.reduce((sum, point) => sum.add(point), new THREE.Vector3()).multiplyScalar(1 / 3),
        ...points.map((point, edge) => point.clone().add(points[(edge + 1) % 3]).multiplyScalar(.5))];
      if (!samples.some(point => Math.abs(offset(point)) > .00001)) continue;
      const lengths = points.map((point, edge) => point.distanceTo(points[(edge + 1) % 3]));
      const longest = lengths.indexOf(Math.max(...lengths));
      const values = points.map(offset);
      const centerError = Math.abs(offset(samples[3]) - values.reduce((sum, value) => sum + value, 0) / 3);
      const edgeErrors = points.map((_, edge) => Math.abs(offset(samples[4 + edge]) - (values[edge] + values[(edge + 1) % 3]) / 2));
      if (Math.max(centerError, ...edgeErrors) > .0015 && lengths[longest] > .025) {
        const key = edgeKey(points[longest], points[(longest + 1) % 3]);
        if (!selected.has(key)) selected.set(key, points[longest].clone().add(points[(longest + 1) % 3]).multiplyScalar(.5));
      }
    }
    if (!selected.size) break;
    if (pass === 15) throw new Error('交接局部共边细分未收敛。');
    refinementPasses++; sharedEdgesSplit += selected.size;
    const next: Face[] = [];
    for (const face of faces) {
      const v = face.vertices;
      const middle = v.map((a, edge) => {
        const b = v[(edge + 1) % 3], key = edgeKey(a.point, b.point);
        if (!selected.has(key)) return undefined;
        let point = midpointCache.get(key);
        if (!point) { point = selected.get(key)!; midpointCache.set(key, point); }
        if (protectedBottom.has(pointKey(a.point)) && protectedBottom.has(pointKey(b.point))) protectedBottom.add(pointKey(point));
        const direction = b.point.clone().sub(a.point), t = point.clone().sub(a.point).dot(direction) / direction.lengthSq();
        return { point, normal: a.normal.clone().lerp(b.normal, t).normalize() };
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
        const missing = middle.findIndex(value => !value), a = v[(missing + 1) % 3], b = v[(missing + 2) % 3], c = v[missing];
        const ab = middle[(missing + 1) % 3]!, bc = middle[(missing + 2) % 3]!;
        append(b, bc, ab); append(a, ab, c); append(ab, bc, c);
      }
    }
    faces = next;
    if (faces.length > 11882) throw new Error(`交接候选局部增量超过3000tri，实际${faces.length - 8882}。`);
  }
  const vertices: number[] = [], normals: number[] = [];
  let changedVertices = 0, maxLift = 0, maxCut = 0;
  const epsilon = .0001;
  for (const face of faces) for (const vertex of face.vertices) {
    const point = vertex.point, amount = offset(point); vertices.push(point.x, point.y + amount, point.z);
    maxLift = Math.max(maxLift, amount); maxCut = Math.max(maxCut, -amount); if (Math.abs(amount) > 1e-7) changedVertices++;
    let n = vertex.normal;
    if (face.kind && Math.abs(amount) > 1e-7) {
      const height = chaletSnowJunctionEnvelopeTarget;
      const x0 = Math.max(-3.05, point.x - epsilon), x1 = Math.min(3.05, point.x + epsilon);
      const dx = (height(x1, point.z) - height(x0, point.z)) / Math.max(.00001, x1 - x0);
      const dz = (height(point.x, point.z + epsilon) - height(point.x, point.z - epsilon)) / (2 * epsilon);
      n = new THREE.Vector3(-dx, 1, -dz).normalize();
    }
    normals.push(n.x, n.y, n.z);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.name = 'chalet-raised-top-collar-envelope-candidate';
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.computeBoundingBox(); geometry.computeBoundingSphere(); geometry.userData.chaletSnowJunctionEnvelopeCandidate = true;
  const finalFaces = faces.map((face, i) => ({ ...face, vertices: face.vertices.map((vertex, j) =>
    ({ ...vertex, point: new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, i * 3 + j) })) as [Vertex, Vertex, Vertex] }));
  const badEdges = bad(edgeCounts(finalFaces));
  const stats = { candidateVersion: 1, sourceTriangles: 8882, candidateTriangles: faces.length, addedTriangles: faces.length - 8882,
    addedTriangleBudget: 3000, badEdges, closedEdgeQuantization: 1e-5, changedVertices, maxLift, maxCut,
    refinementPasses, sharedEdgesSplit, arcEdgesSplit, arcSegments: 0, interpolationErrorTarget: .0015, minimumRefinedEdge: .025,
    addedDraws: 0, addedMaterials: 0, addedTextures: 0,
    duplicateInternalFacesPreserved: true, candidateApproach: 'raised-continuous-top-collar', unionQualityGuaranteed: false,
    scope: '抬起原主坡至门廊雪顶附近，在x=2.60..3.05/z=2.15..2.80形成宽上表面过渡；不削木侧支持、不删原底面和空气。原内部封面/共面重叠保留，尚不保证严格布尔联合质量。' };
  if (badEdges || maxLift > .140001 || maxCut > .000001) {
    geometry.dispose(); throw new Error(`交接包络闭合或位移越界：badEdges=${badEdges}, lift=${maxLift}, cut=${maxCut}。`);
  }
  return { geometry, stats, auditSourceDomain: audit ? faces.map(face => ({ sourceFace: face.origin,
    vertices: face.vertices.map(vertex => vertex.point.toArray()) })) : undefined };
}

export function installChaletSnowJunctionEnvelopeCandidate(mesh: THREE.Mesh) {
  if (!mesh.userData.joinedPorchRoof) throw new Error('交接安装需要真实主屋门廊并集雪盖。');
  const original = mesh.geometry, candidate = createChaletSnowJunctionEnvelopeCandidate(original); mesh.geometry = candidate.geometry;
  let restored = false;
  return { ...candidate, restore() {
    if (restored) return;
    try {
      if (mesh.geometry === candidate.geometry) mesh.geometry = original;
      else if (mesh.geometry !== original) throw new Error('交接期间几何由第三方替换，保留其更改。');
    } finally { candidate.geometry.dispose(); restored = true; }
  } };
}
