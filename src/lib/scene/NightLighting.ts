import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

interface NightLightingOptions {
  terrain: THREE.Mesh<THREE.PlaneGeometry>;
  chalet: THREE.Group;
  lanterns: THREE.Group[];
  gifts: THREE.Group;
}

interface PoolSpec {
  name: string;
  source: string;
  center: THREE.Vector3;
  width: number;
  depth: number;
  yaw: number;
  color: string;
  strength: number;
  window?: boolean;
}

// 光池贴在真实雪面上；不再以18mm的悬浮薄片跨过小脚印与地形折线。
const SURFACE_LIFT = 0.0015;
type PoolVertex = { x: number; y: number; z: number; u: number; v: number };

/** 裁切原地表三角，保留其平面与UV；比另建16×16网格更贴地且三角数更少。 */
function poolGeometry(terrain: THREE.Mesh<THREE.PlaneGeometry>, pool: PoolSpec, snowRoads: THREE.Mesh[]) {
  const source = terrain.geometry, index = source.index;
  if (!index) throw new Error('柔光池需要原索引雪地。');
  const { width, height, widthSegments: nx, heightSegments: nz } = source.parameters;
  source.computeBoundingBox();
  const sourceBounds = source.boundingBox;
  if (!sourceBounds) throw new Error('柔光池需要原雪地边界。');
  const bounds = sourceBounds.clone().applyMatrix4(terrain.matrixWorld);
  const cosine = Math.cos(pool.yaw), sine = Math.sin(pool.yaw);
  const localBounds = new THREE.Box3(), point = new THREE.Vector3();
  for (const x of [-pool.width / 2, pool.width / 2]) for (const z of [-pool.depth / 2, pool.depth / 2]) {
    for (const y of [bounds.min.y - .1, bounds.max.y + .1]) {
      point.set(pool.center.x + x * cosine + z * sine, y, pool.center.z - x * sine + z * cosine);
      localBounds.expandByPoint(terrain.worldToLocal(point));
    }
  }
  const firstX = Math.max(0, Math.floor((localBounds.min.x + width / 2) / width * nx));
  const lastX = Math.min(nx - 1, Math.floor((localBounds.max.x + width / 2) / width * nx));
  const firstZ = Math.max(0, Math.floor((localBounds.min.z + height / 2) / height * nz));
  const lastZ = Math.min(nz - 1, Math.floor((localBounds.max.z + height / 2) / height * nz));
  const positions: number[] = [], uv: number[] = [];
  const clip = (polygon: PoolVertex[], distance: (p: PoolVertex) => number) => {
    const output: PoolVertex[] = [];
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length], da = distance(a), db = distance(b);
      if (da >= 0) output.push(a);
      if ((da >= 0) !== (db >= 0)) {
        const t = da / (da - db);
        output.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t,
          z: a.z + (b.z - a.z) * t, u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t });
      }
    }
    return output;
  };
  const append = (mesh: THREE.Mesh, first: number) => {
      const position = mesh.geometry.getAttribute('position'), faces = mesh.geometry.index;
      let polygon = [0, 1, 2].map(k => {
        point.fromBufferAttribute(position, faces ? faces.getX(first + k) : first + k).applyMatrix4(mesh.matrixWorld);
        const dx = point.x - pool.center.x, dz = point.z - pool.center.z;
        return { x: point.x, y: point.y, z: point.z,
          u: .5 + (dx * cosine - dz * sine) / pool.width,
          v: .5 - (dx * sine + dz * cosine) / pool.depth };
      });
      for (const distance of [(p: PoolVertex) => p.u, (p: PoolVertex) => 1 - p.u,
        (p: PoolVertex) => p.v, (p: PoolVertex) => 1 - p.v]) polygon = clip(polygon, distance);
      for (let k = 1; k + 1 < polygon.length; k++) {
        const triangle = [polygon[0], polygon[k], polygon[k + 1]], [a, b, c] = triangle;
        if (Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)) < 1e-10) continue;
        for (const p of triangle) { positions.push(p.x, p.y + SURFACE_LIFT, p.z); uv.push(p.u, p.v); }
      }
  };
  for (let z = firstZ; z <= lastZ; z++) for (let x = firstX; x <= lastX; x++)
    for (let half = 0; half < 2; half++) append(terrain, (z * nx + x) * 6 + half * 3);
  // 原雪路比terrain高12/25/27mm；同UV的承托片让暖光连续跨过不透明道路。
  // 更低的terrain光片仍由原不透明雪路的depthTest遮挡，不另加绘制或禁用深度。
  for (const road of snowRoads) {
    const count = road.geometry.index?.count ?? road.geometry.getAttribute('position').count;
    for (let first = 0; first < count; first += 3) append(road, first);
  }
  if (!positions.length) throw new Error('柔光池未与原雪地相交。');
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}

