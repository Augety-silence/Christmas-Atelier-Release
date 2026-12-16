import * as THREE from 'three';
import { ParametricGeometry } from 'three/examples/jsm/geometries/ParametricGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { textileSurface } from '../materials';

export interface CushionOptions {
  width?: number;
  height?: number;
  depth?: number;
  color?: string;
  /** 平放软座沿水平周边收缝，立放抱枕沿正面周边收缝。 */
  orientation?: 'vertical' | 'horizontal';
  /** 中等填充的靠垫轻微收褶，座面使用平缓的受压轮廓。 */
  softness?: number;
  materialStyle?: 'linen' | 'wool' | 'velvet';
  indentationMeters?: number;
  seamScale?: number;
  creasePhase?: number;
  /** 座具的填充已松弛：宽缓布面、偏心受压与柔软收口。普通抱枕保持原轮廓。 */
  fillProfile?: 'settled';
}

function geometry(
  positions: number[],
  indices: number[],
  colors: number[],
  uv: number[],
) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.computeBoundingBox();
  return g;
}
function colored(g: THREE.BufferGeometry, color: THREE.Color) {
  const values: number[] = [];
  for (let i = 0; i < g.attributes.position.count; i++)
    values.push(color.r, color.g, color.b);
  g.setAttribute('color', new THREE.Float32BufferAttribute(values, 3));
  return g;
}

/** 滚边和流苏也按8cm布纹单元布置，细缝不挤进一整块抱枕织纹。 */
function threadUV(g: THREE.TubeGeometry, length: number, radius: number) {
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, uv.getX(i) * length / 0.08, uv.getY(i) * Math.PI * 2 * radius / 0.08);
  return g;
}
function mesh(root: THREE.Group, g: THREE.BufferGeometry, name: string) {
  const style = root.userData.materialStyle ?? 'linen';
  const result = new THREE.Mesh(g, textileSurface('#ffffff', style, true));
  result.name = name;
  result.castShadow = result.receiveShadow = true;
  root.add(result);
  return result;
}
const signedPower = (v: number, power: number) =>
  Math.sign(v) * Math.abs(v) ** power;

/** 前后布片保留原织向；厚侧带沿实际周长与厚向弧长展开，UV缝不改变实体曲面。 */
function fitCushionPanels(g: THREE.BufferGeometry, columns: number, horizontal: boolean) {
  const p = g.getAttribute('position'), textureUV = g.getAttribute('uv');
  const rings = (p.count - 2) / columns + 1;
  const lower = rings / 3, upper = rings * 2 / 3;
  const start = horizontal ? columns / 4 : columns * 3 / 4;
  const sourceIds = Array.from({ length: p.count }, (_, i) => i);
  const uv = Array.from(textureUV.array);
  const side = new Map<string, number>();
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  const pointIndex = (row: number, column: number) => 1 + (row - 1) * columns + column;
  const distance = (first: number, second: number) =>
    a.fromBufferAttribute(p, first).distanceTo(b.fromBufferAttribute(p, second));
  // 全侧带共用赤道的周长坐标，避免不同纬圈累计周长造成厚向纱线剪切。
  const perimeter = new Float64Array(columns + 1);
  for (let column = 1; column <= columns; column++)
    perimeter[column] = perimeter[column - 1] + distance(pointIndex(rings / 2, (start + column) % columns),
      pointIndex(rings / 2, (start + column - 1) % columns));
  const meridians = new Float64Array(columns);
  for (let row = lower; row <= upper; row++) {
    for (let column = 0; column <= columns; column++) {
      const angle = (start + column) % columns;
      const original = pointIndex(row, angle);
      if (column < columns && row > lower)
        meridians[angle] += distance(original, pointIndex(row - 1, angle));
      // 面板边界和周长收口各有独立UV；复制位置与原法线，让缝两侧连续受光。
      const split = row === lower || row === upper || column === columns;
      const target = split ? sourceIds.length : original;
      if (split) sourceIds.push(original);
      uv[target * 2] = perimeter[column] / .08;
      uv[target * 2 + 1] = meridians[angle] / .08;
      side.set(`${row}:${column}`, target);
    }
  }
  const index = g.getIndex();
  if (!index) throw new Error('软垫布片需要原闭合索引');
  const triangles = Array.from(index.array);
  // 只重定向侧带索引，三角形顺序、位置、颜色和初始法线都保持原值。
  for (let i = 0; i < triangles.length; i += 3) {
    const rows = triangles.slice(i, i + 3).map(id => id === 0 ? 0 :
      id === p.count - 1 ? rings : Math.floor((id - 1) / columns) + 1);
    if (Math.min(...rows) < lower || Math.max(...rows) > upper) continue;
    const angles = triangles.slice(i, i + 3).map(id => (id - 1) % columns);
    const seamTriangle = angles.includes(start) && angles.includes((start + columns - 1) % columns);
    for (let corner = 0; corner < 3; corner++) {
      const column = (angles[corner] - start + columns) % columns;
      const target = side.get(`${rows[corner]}:${seamTriangle && column === 0 ? columns : column}`);
      if (target === undefined) throw new Error('软垫侧带缺少对应布片顶点');
      triangles[i + corner] = target;
    }
  }
  for (const [name, attribute] of Object.entries(g.attributes)) {
    const values = new Float32Array(sourceIds.length * attribute.itemSize);
    if (name === 'uv') values.set(uv);
    else for (let i = 0; i < sourceIds.length; i++)
      for (let axis = 0; axis < attribute.itemSize; axis++)
        values[i * attribute.itemSize + axis] = attribute.array[sourceIds[i] * attribute.itemSize + axis];
    g.setAttribute(name, new THREE.BufferAttribute(values, attribute.itemSize));
  }
  g.setIndex(triangles);
  g.userData.cushionWeldIds = sourceIds;
  g.userData.cushionSourceVertices = p.count;
  return g;
}

