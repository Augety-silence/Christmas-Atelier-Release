import * as THREE from 'three';
import { createBlanket, createCushion, updateCushionNormals } from '../props/Textiles';
import { createHugChair, createRolledArm } from './SculptedSeating';
import { fitSoftTopperContact } from './SoftTopperContact';

function rest(
  parent: THREE.Group,
  child: THREE.Object3D,
  x: number,
  y: number,
  z: number,
) {
  child.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(child, true);
  child.position.set(x, y - b.min.y, z);
  parent.add(child);
}

/** 查找真实前缘，把前垂移到外侧；双层、滚边、流苏共用连续映射。 */
function conformBlanket(parent: THREE.Group, blanket: THREE.Group) {
  parent.add(blanket);
  parent.updateMatrixWorld(true);
  const horizontal = parent.children.filter(child => child.userData.seamOrientation === 'horizontal');
  const base = [...horizontal].sort((a, b) => {
    const da = a.userData.dimensions as number[], db = b.userData.dimensions as number[];
    return db[0] * db[2] - da[0] * da[2];
  })[0];
  const baseBody = base?.getObjectByName('cushion-soft-body');
  if (!baseBody) throw new Error('毛毯需要实际软基座');
  const upper = horizontal.filter(child => child !== base &&
    child.userData.dimensions[1] <= 0.25 && child.userData.dimensions[2] >= 0.6)
    .flatMap(child => child.children.filter(part => part instanceof THREE.Mesh));
  if (!upper.length) throw new Error('毛毯必须有实际上座支撑，不能退回低底座');
  const baseBounds = new THREE.Box3().setFromObject(baseBody, true);
  const upperBounds = new THREE.Box3();
  for (const seat of upper) upperBounds.union(new THREE.Box3().setFromObject(seat, true));
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const world = new THREE.Vector3();
  const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(blanket.quaternion);
  const side = new THREE.Vector3(1, 0, 0).applyQuaternion(blanket.quaternion);
  const edgeCache = new Map<string, number>();
  const heightCache = new Map<string, number>();
  const rawEdge = 0.2898;
  const outside = 0.014;
  const sampleEdgeAt = (x: number) => {
    const key = x.toFixed(4);
    const cached = edgeCache.get(key);
    if (cached !== undefined) return cached;
    let front = baseBounds.max.z;
    // 从基座正面向内量取实体前沿，斜摆的卧榻毯也用真实横向位置。
    for (let attempt = 0; attempt < 2; attempt++) {
      const local = (front + outside - blanket.position.z - side.z * x) / forward.z;
      const rootX = blanket.position.x + side.x * x + forward.x * local;
      ray.set(new THREE.Vector3(rootX, (baseBounds.min.y + baseBounds.max.y) / 2,
        baseBounds.max.z + 0.5), new THREE.Vector3(0, 0, -1));
      const hit = ray.intersectObject(baseBody, false)[0];
      if (hit) front = hit.point.z;
    }
    const edge = (front + outside - blanket.position.z - side.z * x) / forward.z;
    edgeCache.set(key, edge);
    return edge;
  };
  const minX = -0.313, maxX = 0.313;
  const edgeCount = 19;
  const sampledEdges = Array.from({ length: edgeCount }, (_, i) =>
    sampleEdgeAt(THREE.MathUtils.lerp(minX, maxX, i / (edgeCount - 1))));
  const edgeAt = (x: number) => {
    const at = THREE.MathUtils.clamp((x - minX) / (maxX - minX) * (edgeCount - 1), 0, edgeCount - 1);
    const left = Math.min(Math.floor(at), edgeCount - 2);
    return THREE.MathUtils.lerp(sampledEdges[left], sampledEdges[left + 1], at - left);
  };
  const mappedZ = (x: number, z: number) => {
    const edge = edgeAt(x);
    if (z >= rawEdge) return edge + (z - rawEdge) * 0.10;
    // 铺面在后半段缓慢铺向真实前缘，保持整块面连续；前垂不再落进底座。
    const blend = THREE.MathUtils.smoothstep(z, 0.08, rawEdge);
    return THREE.MathUtils.lerp(z, edge - (rawEdge - z), blend);
  };
  const sampleHeightAt = (x: number, z: number) => {
    const key = `${x.toFixed(4)}:${z.toFixed(4)}`;
    const cached = heightCache.get(key);
    if (cached !== undefined) return cached;
    world.set(x, 0, z).applyMatrix4(blanket.matrixWorld);
    const queryZ = Math.min(world.z, upperBounds.max.z - 0.04);
    let hit: THREE.Intersection | undefined;
    for (const backward of [0, 0.03, 0.06, 0.1, 0.16]) {
      for (const offset of [0, -0.018, 0.018]) {
        ray.set(new THREE.Vector3(world.x + offset, upperBounds.max.y + 0.5, queryZ - backward), down);
        const candidate = ray.intersectObjects(upper, false)[0];
        if (candidate && (!hit || candidate.point.y > hit.point.y)) hit = candidate;
      }
      if (hit) break;
    }
    if (!hit) throw new Error('毛毯采样未命中上座，拒绝使用低底座高度');
    const height = hit.point.y + 0.003 - blanket.position.y;
    heightCache.set(key, height);
    return height;
  };
  // 稀疏物理支撑场只采样一次；同一连续场供铺面、双层、滚边和流苏复用。
  const fieldWidth = 17, fieldDepth = 23;
  const minZ = -0.43, maxZ = Math.max(...sampledEdges) + 0.025;
  const rawField = Array.from({ length: fieldWidth * fieldDepth }, (_, index) => {
    const x = THREE.MathUtils.lerp(minX, maxX, (index % fieldWidth) / (fieldWidth - 1));
    const z = THREE.MathUtils.lerp(minZ, maxZ, Math.floor(index / fieldWidth) / (fieldDepth - 1));
    return sampleHeightAt(x, z);
  });
  const fieldIndex = (x: number, z: number) =>
    THREE.MathUtils.clamp(z, 0, fieldDepth - 1) * fieldWidth + THREE.MathUtils.clamp(x, 0, fieldWidth - 1);
  const envelopeField = rawField.map((_, index) => {
    const x = index % fieldWidth, z = Math.floor(index / fieldWidth);
    let highest = -Infinity;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++)
      highest = Math.max(highest, rawField[fieldIndex(x + dx, z + dz)]);
    return highest;
  });
  const smoothField = envelopeField.map((_, index) => {
    const x = index % fieldWidth, z = Math.floor(index / fieldWidth);
    let height = 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++)
      height += envelopeField[fieldIndex(x + dx, z + dz)] * (dx === 0 ? 2 : 1) * (dz === 0 ? 2 : 1);
    // 3mm额外净空覆盖插值误差；仍按真实几何全点验收，不以抬高整毯代替接触。
    return height / 16 + 0.003;
  });
  const heightAt = (x: number, z: number) => {
    const u = THREE.MathUtils.clamp((x - minX) / (maxX - minX) * (fieldWidth - 1), 0, fieldWidth - 1);
    const v = THREE.MathUtils.clamp((z - minZ) / (maxZ - minZ) * (fieldDepth - 1), 0, fieldDepth - 1);
    const ix = Math.min(Math.floor(u), fieldWidth - 2), iz = Math.min(Math.floor(v), fieldDepth - 2);
    return THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(smoothField[fieldIndex(ix, iz)], smoothField[fieldIndex(ix + 1, iz)], u - ix),
      THREE.MathUtils.lerp(smoothField[fieldIndex(ix, iz + 1)], smoothField[fieldIndex(ix + 1, iz + 1)], u - ix), v - iz);
  };
  const anchorCount = 19;
  const anchors = Array.from({ length: anchorCount }, (_, i) => {
    const x = THREE.MathUtils.lerp(minX, maxX, i / (anchorCount - 1));
    return heightAt(x, edgeAt(x));
  });
  const envelope = anchors.map((_, i) => Math.max(...anchors.slice(
    Math.max(0, i - 1), Math.min(anchorCount, i + 2))));
  const smoothAnchors = envelope.map((_, i) => {
    const weights = [1, 2, 3, 2, 1];
    return weights.reduce((sum, weight, index) => sum + weight *
      envelope[THREE.MathUtils.clamp(i + index - 2, 0, anchorCount - 1)], 0) / 9;
  });
  const frontHeight = (x: number) => {
    const at = THREE.MathUtils.clamp((x - minX) / (maxX - minX) * (anchorCount - 1),
      0, anchorCount - 1);
    const left = Math.min(Math.floor(at), anchorCount - 2);
    return THREE.MathUtils.lerp(smoothAnchors[left], smoothAnchors[left + 1],
      THREE.MathUtils.smoothstep(at - left, 0, 1));
  };
  blanket.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const positions = object.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i), rawZ = positions.getZ(i), z = mappedZ(x, rawZ);
      const bend = THREE.MathUtils.smoothstep(rawZ, 0.20, rawEdge);
      const height = THREE.MathUtils.lerp(heightAt(x, z), frontHeight(x), bend);
      positions.setY(i, positions.getY(i) + height);
      positions.setZ(i, z);
    }
    positions.needsUpdate = true;
    object.geometry.computeVertexNormals();
    object.geometry.computeBoundingBox();
    object.geometry.computeBoundingSphere();
  });
  blanket.userData.conformedToSoftSeat = true;
  blanket.userData.contactClearance = 0.003;
  blanket.userData.frontDrapeOutside = outside;
  blanket.userData.frontHeightAnchors = anchorCount;
  blanket.userData.supportField = { width: fieldWidth, depth: fieldDepth, samples: rawField.length };
  blanket.userData.edgeSamples = edgeCount;
  return blanket;
}

