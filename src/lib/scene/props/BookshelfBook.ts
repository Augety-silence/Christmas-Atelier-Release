import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createBook, type BookOptions } from './Book';
import catalog from './BookshelfCatalog.json';
import { textileSurface } from '../materials';

export const BOOKSHELF_CATALOG = catalog;
export const BOOKSHELF_ATLAS = new URL('../../../assets/books/bookshelf-atlas.webp', import.meta.url).href;
const PALETTE = ['#72494b', '#627661', '#405769', '#bba98b', '#6e6855', '#92674e', '#676079', '#7d8171'];
let material: THREE.MeshStandardMaterial | undefined;

/** 一张图集只解码一次；封皮、页边和曲书脊在同一提交中绘制。 */
function printedMaterial() {
  if (material) return material;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('书衣基础纹理无法创建');
  context.fillStyle = '#ffffff'; context.fillRect(0, 0, 1, 1);
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'bookshelf-shared-printed-atlas';
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  if (typeof Image !== 'undefined') {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => { texture.image = image; texture.needsUpdate = true; };
    image.src = BOOKSHELF_ATLAS;
  }
  // 印刷图集与织纹使用独立坐标，书目所在格子不改变布面纤维的实际大小。
  const relief = textileSurface('#ffffff', 'linen').bumpMap!.clone();
  relief.name = 'bookshelf-shared-linear-cloth-micro-surface';
  relief.channel = 1;
  material = new THREE.MeshStandardMaterial({ name: 'bookshelf-shared-cloth-paper-and-print',
    color: '#ffffff', vertexColors: true, roughness: 0.93, metalness: 0,
    map: texture, bumpMap: relief, roughnessMap: relief, bumpScale: 0.00006 });
  return material;
}

/** 实际图集坐标：每格256×320，左右分别是双封面与完整曲书脊。 */
function printSkin(index: number, options: BookOptions, cover: number) {
  const { width, height, depth } = options;
  const positions: number[] = [], uv: number[] = [], clothUV: number[] = [], colors: number[] = [], indices: number[] = [];
  const tileX = index % 8 * 256, tileY = Math.floor(index / 8) * 320;
  const vertex = (x: number, y: number, z: number, px: number, py: number, clothU: number, clothV: number) => {
    positions.push(x, y, z); uv.push(px / 2048, 1 - py / 1600); colors.push(1, 1, 1);
    clothUV.push(clothU / 0.08, clothV / 0.08);
  };
  for (const side of [1, -1]) {
    const offset = positions.length / 3, y0 = tileY + (side === 1 ? 0 : 160);
    const x = side * (width / 2 + 0.00055);
    vertex(x, 0.001, side * depth / 2, tileX + 0.5, y0 + 159.5, 0, 0.001);
    vertex(x, 0.001, -side * depth / 2, tileX + 127.5, y0 + 159.5, depth, 0.001);
    vertex(x, height - 0.001, side * depth / 2, tileX + 0.5, y0 + 0.5, 0, height - 0.001);
    vertex(x, height - 0.001, -side * depth / 2, tileX + 127.5, y0 + 0.5, depth, height - 0.001);
    indices.push(offset, offset + 1, offset + 2, offset + 1, offset + 3, offset + 2);
  }
  const bulge = Math.min(width * 0.25, 0.015), spineZ = depth / 2 - bulge;
  const offset = positions.length / 3, segments = 32;
  const spinePoint = (angle: number) => {
    const normal = new THREE.Vector3(Math.sin(angle) / ((width - cover) / 2), 0,
      Math.cos(angle) / bulge).normalize();
    return new THREE.Vector3((width - cover) / 2 * Math.sin(angle) + .0009 * normal.x, 0,
      spineZ + bulge * Math.cos(angle) + .0009 * normal.z);
  };
  const arc = [0];
  for (let i = 1; i <= segments; i++) {
    const a = -Math.PI / 2 + (i - 1) / segments * Math.PI;
    const b = -Math.PI / 2 + i / segments * Math.PI;
    arc.push(arc[i - 1] + spinePoint(a).distanceTo(spinePoint(b)));
  }
  for (let row = 0; row <= 1; row++) for (let i = 0; i <= segments; i++) {
    const angle = -Math.PI / 2 + i / segments * Math.PI;
    const normal = new THREE.Vector3(Math.sin(angle) / ((width - cover) / 2), 0,
      Math.cos(angle) / bulge).normalize();
    vertex((width - cover) / 2 * Math.sin(angle) + 0.0009 * normal.x,
      row * (height - 0.002) + 0.001, spineZ + bulge * Math.cos(angle) + 0.0009 * normal.z,
      tileX + 128.5 + i / segments * 127, tileY + (row ? 0.5 : 319.5),
      arc[i], row * (height - 0.002) + 0.001);
  }
  for (let i = 0; i < segments; i++) {
    const a = offset + i, b = a + 1, c = a + segments + 1, d = c + 1;
    indices.push(a, b, c, b, d, c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('uv1', new THREE.Float32BufferAttribute(clothUV, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  const flat = geometry.toNonIndexed(); geometry.dispose();
  return flat;
}

/** 保留原书体的封板、页层与圆脊，纸面和印刷贴皮合为一个网格。 */
export function createBookshelfBook(workIndex: number, overrides: Partial<BookOptions> = {}) {
  const index = ((workIndex % catalog.length) + catalog.length) % catalog.length;
  const work = catalog[index];
  const options: BookOptions = {
    width: index === 2 ? 0.068 : 0.032 + index % 5 * 0.008,
    height: 0.28 + index % 4 * 0.014,
    depth: 0.195 + index % 3 * 0.009,
    color: PALETTE[index % PALETTE.length], ...overrides,
  };
  const book = createBook(options);
  const base = book.geometry;
  const baseUV = new Float32Array(base.getAttribute('position').count * 2);
  for (let i = 0; i < baseUV.length; i += 2) { baseUV[i] = 2045.5 / 2048; baseUV[i + 1] = 1 - 1597.5 / 1600; }
  base.setAttribute('uv', new THREE.Float32BufferAttribute(baseUV, 2));
  // 页芯和未印刷封板沿用素色薄面，不把布面经纬叠到真实纸页退台上。
  const paperUV = new Float32Array(base.getAttribute('position').count * 2).fill(0.5);
  base.setAttribute('uv1', new THREE.Float32BufferAttribute(paperUV, 2));
  const skin = printSkin(index, options, book.userData.coverThickness);
  const merged = mergeGeometries([base, skin], false);
  if (!merged) throw new Error('书体与印刷无法合批');
  base.dispose(); skin.dispose();
  merged.computeBoundingBox(); merged.computeBoundingSphere();
  book.geometry = merged; book.material = printedMaterial();
  book.userData.printedWork = { index, title: work.title, author: work.author, english: work.english };
  book.userData.printedSurfaces = ['front-cover', 'back-cover', 'curved-spine'];
  book.userData.printedAtlasCells = { x: index % 8, y: Math.floor(index / 8) };
  return book;
}
