import fs from 'node:fs';
import * as THREE from 'three';
import { MarchingCubes } from 'three/examples/jsm/objects/MarchingCubes.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// 以公开雕塑造型和用户实拍为参考，用成熟 MarchingCubes 连续雕塑；不包含第三方模型数据。
const smoothMin = (a, b, k = 0.004) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const ellipsoid = (p, c, r) => {
  const v = p.map((n, i) => n - c[i]);
  const k0 = Math.hypot(...v.map((n, i) => n / r[i]));
  const k1 = Math.hypot(...v.map((n, i) => n / (r[i] * r[i])));
  return k1 < 1e-12 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
};
const capsule = (p, a, b, radius) => {
  const ab = b.map((n, i) => n - a[i]);
  const ap = p.map((n, i) => n - a[i]);
  const t = Math.max(
    0,
    Math.min(
      1,
      ap.reduce((sum, n, i) => sum + n * ab[i], 0) /
        ab.reduce((sum, n) => sum + n * n, 0),
    ),
  );
  return Math.hypot(...ap.map((n, i) => n - ab[i] * t)) - radius;
};
const union = fields => p =>
  fields.reduce((d, field) => smoothMin(d, field(p)), Infinity);
const e = (c, r) => p => ellipsoid(p, c, r);
const cap = (a, b, radius) => p => capsule(p, a, b, radius);
const taperedCap = (a, b, startRadius, endRadius) => p => {
  const ab = b.map((value, axis) => value - a[axis]);
  const ap = p.map((value, axis) => value - a[axis]);
  const t = Math.max(0, Math.min(1,
    ap.reduce((sum, value, axis) => sum + value * ab[axis], 0) /
    ab.reduce((sum, value) => sum + value * value, 0)));
  return capsule(p, a, b, startRadius + (endRadius - startRadius) * t);
};

// 本轮依据用户提供的标准水晶球：长圆额头、不收腰的脸颊、局部短突吻。
const HEAD_X = -0.025;
const headFields = [
  e([HEAD_X, 0.166, -0.003], [0.0265, 0.0295, 0.026]),
  e([HEAD_X, 0.153, 0.005], [0.025, 0.0165, 0.025]),
  // 仅缩短局部短突吻：前端后收5.5mm，保持眼眉以上头形与鼻吻圆厚。
  e([HEAD_X, 0.151, 0.026], [0.0125, 0.0105, 0.0105]),
  e([HEAD_X, 0.142, 0.009], [0.018, 0.008, 0.019]),
  e([HEAD_X, 0.138, -0.006], [0.015, 0.012, 0.017]),
  e([HEAD_X - 0.0215, 0.192, -0.005], [0.0085, 0.009, 0.0065]),
  e([HEAD_X + 0.0215, 0.192, -0.005], [0.0085, 0.009, 0.0065]),
];
const head = p => headFields.reduce((distance, field, index) =>
  smoothMin(distance, field(p), index === 2 ? 0.0041 : 0.0035), Infinity);

// 胖腹、臀部、两条外展坐腿和脚掌；前臂不再横穿整片腹部。
const armGuides = [
  [[-0.049, 0.134, 0.001], [-0.050, 0.116, 0.016], [-0.029, 0.103, 0.034], [0.005, 0.094, 0.042]],
  [[0.000, 0.134, -0.004], [0.014, 0.120, 0.012], [0.034, 0.108, 0.027], [0.029, 0.097, 0.044]],
];
const body = union([
  e([-0.025, 0.099, -0.003], [0.030, 0.036, 0.030]),
  e([-0.025, 0.089, 0.003], [0.032, 0.028, 0.030]),
  e([-0.025, 0.079, -0.012], [0.029, 0.0175, 0.027]),
  e([-0.025, 0.129, -0.006], [0.025, 0.023, 0.025]),
  e([-0.027, 0.088, -0.034], [0.006, 0.006, 0.006]),
  e([-0.046, 0.079, 0.009], [0.012, 0.017, 0.018]),
  // 左脚外下缘向球内收约1.5mm，保留前伸脚掌和自然坐姿。
  e([-0.048, 0.0758, 0.0265], [0.011, 0.0125, 0.0185]),
  e([-0.003, 0.079, 0.010], [0.0115, 0.017, 0.018]),
  e([0.001, 0.075, 0.027], [0.0115, 0.013, 0.019]),
  ...armGuides.flatMap(points => points.slice(1).map((end, index) =>
    taperedCap(points[index], end, 0.0084 - index * 0.0007, 0.0077 - index * 0.0007))),
  e([0.006, 0.094, 0.043], [0.0078, 0.0065, 0.008]),
  e([0.029, 0.097, 0.044], [0.0075, 0.007, 0.008]),
]);