/** 连续织物软体，低座高、宽深座面，避免硬直椅背与外露细腿。 */
export function createLazySofa(style: 'family' | 'reading' = 'family') {
  const root = new THREE.Group();
  root.name = 'sofa';
  root.userData.walkObstacle = true;
  root.userData.seatHeight = 0.45;
  root.userData.seatingStyle = 'three-seat-sofa-with-rolled-arms';
  rest(
    root,
    createCushion({ width: 3.48, height: 0.31, depth: 1.46, color: '#667260', materialStyle: 'wool',
      fillProfile: 'settled', softness: 0.13, seamScale: 0.75 }),
    0,
    0.03,
    0,
  );
  for (const x of [-1.08, 0, 1.08]) {
    rest(
      root,
      createCushion({
        width: 1.065,
        height: 0.21,
        depth: 1.22,
        color: '#b7a88f',
        orientation: 'horizontal',
        softness: 0.15,
        fillProfile: 'settled',
        indentationMeters: x === 0 ? 0.019 : 0.015,
        seamScale: 0.72,
        creasePhase: x * 0.26 + 0.14,
      }),
      x,
      0.24,
      0.015,
    );
  }
  for (const x of [-0.8, 0.8]) {
    const back = createCushion({
      width: 1.55,
      height: 0.68,
      depth: 0.34,
      color: '#6e7966',
      orientation: 'vertical',
      fillProfile: 'settled',
      indentationMeters: x < 0 ? 0.018 : 0.023,
      seamScale: 0.78,
      softness: 0.16,
      creasePhase: x * 0.13,
    });
    back.rotation.set(x < 0 ? -0.19 : -0.16, 0, x < 0 ? 0.018 : -0.015);
    rest(root, back, x, 0.39, -0.52);
  }
  for (const x of [-1.66, 1.66]) {
    const arm = createRolledArm('#6c7764');
    rest(root, arm, x, 0.32, 0.025);
  }
  for (const [x, color] of [
    [-0.95, '#975957'],
    [0.9, '#d4c29b'],
  ] as const) {
    const pillow = createCushion({
      width: 0.49,
      height: 0.42,
      depth: 0.15,
      color,
      orientation: 'vertical',
      fillProfile: 'settled',
      indentationMeters: 0.008,
      seamScale: 0.8,
      softness: 0.17,
      materialStyle: x < 0 ? 'velvet' : 'linen',
      creasePhase: x * 0.23,
    });
    pillow.rotation.set(-0.12, x * 0.025, x * 0.16);
    pillow.userData.throwPillow = true;
    rest(root, pillow, x, 0.45, -0.25);
  }
  const blanket = createBlanket(style === 'reading' ? {
    finish: 'linen-stripe', color: '#af9175', accent: '#d9c4a4',
  } : { finish: 'tartan', color: '#8f4548', accent: '#c49e89' });
  blanket.position.set(0.35, 0.45, 0.36);
  conformBlanket(root, blanket);
  return root;
}