/** 承托切平后按原实体顶点汇总面积法线，避免UV缝变成硬折线。 */
export function updateCushionNormals(g: THREE.BufferGeometry) {
  const weldIds = g.userData.cushionWeldIds as number[] | undefined;
  if (!weldIds) { g.computeVertexNormals(); return; }
  const p = g.getAttribute('position'), index = g.getIndex();
  if (!index) throw new Error('软垫面积法线需要原闭合索引');
  const normals = new Float32Array(g.userData.cushionSourceVertices * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    const vertices = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    a.fromBufferAttribute(p, vertices[0]); b.fromBufferAttribute(p, vertices[1]); c.fromBufferAttribute(p, vertices[2]);
    c.sub(b).cross(a.sub(b));
    for (const vertex of vertices) {
      const offset = weldIds[vertex] * 3;
      normals[offset] += c.x; normals[offset + 1] += c.y; normals[offset + 2] += c.z;
    }
  }
  const target = g.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    a.fromArray(normals, weldIds[i] * 3).normalize(); target.setXYZ(i, a.x, a.y, a.z);
  }
  target.needsUpdate = true;
}

/** 连续闭合软体，前后鼓起，四角收软；中心坐标兼容原抱枕。 */
export function createCushion(options: CushionOptions = {}): THREE.Group {
  const width = Math.max(0.06, options.width ?? 0.47);
  const height = Math.max(0.06, options.height ?? 0.5);
  const depth = Math.max(0.025, options.depth ?? 0.14);
  const root = new THREE.Group();
  root.name = 'textile-cushion';
  root.userData.textile = 'cushion';
  root.userData.materialStyle = options.materialStyle ?? 'linen';
  const color = new THREE.Color(options.color ?? '#8f4548');
  const horizontal = options.orientation === 'horizontal' ||
    (options.orientation !== 'vertical' && height < Math.min(width, depth) * 0.45);
  const faceHeight = horizontal ? depth : height;
  const thickness = horizontal ? height : depth;
  const softness = THREE.MathUtils.clamp(options.softness ?? 0.1, 0, 0.2);
  // 固定的轻微缝边褶皱；不随帧变化，也不增加独立装饰网格。
  const indentation = THREE.MathUtils.clamp(options.indentationMeters ?? 0, 0, thickness * 0.15);
  const phase = options.creasePhase ?? 0;
  const settled = options.fillProfile === 'settled';
  const shapePoint = (x: number, y: number, z: number) => {
    if (!horizontal && !settled) return [x, y, z];
    const nx = x / width - (settled ? 0.055 * Math.sin(phase + 0.7) : 0.09);
    const ny = y / faceHeight + (settled ? 0.075 : 0.04);
    const pressure = Math.exp(-(nx * nx * 24 + ny * ny * 15));
    const top = Math.max(0, z / (thickness / 2)) ** (settled ? 2 : 3);
    const filled = z - indentation * pressure * top;
    return horizontal ? [x, filled, -y] : [x, y, filled];
  };
  const crease = (angle: number, center: number) => {
    const delta = Math.atan2(Math.sin(angle - center), Math.cos(angle - center));
    return Math.exp(-((delta / 0.24) ** 2));
  };
  const edgeRelaxation = (angle: number) => settled ?
    1 - softness * (0.025 + 0.14 * crease(angle, 0.52 + phase) +
      0.10 * crease(angle, 2.41 - phase * 0.4) + 0.08 * crease(angle, 4.73 + phase * 0.6)) :
    1 - softness * 0.035 * (Math.sin(angle * 3 + 0.4) ** 2 + 0.35 * Math.sin(angle * 7 + 0.8) ** 2);
  const seamSettling = (angle: number) => settled ? thickness * 0.025 *
    (0.65 * Math.sin(angle + phase) + 0.35 * Math.sin(angle * 3 - phase + 0.5)) : 0;
  const tintAt = (shade: number) => {
    const tint = color.clone().multiplyScalar(shade);
    return [tint.r, tint.g, tint.b];
  };
  const n = 64;
  const rings = 24;
  const p: number[] = shapePoint(0, 0, -thickness / 2);
  const c: number[] = [color.r, color.g, color.b];
  const uv: number[] = [width / 0.16, faceHeight / 0.16];
  const indices: number[] = [];
  for (let j = 1; j < rings; j++) {
    const latitude = -Math.PI / 2 + (j / rings) * Math.PI;
    const radial = Math.cos(latitude) ** (settled ? (horizontal ? 0.28 : 0.36) : (horizontal ? 0.44 : 0.60));
    for (let i = 0; i < n; i++) {
      const angle = (i / n) * Math.PI * 2;
      const relax = 1 - (1 - edgeRelaxation(angle)) * Math.cos(latitude) ** 6;
      const x = (width / 2) * signedPower(Math.cos(angle), 0.36) * radial * relax;
      const y = (faceHeight / 2) * signedPower(Math.sin(angle), 0.36) * radial * relax;
      const edgeFold = Math.exp(-(((radial - 0.88) / 0.16) ** 2)) *
        Math.sin(latitude) ** 2;
      const wrinkle = 0.16 + 0.44 * crease(angle, 0.69 + phase) +
        0.31 * crease(angle, 2.28 - phase * 0.5) + 0.38 * crease(angle, 4.04 + phase);
      const z = (thickness / 2) * Math.sin(latitude) *
        (1 - softness * edgeFold * wrinkle * (settled ? 2.4 : 1.7)) +
        seamSettling(angle) * Math.cos(latitude) ** 8;
      p.push(...shapePoint(x, y, z));
      const shade = 0.95 + Math.cos(latitude) * 0.05;
      c.push(...tintAt(shade));
      // 一块8cm的纹理单元：大座面与小靠垫保持相同纱线尺度。
      uv.push((x + width / 2) / 0.08, (y + faceHeight / 2) / 0.08);
    }
  }
  const top = p.length / 3;
  p.push(...shapePoint(0, 0, thickness / 2));
  c.push(color.r * 0.95, color.g * 0.95, color.b * 0.95);
  uv.push(width / 0.16, faceHeight / 0.16);
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    indices.push(0, 1 + next, 1 + i);
    for (let j = 0; j < rings - 2; j++) {
      const a = 1 + j * n + i;
      const b = 1 + j * n + next;
      indices.push(a, b, a + n, b, b + n, a + n);
    }
    const last = 1 + (rings - 2) * n;
    indices.push(last + i, last + next, top);
  }
  const body = fitCushionPanels(geometry(p, indices, c, uv), n, horizontal);
  mesh(root, body, 'cushion-soft-body');
  class Edge extends THREE.Curve<THREE.Vector3> {
    constructor() {
      super();
      this.arcLengthDivisions = 256;
    }
    getPoint(t: number, out = new THREE.Vector3()) {
      const a = t * Math.PI * 2;
      const relax = edgeRelaxation(a);
      const x = (width / 2) * signedPower(Math.cos(a), 0.36) * relax;
      const y = (faceHeight / 2) * signedPower(Math.sin(a), 0.36) * relax;
      return out.fromArray(shapePoint(x, y, seamSettling(a)));
    }
  }
  const seamRadius = Math.min(Math.min(width, height, depth) * 0.0105, 0.003) *
    THREE.MathUtils.clamp(options.seamScale ?? 1, 0.65, 1.25);
  const edge = new Edge();
  mesh(
    root,
    colored(
      threadUV(new THREE.TubeGeometry(edge, 128, seamRadius, 8, true), edge.getLength(), seamRadius),
      color.clone().multiplyScalar(0.86),
    ),
    'cushion-piped-seam',
  );
  root.userData.dimensions = [width, height, depth];
  root.userData.seamRadius = seamRadius;
  root.userData.seamOrientation = horizontal ? 'horizontal' : 'vertical';
  root.userData.fabricTileMeters = 0.08;
  root.userData.indentationMeters = indentation;
  root.userData.fillProfile = settled ? 'settled' : 'classic';
  return root;
}