// 短衫自然包住肩胸；前部真正雕掉V形领口，露出短颈与胸口。
const shirtTorso = union([
  e([-0.025, 0.099, -0.003], [0.030, 0.036, 0.030]),
  e([-0.025, 0.089, 0.003], [0.032, 0.028, 0.030]),
  e([-0.025, 0.079, -0.012], [0.029, 0.0175, 0.027]),
  e([-0.025, 0.129, -0.006], [0.025, 0.023, 0.025]),
]);
const shirtBase = p => {
  // 依照既有胖腹与胸的真实连续表面留1.2mm衣厚，前片不会被皮肤遮住。
  const volume = shirtTorso(p) - 0.0012;
  const lower = 0.113 + Math.sin(Math.atan2(p[0] + 0.025, p[2] + 0.006) * 2) * 0.0006;
  return -smoothMin(-volume, -Math.max(lower - p[1], p[1] - 0.147), 0.002);
};
const sleeveGuides = armGuides.map(([start, elbow]) => ({
  start, elbow,
  end: start.map((value, axis) => value + (elbow[axis] - value) * 0.62),
}));
const shortSleeve = ({ start, elbow, end }) => {
  const direction = end.map((value, axis) => value - start[axis]);
  const length = Math.hypot(...direction);
  // 与真实上臂同轴，皮肤距离场外留1.2mm；旧独立袖轴会使黄肩穿出红衣。
  const volume = taperedCap(start, elbow, 0.0084, 0.0077);
  return p => Math.max(volume(p) - 0.0012, p.reduce((sum, value, axis) =>
    sum + (value - end[axis]) * direction[axis] / length, 0));
};
const shirtVolume = union([
  shirtBase,
  ...sleeveGuides.map(shortSleeve),
]);
const shirt = p => {
  const vOpening = Math.max(0.1285 + Math.abs(p[0] - HEAD_X) * 0.80 - p[1], 0.003 - p[2]);
  const neckOpening = Math.max(Math.hypot(p[0] - HEAD_X, p[2] + 0.006) - 0.0145, 0.133 - p[1]);
  return Math.max(shirtVolume(p), -Math.min(vOpening, neckOpening));
};

// 小猪头稍仰并朝向维尼；叶耳宽、根部圆，向两侧柔软展开。
const PIG_X = 0.021;
const PIG_HEAD_CENTRE = new THREE.Vector3(PIG_X, 0.132, 0.026);
const PIG_HEAD_ROTATION = new THREE.Euler(-0.24, -0.64, 0.12);
const PIG_HEAD_QUATERNION = new THREE.Quaternion().setFromEuler(PIG_HEAD_ROTATION);
const PIG_HEAD_INVERSE = PIG_HEAD_QUATERNION.clone().invert();
const pigletEarLocal = (centre, lean) => p => {
  const dx = p[0] - centre[0], dy = p[1] - centre[1], dz = p[2] - centre[2];
  const x = Math.cos(lean) * dx + Math.sin(lean) * dy;
  const y = -Math.sin(lean) * dx + Math.cos(lean) * dy;
  const taper = 1 - 0.35 * Math.max(-1, Math.min(1, y / 0.016));
  return ellipsoid([x / taper, y, dz], [0, 0, 0], [0.0078, 0.016, 0.0044]);
};
const pigEarGuides = [
  { centre: [-0.0135, 0.020, -0.002], lean: 0.58 },
  { centre: [0.0135, 0.020, -0.002], lean: -0.58 },
];
const pigletHeadLocal = union([
  e([0, 0, 0], [0.0143, 0.0175, 0.015]),
  e([0, -0.004, 0.003], [0.0148, 0.0125, 0.0155]),
  e([0, -0.0045, 0.015], [0.0058, 0.005, 0.006]),
  e([0, -0.013, 0.004], [0.0085, 0.006, 0.009]),
  ...pigEarGuides.map(ear => pigletEarLocal(ear.centre, ear.lean)),
]);
const toPigHead = local => new THREE.Vector3(...local).applyQuaternion(PIG_HEAD_QUATERNION).add(PIG_HEAD_CENTRE).toArray();
const pigletHead = p => {
  const local = new THREE.Vector3(...p).sub(PIG_HEAD_CENTRE).applyQuaternion(PIG_HEAD_INVERSE);
  return pigletHeadLocal(local.toArray());
};
const piglet = union([
  pigletHead,
  e([PIG_X, 0.094, 0.030], [0.011, 0.023, 0.0125]),
  e([PIG_X, 0.115, 0.026], [0.007, 0.012, 0.009]),
  cap([0.011, 0.112, 0.031], [0.002, 0.114, 0.040], 0.0034),
  cap([0.002, 0.114, 0.040], [-0.006, 0.121, 0.037], 0.0034),
  cap([0.031, 0.112, 0.031], [0.026, 0.102, 0.043], 0.0034),
  cap([0.026, 0.102, 0.043], [0.016, 0.106, 0.044], 0.0034),
  cap([0.015, 0.075, 0.030], [0.013, 0.067, 0.042], 0.0037),
  cap([0.027, 0.075, 0.030], [0.030, 0.067, 0.041], 0.0037),
]);