export function createFloorNest(
  name: string,
  width = 1.25,
  depth = 1.4,
  color = '#a88675',
) {
  if (name === 'window-reading-chair' || name === 'basement-floor-nest') {
    const chair = createHugChair(width, depth, color);
    chair.name = name;
    return chair;
  }
  const root = new THREE.Group();
  root.name = name;
  root.userData.walkObstacle = true;
  root.userData.softSeat = true;
  root.userData.seatingStyle = 'low-recliner-with-soft-side-wings';
  rest(root, createCushion({ width, height: 0.4, depth, color,
    orientation: 'horizontal', indentationMeters: 0.015,
    materialStyle: name === 'memory-floor-nest' ? 'wool' : 'linen',
    seamScale: 0.8, creasePhase: 0.18 }), 0, 0.025, 0);
  const back = createCushion({
    width: width * 0.80,
    height: 0.62,
    depth: 0.3,
    color,
  });
  back.rotation.x = -0.32;
  rest(root, back, 0, 0.24, -depth * 0.32);
  for (const side of [-1, 1]) {
    const wing = createCushion({ width: 0.15, height: 0.43, depth: 0.34, color,
      materialStyle: 'wool', orientation: 'vertical', softness: 0.18 });
    wing.name = 'memory-chair-soft-side-wing';
    wing.rotation.y = side * -0.37;
    rest(root, wing, side * width * 0.35, 0.25, -depth * 0.28);
  }
  const pillow = createCushion({
    width: width * 0.52,
    height: 0.29,
    depth: 0.13,
    color: '#c8b58f',
    materialStyle: 'velvet',
    softness: 0.16,
    creasePhase: -0.12,
  });
  pillow.rotation.z = -0.16;
  rest(root, pillow, width * 0.14, 0.39, -depth * 0.18);
  return root;
}

