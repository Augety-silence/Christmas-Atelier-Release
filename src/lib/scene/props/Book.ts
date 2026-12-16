import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface BookOptions {
  width: number;
  height: number;
  depth: number;
  color?: THREE.ColorRepresentation;
}

// 一次提交绘制全部封皮、页块与烫金；不同颜色书籍仍共享材质。
const bookMaterial = new THREE.MeshStandardMaterial({
  name: 'book-cloth-and-paper',
  color: '#ffffff',
  vertexColors: true,
  roughness: 0.86,
});

function tint(geometry: THREE.BufferGeometry, color: THREE.Color) {
  const values = new Float32Array(geometry.getAttribute('position').count * 3);
  for (let i = 0; i < values.length; i += 3) {
    values[i] = color.r;
    values[i + 1] = color.g;
    values[i + 2] = color.b;
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(values, 3));
  // 所有组件统一为非索引几何，保留封皮平面与书脊的各自法线。
  geometry.deleteAttribute('uv');
  const result = geometry.index ? geometry.toNonIndexed() : geometry;
  if (result !== geometry) geometry.dispose();
  const p = result.getAttribute('position');
  const kept: number[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1).sub(a);
    c.fromBufferAttribute(p, i + 2).sub(a);
    if (b.cross(c).length() > 1e-14) kept.push(i, i + 1, i + 2);
  }
  if (kept.length === p.count) return result;
  // 挤出器在圆角首尾可能生成零面积面，删除它们不改变实体轮廓。
  const clean = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const attribute = result.getAttribute(name);
    const values: number[] = [];
    for (const index of kept)
      values.push(
        attribute.getX(index),
        attribute.getY(index),
        attribute.getZ(index),
      );
    clean.setAttribute(name, new THREE.Float32BufferAttribute(values, 3));
  }
  result.dispose();
  return clean;
}

function coverGeometry(
  width: number,
  height: number,
  depth: number,
  x: number,
) {
  const bevel = Math.min(0.00045, width * 0.18);
  const radius = Math.min(0.006, depth * 0.04);
  const r = radius - bevel;
  const x0 = -depth / 2 + bevel;
  const x1 = depth / 2 - bevel;
  const y0 = bevel;
  const y1 = height - bevel;
  const shape = new THREE.Shape();
  shape.moveTo(x0 + r, y0);
  shape.lineTo(x1 - r, y0);
  shape.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(x1, y1 - r);
  shape.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2, false);
  shape.lineTo(x0 + r, y1);
  shape.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(x0, y0 + r);
  shape.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: width - 2 * bevel,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 6,
  });
  geometry.translate(0, 0, x - width / 2 + bevel);
  geometry.rotateY(Math.PI / 2);
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox!;
  geometry.translate(0, -bounds.min.y, 0);
  geometry.scale(1, height / (bounds.max.y - bounds.min.y), 1);
  return geometry;
}

/** 连续半椭圆书脊，背后闭合；顶底封口使用扇面。 */
function spineGeometry(
  width: number,
  height: number,
  z: number,
  bulge: number,
) {
  const positions: number[] = [];
  const indices: number[] = [];
  const normals: number[] = [];
  const n = 48;
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i <= n; i++) {
      const angle = -Math.PI / 2 + (i / n) * Math.PI;
      positions.push(
        (width / 2) * Math.sin(angle),
        row * height,
        z + bulge * Math.cos(angle),
      );
      const normal = new THREE.Vector3(
        Math.sin(angle) / (width / 2),
        0,
        Math.cos(angle) / bulge,
      ).normalize();
      normals.push(normal.x, normal.y, normal.z);
    }
  }
  for (let i = 0; i < n; i++) {
    indices.push(i, i + 1, i + n + 1, i + 1, i + n + 2, i + n + 1);
  }
  // 分离端面法线，闭合书脊实体且保持弧面光顺。
  for (let row = 0; row < 2; row++) {
    const center = positions.length / 3;
    positions.push(0, row * height, z);
    normals.push(0, row ? 1 : -1, 0);
    for (let i = 0; i <= n; i++) {
      const angle = -Math.PI / 2 + (i / n) * Math.PI;
      positions.push(
        (width / 2) * Math.sin(angle),
        row * height,
        z + bulge * Math.cos(angle),
      );
      normals.push(0, row ? 1 : -1, 0);
    }
    for (let i = 0; i < n; i++) {
      if (row) indices.push(center, center + i + 1, center + i + 2);
      else indices.push(center, center + i + 2, center + i + 1);
    }
  }
  // 书脊内侧与装订页块相接，封住背面。
  const b = positions.length / 3;
  positions.push(
    -width / 2,
    0,
    z,
    0,
    0,
    z,
    width / 2,
    0,
    z,
    -width / 2,
    height,
    z,
    0,
    height,
    z,
    width / 2,
    height,
    z,
  );
  for (let i = 0; i < 6; i++) normals.push(0, 0, -1);
  indices.push(
    b,
    b + 3,
    b + 1,
    b + 1,
    b + 3,
    b + 4,
    b + 1,
    b + 4,
    b + 2,
    b + 2,
    b + 4,
    b + 5,
  );
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return geometry;
}