const frontPoint = (sdf, x, y, offset = 0.0012) => {
  let low = 0.0,
    high = 0.085;
  for (let i = 0; i < 28; i++) {
    const z = (low + high) / 2;
    if (sdf([x, y, z]) < 0) low = z;
    else high = z;
  }
  return [x, y, low + offset];
};
const poohFeatures = {
  eyes: [-1, 1].map(side => frontPoint(head, HEAD_X + side * 0.0093, 0.1665, 0.0007)),
  nose: frontPoint(head, HEAD_X, 0.1545, 0.0016),
  brows: [-1, 1].map(side => [[0.013, 0.1745], [0.0093, 0.176], [0.0055, 0.1748]]
    .map(([x, y]) => frontPoint(head, HEAD_X + side * x, y, 0.00065))),
  smile: [[-0.0095, 0.150], [-0.005, 0.1465], [0, 0.1453], [0.005, 0.1465], [0.0095, 0.150]]
    .map(([x, y]) => frontPoint(head, HEAD_X + x, y, 0.00045)),
};
const pigletFeatures = {
  eyes: [-0.0054, 0.0054].map(x => toPigHead(frontPoint(pigletHeadLocal, x, 0.0025, 0.00055))),
  nose: toPigHead(frontPoint(pigletHeadLocal, 0, -0.004, 0.00055)),
  brows: [-0.0054, 0.0054].map(x => [[x - 0.0016, 0.007], [x, 0.008], [x + 0.0016, 0.007]]
    .map(([px, py]) => toPigHead(frontPoint(pigletHeadLocal, px, py, 0.00045)))),
  smile: [[-0.004, -0.009], [0, -0.011], [0.004, -0.009]]
    .map(([x, y]) => toPigHead(frontPoint(pigletHeadLocal, x, y, 0.0004))),
  ears: pigEarGuides.map(ear => {
    const centre = frontPoint(pigletHeadLocal, ear.centre[0], ear.centre[1], 0.00035);
    const quaternion = PIG_HEAD_QUATERNION.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, ear.lean)));
    return { centre: toPigHead(centre), rotation: new THREE.Euler().setFromQuaternion(quaternion).toArray().slice(0, 3) };
  }),
  headCentre: PIG_HEAD_CENTRE.toArray(),
  headRotation: PIG_HEAD_ROTATION.toArray().slice(0, 3),
  bodyCentre: [PIG_X, 0.094, 0.030],
};
const shirtFeatures = {
  hem: [-0.048, -0.037, -0.025, -0.013, -0.002].map(x => frontPoint(shirt, x, 0.1143, 0.0003)),
  cuffs: sleeveGuides.map(({ start, elbow, end }) => {
    const axis = new THREE.Vector3(...elbow).sub(new THREE.Vector3(...start)).normalize();
    const u = axis.clone().cross(new THREE.Vector3(0, 0, 1)).normalize();
    const v = axis.clone().cross(u).normalize();
    const centre = new THREE.Vector3(...end).addScaledVector(axis, -0.00035);
    const radius = 0.0084 + (0.0077 - 0.0084) * 0.62 + 0.00145;
    return Array.from({ length: 32 }, (_, index) => {
      const angle = index / 32 * Math.PI * 2;
      return centre.clone().addScaledVector(u, Math.cos(angle) * radius)
        .addScaledVector(v, Math.sin(angle) * radius).toArray();
    });
  }),
  collar: [-0.018, -0.009, 0, 0.009, 0.018].map(x =>
    frontPoint(shirt, HEAD_X + x, 0.1282 + Math.abs(x) * 0.80, 0.00025)),
};
const anatomy = {
  revision: 'reference-anatomy-v7',
  poohHeadAxis: HEAD_X,
  poohEyeY: 0.1665,
  poohNoseY: 0.1545,
  poohVisibleChinY: 0.139,
  poohBodyFloorY: 0.062,
  armGuides,
  pigletBodyCentre: pigletFeatures.bodyCentre,
  pigletHeadCentre: pigletFeatures.headCentre,
};

