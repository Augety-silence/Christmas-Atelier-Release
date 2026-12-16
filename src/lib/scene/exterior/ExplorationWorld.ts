import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createBridgeStone } from './BridgeStone';
import { applyIceFrost } from './IceSurface';
import { createBankStoneSnow } from './BankStoneSnow';
import { applySnowTrailBlend } from './SnowTrailBlend';

type GroundHeight = (x: number, z: number) => number;
type Point = { x: number; z: number };
export interface ExplorationWalkObstacle { minX: number; maxX: number; minZ: number; maxZ: number }

/** 冬夜西侧的低拱桥与冻结溪流；所有坐标以原雪地的真实三角面为承托。 */
export function createExplorationWorld(groundHeight: GroundHeight, snow: THREE.MeshStandardMaterial,
  stone: THREE.MeshStandardMaterial, porchApproach?: Point) {
  const root = new THREE.Group(); root.name = 'winter-exploration-world';
  // 冰雪曲面单独排除；护墙采用分段代理，岸石按实际实例采集。
  root.userData.cameraObstacle = true;
  const walkObstacles: ExplorationWalkObstacle[] = [];
  const recordObstacle = (box: THREE.Box3) => walkObstacles.push({ minX: box.min.x, maxX: box.max.x,
    minZ: box.min.z, maxZ: box.max.z });
  const creek = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-20, 0, -10), new THREE.Vector3(-16, 0, -6),
    new THREE.Vector3(-12.6, 0, 1.5), new THREE.Vector3(-12, 0, 7),
    new THREE.Vector3(-9.4, 0, 14), new THREE.Vector3(-12, 0, 22),
  ], false, 'centripetal');
  const riverLength = creek.getLength();
  const ice = new THREE.MeshStandardMaterial({ name: 'exploration-opaque-blue-ice', color: '#ffffff',
    vertexColors: true, roughness: .32, metalness: .08, envMapIntensity: .65,
    bumpMap: snow.bumpMap, bumpScale: .0009, transparent: false, depthWrite: true });
  applyIceFrost(ice);
  const trailMaterial = new THREE.MeshStandardMaterial({ name: 'exploration-compacted-snow-trail',
    color: '#c6d4d8', roughness: .98, bumpMap: snow.bumpMap, bumpScale: .001,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  applySnowTrailBlend(trailMaterial, snow);
  const sampleCreek = (t: number) => {
    const p = creek.getPointAt(t), tangent = creek.getTangentAt(t).normalize();
    return { point: p, across: new THREE.Vector3(-tangent.z, 0, tangent.x),
      halfWidth: 1.12 + .20 * Math.sin(t * Math.PI * 3 + .3) };
  };
  const bridgeSite = sampleCreek(.47), center = bridgeSite.point, across = bridgeSite.across;
  const flow = new THREE.Vector3(across.z, 0, -across.x);
  const bridgeStone = createBridgeStone(stone, center, across, flow);
  const halfSpan = 2.5, halfWidth = .85, rows = 64, columns = 8;
  const toWorld = (u: number, v: number): Point => ({ x: center.x + across.x * u + flow.x * v,
    z: center.z + across.z * u + flow.z * v });
  const toLocal = (x: number, z: number) => ({ u: (x - center.x) * across.x + (z - center.z) * across.z,
    v: (x - center.x) * flow.x + (z - center.z) * flow.z });
  function surface(rows: number, columns: number, sample: (u: number, v: number) => THREE.Vector3,
    tint?: (u: number, v: number) => THREE.Color) {
    const p: number[] = [], uv: number[] = [], colors: number[] = [], indices: number[] = [];
    for (let row = 0; row <= rows; row++) for (let column = 0; column <= columns; column++) {
      const u = row / rows, v = column / columns, point = sample(u, v);
      p.push(point.x, point.y, point.z); uv.push((point.x + 90) / 180, (90 - point.z) / 180);
      if (tint) { const c = tint(u, v); colors.push(c.r, c.g, c.b); }
      if (row < rows && column < columns) {
        const a = row * (columns + 1) + column, b = a + columns + 1;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (tint) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setIndex(indices); g.computeVertexNormals();
    if (Array.from(g.attributes.normal.array).filter((_, i) => i % 3 === 1).reduce((a, b) => a + b, 0) < 0) {
      for (let i = 0; i < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
      g.setIndex(indices); g.computeVertexNormals();
    }
    return g;
  }
  const add = (name: string, geometry: THREE.BufferGeometry, material: THREE.Material, shadow = false) => {
    const mesh = new THREE.Mesh(geometry, material); mesh.name = name;
    mesh.userData.cameraObstacle = false;
    mesh.receiveShadow = true; mesh.castShadow = shadow; root.add(mesh); return mesh;
  };
  const river = surface(128, 12, (t, v) => {
    const { point, across, halfWidth } = sampleCreek(t);
    const x = point.x + across.x * halfWidth * (v * 2 - 1), z = point.z + across.z * halfWidth * (v * 2 - 1);
    return new THREE.Vector3(x, groundHeight(x, z) + .042, z);
  }, (t, v) => new THREE.Color('#648996').lerp(new THREE.Color('#b1cbd0'),
    .16 + .30 * Math.pow(Math.abs(v * 2 - 1), 3) + .045 * Math.sin(t * 12 + v * 3)));
  add('exploration-frozen-meandering-creek', river, ice);
  const banks: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) banks.push(surface(128, 10, (t, v) => {
    const { point, across, halfWidth } = sampleCreek(t);
    const width = .94 + .15 * Math.sin(t * 17 + side), distance = halfWidth - .04 + width * v;
    const x = point.x + across.x * distance * side, z = point.z + across.z * distance * side;
    const local = toLocal(x, z), approach = 1 - THREE.MathUtils.smoothstep(Math.abs(local.u), halfSpan + .1, halfSpan + .8);
    const clearance = 1 - approach * (1 - THREE.MathUtils.smoothstep(Math.abs(local.v), .9, 1.8));
    // 桥头处逐渐压低雪脊，保留两岸体积，同时让真实步行面露出。
    const ridge = Math.sin(v * Math.PI) ** 1.35 * (.28 + .13 * Math.sin(t * 8 + side) ** 2) * clearance;
    return new THREE.Vector3(x, groundHeight(x, z) + .05 + ridge, z);
  }));
  const bankGeometry = mergeGeometries(banks, false)!; banks.forEach(g => g.dispose());
  add('exploration-continuous-sculpted-snowbanks', bankGeometry, snow);

  const deckHeight = (u: number, v: number) => {
    const p = toWorld(u, v), arch = Math.max(0, 1 - (u / halfSpan) ** 2);
    return groundHeight(p.x, p.z) + .072 + .36 * arch * arch;
  };
  function solidStrip(v0: number, v1: number, lift: number, thickness: number, subdivisions = columns) {
    const top = surface(rows, subdivisions, (t, v) => {
      const u = (t * 2 - 1) * halfSpan, cross = v0 + (v1 - v0) * v, p = toWorld(u, cross);
      return new THREE.Vector3(p.x, deckHeight(u, cross) + lift, p.z);
    });
    const p = Array.from(top.attributes.position.array), uv = Array.from(top.attributes.uv.array);
    const count = top.attributes.position.count, topIndex = Array.from(top.index!.array), index = topIndex.slice();
    for (let i = 0; i < count; i++) { p.push(p[i * 3], p[i * 3 + 1] - thickness, p[i * 3 + 2]); uv.push(uv[i * 2], uv[i * 2 + 1]); }
    for (let i = 0; i < topIndex.length; i += 3) index.push(topIndex[i] + count, topIndex[i + 2] + count, topIndex[i + 1] + count);
    const perimeter: number[] = [];
    for (let row = 0; row < rows; row++) perimeter.push(row * (subdivisions + 1));
    for (let column = 0; column < subdivisions; column++) perimeter.push(rows * (subdivisions + 1) + column);
    for (let row = rows; row > 0; row--) perimeter.push(row * (subdivisions + 1) + subdivisions);
    for (let column = subdivisions; column > 0; column--) perimeter.push(column);
    for (let i = 0; i < perimeter.length; i++) {
      const a = perimeter[i], b = perimeter[(i + 1) % perimeter.length];
      index.push(a, a + count, b, b, a + count, b + count);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals();
    return { geometry: g, top, topCount: count };
  }
  const deck = solidStrip(-halfWidth, halfWidth, 0, .18);
  const topPositions = deck.top.attributes.position;
  const deckSamples = Array.from({ length: topPositions.count }, (_, i) => topPositions.getY(i));
  deck.top.dispose();
  add('exploration-low-arch-stone-bridge-deck', deck.geometry, bridgeStone, true);
  const parapets: THREE.BufferGeometry[] = [], caps: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const wall = solidStrip(side < 0 ? -1.10 : .85, side < 0 ? -.85 : 1.10, .48, .57, 2);
    wall.top.dispose(); parapets.push(wall.geometry);
    const cap = solidStrip(side < 0 ? -1.13 : .82, side < 0 ? -.82 : 1.13, .535, .065, 4);
    cap.top.dispose(); caps.push(cap.geometry);
  }
  add('exploration-rounded-stone-bridge-parapets', mergeGeometries(parapets, false)!, bridgeStone, true);
  add('exploration-snow-capped-bridge-parapets', mergeGeometries(caps, false)!, snow);
  [...parapets, ...caps].forEach(g => g.dispose());
  const contains = (x: number, z: number) => {
    const p = toLocal(x, z); return Math.abs(p.u) <= halfSpan + 1e-8 && Math.abs(p.v) <= halfWidth + 1e-8;
  };
  const height = (x: number, z: number) => {
    if (!contains(x, z)) return groundHeight(x, z);
    const p = toLocal(x, z);
    const row = THREE.MathUtils.clamp((p.u / halfSpan + 1) * .5 * rows, 0, rows - 1e-9);
    const col = THREE.MathUtils.clamp((p.v / halfWidth + 1) * .5 * columns, 0, columns - 1e-9);
    const r = Math.floor(row), c = Math.floor(col), u = row - r, v = col - c, a = r * (columns + 1) + c;
    const b = a + columns + 1, d = a + 1, e = b + 1;
    return u + v <= 1 ? deckSamples[a] * (1 - u - v) + deckSamples[b] * u + deckSamples[d] * v
      : deckSamples[b] * (1 - v) + deckSamples[d] * (1 - u) + deckSamples[e] * (u + v - 1);
  };

  const east = toWorld(-halfSpan, 0), west = toWorld(halfSpan, 0);
  const routes = [new THREE.CatmullRomCurve3([new THREE.Vector3(-4.8, 0, 3.1), new THREE.Vector3(-7.3, 0, 4.2),
    new THREE.Vector3(east.x, 0, east.z)], false, 'centripetal'),
  new THREE.CatmullRomCurve3([new THREE.Vector3(west.x, 0, west.z), new THREE.Vector3(-16.7, 0, 10),
    new THREE.Vector3(-18.6, 0, 16.2)], false, 'centripetal')];
  const cabinTrail = porchApproach ? new THREE.CatmullRomCurve3([
    new THREE.Vector3(porchApproach.x, 0, porchApproach.z), new THREE.Vector3(4.35, 0, 2.4),
    new THREE.Vector3(3.1, 0, 4.15), new THREE.Vector3(0, 0, 5.25),
    new THREE.Vector3(-2.9, 0, 4.8), new THREE.Vector3(-4.8, 0, 3.1),
  ], false, 'centripetal') : undefined;
  if (cabinTrail) routes.push(cabinTrail);
  const trailParts = routes.map(route => {
    const trailCross: number[] = [];
    const geometry = surface(64, 4, (t, v) => {
      const p = route.getPointAt(t), tangent = route.getTangentAt(t), width = .47 + .08 * Math.sin(t * Math.PI);
      trailCross.push(width * (v * 2 - 1), width);
      const x = p.x - tangent.z * width * (v * 2 - 1), z = p.z + tangent.x * width * (v * 2 - 1);
      // 原两段道路保持25毫米；连接路位于18毫米暖光池之下，延续木屋前的暖雪照明。
      return new THREE.Vector3(x, groundHeight(x, z) + (route === cabinTrail ? .012 : .025), z);
    });
    geometry.setAttribute('snowTrailCross', new THREE.Float32BufferAttribute(trailCross, 2));
    return geometry;
  });
  add('exploration-two-bank-walking-trails', mergeGeometries(trailParts, false)!, trailMaterial);
  trailParts.forEach(g => g.dispose());

  // 每侧32个短段覆盖真实护墙；不能把两侧或整条曲桥合成堵住中间的包围盒。
  const collisionGeometry = new THREE.BoxGeometry(1, 1, 1); collisionGeometry.computeBoundingBox();
  const collisionMaterial = new THREE.MeshBasicMaterial({ visible: false });
  collisionMaterial.name = 'exploration-invisible-parapet-collision';
  const colliders = new THREE.InstancedMesh(collisionGeometry, collisionMaterial, 64);
  colliders.name = 'exploration-bridge-parapet-colliders'; colliders.userData.cameraObstacle = true;
  colliders.raycast = () => {}; // 代理不进入物品悬停和拾取射线。
  const collisionPose = new THREE.Object3D(), collisionMatrix = new THREE.Matrix4();
  let collisionIndex = 0;
  for (const side of [-1, 1]) for (let segment = 0; segment < 32; segment++) {
    const u0 = -halfSpan + segment * halfSpan / 16, u1 = u0 + halfSpan / 16;
    let low = Infinity, high = -Infinity;
    for (const u of [u0, (u0 + u1) / 2, u1]) for (const v of [side * .85, side * .975, side * 1.1]) {
      const h = deckHeight(u, v); low = Math.min(low, h - .09); high = Math.max(high, h + .535);
    }
    const p = toWorld((u0 + u1) / 2, side * .975);
    collisionPose.position.set(p.x, (low + high) / 2, p.z);
    collisionPose.rotation.set(0, Math.atan2(-across.z, across.x), 0);
    collisionPose.scale.set(u1 - u0 + .002, high - low + .002, .252); collisionPose.updateMatrix();
    colliders.setMatrixAt(collisionIndex, collisionPose.matrix);
    // 用实例实际Float32变换记录，与cameraObstacleBoxes的体积逐项一致。
    colliders.getMatrixAt(collisionIndex++, collisionMatrix);
    recordObstacle(collisionGeometry.boundingBox!.clone().applyMatrix4(collisionMatrix));
  }
  colliders.instanceMatrix.needsUpdate = true; root.add(colliders);

  const stones = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), createBankStoneSnow(stone, snow.color), 32);
  stones.name = 'exploration-grounded-riverbank-stones'; stones.receiveShadow = true;
  stones.userData.cameraObstacle = true; stones.geometry.computeBoundingBox();
  const pose = new THREE.Object3D(), supportSamples: number[][] = [];
  for (let i = 0; i < stones.count; i++) {
    const t = .035 + i / (stones.count - 1) * .93, side = i % 2 ? -1 : 1;
    const site = sampleCreek(t), offset = site.halfWidth + .76 + .18 * Math.sin(i * 2.1);
    let x = site.point.x + site.across.x * offset * side, z = site.point.z + site.across.z * offset * side;
    const local = toLocal(x, z);
    if (Math.abs(local.u) < halfSpan + .6 && Math.abs(local.v) < 1.8) {
      const shift = (local.v < 0 ? -1 : 1) * 1.8 - local.v;
      x += flow.x * shift; z += flow.z * shift;
    }
    pose.rotation.set(.1 * Math.sin(i), i * 2.39996, .12 * Math.cos(i * .7));
    pose.scale.set(.18 + i % 4 * .047, .16 + i % 3 * .045, .22 + i % 5 * .043);
    pose.position.set(0, 0, 0); pose.updateMatrix();
    let low = Infinity; const p = stones.geometry.attributes.position;
    for (let v = 0; v < p.count; v++) low = Math.min(low, new THREE.Vector3().fromBufferAttribute(p, v).applyMatrix4(pose.matrix).y);
    const support = groundHeight(x, z); pose.position.set(x, support - low - .025, z); pose.updateMatrix();
    stones.setMatrixAt(i, pose.matrix); supportSamples.push([x, support, z]);
    stones.getMatrixAt(i, collisionMatrix);
    recordObstacle(stones.geometry.boundingBox!.clone().applyMatrix4(collisionMatrix));
  }
  stones.instanceMatrix.needsUpdate = true; root.add(stones);
  root.userData.exploration = { creekLength: riverLength, bridgeCenter: center.toArray(),
    bridgeSpan: halfSpan * 2, bridgeClearWidth: halfWidth * 2, bridgeRise: .36,
    iceGroundOffset: .042, stoneSupports: supportSamples, parapetCollisionSegments: colliders.count,
    cabinTrailLength: cabinTrail?.getLength() ?? 0,
    addedRealtimeLights: 0, addedTextures: 0 };
  root.userData.walkObstacles = walkObstacles;
  return { root, creek, bridge: { center, halfSpan, halfWidth, toWorld, toLocal, contains, height },
    walkObstacles, cabinTrail,
    walkHeight: (x: number, z: number) => contains(x, z) ? height(x, z) : groundHeight(x, z) };
}
