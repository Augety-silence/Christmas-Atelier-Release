import * as THREE from 'three';
import { textileSurface } from '../materials';

/** 床品用一块连续双层网格：布的落边与填充轮廓来自几何，织纹复用全屋材质。 */
function clothGrid(
  name: string, nx: number, nz: number,
  sample: (u: number, v: number, upper: boolean) => THREE.Vector3,
  material: THREE.Material,
  unfoldedMeters: [number, number] = [2.62, 3.34],
) {
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  const layer = (nx + 1) * (nz + 1);
  for (const upper of [true, false]) {
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const point = sample(i / nx, j / nz, upper);
      positions.push(point.x, point.y, point.z);
      // 经向长度按展开尺寸投射，垂布不压成一条拉伸的纹理。
      uv.push(i / nx * unfoldedMeters[0] / 0.08, j / nz * unfoldedMeters[1] / 0.08);
    }
    const offset = upper ? 0 : layer;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = offset + j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      indices.push(a, upper ? c : b, upper ? b : c, b, upper ? c : d, upper ? d : c);
    }
  }
  const edge: number[] = [];
  for (let i = 0; i < nx; i++) edge.push(i);
  for (let j = 0; j < nz; j++) edge.push(j * (nx + 1) + nx);
  for (let i = nx; i > 0; i--) edge.push(nz * (nx + 1) + i);
  for (let j = nz; j > 0; j--) edge.push(j * (nx + 1));
  for (let i = 0; i < edge.length; i++) {
    const a = edge[i], b = edge[(i + 1) % edge.length];
    indices.push(a, b, a + layer, b, b + layer, a + layer);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name; mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.closedCloth = true;
  mesh.userData.layerVertices = layer;
  return mesh;
}
const smooth = THREE.MathUtils.smoothstep;
const bump = (x: number, scale: number) => Math.exp(-((x / scale) ** 2));
// 始终高于两侧支撑的软最大值，消除夹持边界的直线法线跳变。
const softMaximum = (a: number, b: number, blend = 0.012) => {
  const maximum = Math.max(a, b);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return maximum;
  return maximum + blend * Math.log1p(Math.exp(-Math.abs(a - b) / blend));
};

/** 只给凹谷加极浅的静态遮蔽；取实际邻域曲率，不画条纹，也不压暗布口。 */
function addClothConcavity(mesh: THREE.Mesh, nx: number, nz: number, limit = 0.06) {
  const positions = mesh.geometry.getAttribute('position');
  const normals = mesh.geometry.getAttribute('normal');
  const colors = new Float32Array(positions.count * 3).fill(1);
  const point = new THREE.Vector3(), normal = new THREE.Vector3();
  const delta = new THREE.Vector3(), mean = new THREE.Vector3();
  let maximum = 0;
  for (let j = 1; j < nz; j++) for (let i = 1; i < nx; i++) {
    const index = j * (nx + 1) + i;
    point.fromBufferAttribute(positions, index); normal.fromBufferAttribute(normals, index);
    mean.set(0, 0, 0);
    let distance = 0;
    for (const step of [1, 2]) for (const [di, dj] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
      if (i + di < 0 || i + di > nx || j + dj < 0 || j + dj > nz) continue;
      delta.fromBufferAttribute(positions, (j + dj) * (nx + 1) + i + di).sub(point);
      mean.add(delta); distance += delta.length();
    }
    const curvature = Math.max(0, mean.dot(normal) / Math.max(distance, 0.0001));
    const edgeFade = Math.min(1, Math.min(i, nx - i, j, nz - j) / 2);
    const darkness = limit * smooth(curvature, 0.012, 0.14) * edgeFade;
    maximum = Math.max(maximum, darkness);
    colors[index * 3] = colors[index * 3 + 1] = colors[index * 3 + 2] = 1 - darkness;
  }
  mesh.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  mesh.userData.staticConcavityAO = {maximum, limit, method: 'surface-neighbour-curvature'};
}