export function createLazyChaise() {
  const root = new THREE.Group();
  root.name = 'lazy-chaise';
  root.userData.walkObstacle = true;
  root.userData.softSeat = true;
  root.userData.seatingStyle = 'long-linen-chaise-with-sloping-back';
  rest(
    root,
    createCushion({ width: 1.25, height: 0.24, depth: 2.14, color: '#8f7768', materialStyle: 'velvet',
      fillProfile: 'settled', seamScale: 0.78 }),
    0,
    0.045,
    0,
  );
  rest(
    root,
    createCushion({ indentationMeters: 0.018, seamScale: 0.75, fillProfile: 'settled',
      width: 1.18, height: 0.2, depth: 2.02, color: '#b4a48c' }),
    0,
    0.255,
    0.02,
  );
  const back = createCushion({
    width: 1.2,
    height: 0.62,
    depth: 0.34,
    color: '#917d6b',
    materialStyle: 'linen',
    fillProfile: 'settled',
    indentationMeters: 0.021,
    softness: 0.18,
    creasePhase: -0.31,
  });
  back.rotation.x = -0.31;
  rest(root, back, 0, 0.39, -0.86);
  const relaxingArm = createRolledArm('#9f8b74', new THREE.Vector3(0.74, 0.85, 0.76));
  relaxingArm.name = 'chaise-left-relaxing-arm';
  rest(root, relaxingArm, -0.50, 0.41, -0.28);
  const pillow = createCushion({
    width: 0.46,
    height: 0.31,
    depth: 0.14,
    color: '#6e806d',
    materialStyle: 'velvet',
    softness: 0.16,
    creasePhase: 0.26,
  });
  rest(root, pillow, 0.04, 0.455, -0.55);
  const blanket = createBlanket({ finish: 'loose-knit', color: '#c5b69c', accent: '#ded1b9' });
  blanket.rotation.y = 0.15;
  blanket.position.set(0.1, 0.455, 0.47);
  conformBlanket(root, blanket);
  // 原布局转向入口后，整件向右留25mm行走余量；软座和已贴合毛毯保持同一装配位移。
  for (const part of root.children) part.position.x -= 0.025;
  root.userData.walkwayAssemblyInset = 0.025;
  return root;
}

