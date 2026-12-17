import * as THREE from 'three';
import { MarchingCubes } from 'three/examples/jsm/objects/MarchingCubes.js';

export type PlushVolume = {
  radius: [number, number, number];
  at: [number, number, number];
  turn?: [number, number, number];
};

type CullingVolume = PlushVolume & {
  cullingRadius: number;
  cullingRx: number;
  cullingRy: number;
  cullingRz: number;
};
const ROUNDING_MARGIN = 64 * Number.EPSILON;
const MAX_FINITE = Number.MAX_VALUE;

/** 外点 k1≤k0/rMin，故 D≥rMin(k0−1)；超过 result+blend 的体积不参与平滑并集。 */
function canDiscardVolume(
  part: CullingVolume,
  px: number,
  py: number,
  pz: number,
  result: number,
  blend: number,
) {
  const radius = part.cullingRadius;
  if (!(radius > 0)) return false;
  const limit = result + blend;
  if (!(limit >= -MAX_FINITE && limit <= MAX_FINITE)) return false;
  const [rx, ry, rz] = part.radius;
  if (rx !== part.cullingRx || ry !== part.cullingRy || rz !== part.cullingRz) return false;
  const x = px / rx, y = py / ry, z = pz / rz;
  const squaredLength = x * x + y * y + z * z;
  const threshold = 1 + (limit > 0 ? limit : 0) / radius;
  const squaredThreshold = threshold * threshold;
  if (!(squaredLength <= MAX_FINITE && squaredThreshold <= MAX_FINITE)) return false;
  // 避免归一化除法、平方求和与阈值运算的舍入把平滑边界误判为外部。
  const magnitude = squaredLength > squaredThreshold ? squaredLength : squaredThreshold;
  const margin = ROUNDING_MARGIN * (magnitude > 1 ? magnitude : 1);
  return squaredLength - squaredThreshold > margin;
}