/** 米白床单包住真实床垫，薄落边停在床框上沿；不会做成第二块硬床垫。 */
export function createBedSheet() {
  const sheet = clothGrid('basement-draped-sheet', 52, 66, (u, v, upper) => {
    const rawX = (u - 0.5) * 3.04;
    const rawZ = -1.52 + v * 3.47;
    const side = Math.max(0, (Math.abs(rawX) - 1.18) / 0.34);
    const foot = Math.max(0, (rawZ - 1.545) / 0.405);
    const sideTurn = Math.min(1, side / 0.24) * Math.PI / 2;
    const footTurn = Math.min(1, foot / 0.24) * Math.PI / 2;
    let x = side > 0 ? Math.sign(rawX) * (1.18 + 0.078 * Math.sin(sideTurn)) : rawX;
    let z = foot > 0 ? 1.545 + 0.078 * Math.sin(footTurn) : rawZ;
    const sideDrop = 0.035 * (1 - Math.cos(sideTurn)) + 0.190 * smooth(side, 0.20, 1);
    const footDrop = 0.035 * (1 - Math.cos(footTurn)) + 0.195 * smooth(foot, 0.20, 1);
    const travel = rawZ + (rawX < 0 ? 0.13 : -0.09) * side ** 2;
    const fold = (0.008 * bump(travel - (rawX < 0 ? 0.24 : 0.47), 0.19) -
      0.004 * bump(travel - (rawX < 0 ? 0.49 : 0.72), 0.12) +
      0.006 * bump(travel - (rawX < 0 ? 1.05 : 1.32), 0.27)) * smooth(side, 0.24, 1);
    // 床尾薄布松弛地斜叠，顶面的小折峰向前垂过渡，不做齐整第二层床垫。
    const relaxedFoot = 0.023 * bump(rawZ - 1.25 + rawX * 0.26, 0.22) * bump(rawX + 0.45, 0.70) +
      0.011 * bump(rawZ - 1.39 - rawX * 0.21, 0.14) * bump(rawX - 0.69, 0.42);
    // 保留2mm展开余量，远离收褶的薄裙边也有实际布幅，不能压成竖直共线封边。
    x += Math.sign(x) * smooth(side, 0.24, 1) * (0.002 + 0.006 *
      (bump(travel - 0.24, 0.25) - 0.6 * bump(travel - 0.82, 0.19) + 0.8 * bump(travel - 1.38, 0.30)));
    z += smooth(foot, 0.24, 1) * (0.002 + 0.006 *
      (bump(rawX + 0.72, 0.32) - 0.7 * bump(rawX - 0.10, 0.23) + 0.6 * bump(rawX - 0.84, 0.26)));
    const looseHem = smooth(foot, 0.14, 1) * (0.025 * bump(rawX + 0.57, 0.29) +
      0.013 * bump(rawX - 0.53, 0.37));
    return new THREE.Vector3(x, 0.653 - Math.max(sideDrop, footDrop) + fold + relaxedFoot + looseHem +
      (upper ? 0.003 : 0), z);
  }, textileSurface('#efe5d3'), [3.04, 3.47]);
  sheet.userData.thickness = 0.003;
  sheet.userData.gravityDrape = 'mattress-sides-and-foot';
  return sheet;
}

