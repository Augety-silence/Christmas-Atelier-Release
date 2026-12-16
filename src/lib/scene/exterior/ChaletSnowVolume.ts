import * as THREE from 'three';

const pitch = 1.5 / 2.55;
const top = (x: number) => 4.72 - Math.abs(x) * pitch;
const smooth = (a: number, b: number, value: number) =>
  THREE.MathUtils.smoothstep(value, a, b);

/** 主雪顶与门廊薄雪已经合并；交接带和底面保持原来的位置。 */
function snowLift(x: number, y: number, z: number) {
  if (z > 2.75001 || Math.abs(x) > 3.05001) return 0;
  const layer = y - top(x);
  if (layer < -0.08002 || layer > 0.00002) return 0;
  const depthWeight = smooth(-0.08, 0, layer);
  const junction = smooth(2.0, 2.35, Math.abs(x)) * smooth(1.3, 1.9, z);
  const broadDrift = 0.072 + 0.022 * Math.cos(z * 0.86 + x * 0.28)
    + 0.009 * Math.sin(x * 1.18 - z * 0.46);
  return depthWeight * (1 - junction) * broadDrift;
}

export interface ChaletSnowVolumeStats {
  sourceTriangles: number;
  candidateTriangles: number;
  addedTriangles: number;
  subdivisions: number;
  changedVertices: number;
  maxLift: number;
  addedDraws: 0;
  addedTextures: 0;
}

/** 只生成候选几何，不写 scene、mesh 或原几何，也不释放原资源。 */
export function createChaletSnowVolume(source: THREE.BufferGeometry) {
  if (source.userData.chaletSnowVolumeCandidate) {
    throw new Error('积雪候选需要原始并集几何，不能重复变形候选。');
  }
  const position = source.getAttribute('position');
  if (!position || position.itemSize !== 3) throw new Error('积雪并集缺少三维位置。');
  const index = source.getIndex();
  const count = index ? index.count : position.count;
  if (count % 3 !== 0) throw new Error('积雪并集三角形不完整。');
  const subdivisions = 4;
  const vertices: number[] = [];
  const topVertexIndices: Array<{ index: number; side: number; original: THREE.Vector3 }> = [];
  let changedVertices = 0, maxLift = 0;
  const read = (i: number) => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(i) : i);
  const append = (point: THREE.Vector3, mainTop: boolean, side: number) => {
    const lift = snowLift(point.x, point.y, point.z);
    if (lift > 1e-7) changedVertices++;
    maxLift = Math.max(maxLift, lift);
    const vertexIndex = vertices.length / 3;
    vertices.push(point.x, point.y + lift, point.z);
    if (mainTop) topVertexIndices.push({ index: vertexIndex, side, original: point });
  };
  // 在保护带边界切分，避免宽三角形把带外的抬升线性插值进门廊交线。
  const split = (polygon: THREE.Vector3[], axis: 'x' | 'z', value: number) => {
    const values = polygon.map(p => p[axis] - value);
    if (!values.some(v => v < -1e-9) || !values.some(v => v > 1e-9)) return [polygon];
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
  };
  const appendTriangle = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, mainTop: boolean, side: number) => {
    let polygons = [[a, b, c]];
    for (const [axis, value] of [['x', -2.35], ['x', 2.35], ['z', 1.9]] as const) {
      polygons = polygons.flatMap(polygon => split(polygon, axis, value));
    }
    for (const polygon of polygons) for (let i = 1; i + 1 < polygon.length; i++) {
      if (polygon[i].clone().sub(polygon[0]).cross(polygon[i + 1].clone().sub(polygon[0])).lengthSq() < 1e-16) continue;
      append(polygon[0], mainTop, side); append(polygon[i], mainTop, side); append(polygon[i + 1], mainTop, side);
    }
  };
  for (let face = 0; face < count; face += 3) {
    const a = read(face), b = read(face + 1), c = read(face + 2);
    if (![a, b, c].every(v => [v.x, v.y, v.z].every(Number.isFinite))) {
      throw new Error('积雪并集含无效坐标。');
    }
    const mainTop = [a, b, c].every(v => Math.abs(v.y - top(v.x)) < 0.00002 && v.z <= 2.75001);
    const side = Math.sign(a.x + b.x + c.x) || 1;
    const point = (u: number, v: number) => a.clone()
      .addScaledVector(b.clone().sub(a), u / subdivisions)
      .addScaledVector(c.clone().sub(a), v / subdivisions);
    for (let u = 0; u < subdivisions; u++) {
      for (let v = 0; v < subdivisions - u; v++) {
        appendTriangle(point(u, v), point(u + 1, v), point(u, v + 1), mainTop, side);
        if (u + v < subdivisions - 1) {
          appendTriangle(point(u + 1, v), point(u + 1, v + 1), point(u, v + 1), mainTop, side);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.name = 'chalet-joined-snow-soft-volume';
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  // 上雪面用连续高度场法线；封边仍保留独立面法线，屋脊两坡不混合。
  const normals = geometry.getAttribute('normal');
  const epsilon = 0.001;
  for (const vertex of topVertexIndices) {
    const { x, z } = vertex.original;
    const height = (px: number, pz: number) => {
      const py = top(px);
      return py + snowLift(px, py, pz);
    };
    const centerX = Math.abs(x) < epsilon ? vertex.side * epsilon : x;
    const x0 = Math.max(-3.05, centerX - epsilon), x1 = Math.min(3.05, centerX + epsilon);
    const dx = (height(x1, z) - height(x0, z)) / Math.max(0.00001, x1 - x0);
    // 外边界取单边导数，避免将域外零位移误作雪面切线。
    const z0 = Math.max(-2.75, z - epsilon), z1 = Math.min(2.75, z + epsilon);
    const dz = (height(centerX, z1) - height(centerX, z0)) / Math.max(0.00001, z1 - z0);
    const normal = new THREE.Vector3(-dx, 1, -dz).normalize();
    normals.setXYZ(vertex.index, normal.x, normal.y, normal.z);
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.chaletSnowVolumeCandidate = true;
  const stats: ChaletSnowVolumeStats = {
    sourceTriangles: count / 3,
    candidateTriangles: vertices.length / 9,
    addedTriangles: vertices.length / 9 - count / 3,
    subdivisions, changedVertices, maxLift, addedDraws: 0, addedTextures: 0,
  };
  return { geometry, stats };
}
