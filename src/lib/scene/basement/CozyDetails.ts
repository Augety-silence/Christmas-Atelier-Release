import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fitSurfaceUV, mineralSurface, textileSurface } from '../materials';
import { createBook } from '../props/Book';
import { createBookshelfBook } from '../props/BookshelfBook';
import { createCoffeeCup } from '../props/CoffeeCup';
import { createBlanket, createCushion } from '../props/Textiles';
import { createBedPillow, createBedSheet, createDrapedDuvet } from './Bedding';

const cupGlazes = new Map<string, THREE.MeshPhysicalMaterial>();

/** 同一家具内的静态木构件合批，保持独立家具和交互对象不变。 */
export function batchStaticParts(parent: THREE.Group) {
  const batches = new Map<THREE.Material, THREE.Mesh[]>();
  for (const object of parent.children) {
    if (
      !(object instanceof THREE.Mesh) ||
      object instanceof THREE.InstancedMesh ||
      object.name ||
      Array.isArray(object.material) ||
      Object.keys(object.userData).length
    )
      continue;
    const batch = batches.get(object.material) ?? [];
    batch.push(object);
    batches.set(object.material, batch);
  }
  for (const [material, parts] of batches) {
    if (parts.length < 2) continue;
    const geometries = parts.map(part => {
      part.updateMatrix();
      const geometry = part.geometry.index
        ? part.geometry.toNonIndexed()
        : part.geometry.clone();
      return geometry.applyMatrix4(part.matrix);
    });
    const geometry = mergeGeometries(geometries, false);
    for (const part of geometries) part.dispose();
    if (!geometry) continue;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `${parent.name}-static-parts`;
    mesh.castShadow = parts.some(part => part.castShadow);
    mesh.receiveShadow = parts.some(part => part.receiveShadow);
    mesh.userData.batchedParts = parts.length;
    for (const part of parts) parent.remove(part);
    parent.add(mesh);
  }
}

/** 直接量取几何底面，让织物、杯子和书籍贴住真实支撑面。 */
export function restOn(
  parent: THREE.Group,
  child: THREE.Object3D,
  x: number,
  surfaceY: number,
  z: number,
) {
  child.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(child, true);
  child.position.set(x, surfaceY - bounds.min.y, z);
  child.userData.supportSurfaceY = surfaceY;
  parent.add(child);
  return child;
}