/** 被心有宽缓峰谷，越过床垫边缘才受重力垂落；不以平整软垫冒充棉被。 */
export function createDrapedDuvet(sheet?: THREE.Mesh) {
  const group = new THREE.Group(); group.name = 'basement-soft-duvet';
  const actualSheet = sheet ?? createBedSheet();
  const cells = new Map<string, THREE.Vector3[][]>();
  const cellSize = 0.10;
  const sheetPositions = actualSheet.geometry.getAttribute('position');
  const sheetIndices = actualSheet.geometry.index;
  if (!sheetIndices) throw new Error('被体支撑需要真实闭合床单');
  for (let i = 0; i < sheetIndices.count; i += 3) {
    const ids = [sheetIndices.getX(i), sheetIndices.getX(i + 1), sheetIndices.getX(i + 2)];
    if (ids.some(id => id >= actualSheet.userData.layerVertices)) continue;
    const triangle = ids.map(id => new THREE.Vector3().fromBufferAttribute(sheetPositions, id));
    const bounds = new THREE.Box3().setFromPoints(triangle);
    for (let x = Math.floor(bounds.min.x / cellSize); x <= Math.floor(bounds.max.x / cellSize); x++)
      for (let z = Math.floor(bounds.min.z / cellSize); z <= Math.floor(bounds.max.z / cellSize); z++) {
        const key = `${x}:${z}`, list = cells.get(key) ?? [];
        list.push(triangle); cells.set(key, list);
      }
  }
  const heightCache = new Map<string, number>();
  const realSheetHeight = (x: number, z: number) => {
    const key = `${x.toFixed(7)}:${z.toFixed(7)}`;
    const cached = heightCache.get(key);
    if (cached !== undefined) return cached;
    let highest = -Infinity;
    for (const [a, b, c] of cells.get(`${Math.floor(x / cellSize)}:${Math.floor(z / cellSize)}`) ?? []) {
      const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      if (Math.abs(d) < 1e-14) continue;
      const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / d;
      const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / d;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      highest = Math.max(highest, u * a.y + v * b.y + (1 - u - v) * c.y + 0.006);
    }
    heightCache.set(key, highest);
    return highest;
  };
  const sample = (u: number, v: number, upper: boolean) => {
    const rawX = (u - 0.5) * 3.10;
    // 一侧被角稍向内带回，改变布长与落边高度，保留原床垫和床尾方向。
    const rawZ = -0.64 + v * 2.58 - 0.15 * bump(rawX + 1.08, 0.52) * smooth(v, 0.62, 1);
    const side = Math.max(0, (Math.abs(rawX) - 1.13) / 0.42);
    const foot = Math.max(0, (rawZ - 1.45) / 0.49);
    const sideTurn = Math.min(1, side / 0.38) * Math.PI / 2;
    const footTurn = Math.min(1, foot / 0.45) * Math.PI / 2;
    let x = side > 0 ? Math.sign(rawX) * (1.13 + 0.164 * Math.sin(sideTurn)) : rawX;
    let z = foot > 0 ? 1.45 + 0.190 * Math.sin(footTurn) : rawZ;
    const softness = (1 - smooth(side, 0.02, 0.83)) * (1 - smooth(foot, 0.02, 0.88));
    const headTaper = smooth(rawZ, -0.64, -0.47);
    const crown = 0.020 * Math.max(0, 1 - (x / 1.27) ** 2) ** 0.85;
    // 每道褶有自己的弯向与终点，软峰旁留凹谷，不把整张被面铺成平行波。
    const shoulder = z + 0.13 - 0.24 * x - 0.17 * bump(x + 0.40, 0.46) +
      0.07 * bump(x - 0.61, 0.32);
    const longFold = x - 0.27 - 0.23 * z - 0.15 * bump(z - 0.42, 0.39) +
      0.12 * bump(z - 0.88, 0.29);
    const folds = 0.104 * bump(shoulder, 0.29) * bump(x + 0.26, 0.64) -
      0.045 * bump(shoulder - 0.33, 0.19) * bump(x + 0.38, 0.75) +
      0.112 * bump(longFold, 0.32) * bump(z - 0.30, 0.43) -
      0.047 * bump(longFold + 0.36, 0.17) * bump(z - 0.42, 0.60) +
      0.079 * bump(z - 1.13 + 0.23 * x, 0.30) * bump(x + 0.62, 0.62) -
      0.022 * bump(z - 0.91 + 0.23 * x, 0.14) * bump(x + 0.62, 0.49) +
      0.037 * bump(z + 0.40 - 0.15 * x, 0.16) * bump(x - 0.76, 0.40) -
      0.024 * bump(x + 0.78 - 0.13 * z, 0.14) * bump(z - 0.26, 0.59) +
      0.054 * bump(x + 0.52 + 0.14 * z, 0.33) * bump(z - 0.74, 0.35);
    const localGathers = 0.020 * bump(z - 0.68 + 0.38 * x, 0.085) * bump(x + 0.89, 0.36) -
      0.010 * bump(z - 0.79 + 0.38 * x, 0.065) * bump(x + 0.88, 0.32) +
      0.019 * bump(x - 0.89 + 0.20 * (z - 0.3), 0.08) * bump(z - 0.30, 0.44);
    // 被心在偏左中段自然塌落，旁边保留宽缓填充；短收褶在布面内部逐渐消失。
    const settledCore = -0.032 * bump(x + 0.27, 0.58) * bump(z - 0.57, 0.51) +
      0.022 * bump(x - 0.61, 0.43) * bump(z - 0.31, 0.63);
    const taperedGathers = -0.016 * bump(z - 0.77 + 0.31 * x + 0.045 * bump(x + 0.24, 0.35), 0.075) *
      bump(x + 0.32, 0.47) + 0.011 * bump(z - 0.88 + 0.31 * x, 0.11) * bump(x + 0.24, 0.49) -
      0.013 * bump(x - 0.83 - 0.15 * z, 0.075) * bump(z - 0.70, 0.38);
    // 两侧的布长不同。非周期收褶沿床面转入裙边，角部合并成连续软落边。
    const sideFlow = smooth(side, 0.14, 0.72), footFlow = smooth(foot, 0.17, 0.76);
    const sideTravel = rawZ + (rawX < 0 ? 0.13 : -0.11) * side ** 2 -
      0.065 * bump(side - 0.51, 0.25);
    const sideProfile = rawX < 0 ?
      0.010 + 0.051 * bump(sideTravel - 0.11, 0.20) - 0.023 * bump(sideTravel - 0.34, 0.12) +
        0.059 * bump(sideTravel - 0.83, 0.24) - 0.025 * bump(sideTravel - 1.10, 0.14) +
        0.044 * bump(sideTravel - 1.50, 0.24) :
      0.010 + 0.056 * bump(sideTravel - 0.32, 0.25) - 0.024 * bump(sideTravel - 0.59, 0.14) +
        0.045 * bump(sideTravel - 1.06, 0.21) - 0.021 * bump(sideTravel - 1.28, 0.13) +
        0.050 * bump(sideTravel - 1.70, 0.28);
    const footProfile = 0.009 + 0.043 * bump(rawX + 0.79 - 0.045 * foot, 0.21) +
      0.035 * bump(rawX - 0.20 + 0.065 * foot, 0.28) + 0.031 * bump(rawX - 0.94, 0.19) -
      0.013 * bump(rawX + 0.37, 0.15) - 0.010 * bump(rawX - 0.64, 0.16);
    const hemLength = rawX < 0 ? 0.281 - 0.069 * bump(rawZ - 1.66, 0.44) :
      0.255 + 0.009 * bump(rawZ - 0.72, 0.48);
    const sideDrop = 0.022 * (1 - Math.cos(sideTurn)) + hemLength * smooth(side, 0.29, 1);
    const footDrop = 0.022 * (1 - Math.cos(footTurn)) +
      0.279 * smooth(foot, 0.33, 1);
    const drop = (sideDrop + footDrop + Math.sqrt((sideDrop - footDrop) ** 2 + 0.012 ** 2)) / 2 - 0.006;
    const corner = smooth(side, 0.28, 1) * smooth(foot, 0.25, 1);
    // 宽纵褶向外软弯，末角向内收圆；两条下沿用不同浅弧，不拉成一根直线。
    const sideBow = 0.031 * Math.sin(Math.PI * smooth(side, 0.12, 1));
    const footBow = 0.023 * Math.sin(Math.PI * smooth(foot, 0.14, 1));
    const sideVolume = 0.73 + 0.27 * bump(side - 0.54, 0.27);
    x += Math.sign(x) * (sideFlow * (sideProfile * sideVolume * (1 - 0.28 * corner) + 0.006 * side) +
      sideBow - (rawX < 0 ? 0.065 : 0.032) * corner);
    z += footFlow * (footProfile + 0.006 * foot) + footBow - (rawX < 0 ? 0.067 : 0.036) * corner;
    const sideArc = rawX < 0 ?
      0.063 * bump(rawZ - 0.22, 0.39) + 0.095 * bump(rawZ - 1.17, 0.37) - 0.014 * bump(rawZ - 0.68, 0.25) :
      0.079 * bump(rawZ - 0.52, 0.43) + 0.065 * bump(rawZ - 1.52, 0.36) - 0.014 * bump(rawZ - 1.06, 0.24);
    const footArc = 0.099 * bump(rawX + 0.73, 0.39) + 0.056 * bump(rawX - 0.27, 0.50) -
      0.010 * bump(rawX - 0.93, 0.24);
    // 宽弯从转边进入垂布中段；下落方向也弯曲，避免只有底边起伏的平布墙。
    const sideMiddle = smooth(side, 0.08, 0.32) * (1 - smooth(side, 0.74, 1)) *
      (0.023 * bump(sideTravel - (rawX < 0 ? 0.12 : 0.34), 0.26) -
        0.014 * bump(sideTravel - (rawX < 0 ? 0.38 : 0.63), 0.15) +
        0.027 * bump(sideTravel - (rawX < 0 ? 0.84 : 1.08), 0.29));
    const sideEntry = (1 - smooth(side, 0.31, 0.62)) * smooth(side, 0, 0.12) *
      (0.016 * bump(sideTravel - (rawX < 0 ? 0.12 : 0.34), 0.25) +
        0.020 * bump(sideTravel - (rawX < 0 ? 0.83 : 1.06), 0.28));
    const skirtFold = (sideFlow * sideArc + footFlow * footArc) / (1 + corner) +
      (sideMiddle + sideEntry) * (1 - 0.45 * corner) + 0.019 * corner;
    const shapeTop = 0.681 + 0.018 * headTaper +
      (crown + folds + localGathers + settledCore + taperedGathers) * softness * headTaper - drop + skirtFold;
    const thickness = 0.010 + (0.091 + 0.48 * Math.max(0, folds) -
      0.022 * bump(x + 0.27, 0.58) * bump(z - 0.57, 0.51)) * softness * headTaper;
    // 支撑范围按真实床垫的55mm圆角计算，裙边停在34cm床框之上。
    const dx = Math.max(0, Math.abs(x) - 1.175), dz = Math.max(0, Math.abs(z) - 1.545);
    const round = 0.055 ** 2 - dx ** 2 - dz ** 2;
    const support = round >= 0 ? 0.585 + Math.sqrt(round) + 0.015 : -Infinity;
    // 床单曲面外包床垫圆角，底层沿布面抬4mm，避免边缘白布穿过被子。
    const sx = (Math.abs(x) - 1.18) / 0.078, sz = (z - 1.545) / 0.078;
    const sheetDropX = sx > 0 ? 0.035 * (1 - Math.sqrt(Math.max(0, 1 - sx ** 2))) : 0;
    const sheetDropZ = sz > 0 ? 0.035 * (1 - Math.sqrt(Math.max(0, 1 - sz ** 2))) : 0;
    const analyticalSheetSupport = Math.abs(x) <= 1.258 && z >= -1.52 && z <= 1.623 ?
      0.656 - Math.max(sheetDropX, sheetDropZ) + 0.006 +
        0.023 * bump(z - 1.25 + x * 0.26, 0.22) * bump(x + 0.45, 0.70) +
        0.011 * bump(z - 1.39 - x * 0.21, 0.14) * bump(x - 0.69, 0.42) : -Infinity;
    // 软布边缘超出旧圆角范围时仍量取真实床单，避免被角切入松褶。
    // 一个被面三角形覆盖约四厘米；局部支撑包络同时覆盖连续面中点，
    // 防止三顶点都在床单之外、三角形却斜切进入圆角松褶。
    let sheetSupport = analyticalSheetSupport;
    for (const dx of [-0.026, 0, 0.026]) for (const dz of [-0.028, 0, 0.028])
      sheetSupport = Math.max(sheetSupport, realSheetHeight(x + dx, z + dz));
    const top = softMaximum(shapeTop, softMaximum(support + 0.017, sheetSupport + 0.017));
    const bottom = Math.max(support, sheetSupport, top - thickness);
    return new THREE.Vector3(x, upper ? top : bottom, z);
  };
  const mesh = clothGrid('cushion-soft-body', 72, 80, sample, textileSurface('#ded0b8', 'linen', true), [3.10, 2.58]);
  addClothConcavity(mesh, 72, 80);
  if (!sheet) actualSheet.geometry.dispose();
  group.add(mesh);
  group.userData.textile = 'duvet';
  group.userData.dimensions = [2.66, 0.49, 2.32];
  group.userData.supportRegion = {minX: -1.1, maxX: 1.1, minZ: -0.50, maxZ: 1.42};
  group.userData.beddingFinish = 'settled-linen-core-with-tapered-gathers-and-turned-left-corner';
  group.userData.topSampling = 'closed-11826-vertex-cloth-grid';
  return group;
}