/** 烫金沿书脊弧面贴合，不用悬浮的平直横条。 */
function embossedLine(width: number, bulge: number, z: number, y: number) {
  const positions: number[] = [];
  const indices: number[] = [];
  const n = 12;
  for (let i = 0; i <= n; i++) {
    const angle = -0.6 + (i / n) * 1.2;
    const x = (width / 2) * Math.sin(angle);
    const surface = z + bulge * Math.cos(angle);
    for (const [yy, zz] of [
      [y - 0.00035, surface - 0.00008],
      [y + 0.00035, surface - 0.00008],
      [y + 0.00035, surface + 0.00032],
      [y - 0.00035, surface + 0.00032],
    ])
      positions.push(x, yy, zz);
  }
  for (let i = 0; i < n; i++) {
    for (let side = 0; side < 4; side++) {
      const a = i * 4 + side;
      const b = i * 4 + ((side + 1) % 4);
      indices.push(a, b, a + 4, b, b + 4, a + 4);
    }
  }
  indices.push(0, 2, 1, 0, 3, 2);
  const end = n * 4;
  indices.push(end, end + 1, end + 2, end, end + 2, end + 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** 页边微小退台形成真实层缝，深度小于一张纸的厚度。 */
function pagesGeometry(
  width: number,
  height: number,
  depth: number,
  y: number,
  z: number,
) {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const paper = new THREE.Color('#e9dfc8');
  const seam = new THREE.Color('#c7bba2');
  const bands = 24;
  const layers = bands * 2;
  const relief = Math.min(0.00018, width * 0.006);
  for (let j = 0; j <= layers; j++) {
    const inset = j % 2 ? relief : 0;
    const w = width / 2 - inset;
    const front = -depth / 2 + inset;
    const back = depth / 2;
    const color = j % 2 ? seam : paper;
    for (const [x, zz] of [
      [-w, front],
      [w, front],
      [w, back],
      [-w, back],
    ]) {
      positions.push(x, y + (j / layers) * height, z + zz);
      colors.push(color.r, color.g, color.b);
    }
  }
  for (let j = 0; j < layers; j++) {
    for (let i = 0; i < 4; i++) {
      const a = j * 4 + i;
      const b = j * 4 + ((i + 1) % 4);
      indices.push(a, b, a + 4, b, b + 4, a + 4);
    }
  }
  indices.push(0, 2, 1, 0, 3, 2);
  const end = layers * 4;
  indices.push(end, end + 1, end + 2, end, end + 2, end + 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  for (let i = 0; i < indices.length; i += 3) {
    const previous = indices[i + 1];
    indices[i + 1] = indices[i + 2];
    indices[i + 2] = previous;
  }
  g.setIndex(indices);
  g.computeVertexNormals();
  const result = g.toNonIndexed();
  g.dispose();
  return result;
}

/** 根底 y=0；书脊面朝 +Z。横放时由调用方旋转并重新贴合支撑面。 */
export function createBook(options: BookOptions): THREE.Mesh {
  const { width, height, depth } = options;
  if (
    ![width, height, depth].every(
      value => Number.isFinite(value) && value >= 0.02,
    )
  ) {
    throw new RangeError('书籍尺寸必须为至少 2cm 的有限正数');
  }
  const cloth = new THREE.Color(options.color ?? '#86544d');
  const gold = new THREE.Color('#c6a46b');
  const cover = Math.min(0.0024, width * 0.055);
  const overhang = Math.min(0.004, height * 0.012);
  const bulge = Math.min(width * 0.25, 0.015);
  const spineZ = depth / 2 - bulge;
  const geometries: THREE.BufferGeometry[] = [];
  for (const x of [-width / 2 + cover / 2, width / 2 - cover / 2]) {
    geometries.push(tint(coverGeometry(cover, height, depth, x), cloth));
  }
  geometries.push(
    tint(
      spineGeometry(width - cover, height, spineZ, bulge),
      cloth.clone().multiplyScalar(0.91),
    ),
  );
  const pageDepth = depth - bulge - overhang;
  geometries.push(
    pagesGeometry(
      width - 2 * cover,
      height - 2 * overhang,
      pageDepth,
      overhang,
      (overhang - bulge) / 2,
    ),
  );
  // 压印线与中心菱形由独立薄实体组成，跟随书脊弧面并略高于表面。
  for (const level of [0.13, 0.2, 0.79, 0.86]) {
    geometries.push(
      tint(embossedLine(width - cover, bulge, spineZ, height * level), gold),
    );
  }
  const badge = new THREE.BoxGeometry(width * 0.14, height * 0.025, 0.0006);
  badge.rotateZ(Math.PI / 4);
  badge.translate(0, height * 0.51, depth / 2 + 0.0002);
  geometries.push(tint(badge, gold));
  const geometry = mergeGeometries(geometries, false);
  for (const part of geometries) part.dispose();
  if (!geometry) throw new Error('书籍几何合并失败');
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const book = new THREE.Mesh(geometry, bookMaterial);
  book.name = 'shelf-book';
  book.castShadow = book.receiveShadow = true;
  book.userData.book = true;
  book.userData.spineAxis = '+z';
  book.userData.coverThickness = cover;
  book.userData.pageInset = overhang;
  book.userData.spineSegments = 48;
  book.userData.dimensions = { width, height, depth };
  return book;
}
