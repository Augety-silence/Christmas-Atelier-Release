import * as THREE from 'three';

const pitch = 1.5 / 2.55, porchSlope = .28 / 1.04, porchCosine = Math.cos(Math.atan(porchSlope));
const mainTop = (x: number) => 4.72 - Math.abs(x) * pitch;
const porchTop = (z: number) => 2.87 - (z - 2.87) * porchSlope + .092 / porchCosine;
const smooth = (a: number, b: number, value: number) => THREE.MathUtils.smootherstep(value, a, b);
const pointKey = (point: THREE.Vector3) => point.toArray().map(value => Math.round(value * 1e5)).join(',');
const edgeKey = (a: THREE.Vector3, b: THREE.Vector3) => [pointKey(a), pointKey(b)].sort().join('|');
type Vertex = { point: THREE.Vector3; normal: THREE.Vector3 };
type Face = { vertices: [Vertex, Vertex, Vertex]; kind?: 'main' | 'porch'; origin: number };

/** 仅在原交接薄层内圆顺外包络；保持原下表面与木山墙空气。 */
export function chaletSnowJunctionOffset(x: number, y: number, z: number) {
  if (Math.abs(x) < 2.48 || Math.abs(x) > 2.89501 || z < 2.2448 || z > 2.75001) return 0;
  const a = mainTop(x), b = porchTop(z);
  if (Math.min(Math.abs(y - a), Math.abs(y - b)) > .00002) return 0;
  const radius = .05, t = Math.abs(a - b) / radius;
  // C2平滑max，与原max在差值达到5cm时精确相接；最大抬升9.375mm。
  const envelopeLift = t < 1 ? radius * (3 / 16 + 3 / 8 * t * t - 1 / 16 * t ** 4 - t / 2) : 0;
  const window = smooth(2.48, 2.58, Math.abs(x)) * smooth(2.2448, 2.27, z) * (1 - smooth(2.68, 2.75, z));
  const distance = 2.895 - Math.abs(x), edgeRadius = .015;
  const q = 1 - THREE.MathUtils.clamp(distance / edgeRadius, 0, 1);
  const edgeCut = distance >= 0 && distance < edgeRadius && Math.abs(y - b) < .00002
    ? edgeRadius * (1 - Math.sqrt(Math.max(0, 1 - q * q))) * smooth(.015, .045, b - a) : 0;
  return (envelopeLift - edgeCut) * window;
}

