import * as THREE from 'three';

const vertexToken = '#include <begin_vertex>';
const fragmentToken = '#include <color_fragment>';
type GroundPoint = { x: number; z: number };
type SnowSurfaceName = 'terrain' | 'exploration-two-bank-walking-trails' | 'neighbour-snow-footpath';
interface SnowTriangle {
  source: SnowSurfaceName; faceIndex: number; points: THREE.Vector3[];
  minX: number; maxX: number; minZ: number; maxZ: number;
}
export interface FootprintSnowSurfaces {
  triangles: SnowTriangle[];
  heightAt(x: number, z: number): number;
}
const cross2 = (a: GroundPoint, b: GroundPoint, c: GroundPoint) =>
  (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);

const planeHeight = (point: GroundPoint, triangle: THREE.Vector3[]) => {
  const [a, b, c] = triangle;
  const determinant = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
  if (Math.abs(determinant) < 1e-14) throw new Error('承托雪面水平三角退化。');
  const u = ((b.z - c.z) * (point.x - c.x) + (c.x - b.x) * (point.z - c.z)) / determinant;
  const v = ((c.z - a.z) * (point.x - c.x) + (a.x - c.x) * (point.z - c.z)) / determinant;
  return { height: a.y * u + b.y * v + c.y * (1 - u - v), inside: Math.min(u, v, 1 - u - v) >= -1e-9 };
};

/** 承托面只取原地表和两条已核对的不透明雪路，不取其它场景物件。 */
export function createFootprintSnowSurfaces(root: THREE.Object3D,
  terrainHeight: (x: number, z: number) => number): FootprintSnowSurfaces {
  root.updateWorldMatrix(true, true);
  const triangles: SnowTriangle[] = [];
  for (const name of ['exploration-two-bank-walking-trails', 'neighbour-snow-footpath'] as const) {
    const mesh = root.getObjectByName(name) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    if (!mesh?.isMesh || !mesh.geometry.index || mesh.material.transparent || !mesh.material.depthWrite)
      throw new Error('雪印承托面需要两条原不透明索引雪路。');
    const position = mesh.geometry.getAttribute('position'), index = mesh.geometry.index;
    for (let face = 0; face < index.count; face += 3) {
      const points = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(position,
        index.getX(face + k)).applyMatrix4(mesh.matrixWorld));
      planeHeight(points[0], points);
      triangles.push({ source: name, faceIndex: face / 3, points,
        minX: Math.min(...points.map(p => p.x)), maxX: Math.max(...points.map(p => p.x)),
        minZ: Math.min(...points.map(p => p.z)), maxZ: Math.max(...points.map(p => p.z)) });
    }
  }
  return { triangles, heightAt(x, z) {
    let height = terrainHeight(x, z);
    if (!Number.isFinite(height)) throw new Error('原地表承托高度无效。');
    for (const triangle of triangles) {
      if (x < triangle.minX - 1e-10 || x > triangle.maxX + 1e-10 ||
        z < triangle.minZ - 1e-10 || z > triangle.maxZ + 1e-10) continue;
      const sample = planeHeight({ x, z }, triangle.points);
      if (sample.inside) height = Math.max(height, sample.height);
    }
    return height;
  } };
}

function intersectTriangles(subject: GroundPoint[], boundary: GroundPoint[]) {
  let polygon = subject;
  const orientation = Math.sign(cross2(boundary[0], boundary[1], boundary[2]));
  for (let edge = 0; edge < 3 && polygon.length; edge++) {
    const a = boundary[edge], b = boundary[(edge + 1) % 3], next: GroundPoint[] = [];
    let previous = polygon[polygon.length - 1], pd = cross2(a, b, previous) * orientation;
    for (const current of polygon) {
      const cd = cross2(a, b, current) * orientation;
      if ((pd >= -1e-12) !== (cd >= -1e-12)) {
        const t = pd / (pd - cd);
        next.push({ x: previous.x + (current.x - previous.x) * t, z: previous.z + (current.z - previous.z) * t });
      }
      if (cd >= -1e-12) next.push(current);
      previous = current; pd = cd;
    }
    polygon = next;
  }
  return polygon;
}