/** 薄布从被头圆顺折返后贴住真实被面，折口、松褶与两端余量不等。 */
function addDuvetTurnover(bed: THREE.Group, duvet: THREE.Group) {
  bed.updateWorldMatrix(true, true);
  const inverse = bed.matrixWorld.clone().invert();
  // 初始化的垂直支撑查询只检查所在12cm网格中的真实三角形。
  // 不降低被体细分，不把支撑面另做成近似高度图，也不保留运行时索引。
  const cells = new Map<string, [THREE.Vector3, THREE.Vector3, THREE.Vector3][]>();
  const cellSize = 0.12;
  duvet.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const matrix = inverse.clone().multiply(object.matrixWorld);
    const p = object.geometry.getAttribute('position'), index = object.geometry.index;
    const count = index?.count ?? p.count;
    for (let i = 0; i < count; i += 3) {
      const triangle = [0, 1, 2].map(j => new THREE.Vector3()
        .fromBufferAttribute(p, index ? index.getX(i + j) : i + j).applyMatrix4(matrix)) as
        [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const minX = Math.floor(Math.min(...triangle.map(v => v.x)) / cellSize);
      const maxX = Math.floor(Math.max(...triangle.map(v => v.x)) / cellSize);
      const minZ = Math.floor(Math.min(...triangle.map(v => v.z)) / cellSize);
      const maxZ = Math.floor(Math.max(...triangle.map(v => v.z)) / cellSize);
      for (let z = minZ; z <= maxZ; z++) for (let x = minX; x <= maxX; x++) {
        const key = `${x}:${z}`, bucket = cells.get(key) ?? [];
        bucket.push(triangle); cells.set(key, bucket);
      }
    }
  });
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const hitPoint = new THREE.Vector3();
  let triangleChecks = 0;
  const supportAt = (x: number, z: number) => {
    ray.origin.set(x, 1.4, z);
    let height: number | undefined;
    for (const triangle of cells.get(`${Math.floor(x / cellSize)}:${Math.floor(z / cellSize)}`) ?? []) {
      triangleChecks++;
      if (ray.intersectTriangle(...triangle, true, hitPoint) &&
        (height === undefined || hitPoint.y > height)) height = hitPoint.y;
    }
    return height;
  };
  const nx = 64;
  const nz = 24;
  const layer = (nx + 1) * (nz + 1);
  const positions: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  const points: THREE.Vector3[] = [];
  let missingSupport = 0;
  for (let j = 0; j <= nz; j++) {
    const v = j / nz;
    for (let i = 0; i <= nx; i++) {
      const u = i / nx;
      const bump = (value: number, span: number) => Math.exp(-((value / span) ** 2));
      const x = (u - 0.5) * 2.3 * (1 - 0.026 * (1 - v) ** 2) +
        0.009 * bump(u - 0.23, 0.17) * Math.sin(v * Math.PI);
      const headZ = -0.628 + 0.025 * bump(u - 0.80, 0.12) + 0.009 * bump(u - 0.16, 0.18);
      const length = 0.285 + 0.100 * bump(u - 0.28, 0.20) - 0.070 * bump(u - 0.78, 0.15) + 0.035 * u;
      const travel = v < 0.15 ? 0.035 * (1 - Math.cos(v / 0.15 * Math.PI / 2)) :
        0.035 + (length - 0.035) * (v - 0.15) / 0.85;
      const frontCurl = THREE.MathUtils.smoothstep(v, 0.83, 1);
      const z = headZ + travel - 0.011 * bump(u - 0.85, 0.12) * frontCurl;
      const support = supportAt(x, z);
      if (support === undefined) missingSupport++;
      const supportY = support ?? 0.7;
      const returnArc = (0.018 * bump(u - 0.22, 0.34) + 0.013 * bump(u - 0.76, 0.29)) *
        Math.sin(Math.PI * THREE.MathUtils.smoothstep(v, 0, 0.19));
      const looseFolds = (0.015 * bump(u - 0.29 - 0.16 * v, 0.085) +
        0.018 * bump(u - 0.77 + 0.11 * v, 0.10) +
        0.009 * bump(u - 0.47 - 0.09 * v, 0.065)) * Math.sin(v * Math.PI);
      const looseCorner = (0.011 * bump(u - 0.85, 0.12) + 0.004 * bump(u - 0.10, 0.10)) * frontCurl;
      points.push(new THREE.Vector3(x, supportY + 0.003 + returnArc + looseFolds + looseCorner, z));
    }
  }
  // 顶、底共用形变，边缘封闭；翻折层有布厚，无透明重面。
  for (const side of [1, -1]) {
    for (const point of points) {
      positions.push(point.x, point.y + (side === 1 ? 0.004 : 0), point.z);
      uv.push(point.x / 0.08, point.z / 0.08);
    }
    const offset = side === 1 ? 0 : layer;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = offset + j * (nx + 1) + i;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      indices.push(a, side === 1 ? c : b, side === 1 ? b : c,
        b, side === 1 ? c : d, side === 1 ? d : c);
    }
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
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const cloth = new THREE.Mesh(geometry, textileSurface('#f1e8d8'));
  cloth.name = 'basement-duvet-ivory-turnover';
  cloth.castShadow = cloth.receiveShadow = true;
  cloth.userData.textile = 'closed-duvet-turnover';
  cloth.userData.supportSamples = points.length;
  cloth.userData.supportMethod = 'exact-triangles-in-temporary-spatial-cells';
  cloth.userData.supportTriangleChecks = triangleChecks;
  cloth.userData.missingSupport = missingSupport;
  cloth.userData.thickness = 0.004;
  cloth.userData.closedCloth = true;
  cloth.userData.layerVertices = layer;
  bed.add(cloth);
}