/** 当前8882tri基线的单一局部包络方案；重复内面保持并明确报告，避免去重制造裸边。 */
export function createChaletSnowJunctionCandidate(source: THREE.BufferGeometry, audit = false) {
  const position = source.getAttribute('position'), normal = source.getAttribute('normal'), index = source.index;
  const count = index?.count ?? position?.count;
  if (!source.userData.chaletSnowDepositionCandidate || source.userData.chaletSnowJunctionCandidate || count !== 8882 * 3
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
    const kind = points.every(point => Math.abs(point.y - mainTop(point.x)) < .00002 && point.z <= 2.75001) ? 'main'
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
  const offset = (point: THREE.Vector3) => protectedBottom.has(pointKey(point)) ? 0 : chaletSnowJunctionOffset(point.x, point.y, point.z);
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
      // 15mm外上缘用真实圆弧切点，不能以65mm长边插值冒充圆角。
      const sign = Math.sign(points.reduce((sum, point) => sum + point.x, 0)) || 1;
      const arcPlanes = [4, 3, 2, 1].map(i => sign * (2.895 - .015 * (1 - Math.cos(i * Math.PI / 8))));
      const plane = face.kind === 'porch' ? arcPlanes.find(value => points.some(p => p.x < value - .000002)
        && points.some(p => p.x > value + .000002)) : undefined;
      if (plane !== undefined) {
        for (let edge = 0; edge < 3; edge++) {
          const a = points[edge], b = points[(edge + 1) % 3], da = a.x - plane, db = b.x - plane;
          if (da * db >= 0 || Math.abs(da) <= .000002 || Math.abs(db) <= .000002) continue;
          const key = edgeKey(a, b);
          if (!selected.has(key)) { selected.set(key, a.clone().lerp(b, da / (da - db))); arcEdgesSplit++; }
        }
        continue;
      }
      const lengths = points.map((point, edge) => point.distanceTo(points[(edge + 1) % 3]));
      const longest = lengths.indexOf(Math.max(...lengths));
      const values = points.map(offset);
      const centerError = Math.abs(offset(samples[3]) - values.reduce((sum, value) => sum + value, 0) / 3);
      const edgeErrors = points.map((_, edge) => Math.abs(offset(samples[4 + edge]) - (values[edge] + values[(edge + 1) % 3]) / 2));
      if (Math.max(centerError, ...edgeErrors) > .00075 && lengths[longest] > .02) {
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
    if (faces.length > 10382) throw new Error(`交接候选局部增量超过1500tri，实际${faces.length - 8882}。`);
  }
  const vertices: number[] = [], normals: number[] = [];
  let changedVertices = 0, maxLift = 0, maxCut = 0;
  const epsilon = .0001;
  for (const face of faces) for (const vertex of face.vertices) {
    const point = vertex.point, amount = offset(point); vertices.push(point.x, point.y + amount, point.z);
    maxLift = Math.max(maxLift, amount); maxCut = Math.max(maxCut, -amount); if (Math.abs(amount) > 1e-7) changedVertices++;
    let n = vertex.normal;
    if (face.kind && Math.abs(amount) > 1e-7) {
      const height = (x: number, z: number) => {
        const a = mainTop(x), b = porchTop(z), y = Math.max(a, b);
        // 可见外包络的法线从同一局部解析面求导；内部下层位置仍保持各自薄层。
        return y + chaletSnowJunctionOffset(x, y, z);
      };
      const x0 = Math.max(-2.895, point.x - epsilon), x1 = Math.min(2.895, point.x + epsilon);
      const dx = (height(x1, point.z) - height(x0, point.z)) / Math.max(.00001, x1 - x0);
      const dz = (height(point.x, point.z + epsilon) - height(point.x, point.z - epsilon)) / (2 * epsilon);
      n = new THREE.Vector3(-dx, 1, -dz).normalize();
    }
    normals.push(n.x, n.y, n.z);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.name = 'chalet-local-snow-junction-envelope-candidate';
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.computeBoundingBox(); geometry.computeBoundingSphere(); geometry.userData.chaletSnowJunctionCandidate = true;
  const finalFaces = faces.map((face, i) => ({ ...face, vertices: face.vertices.map((vertex, j) =>
    ({ ...vertex, point: new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, i * 3 + j) })) as [Vertex, Vertex, Vertex] }));
  const badEdges = bad(edgeCounts(finalFaces));
  const stats = { candidateVersion: 1, sourceTriangles: 8882, candidateTriangles: faces.length, addedTriangles: faces.length - 8882,
    addedTriangleBudget: 1500, badEdges, closedEdgeQuantization: 1e-5, changedVertices, maxLift, maxCut,
    refinementPasses, sharedEdgesSplit, arcEdgesSplit, arcSegments: 4, interpolationErrorTarget: .00075, minimumRefinedEdge: .02,
    addedDraws: 0, addedMaterials: 0, addedTextures: 0,
    duplicateInternalFacesPreserved: true, candidateApproach: 'single-local-envelope',
    scope: '局部C2平滑外包络及15mm外上缘圆顺；原底面、远面、木顶侧遮挡与空气保持。去重失败记录独立保存，未宣称移除共面重叠。' };
  if (badEdges || maxLift > .015001 || maxCut > .015001) {
    geometry.dispose(); throw new Error(`交接包络闭合或位移越界：badEdges=${badEdges}, lift=${maxLift}, cut=${maxCut}。`);
  }
  return { geometry, stats, auditSourceDomain: audit ? faces.map(face => ({ sourceFace: face.origin,
    vertices: face.vertices.map(vertex => vertex.point.toArray()) })) : undefined };
}

export function installChaletSnowJunctionCandidate(mesh: THREE.Mesh) {
  if (!mesh.userData.joinedPorchRoof) throw new Error('交接安装需要真实主屋门廊并集雪盖。');
  const original = mesh.geometry, candidate = createChaletSnowJunctionCandidate(original); mesh.geometry = candidate.geometry;
  let restored = false;
  return { ...candidate, restore() {
    if (restored) return;
    try {
      if (mesh.geometry === candidate.geometry) mesh.geometry = original;
      else if (mesh.geometry !== original) throw new Error('交接期间几何由第三方替换，保留其更改。');
    } finally { candidate.geometry.dispose(); restored = true; }
  } };
}