function featherTexture(window: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('夜景柔光纹理生成失败');
  const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 124);
  gradient.addColorStop(0, 'rgba(255,255,255,0.92)');
  gradient.addColorStop(0.16, 'rgba(255,255,255,0.84)');
  gradient.addColorStop(0.48, 'rgba(255,255,255,0.42)');
  gradient.addColorStop(0.82, 'rgba(255,255,255,0.06)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);
  if (window) {
    // 窗棂在柔光中留下轻微暗带，避免雪面出现坚硬的发光方块。
    context.globalCompositeOperation = 'destination-out';
    context.fillStyle = 'rgba(0,0,0,0.22)';
    context.fillRect(124, 34, 8, 188);
    context.fillRect(35, 124, 186, 8);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  return texture;
}

/** 按实际雪地三角面插值，避免再次计算噪声产生不一致的悬浮光圈。 */
function snowSurface(terrain: THREE.Mesh<THREE.PlaneGeometry>) {
  terrain.updateWorldMatrix(true, false);
  const { width, height, widthSegments, heightSegments } =
    terrain.geometry.parameters;
  const vertices = terrain.geometry.attributes.position;
  const columns = widthSegments + 1;
  const local = new THREE.Vector3();
  return (x: number, z: number) => {
    local.set(x, 0, z);
    terrain.worldToLocal(local);
    const gx = THREE.MathUtils.clamp(
      ((local.x + width / 2) / width) * widthSegments,
      0,
      widthSegments - 0.00001,
    );
    const gz = THREE.MathUtils.clamp(
      ((local.z + height / 2) / height) * heightSegments,
      0,
      heightSegments - 0.00001,
    );
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const tx = gx - ix;
    const tz = gz - iz;
    const a = vertices.getY(iz * columns + ix);
    const b = vertices.getY((iz + 1) * columns + ix);
    const c = vertices.getY((iz + 1) * columns + ix + 1);
    const d = vertices.getY(iz * columns + ix + 1);
    local.y =
      tx + tz <= 1
        ? a + tx * (d - a) + tz * (b - a)
        : c + (1 - tx) * (b - c) + (1 - tz) * (d - c);
    return terrain.localToWorld(local).y;
  };
}

/** 静态局部夜光：两盏无阴影补光、两批雪地光池，透明层均不写深度。 */
export function createNightLighting(options: NightLightingOptions) {
  const root = new THREE.Group();
  root.name = 'anchored-night-lighting';
  root.userData.dynamic = true;
  const radial = featherTexture(false);
  const windowTexture = featherTexture(true);
  const surface = snowSurface(options.terrain);
  const snowRoads = ['exploration-two-bank-walking-trails', 'neighbour-snow-footpath'].flatMap(name => {
    const mesh = options.terrain.parent?.getObjectByName(name) as THREE.Mesh | undefined;
    if (!mesh?.isMesh) return [];
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (materials.some(material => material.transparent || !material.depthWrite))
      throw new Error('夜光承托只接受原不透明雪路。');
    mesh.updateWorldMatrix(true, false); return [mesh];
  });
  const roadRay = new THREE.Raycaster();
  const supportHeight = (x: number, z: number) => {
    roadRay.set(new THREE.Vector3(x, 100, z), new THREE.Vector3(0, -1, 0));
    return Math.max(surface(x, z), ...roadRay.intersectObjects(snowRoads, false).map(hit => hit.point.y));
  };
  const pools: PoolSpec[] = [];
  const buckets: THREE.BufferGeometry[][] = [[], []];
  options.chalet.updateWorldMatrix(true, true);
  const yaw = new THREE.Euler().setFromQuaternion(
    options.chalet.getWorldQuaternion(new THREE.Quaternion()),
  ).y;
  const forward = new THREE.Vector3(0, 0, 1)
    .applyQuaternion(options.chalet.getWorldQuaternion(new THREE.Quaternion()))
    .normalize();
  const anchored = (x: number, y: number, z: number) =>
    options.chalet.localToWorld(new THREE.Vector3(x, y, z));
  const halo = (
    name: string,
    position: THREE.Vector3,
    size: number,
    opacity: number,
  ) => {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: radial,
        color: '#ffd59b',
        opacity,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: true,
        toneMapped: false,
      }),
    );
    sprite.name = name;
    sprite.position.copy(position);
    sprite.scale.set(size, size, 1);
    sprite.renderOrder = 3;
    root.add(sprite);
  };

  // 从真实发光窗玻璃读取中心，世界位姿随木屋旋转和缩放。
  const windows = options.chalet.children.filter(object => {
    if (!(object instanceof THREE.Mesh)) return false;
    const dimensions = object.geometry.parameters;
    return (
      object.material instanceof THREE.MeshStandardMaterial &&
      object.material.emissiveIntensity > 0 &&
      Math.abs(dimensions?.width - 1.06) < 0.01 &&
      Math.abs(dimensions?.height - 1.34) < 0.01
    );
  });
  for (const [index, window] of windows.entries()) {
    const center = window.getWorldPosition(new THREE.Vector3());
    pools.push({
      name: `window-snow-wash-${index}`,
      source: 'chalet-window',
      center: center.clone().addScaledVector(forward, 1.5),
      width: 2.25,
      depth: 3.4,
      yaw,
      color: '#ffd198',
      strength: 0.24,
      window: true,
    });
    halo(
      `window-soft-halo-${index}`,
      center.addScaledVector(forward, 0.12),
      1.75,
      0.05,
    );
  }
  pools.push({
    name: 'porch-warm-snow',
    source: 'chalet-door',
    center: anchored(0, 0, 4.15),
    width: 3.3,
    depth: 4.2,
    yaw,
    color: '#ffce95',
    strength: 0.19,
  });
  // 光晕附着在门廊中央灯泡，避开门上花环，保持布料和针叶的本色。
  halo('porch-soft-halo', anchored(0, 2.58, 3.455), 0.38, 0.035);

  options.gifts.updateWorldMatrix(true, true);
  const giftBounds = new THREE.Box3().setFromObject(options.gifts, true);
  const giftCenter = giftBounds.getCenter(new THREE.Vector3());
  pools.push({
    name: 'tree-and-gifts-warm-snow',
    source: 'tree-base-and-gifts',
    center: giftCenter,
    width: 4.5,
    depth: 3.9,
    yaw: 0,
    color: '#ffd19b',
    strength: 0.21,
  });
  pools.push({
    name: 'tree-root-warm-snow',
    source: 'tree-trunk',
    center: new THREE.Vector3(0, 0, 0.25),
    width: 4.4,
    depth: 3.8,
    yaw: 0,
    color: '#ffd19b',
    strength: 0.12,
  });
  pools.push({
    name: 'tree-moonlight-edge',
    source: 'tree-moonlit-snow',
    center: new THREE.Vector3(-1.3, 0, -0.9),
    width: 6.4,
    depth: 5.6,
    yaw: 0.2,
    color: '#92b8e4',
    strength: 0.055,
  });
  for (const [index, lantern] of options.lanterns.entries()) {
    lantern.updateWorldMatrix(true, true);
    const center = lantern.getWorldPosition(new THREE.Vector3());
    pools.push({
      name: `lantern-snow-pool-${index}`,
      source: lantern.name,
      center,
      width: 2.25,
      depth: 2.25,
      yaw: 0,
      color: '#ffd79d',
      strength: 0.24,
    });
    halo(
      `lantern-soft-halo-${index}`,
      lantern.localToWorld(new THREE.Vector3(0, 0.4, 0)),
      0.85,
      0.12,
    );
  }

  for (const pool of pools) {
    const geometry = poolGeometry(options.terrain, pool, snowRoads);
    const positions = geometry.attributes.position;
    const color = new THREE.Color(pool.color).multiplyScalar(pool.strength);
    const colors = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) {
      color.toArray(colors, i * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    buckets[pool.window ? 1 : 0].push(geometry);
  }
  for (const [index, geometries] of buckets.entries()) {
    if (!geometries.length) continue;
    const geometry = mergeGeometries(geometries, false);
    for (const piece of geometries) piece.dispose();
    if (!geometry) throw new Error('夜景光池合批失败');
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        map: index ? windowTexture : radial,
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: true,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    mesh.name = index ? 'window-snow-light-batch' : 'warm-snow-light-batch';
    mesh.renderOrder = -1;
    mesh.frustumCulled = true;
    root.add(mesh);
  }
  const treeLight = new THREE.PointLight('#ffd19a', 2.6, 4.5, 2);
  treeLight.name = 'tree-gift-soft-light';
  treeLight.position.set(
    giftCenter.x,
    surface(giftCenter.x, giftCenter.z) + 0.85,
    giftCenter.z,
  );
  const porchLight = new THREE.PointLight('#ffd19a', 1.8, 3.8, 2);
  porchLight.name = 'porch-soft-fill';
  porchLight.position.copy(anchored(-0.45, 1.55, 2.9));
  for (const light of [treeLight, porchLight]) {
    light.castShadow = false;
    root.add(light);
  }
  root.userData.poolSpecs = pools.map(pool => ({
    name: pool.name,
    source: pool.source,
    center: [
      pool.center.x,
      supportHeight(pool.center.x, pool.center.z),
      pool.center.z,
    ],
    width: pool.width,
    depth: pool.depth,
    yaw: pool.yaw,
    strength: pool.strength,
  }));
  root.userData.surfaceLift = SURFACE_LIFT;
  root.userData.poolSurface = 'clipped-original-opaque-snow-triangles';
  root.userData.poolSupportSurfaces = ['landscape-snow-ground', ...snowRoads.map(mesh => mesh.name)];
  root.userData.poolTriangles = buckets.flat().reduce((sum, geometry) => sum + geometry.getAttribute('position').count / 3, 0);
  root.userData.addedPointLights = 2;
  return { root, pools: root.userData.poolSpecs, setEnabled(value: boolean) { root.visible = value; } };
}