/** 只松弛上布面；缝管和下布面保持原形，让承托贴合继续使用原来的底面。 */
function relaxTopperFace(cushion: THREE.Group) {
  const body = cushion.getObjectByName('cushion-soft-body');
  if (!(body instanceof THREE.Mesh)) throw new Error('地垫需要原闭合布体');
  const p = body.geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y <= 0) continue;
    const x = p.getX(i) / .32, z = p.getZ(i) / .305;
    const interior = 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(x), Math.abs(z)), .62, .98);
    const face = THREE.MathUtils.smoothstep(y, 0, .045);
    const pressure = .010 * Math.exp(-((x - .08) ** 2 * 8 + (z + .10) ** 2 * 6));
    const crease = .003 * Math.exp(-(((x + .46 + .22 * z) / .10) ** 2));
    p.setY(i, y - (pressure + crease) * interior * face);
  }
  p.needsUpdate = true;
  updateCushionNormals(body.geometry);
  body.geometry.computeBoundingBox(); body.geometry.computeBoundingSphere();
  cushion.userData.topperFinish = 'relaxed-upper-face-with-original-support-and-piping';
}

export function addFloorCushions(root: THREE.Group) {
  for (const [name, x, z, width, color] of [
    ['floor-cushion-pair', -1.75, 2.0, 0.75, '#ae8d75'],
    ['floor-pouf', 0.9, 1.35, 0.78, '#b9a98c'],
  ] as const) {
    const group = new THREE.Group();
    group.name = name;
    group.userData.walkObstacle = true;
    group.userData.softSeat = true;
    group.position.set(x, 0.033, z);
    const lower = createCushion({ width, height: 0.2, depth: 0.76, color,
        materialStyle: name === 'floor-pouf' ? 'wool' : 'velvet',
        indentationMeters: name === 'floor-pouf' ? 0.012 : 0.007,
        seamScale: 0.9, creasePhase: name === 'floor-pouf' ? -0.2 : 0.2 });
    lower.name = 'floor-cushion-lower';
    rest(group, lower, 0, 0, 0);
    group.updateMatrixWorld(true);
    const support = new THREE.Box3().setFromObject(lower, true)
      .applyMatrix4(group.matrixWorld.clone().invert()).max.y;
    if (name === 'floor-cushion-pair') {
      const upper = createCushion({
        width: 0.64,
        height: 0.12,
        depth: 0.61,
        color: '#c5ae8b',
        indentationMeters: 0.004,
        softness: 0.15,
      });
      relaxTopperFace(upper);
      upper.rotation.y = 0.19;
      upper.name = 'floor-cushion-upper';
      rest(group, upper, 0, support, -0.01);
      fitSoftTopperContact(group, upper, lower, .11);
    }
    root.add(group);
  }
}