/** 两个线性三角面之差的极值位于相交多边形顶点；检查印内网格折线而非只看顶点。 */
export function measureFootprintGroundGap(mesh: THREE.Mesh, heightAt: (x: number, z: number) => number,
  surfaces?: FootprintSnowSurfaces) {
  const positions = mesh.geometry.getAttribute('position'), index = mesh.geometry.getIndex();
  if (!index) throw new Error('雪印需要原索引三角。');
  let minimum = Infinity, samples = 0, minimumTerrainGap = Infinity, maximumTerrainGap = -Infinity;
  const perSurface: Record<string, { minimum: number; maximum: number; samples: number; overlapArea: number }> = {};
  const accumulate = (source: SnowSurfaceName, polygon: GroundPoint[], printPoints: THREE.Vector3[],
    surfaceHeight: (point: GroundPoint) => number) => {
    if (!polygon.length) return;
    const entry = perSurface[source] ??= { minimum: Infinity, maximum: -Infinity, samples: 0, overlapArea: 0 };
    entry.overlapArea += Math.abs(polygon.reduce((sum, point, i) => {
      const next = polygon[(i + 1) % polygon.length]; return sum + point.x * next.z - next.x * point.z;
    }, 0)) * .5;
    for (const point of polygon) {
      const ground = surfaceHeight(point), gap = planeHeight(point, printPoints).height - ground;
      if (!Number.isFinite(gap)) throw new Error('雪印相交承托面采样无效。');
      minimum = Math.min(minimum, gap); samples++;
      entry.minimum = Math.min(entry.minimum, gap); entry.maximum = Math.max(entry.maximum, gap); entry.samples++;
      if (source === 'terrain') {
        minimumTerrainGap = Math.min(minimumTerrainGap, gap); maximumTerrainGap = Math.max(maximumTerrainGap, gap);
      }
    }
  };
  for (let face = 0; face < index.count; face += 3) {
    const points = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(positions, index.getX(face + k)).applyMatrix4(mesh.matrixWorld));
    planeHeight(points[0], points);
    const minX = Math.max(0, Math.floor((Math.min(...points.map(p => p.x)) + 90) / 1.125));
    const maxX = Math.min(159, Math.floor((Math.max(...points.map(p => p.x)) + 90) / 1.125));
    const minZ = Math.max(0, Math.floor((Math.min(...points.map(p => p.z)) + 90) / 1.125));
    const maxZ = Math.min(159, Math.floor((Math.max(...points.map(p => p.z)) + 90) / 1.125));
    for (let x = minX; x <= maxX; x++) for (let z = minZ; z <= maxZ; z++) {
      const x0 = -90 + x * 1.125, z0 = -90 + z * 1.125;
      const q = [{ x: x0, z: z0 }, { x: x0, z: z0 + 1.125 }, { x: x0 + 1.125, z: z0 + 1.125 }, { x: x0 + 1.125, z: z0 }];
      for (const triangle of [[q[0], q[1], q[3]], [q[1], q[2], q[3]]]) {
        accumulate('terrain', intersectTriangles(points, triangle), points, point => heightAt(point.x, point.z));
      }
    }
    const bounds = { minX: Math.min(...points.map(p => p.x)), maxX: Math.max(...points.map(p => p.x)),
      minZ: Math.min(...points.map(p => p.z)), maxZ: Math.max(...points.map(p => p.z)) };
    for (const triangle of surfaces?.triangles ?? []) {
      if (triangle.maxX < bounds.minX || triangle.minX > bounds.maxX ||
        triangle.maxZ < bounds.minZ || triangle.minZ > bounds.maxZ) continue;
      accumulate(triangle.source, intersectTriangles(points, triangle.points), points,
        point => planeHeight(point, triangle.points).height);
    }
  }
  if (!samples || !Number.isFinite(minimum)) throw new Error('雪印不在原180米地表范围。');
  return { minimum, samples, minimumTerrainGap, maximumTerrainGap, perSurface };
}
const footprintMask = `
  vec2 bootP = vBootContactUv * 2.0 - 1.0;
  float bootToe = (length((bootP - vec2(0.0, 0.30)) / vec2(0.76, 0.64)) - 1.0) * 0.64;
  float bootHeel = (length((bootP - vec2(0.0, -0.57)) / vec2(0.48, 0.36)) - 1.0) * 0.36;
  float bootMix = clamp(0.5 + 0.5 * (bootHeel - bootToe) / 0.15, 0.0, 1.0);
  float bootDistance = mix(bootHeel, bootToe, bootMix) - 0.15 * bootMix * (1.0 - bootMix);
  float bootAa = max(0.025, fwidth(bootDistance) * 1.2);
  float bootCoverage = 1.0 - smoothstep(-bootAa, bootAa, bootDistance);
  float bootRim = exp(-pow((bootDistance + 0.07) / 0.05, 2.0));
  float bootPressure = smoothstep(-0.25, -0.06, bootDistance);
  diffuseColor.a *= bootCoverage;
  diffuseColor.rgb *= 0.88 + bootPressure * 0.16 + bootRim * 0.20;
  if (diffuseColor.a < 0.002) discard;
`;