/** 软体的椭球距离场。平滑并集把肩颈和四肢接成同一块布面。 */
export function createPlushField(parts: PlushVolume[], blend = 0.014) {
  const cullingEnabled = blend > 0 && blend <= MAX_FINITE;
  const volumes = parts.map(part => {
    const q = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(...(part.turn || [0, 0, 0])),
    );
    const inverse = new THREE.Matrix4().makeRotationFromQuaternion(
      q.clone().invert(),
    ).elements;
    const matrix = new THREE.Matrix4().makeRotationFromQuaternion(q).elements;
    const extent = [0, 1, 2].map(axis =>
      Math.hypot(
        matrix[axis] * part.radius[0],
        matrix[axis + 4] * part.radius[1],
        matrix[axis + 8] * part.radius[2],
      ),
    );
    // 外点 k1≥k0/rMax；rMax≤1e9 保证 k1>1e-9，不触发旧的 k1<1e-10 负半径分支。
    // rMin≥1e-140 且归一化平方有限，使可剪枝外点的原k1保持正常有限。
    const usable = part.radius.every(radius => radius >= 1e-140 && radius <= 1e9);
    return { ...part, inverse, extent,
      cullingRx: part.radius[0], cullingRy: part.radius[1], cullingRz: part.radius[2],
      cullingRadius: usable ? Math.min(...part.radius) : 0 };
  });
  const bounds = new THREE.Box3();
  for (const part of volumes) {
    const center = new THREE.Vector3(...part.at);
    const extent = new THREE.Vector3(...part.extent);
    bounds.expandByPoint(center.clone().sub(extent));
    bounds.expandByPoint(center.add(extent));
  }
  bounds.expandByScalar(blend * 2.7);
  const value = (x: number, y: number, z: number) => {
    let result = 1;
    for (const part of volumes) {
      const dx = x - part.at[0];
      const dy = y - part.at[1];
      const dz = z - part.at[2];
      const m = part.inverse;
      const px = m[0] * dx + m[4] * dy + m[8] * dz;
      const py = m[1] * dx + m[5] * dy + m[9] * dz;
      const pz = m[2] * dx + m[6] * dy + m[10] * dz;
      if (cullingEnabled && canDiscardVolume(part, px, py, pz, result, blend)) continue;
      const [rx, ry, rz] = part.radius;
      const k0 = Math.hypot(px / rx, py / ry, pz / rz);
      const k1 = Math.hypot(px / (rx * rx), py / (ry * ry), pz / (rz * rz));
      const distance =
        k1 < 1e-10 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
      const h = Math.max(blend - Math.abs(result - distance), 0) / blend;
      result = Math.min(result, distance) - (h * h * h * blend) / 6;
    }
    return result;
  };
  const normal = (p: THREE.Vector3, out = new THREE.Vector3()) => {
    const e = 0.0004;
    return out
      .set(
        value(p.x + e, p.y, p.z) - value(p.x - e, p.y, p.z),
        value(p.x, p.y + e, p.z) - value(p.x, p.y - e, p.z),
        value(p.x, p.y, p.z + e) - value(p.x, p.y, p.z - e),
      )
      .normalize();
  };
  const project = (p: THREE.Vector3) => {
    let distance = value(p.x, p.y, p.z);
    if (distance < -0.012) return false;
    const direction = new THREE.Vector3();
    for (let i = 0; i < 3 && Math.abs(distance) > 0.00004; i++) {
      p.addScaledVector(normal(p, direction), -distance);
      distance = value(p.x, p.y, p.z);
    }
    return Math.abs(distance) < 0.0006;
  };
  // 若所有椭球距离D≥blend，smooth-min始终≥0：当result落在[0,blend]
  // 时，减项≤result³/(6*blend²)≤result/6。该包络只用于静态表面的网格采样。
  const surfaceSamplingBounds = () => {
    if (!(blend > 0 && blend < 1) || !volumes.length) return null;
    const boxes: THREE.Box3[] = [];
    for (const part of volumes) {
      if (!part.radius.every(radius => radius >= 1e-140 && radius <= 1e9) ||
          !part.at.every(position => Number.isFinite(position) && Math.abs(position) <= 1e6)) return null;
      const inflation = 1 + (blend + 1e-12) / Math.min(...part.radius), m = part.inverse;
      // 使用当前半径及距离场已经固定的逆旋转；调用方改动半径/中心后仍按当前值量测。
      const extent = new THREE.Vector3(...[0, 1, 2].map(axis => Math.hypot(
        m[axis * 4] * part.radius[0], m[axis * 4 + 1] * part.radius[1],
        m[axis * 4 + 2] * part.radius[2]) * inflation) as [number, number, number]);
      if (!extent.toArray().every(Number.isFinite)) return null;
      const center = new THREE.Vector3(...part.at);
      boxes.push(new THREE.Box3(center.clone().sub(extent), center.add(extent)));
    }
    return boxes;
  };
  return { value, normal, project, bounds, blend, surfaceSamplingBounds };
}

export type PlushField = ReturnType<typeof createPlushField>;