/** 初始化时逐顶点采样真实支撑；上下层同移，越过床沿后才允许前垂。 */
function drapeBedThrow(bed: THREE.Group, blanket: THREE.Group, duvet: THREE.Group) {
  bed.updateWorldMatrix(true, true);
  const inverse = bed.matrixWorld.clone().invert();
  const mattress = bed.getObjectByName('basement-bed-mattress');
  const supports = mattress ? [duvet, mattress] : [duvet];
  const depth = blanket.userData.unfoldedDimensions?.[1] ?? 0.84;
  // 按真实三角面建立一次性支撑索引，宽毯不对整张被子做上千次暴力射线。
  interface SupportTriangle {
    a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3;
    d: number; dzBC: number; dxCB: number; dzCA: number; dxAC: number;
  }
  const cells = new Map<string, SupportTriangle[]>(), cellSize = 0.12;
  for (const support of supports) support.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const matrix = inverse.clone().multiply(object.matrixWorld);
    const p = object.geometry.getAttribute('position'), index = object.geometry.index;
    for (let i = 0; i < (index?.count ?? p.count); i += 3) {
      const triangle = [0, 1, 2].map(j => new THREE.Vector3()
        .fromBufferAttribute(p, index ? index.getX(i + j) : i + j).applyMatrix4(matrix));
      // 支撑三角面在查询期间不变；只预存原式系数，仍用原除法与容差求交。
      const [a, b, c] = triangle;
      const coefficients: SupportTriangle = { a, b, c,
        d: (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z),
        dzBC: b.z - c.z, dxCB: c.x - b.x, dzCA: c.z - a.z, dxAC: a.x - c.x };
      const bounds = new THREE.Box3().setFromPoints(triangle);
      for (let x = Math.floor(bounds.min.x / cellSize); x <= Math.floor(bounds.max.x / cellSize); x++)
        for (let z = Math.floor(bounds.min.z / cellSize); z <= Math.floor(bounds.max.z / cellSize); z++) {
          const key = `${x}:${z}`, list = cells.get(key) ?? [];
          list.push(coefficients); cells.set(key, list);
        }
    }
  });
  const cache = new Map<string, number | undefined>();
  function surface(x: number, z: number) {
    const key = `${x.toFixed(6)}:${z.toFixed(6)}`;
    if (cache.has(key)) return cache.get(key);
    const point = new THREE.Vector3(x, 0, z).applyMatrix4(blanket.matrixWorld).applyMatrix4(inverse);
    let value: number | undefined;
    for (const { a, b, c, d, dzBC, dxCB, dzCA, dxAC } of cells.get(`${Math.floor(point.x / cellSize)}:${Math.floor(point.z / cellSize)}`) ?? []) {
      if (Math.abs(d) < 1e-14) continue;
      const u = (dzBC * (point.x - c.x) + dxCB * (point.z - c.z)) / d;
      const v = (dzCA * (point.x - c.x) + dxAC * (point.z - c.z)) / d;
      if (u < -1e-8 || v < -1e-8 || u + v > 1 + 1e-8) continue;
      const height = u * a.y + v * b.y + (1 - u - v) * c.y;
      if (value === undefined || height > value) value = height;
    }
    cache.set(key, value);
    return value;
  }
  const edgeCache = new Map<string, {z: number; y: number}>();
  function frontEdge(x: number) {
    // 当前毯子远离床垫圆角；两厘米横向分组只用于床外裙边落点。
    const sampleX = Math.round(x / 0.02) * 0.02;
    const key = sampleX.toFixed(2);
    const existing = edgeCache.get(key);
    if (existing) return existing;
    let inside = -0.05;
    let outside = 0.78;
    for (let i = 0; i < 12; i++) {
      const middle = (inside + outside) / 2;
      if (surface(sampleX, middle) !== undefined) inside = middle;
      else outside = middle;
    }
    const result = {z: inside, y: surface(sampleX, inside - 0.001) ?? 0.64};
    edgeCache.set(key, result);
    return result;
  }
  blanket.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const positions = object.geometry.getAttribute('position');
    const original = Array.from({length: positions.count}, (_, i) => positions.getY(i));
    const layer = positions.count / 2;
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i);
      const z = positions.getZ(i);
      const oldY = original[i];
      const drape = THREE.MathUtils.smoothstep(z / depth + 0.5, 0.845, 1);
      let supportY = surface(x, z);
      let fall = 0;
      if (supportY === undefined) {
        const edge = frontEdge(x);
        supportY = edge.y;
        fall = 0.15 * THREE.MathUtils.smoothstep(z, edge.z, edge.z + 0.1);
      } else {
        // 连续毯面也跨过被面三角形，小邻域包络覆盖面中点的支撑峰。
        for (const dx of [-0.010, 0, 0.010]) for (const dz of [-0.010, 0, 0.010])
          supportY = Math.max(supportY, surface(x + dx, z + dz) ?? -Infinity);
      }
      let clothOffset = Math.max(0, oldY + 0.15 * drape);
      if (object.name === 'blanket-folded-cloth') {
        const partner = i < layer ? i + layer : i - layer;
        const middle = (oldY + original[partner]) / 2;
        clothOffset = THREE.MathUtils.clamp(middle + 0.15 * drape, 0.004, 0.040) + oldY - middle;
      }
      positions.setY(i, supportY - blanket.position.y + 0.006 + clothOffset - fall);
    }
    positions.needsUpdate = true;
    object.geometry.computeVertexNormals();
    object.geometry.computeBoundingBox();
    object.geometry.computeBoundingSphere();
  });
  blanket.userData.supportDrape = 'duvet-and-mattress-per-vertex';
  blanket.userData.supportVertexSamples = cache.size;
}