/** 枕头是收口矩形布袋，鼓起四角与局部压痕连续相接，不再做成薄扁椭圆。 */
export function createBedPillow(left: boolean) {
  const root = new THREE.Group(); root.name = 'basement-bed-pillow';
  const width = left ? 0.97 : 1.0, depth = left ? 0.66 : 0.64;
  const sample = (u: number, v: number, upper: boolean) => {
    const a = u * 2 - 1, b = v * 2 - 1;
    const corner = smooth(Math.abs(a), 0.64, 1) * smooth(Math.abs(b), 0.60, 1);
    // 角部留有填充的布耳，布口轻微歪斜；轮廓不再围成一圈竖直硬壁。
    const x = a * width / 2 * (1 - 0.032 * corner) + 0.008 * a * b +
      0.004 * b * bump(a - (left ? -0.48 : 0.55), 0.42);
    const z = b * depth / 2 * (1 - 0.028 * corner) + 0.006 * a * (1 - b ** 2);
    const envelope = Math.max(0, (1 - a ** 2) * (1 - b ** 2)) ** 0.82;
    const patch = (ca: number, cb: number, sa: number, sb: number) =>
      bump(a - ca, sa) * bump(b - cb, sb);
    // 一只连续低缓布袋覆盖到角附近，取消四个独立丘体，只留很宽的轻微偏斜。
    const wholeEnvelope = Math.max(0, (1 - a ** 4) * (1 - b ** 4)) ** 0.72;
    const filling = ((left ? 0.174 : 0.159) +
      (left ? 0.025 : 0.019) * patch(left ? -0.32 : -0.25, -0.15, 0.85, 0.75)) * wholeEnvelope;
    const dentA = left ? -0.21 : 0.19, dentB = left ? 0.11 : -0.03;
    const dent = (left ? 0.040 : 0.029) * patch(dentA, dentB, 0.47, 0.50) * wholeEnvelope;
    // 收褶由窄谷和偏向一边的宽软峰组成，各自弯曲、长短不等。
    const gather = (distance: number, span: number, amount: number) =>
      -amount * bump(distance, span) + 0.42 * amount * bump(distance - span * 1.9, span * 1.65);
    const frontLeft = gather(a + (left ? 0.61 : 0.48) - 0.19 * (1 - b) -
      0.025 * bump(b - 0.79, 0.16), 0.065, 0.015) * smooth(b, 0.62, 0.94);
    const frontRight = gather(a - (left ? 0.49 : 0.66) + 0.12 * (1 - b), 0.070, 0.012) *
      smooth(b, 0.67, 0.96);
    const leftSide = gather(b + 0.36 - 0.24 * (a + 1) - 0.06 * bump(a + 0.48, 0.32),
      0.075, left ? 0.018 : 0.015) * smooth(-a, 0.69, 0.96);
    const rightSide = gather(b - 0.32 + 0.31 * (1 - a), 0.080, left ? 0.015 : 0.019) *
      smooth(a, 0.74, 0.98);
    const rear = gather(a + (left ? 0.09 : 0.31) + 0.24 * (b + 1), 0.068, 0.010) *
      smooth(-b, 0.70, 0.96);
    // 只在最后约一厘米收回到薄缝，收褶保持到布口附近；角部仍有软鼓包。
    const mouthFade = smooth(1 - Math.max(Math.abs(a), Math.abs(b)), 0, 0.045);
    const cornerTucks = -0.008 * bump(a + 0.84 - 0.12 * b, 0.085) * bump(b - 0.82, 0.18) -
      0.007 * bump(b + 0.82 + 0.13 * a, 0.080) * bump(a - 0.84, 0.18);
    const folds = (frontLeft + frontRight + leftSide + rightSide + rear + cornerTucks) * mouthFade;
    const front = smooth(b, 0.55, 1), rearMouth = smooth(-b, 0.60, 1);
    const seam = 0.019 + (left ? 0.011 : -0.008) * a - 0.007 * front + 0.008 * rearMouth + 0.006 * corner +
      front * (0.010 * bump(a + 0.69, 0.15) - 0.007 * bump(a + 0.39, 0.13) +
        0.008 * bump(a - 0.56, 0.19)) -
      0.006 * bump(b + 0.29, 0.17) * smooth(-a, 0.70, 1);
    const bottom = seam - 0.002 - 0.023 * envelope;
    const top = seam + 0.003 + Math.max(0.009 * envelope, filling - dent + folds);
    const y = upper ? top : bottom;
    return new THREE.Vector3(x, y, z);
  };
  const body = clothGrid('cushion-soft-body', 60, 44, sample, textileSurface('#eee2cd', 'linen', true), [width, depth]);
  addClothConcavity(body, 60, 44, 0.025);
  root.add(body);
  class Seam extends THREE.Curve<THREE.Vector3> {
    constructor() { super(); }
    getPoint(t: number, out = new THREE.Vector3()) {
      const k = (t % 1) * 4, edge = Math.floor(k), p = k - edge;
      const u = edge === 0 ? p : edge === 1 ? 1 : edge === 2 ? 1 - p : 0;
      const v = edge === 0 ? 0 : edge === 1 ? p : edge === 2 ? 1 : 1 - p;
      return out.copy(sample(u, v, true));
    }
  }
  const seamCurve = new Seam();
  const seamGeometry = new THREE.TubeGeometry(seamCurve, 176, 0.0009, 5, true);
  const seamUV = seamGeometry.getAttribute('uv');
  // 曲线转角的离散管线略短于解析弧长；按实际中心线累计，纤维不在角部忽密忽疏。
  const seamPositions = seamGeometry.getAttribute('position');
  let seamLength = 0;
  const previous = new THREE.Vector3(), center = new THREE.Vector3();
  for (let row = 0; row <= 176; row++) {
    center.set(0, 0, 0);
    for (let radial = 0; radial < 5; radial++)
      center.add(new THREE.Vector3().fromBufferAttribute(seamPositions, row * 6 + radial));
    center.divideScalar(5);
    if (row) seamLength += previous.distanceTo(center);
    previous.copy(center);
    for (let radial = 0; radial <= 5; radial++) {
      const i = row * 6 + radial;
      seamUV.setXY(i, seamLength / 0.08, seamUV.getY(i) * Math.PI * 2 * 0.0009 / 0.08);
    }
  }
  const seam = new THREE.Mesh(seamGeometry, textileSurface('#e0d3c0'));
  seam.name = 'cushion-piped-seam'; seam.castShadow = seam.receiveShadow = true; root.add(seam);
  root.userData.textile = 'pillow'; root.userData.dimensions = [width, left ? 0.210 : 0.205, depth];
  root.userData.beddingFinish = left ? 'continuous-soft-bag-with-shallow-offset-dent' : 'continuous-low-bag-with-shallow-offset-dent';
  root.userData.topSampling = 'closed-rectangular-soft-bag-with-low-mouth';
  return root;
}