/** 原36个透明雪印平面上的鞋底轮廓与接触色阶；没有几何凹陷或新增纹理。 */
export function installSnowFootprintContactCandidate(root: THREE.Object3D,
  terrainHeight: (x: number, z: number) => number) {
  const group = root.getObjectByName('snow-footprints');
  if (!group || group.children.length !== 36) throw new Error('候选要求原36雪印平面，不能代替已合批或其它场景。');
  const prints = group.children as THREE.Mesh<THREE.CircleGeometry, THREE.MeshStandardMaterial>[];
  const original = prints[0].material;
  if (!original?.isMeshStandardMaterial || !original.transparent || original.opacity !== 0.32 ||
      prints.some(p => !p.isMesh || p.material !== original || !p.geometry?.isBufferGeometry ||
        p.geometry.type !== 'CircleGeometry' || p.geometry.parameters.radius !== 0.11 ||
        p.geometry.parameters.segments !== 64 || !p.geometry.getAttribute('uv')))
    throw new Error('候选只接受原Circle64/0.11米、共享透明材质及UV，保留位置/矩阵/颜色/opacity。');
  if (typeof terrainHeight !== 'function') throw new Error('雪印需要实际三角地表的高度采样器。');
  root.updateWorldMatrix(true, true);
  const ground = root.getObjectByName('landscape-snow-ground') as THREE.Mesh<THREE.PlaneGeometry>;
  if (!ground?.geometry || ground.geometry.parameters.width !== 180 || ground.geometry.parameters.height !== 180 ||
      ground.geometry.parameters.widthSegments !== 160 || ground.geometry.parameters.heightSegments !== 160 ||
      !ground.matrixWorld.equals(new THREE.Matrix4())) throw new Error('贴地候选需要原160×160、世界坐标无偏移的实际雪地。');
  const surfaces = createFootprintSnowSurfaces(root, terrainHeight);
  const material = original.clone(), compile = original.onBeforeCompile;
  const cache = original.customProgramCacheKey.bind(original);
  let compilations = 0, disposed = false;
  material.name = 'qa-snow-boot-contact-shading';
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(original, shader, renderer);
    if (shader.vertexShader.split(vertexToken).length !== 2 || shader.fragmentShader.split(fragmentToken).length !== 2)
      throw new Error('雪印候选需要唯一顶点/颜色插入点。');
    shader.vertexShader = 'varying vec2 vBootContactUv;\n' + shader.vertexShader.replace(vertexToken,
      `${vertexToken}\n vBootContactUv = uv;`);
    shader.fragmentShader = 'varying vec2 vBootContactUv;\n' + shader.fragmentShader.replace(fragmentToken,
      `${fragmentToken}\n${footprintMask}`);
    compilations++;
  };
  material.customProgramCacheKey = () => `${cache()}:qa-boot-contact-v4`;
  material.needsUpdate = true;
  const geometry = prints.map(p => p.geometry), matrix = prints.map(p => p.matrix.clone());
  const fitted: THREE.CircleGeometry[] = [];
  let maximumVerticalAdjustment = 0, maximumOriginalGroundPenetration = 0;
  let minimumInteriorGapBeforeCorrection = Infinity, minimumInteriorGap = Infinity, maximumInteriorLift = 0, intersectionSamples = 0;
  let maximumTerrainGap = 0, maximumVertexSnowSurfaceGap = 0, maximumOriginalSnowSurfacePenetration = 0;
  const perPrint: Array<{ index: number; lift: number; originalMinimumSnowSurfaceGap: number;
    minimumSnowSurfaceGap: number; minimumTerrainGap: number; maximumTerrainGap: number;
    maximumVerticalAdjustment: number; maximumVertexSnowSurfaceGap: number;
    perSurface: ReturnType<typeof measureFootprintGroundGap>['perSurface'] }> = [];
  const restore = () => {
    if (disposed) return { restored: prints.every(p => p.material === original), alreadyDisposed: true, conflicts: [] as number[] };
    disposed = true;
    const conflicts: number[] = [];
    prints.forEach((p, i) => {
      if (p.material === material) p.material = original;
      else if (p.material !== original) conflicts.push(i);
      if (p.geometry === fitted[i]) p.geometry = geometry[i];
      else if (p.geometry !== geometry[i]) conflicts.push(i);
    });
    material.dispose();
    fitted.forEach(g => g.dispose());
    return { restored: conflicts.length === 0 && prints.every((p, i) => p.geometry === geometry[i] && p.matrix.equals(matrix[i])),
      alreadyDisposed: false, conflicts, disposedMaterials: 1, disposedGeometries: fitted.length };
  };
  try {
    for (const [printIndex, p] of prints.entries()) {
      const originalGap = measureFootprintGroundGap(p, terrainHeight, surfaces);
      maximumOriginalSnowSurfacePenetration = Math.max(maximumOriginalSnowSurfacePenetration, -originalGap.minimum);
      const copy = p.geometry.clone(); fitted.push(copy);
      const position = copy.getAttribute('position'), world = new THREE.Vector3();
      const inverse = p.matrixWorld.clone().invert();
      const originalWorld = Array.from({ length: position.count }, (_, i) =>
        new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(p.matrixWorld));
      for (let i = 0; i < position.count; i++) {
        world.fromBufferAttribute(position, i).applyMatrix4(p.matrixWorld);
        const height = surfaces.heightAt(world.x, world.z);
        if (!Number.isFinite(height)) throw new Error('雪印地表采样无效。');
        maximumOriginalGroundPenetration = Math.max(maximumOriginalGroundPenetration,
          terrainHeight(world.x, world.z) - world.y);
        if (Math.abs(height + .003 - world.y) > .08) throw new Error('雪印偏离原位置超过8厘米，保留原版本。');
        world.y = height + .003;
        world.applyMatrix4(inverse); position.setXYZ(i, world.x, world.y, world.z);
      }
      p.geometry = copy;
      const before = measureFootprintGroundGap(p, terrainHeight, surfaces), lift = Math.max(0, .0031 - before.minimum);
      minimumInteriorGapBeforeCorrection = Math.min(minimumInteriorGapBeforeCorrection, before.minimum);
      maximumInteriorLift = Math.max(maximumInteriorLift, lift);
      if (lift > 0) for (let i = 0; i < position.count; i++) {
        world.fromBufferAttribute(position, i).applyMatrix4(p.matrixWorld); world.y += lift;
        world.applyMatrix4(inverse); position.setXYZ(i, world.x, world.y, world.z);
      }
      const after = measureFootprintGroundGap(p, terrainHeight, surfaces);
      minimumInteriorGap = Math.min(minimumInteriorGap, after.minimum); intersectionSamples += after.samples;
      if (after.minimum < .003 - 1e-7) throw new Error('雪印三角内部净空不足3mm。');
      let adjustment = 0, vertexGap = 0;
      for (let i = 0; i < position.count; i++) {
        world.fromBufferAttribute(position, i).applyMatrix4(p.matrixWorld);
        adjustment = Math.max(adjustment, Math.abs(world.y - originalWorld[i].y));
        vertexGap = Math.max(vertexGap, world.y - surfaces.heightAt(world.x, world.z));
      }
      if (adjustment > .08 || after.maximumTerrainGap > .08) throw new Error('雪印位移或地表悬空超过8厘米。');
      maximumVerticalAdjustment = Math.max(maximumVerticalAdjustment, adjustment);
      maximumTerrainGap = Math.max(maximumTerrainGap, after.maximumTerrainGap);
      maximumVertexSnowSurfaceGap = Math.max(maximumVertexSnowSurfaceGap, vertexGap);
      perPrint.push({ index: printIndex, lift, originalMinimumSnowSurfaceGap: originalGap.minimum,
        minimumSnowSurfaceGap: after.minimum, minimumTerrainGap: after.minimumTerrainGap,
        maximumTerrainGap: after.maximumTerrainGap, maximumVerticalAdjustment: adjustment,
        maximumVertexSnowSurfaceGap: vertexGap, perSurface: after.perSurface });
      copy.computeVertexNormals(); copy.computeBoundingBox(); copy.computeBoundingSphere(); p.material = material;
    }
  }
  catch (error) { restore(); throw error; }
  return { material, original, prints, geometries: fitted, sourceGeometries: geometry, surfaces, restore,
    stats: () => ({ prints: 36, compilations, disposed, addedDraws: 0, addedTriangles: 0, addedTextures: 0,
      clonedMaterials: 1, replacedGeometries: fitted.length, minimumVertexGap: .003,
      maximumVerticalAdjustment, maximumOriginalGroundPenetration, minimumInteriorGapBeforeCorrection,
      minimumInteriorGap, maximumInteriorLift, intersectionSamples, maximumTerrainGap, maximumVertexSnowSurfaceGap,
      maximumOriginalSnowSurfacePenetration, supportTriangles: surfaces.triangles.length, perPrint,
      sourceOpacity: original.opacity, scope: 'v4只承托于原地表及两条不透明雪路；36小geometry保持水平位置/UV/tri，全部实际承托三角与印面相交极值保证3mm净空。整体抬印可能在路边悬空，最大地表间隙单独记录，待实图。不是凹陷建模；视锥边缘原印提交可变化。' }) };
}