const parts = {};
function closedIndices(name, position, source) {
  const indices = [];
  const edges = new Map();
  const neighbours = new Map();
  let collapsed = 0;
  for (let offset = 0; offset < source.length; offset += 3) {
    const ids = source.slice(offset, offset + 3);
    const points = ids.map(index => position.slice(index * 3, index * 3 + 3));
    const a = points[1].map((value, axis) => value - points[0][axis]);
    const b = points[2].map((value, axis) => value - points[0][axis]);
    const area = Math.hypot(a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
    // 顶点焊接偶尔将极短边折成零面积面；删除后必须仍是闭合连续实体。
    if (area === 0) { collapsed++; continue; }
    indices.push(...ids);
    for (let side = 0; side < 3; side++) {
      const from = ids[side], to = ids[(side + 1) % 3];
      const edge = [from, to].sort((a, b) => a - b).join(':');
      edges.set(edge, (edges.get(edge) ?? 0) + 1);
      for (const [start, end] of [[from, to], [to, from]]) {
        if (!neighbours.has(start)) neighbours.set(start, new Set());
        neighbours.get(start).add(end);
      }
    }
  }
  if (![...edges.values()].every(count => count === 2))
    throw new Error(`${name} 量化后的曲面不闭合`);
  const visited = new Set(), stack = [neighbours.keys().next().value];
  while (stack.length) {
    const vertex = stack.pop();
    if (visited.has(vertex)) continue;
    visited.add(vertex);
    for (const neighbour of neighbours.get(vertex))
      if (!visited.has(neighbour)) stack.push(neighbour);
  }
  if (visited.size !== neighbours.size) throw new Error(`${name} 量化后的曲面不连通`);
  if (collapsed) console.log(name, { collapsedTrianglesRemoved: collapsed });
  return indices;
}
function sculpt(name, sdf, min, max, resolution) {
  const span = max.map((n, i) => n - min[i]);
  const marching = new MarchingCubes(
    resolution,
    new THREE.MeshStandardMaterial(),
    false,
    false,
    40000,
  );
  marching.isolation = 0;
  for (let z = 0; z < resolution; z++)
    for (let y = 0; y < resolution; y++)
      for (let x = 0; x < resolution; x++) {
        const p = [
          min[0] + (span[0] * x) / resolution,
          min[1] + (span[1] * y) / resolution,
          min[2] + (span[2] * z) / resolution,
        ];
        marching.field[x + y * resolution + z * resolution ** 2] = -sdf(p);
      }
  marching.update();
  const count = marching.geometry.drawRange.count;
  const raw = new THREE.BufferGeometry();
  const positions = Array.from(
    marching.geometry.attributes.position.array.slice(0, count * 3),
  );
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    positions[i] = min[axis] + (positions[i] + 1) * 0.5 * span[axis];
  }
  raw.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const geometry = mergeVertices(raw, 0.0000001);
  // 距离场的平滑法线与三角格方向无关，避免低曲率脸颊和手腕出现棋盘分面。
  const surfacePositions = geometry.getAttribute('position');
  const smoothNormals = new Float32Array(surfacePositions.count * 3);
  const epsilon = 0.00004;
  for (let vertex = 0; vertex < surfacePositions.count; vertex++) {
    const point = [surfacePositions.getX(vertex), surfacePositions.getY(vertex), surfacePositions.getZ(vertex)];
    const gradient = point.map((_, axis) => {
      const positive = point.slice(), negative = point.slice();
      positive[axis] += epsilon;
      negative[axis] -= epsilon;
      return sdf(positive) - sdf(negative);
    });
    const length = Math.hypot(...gradient);
    if (!Number.isFinite(length) || length < 1e-12) throw new Error(`${name} 缺少有效曲面法线`);
    gradient.forEach((value, axis) => smoothNormals[vertex * 3 + axis] = value / length);
  }
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(smoothNormals, 3));
  const position = geometry.attributes.position,
    normal = geometry.attributes.normal;
  const qPositions = Array.from(position.array, n => Math.round(n * 10000000));
  const qNormals = Array.from(normal.array, n => Math.round(n * 10000));
  parts[name] = {
    position: qPositions,
    normal: qNormals,
    index: closedIndices(name, qPositions, Array.from(geometry.index.array)),
  };
  console.log(name, {
    vertices: position.count,
    triangles: parts[name].index.length / 3,
  });
}
sculpt('poohHead', head, [-0.065, 0.116, -0.040], [0.015, 0.212, 0.057], 59);
sculpt('poohBody', body, [-0.073, 0.052, -0.052], [0.053, 0.160, 0.067], 61);
sculpt('poohShirt', shirt, [-0.066, 0.102, -0.045], [0.028, 0.157, 0.044], 59);
sculpt('piglet', piglet, [-0.017, 0.055, -0.008], [0.062, 0.179, 0.064], 55);
// 鼻背按最终量化后的实际吻部三角面贴合，周缘埋入皮肤，侧看不漂浮。
const headGeometry = new THREE.BufferGeometry();
headGeometry.setAttribute('position', new THREE.Float32BufferAttribute(
  parts.poohHead.position.map(n => n / 10000000), 3));