/** 复用 Three.js 的 MarchingCubes，仅在模型创建时计算，之后是普通静态 Mesh。 */
export function createPlushSurface(field: PlushField, resolution = 76) {
  const material = new THREE.MeshBasicMaterial();
  const polygonizer = new MarchingCubes(
    resolution,
    material,
    false,
    false,
    90000,
  );
  polygonizer.isolation = 0;
  const center = field.bounds.getCenter(new THREE.Vector3());
  const half = field.bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  // 避免对称爪尖恰好落在格点上，形成亚微米退化三角面。
  center.y += (half.y / resolution) * 0.137;
  const values = polygonizer.field;
  const boxes = field.surfaceSamplingBounds();
  const ranges = boxes?.map(box => {
    const low = box.min.clone().sub(center).divide(half).addScalar(1).multiplyScalar(resolution / 2);
    const high = box.max.clone().sub(center).divide(half).addScalar(1).multiplyScalar(resolution / 2);
    // 四格护圈完整保留跨零单元及MarchingCubes中心差分法线邻域。
    return { low: low.toArray().map(n => Math.floor(n) - 4), high: high.toArray().map(n => Math.ceil(n) + 4) };
  });
  values.fill(-1);
  for (let z = 0; z < resolution; z++) {
    const pz = center.z + ((z * 2) / resolution - 1) * half.z;
    for (let y = 0; y < resolution; y++) {
      const py = center.y + ((y * 2) / resolution - 1) * half.y;
      let first = ranges ? resolution : 0, last = ranges ? -1 : resolution - 1;
      for (const range of ranges ?? []) if (y >= range.low[1] && y <= range.high[1] &&
          z >= range.low[2] && z <= range.high[2]) {
        first = Math.min(first, Math.max(0, range.low[0]));
        last = Math.max(last, Math.min(resolution - 1, range.high[0]));
      }
      for (let x = first; x <= last; x++)
        values[(z * resolution + y) * resolution + x] = -field.value(
          center.x + ((x * 2) / resolution - 1) * half.x,
          py,
          pz,
        );
    }
  }
  polygonizer.update();
  const sourcePositions = polygonizer.geometry.getAttribute('position');
  const sourceNormals = polygonizer.geometry.getAttribute('normal');
  const count = polygonizer.geometry.drawRange.count;
  const positions: number[] = [];
  const normals: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  const welded = new Map<string, number>();
  const p = new THREE.Vector3();
  const normal = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    p.fromBufferAttribute(sourcePositions, i).multiply(half).add(center);
    const key = `${Math.round(p.x * 1e7)},${Math.round(p.y * 1e7)},${Math.round(p.z * 1e7)}`;
    let vertex = welded.get(key);
    if (vertex === undefined) {
      vertex = positions.length / 3;
      welded.set(key, vertex);
      positions.push(p.x, p.y, p.z);
      normal
        .set(
          sourceNormals.getX(i) / half.x,
          sourceNormals.getY(i) / half.y,
          sourceNormals.getZ(i) / half.z,
        )
        .normalize();
      normals.push(normal.x, normal.y, normal.z);
      uv.push(
        (p.z - field.bounds.min.z) / (half.z * 2),
        0.5 + Math.atan2(p.y - center.y, p.x - center.x) / (Math.PI * 2),
      );
    }
    indices.push(vertex);
  }
  const good: number[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const parent = Array.from({ length: positions.length / 3 }, (_, i) => i);
  const find = (n: number): number => {
    let current = n;
    while (parent[current] !== current) {
      parent[current] = parent[parent[current]];
      current = parent[current];
    }
    return current;
  };
  // 收缩格点附近的亚微米短边，同时修正相邻面的共用索引；直接删面会留下小孔。
  for (let i = 0; i < indices.length; i += 3) {
    const ia = indices[i];
    const ib = indices[i + 1];
    const ic = indices[i + 2];
    a.fromArray(positions, ia * 3);
    b.fromArray(positions, ib * 3);
    c.fromArray(positions, ic * 3);
    if (b.clone().sub(a).cross(c.clone().sub(a)).lengthSq() > 1e-24) continue;
    const candidates = [
      [ia, ib, a.distanceToSquared(b)],
      [ib, ic, b.distanceToSquared(c)],
      [ia, ic, a.distanceToSquared(c)],
    ];
    candidates.sort((left, right) => left[2] - right[2]);
    if (candidates[0][2] < 2.5e-11)
      parent[find(candidates[0][0])] = find(candidates[0][1]);
  }
  for (let i = 0; i < indices.length; i += 3) {
    const ia = find(indices[i]);
    const ib = find(indices[i + 1]);
    const ic = find(indices[i + 2]);
    a.fromArray(positions, ia * 3);
    b.fromArray(positions, ib * 3);
    c.fromArray(positions, ic * 3);
    if (
      ia !== ib &&
      ib !== ic &&
      ia !== ic &&
      b.sub(a).cross(c.sub(a)).lengthSq() > 1e-24
    )
      good.push(ia, ib, ic);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(good);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.surface = 'single-smooth-union';
  geometry.userData.generator = 'Three.js MarchingCubes';
  geometry.userData.resolution = resolution;
  polygonizer.geometry.dispose();
  material.dispose();
  return geometry;
}