export interface BlanketOptions {
  finish?: 'tartan' | 'linen-stripe' | 'loose-knit' | 'herringbone';
  color?: string;
  accent?: string;
  width?: number;
  depth?: number;
  turnedCorner?: boolean;
}

/** 双层毯面沿前缘弯下，织法与宽缓折向因使用位置不同；默认兼容原毛毯。 */
export function createBlanket(options: BlanketOptions = {}): THREE.Group {
  const finish = options.finish ?? 'tartan';
  const width = options.width ?? 0.62, depth = options.depth ?? 0.84;
  const root = new THREE.Group();
  root.name = 'textile-blanket';
  root.userData.textile = 'blanket';
  root.userData.materialStyle = finish === 'linen-stripe' ? 'linen' : 'wool';
  root.userData.weaveFinish = finish;
  root.userData.unfoldedDimensions = [width, depth];
  root.userData.fabricTileMeters = 0.08;
  const color = new THREE.Color(options.color ?? '#8f4548');
  const light = new THREE.Color(options.accent ?? '#c49e89');
  const dark = color.clone().multiplyScalar(0.82);
  const nx = 36;
  const nz = 44;
  const thickness = 0.008;
  function point(u: number, v: number, side = 1) {
    const x = (u - 0.5) * width;
    const turn = options.turnedCorner ? Math.exp(-(((u - 0.15) / 0.14) ** 2)) *
      THREE.MathUtils.smoothstep(v, 0.67, 1) : 0;
    const z = (v - 0.5) * depth - 0.12 * turn;
    const linen = finish === 'linen-stripe', knit = finish === 'loose-knit';
    const diagonal = finish === 'herringbone';
    const ridgeA = Math.exp(-(((u - (linen ? 0.34 - v * 0.12 :
      diagonal ? 0.20 + v * 0.32 : 0.24 + v * 0.11)) / (knit ? 0.20 : 0.14)) ** 2));
    const ridgeB = (linen ? 0.44 : 0.73) * Math.exp(-(((u - (linen ? 0.74 + v * 0.07 :
      diagonal ? 0.82 - v * 0.26 : 0.78 - v * 0.09)) / (knit ? 0.23 : 0.18)) ** 2));
    const fold = THREE.MathUtils.clamp((ridgeA + ridgeB) * 1.7 *
      (0.85 + Math.sin(v * Math.PI * 1.3 + 0.4) * 0.13) *
      Math.sin(u * Math.PI) ** 2, 0, 1);
    const drape = THREE.MathUtils.smoothstep(v, 0.845, 1);
    const amplitude = knit ? 0.022 : linen ? 0.009 : diagonal ? 0.016 : 0.012;
    const y = 0.004 + fold * amplitude * (1 - drape) - 0.15 * drape + 0.023 * turn;
    return new THREE.Vector3(x, y + (side * thickness) / 2, z);
  }
  const p: number[] = [];
  const c: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  // 复用 Three.js r170 官方参数曲面采样器，双层封边保持实体布厚。
  const layer = (nx + 1) * (nz + 1);
  for (const side of [1, -1]) {
    const surface = new ParametricGeometry(
      (u, v, out) => out.copy(point(u, v, side)),
      nx,
      nz,
    );
    p.push(...surface.attributes.position.array);
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const stripe = i === 3 || i === 7 || i === 29 || i === 33;
        const border = j === 3 || j === 6 || j === 38 || j === 41;
        const tint = finish === 'tartan' ? stripe || border ? light : i % 9 === 0 ? dark : color :
          finish === 'linen-stripe' ? i < 5 || i > 31 ? light : color :
          finish === 'loose-knit' ? i % 6 === 0 ? light : color :
          (i + (Math.floor(j / 4) % 2 ? 4 : 0)) % 8 === 0 ? light : color;
        c.push(tint.r, tint.g, tint.b);
        uv.push((i / nx) * (width / 0.08), (j / nz) * (depth / 0.08));
      }
    }
    const offset = side === 1 ? 0 : layer;
    const faces = surface.index;
    if (!faces) throw new Error('参数曲面缺少索引');
    for (let i = 0; i < faces.count; i += 3) {
      const a = faces.getX(i) + offset;
      const b = faces.getX(i + 1) + offset;
      const d = faces.getX(i + 2) + offset;
      indices.push(a, side === 1 ? d : b, side === 1 ? b : d);
    }
    surface.dispose();
  }
  const boundary: number[] = [];
  for (let i = 0; i < nx; i++) boundary.push(i);
  for (let j = 0; j < nz; j++) boundary.push(j * (nx + 1) + nx);
  for (let i = nx; i > 0; i--) boundary.push(nz * (nx + 1) + i);
  for (let j = nz; j > 0; j--) boundary.push(j * (nx + 1));
  for (let i = 0; i < boundary.length; i++) {
    const a = boundary[i];
    const b = boundary[(i + 1) % boundary.length];
    indices.push(a, b, a + layer, b, b + layer, a + layer);
  }
  mesh(root, geometry(p, indices, c, uv), 'blanket-folded-cloth');
  const edgePoints = boundary.map(
    index =>
      new THREE.Vector3(
        p[index * 3],
        p[index * 3 + 1] - thickness / 2,
        p[index * 3 + 2],
      ),
  );
  const border = new THREE.CatmullRomCurve3(edgePoints, true, 'centripetal');
  mesh(
    root,
    colored(
      threadUV(new THREE.TubeGeometry(border, 200, 0.0012, 6, true), border.getLength(), 0.0012),
      light,
    ),
    'blanket-stitched-border',
  );
  const tassels: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 18; i++) {
    const start = point((i + 0.5) / 18, 1, 0);
    const end = start
      .clone()
      .add(
        new THREE.Vector3(
          Math.sin(i * 1.7) * 0.003,
          -0.039 - (i % 3) * 0.002,
          0.004,
        ),
      );
    const path = new THREE.QuadraticBezierCurve3(
      start,
      start
        .clone()
        .lerp(end, 0.5)
        .add(new THREE.Vector3(0.003, 0, 0.004)),
      end,
    );
    tassels.push(threadUV(new THREE.TubeGeometry(path, 8, 0.0013, 5, false), path.getLength(), 0.0013));
  }
  const fringe = mergeGeometries(tassels, false);
  for (const g of tassels) g.dispose();
  if (fringe) mesh(root, colored(fringe, light), 'blanket-fringe');
  root.userData.supportRegion = { minZ: -depth / 2, maxZ: depth * 0.345 };
  root.userData.minimumY = new THREE.Box3().setFromObject(root).min.y;
  return root;
}