headGeometry.setIndex(parts.poohHead.index);
const headMesh = new THREE.Mesh(headGeometry, new THREE.MeshBasicMaterial());
const nose = new THREE.SphereGeometry(1, 32, 20);
nose.deleteAttribute('uv');
nose.deleteAttribute('normal');
const nosePosition = nose.getAttribute('position');
const noseRay = new THREE.Raycaster();
for (let i = 0; i < nosePosition.count; i++) {
  const nx = nosePosition.getX(i), ny = nosePosition.getY(i), nz = nosePosition.getZ(i);
  const x = HEAD_X + nx * 0.0045 * (0.85 + 0.15 * ny);
  const y = 0.1545 + ny * 0.003;
  noseRay.set(new THREE.Vector3(x, y, 1), new THREE.Vector3(0, 0, -1));
  const hit = noseRay.intersectObject(headMesh)[0];
  if (!hit) throw new Error('鼻部缺少连续吻部承托面');
  nosePosition.setXYZ(i, x, y, hit.point.z - 0.0008 + nz * 0.0024);
}
const noseGeometry = mergeVertices(nose, 0.0000001);
noseGeometry.computeVertexNormals();
parts.poohNose = {
  position: Array.from(noseGeometry.attributes.position.array, n => Math.round(n * 10000000)),
  normal: Array.from(noseGeometry.attributes.normal.array, n => Math.round(n * 10000)),
  index: Array.from(noseGeometry.index.array),
};
console.log('poohNose', { vertices: noseGeometry.attributes.position.count,
  triangles: noseGeometry.index.count / 3 });
// 保留全部量化整数，只改变无损存储；三个轴分别预测以降低差值。
function pack(values, stride) {
  const previous = new Int32Array(stride),
    bytes = [];
  for (let i = 0; i < values.length; i++) {
    const channel = i % stride,
      delta = values[i] - previous[channel];
    previous[channel] = values[i];
    let encoded = ((delta << 1) ^ (delta >> 31)) >>> 0;
    while (encoded > 127) {
      bytes.push((encoded & 127) | 128);
      encoded >>>= 7;
    }
    bytes.push(encoded);
  }
  return Buffer.from(bytes).toString('base64');
}
const packedParts = Object.fromEntries(
  Object.entries(parts).map(([name, data]) => [
    name,
    {
      vertexCount: data.position.length / 3,
      indexCount: data.index.length,
      position: pack(data.position, 3),
      normal: pack(data.normal, 3),
      index: pack(data.index, 1),
    },
  ]),
);
fs.writeFileSync(
  new URL('./sculpt.json', import.meta.url),
  JSON.stringify({
    positionScale: 10000000,
    encoding: 'base64-zigzag-delta-v1',
    parts: packedParts,
    poohFeatures,
    pigletFeatures,
    shirtFeatures,
    anatomy,
    provenance:
      '依据用户球体照片及公开雕塑视觉参考，使用 Three.js MIT MarchingCubes 原创连续建模；未使用第三方模型文件。',
  }),
);