export function addBedTextiles(bed: THREE.Group) {
  const headrest = createCushion({
    width: 2.56,
    height: 0.5,
    depth: 0.14,
    color: '#a8ae98',
    materialStyle: 'velvet',
  });
  headrest.name = 'basement-upholstered-headrest';
  headrest.position.set(0, 0.79, -1.58);
  bed.add(headrest);
  const sheet = createBedSheet();
  bed.add(sheet);
  const duvet = createDrapedDuvet(sheet);
  bed.add(duvet);
  addDuvetTurnover(bed, duvet);
  for (const x of [-0.64, 0.64]) {
    const pillow = createBedPillow(x < 0);
    pillow.rotation.x = x < 0 ? -0.085 : -0.030;
    pillow.rotation.y = x < 0 ? -0.065 : 0.035;
    restOn(bed, pillow, x, 0.658, x < 0 ? -1.08 : -1.035);
  }
  const blanket = createBlanket({ finish: 'herringbone', color: '#b3a08c', accent: '#d5c5ac',
    width: 1.20, depth: 1.0, turnedCorner: true });
  blanket.name = 'basement-bed-throw';
  blanket.position.set(0.40, 0.822, 1.14);
  blanket.rotation.y = -0.22;
  bed.add(blanket);
  drapeBedThrow(bed, blanket, duvet);
}

export function addCup(
  parent: THREE.Group,
  x: number,
  surfaceY: number,
  z: number,
) {
  const cup = createCoffeeCup();
  cup.scale.setScalar(0.65);
  const micro = mineralSurface('#ffffff', 'paint');
  cup.traverse(object => {
    if (!(object instanceof THREE.Mesh) || Array.isArray(object.material)) return;
    const source = object.material as THREE.MeshStandardMaterial;
    if (!object.name.includes('ceramic') && !object.name.includes('grip') && !object.name.includes('handle-joint')) return;
    const glazeKey = `${source.color.getHexString()}:${source.vertexColors}`;
    let glaze = cupGlazes.get(glazeKey);
    if (!glaze) {
      glaze = new THREE.MeshPhysicalMaterial({name: 'basement-thin-ceramic-glaze',
        color: source.color, vertexColors: source.vertexColors, metalness: 0,
        map: micro.map, bumpMap: micro.bumpMap, bumpScale: 0.00006,
        roughness: 0.64,
        clearcoat: 0.08, clearcoatRoughness: 0.6});
      cupGlazes.set(glazeKey, glaze);
    }
    fitSurfaceUV(object.geometry, 0.12, 0.12);
    object.material = glaze;
  });
  cup.userData.walkObstacle = false;
  restOn(parent, cup, x, surfaceY, z);
  return cup;
}

export function addFlatBook(
  parent: THREE.Group,
  x: number,
  surfaceY: number,
  z: number,
  color = '#915d55',
) {
  const book = createBook({ width: 0.042, height: 0.31, depth: 0.235, color });
  book.rotation.set(0, 0.17, -Math.PI / 2);
  book.updateMatrixWorld(true);
  const center = new THREE.Box3()
    .setFromObject(book, true)
    .getCenter(new THREE.Vector3());
  restOn(parent, book, x - center.x, surfaceY, z - center.z);
  return book;
}

/** 低矮书柜分隔卧室和卧榻，开放端朝坐卧区，不形成封闭房间。 */
export function createLowLibrary(wood: THREE.Material, trim: THREE.Material) {
  const root = new THREE.Group();
  root.name = 'basement-low-library';
  root.userData.walkObstacle = true;
  const box = (
    dimensions: [number, number, number],
    position: [number, number, number],
    material = wood,
  ) => {
    const geometry = new RoundedBoxGeometry(...dimensions, 3, 0.012);
    fitSurfaceUV(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
  };
  for (const x of [-0.7675, 0.7675]) box([0.065, 1.01, 0.4], [x, 0.525, 0]);
  for (const y of [0.06, 0.52, 1.04]) box([1.6, 0.055, 0.4], [0, y, 0]);
  box([1.535, 1, 0.025], [0, 0.54, -0.185], trim);
  box([0.045, 0.93, 0.36], [-0.15, 0.55, 0]);
  for (const x of [-0.66, 0.66]) box([0.08, 0.06, 0.28], [x, 0.03, 0], trim);
  let bookCursor = -0.62;
  for (let i = 0; i < 7; i++) {
    if (i === 4) bookCursor = -0.58;
    const book = createBookshelfBook(i, {
      height: 0.28 + (i % 3) * 0.025,
      depth: 0.22,
    });
    const width = book.userData.dimensions.width;
    const supportY = i < 4 ? 0.5475 : 0.0875;
    book.position.set(bookCursor + width / 2, supportY, 0.047 + (i % 3) * 0.004);
    book.userData.supportY = supportY;
    bookCursor += width + 0.009;
    root.add(book);
  }
  const firstFlat = addFlatBook(root, 0.30, 0.5475, 0.02, '#748273');
  firstFlat.userData.libraryFlat = true;
  firstFlat.userData.supportY = 0.5475;
  root.updateWorldMatrix(true, true);
  const firstTop = new THREE.Box3().setFromObject(firstFlat, true).max.y;
  const secondFlat = addFlatBook(root, 0.28, firstTop, 0.04, '#c3af8c');
  secondFlat.userData.libraryFlat = true;
  secondFlat.userData.supportY = firstTop;
  return root;
}
