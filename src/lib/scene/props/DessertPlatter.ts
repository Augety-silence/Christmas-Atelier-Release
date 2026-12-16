import * as THREE from 'three';
import { foodVolume, foodMesh, mergeFood, bottomSupportedMatrix, type FoodSection } from './HomeFoodGeometry';
import { DessertSurfaceIndex } from './DessertSurfaceIndex';

/** 九件甜点共用一张固定的128像素微粒图，几何审计也使用同一资源。 */
const grainPixels = new Uint8Array(128 * 128 * 4);
let randomState = 67129;
for (let i = 0; i < grainPixels.length; i += 4) {
  randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
  const value = randomState >>> 24;
  // R 表示微粒高度，G 表示粗糙度；粉末不因较暗的高度像素变成亮硬外壳。
  grainPixels[i] = 110 + value * 0.14;
  grainPixels[i + 1] = 237 + value * 0.045;
  grainPixels[i + 2] = 128; grainPixels[i + 3] = 255;
}
const grainTexture = new THREE.DataTexture(grainPixels, 128, 128, THREE.RGBAFormat);
grainTexture.name = 'dessert-static-shared-micrograin-128';
grainTexture.colorSpace = THREE.NoColorSpace;
grainTexture.wrapS = grainTexture.wrapT = THREE.RepeatWrapping; grainTexture.generateMipmaps = true;
grainTexture.minFilter = THREE.LinearMipmapLinearFilter; grainTexture.magFilter = THREE.LinearFilter;
grainTexture.needsUpdate = true;
const ceramic = new THREE.MeshStandardMaterial({ name: 'dessert-shared-warm-white-ceramic',
  color: '#ffffff', vertexColors: true, roughness: 0.36, metalness: 0,
  bumpMap: grainTexture, bumpScale: 0.000012, roughnessMap: grainTexture });
const soft = new THREE.MeshStandardMaterial({ name: 'dessert-shared-soft-cheesecake',
  color: '#ffffff', vertexColors: true, roughness: 0.90, envMapIntensity: 0.16,
  bumpMap: grainTexture, bumpScale: 0.000075, roughnessMap: grainTexture });
const powder = new THREE.MeshStandardMaterial({ name: 'dessert-shared-cookie-and-cocoa-powder',
  color: '#ffffff', vertexColors: true, roughness: 0.98, envMapIntensity: 0.06,
  bumpMap: grainTexture, bumpScale: 0.00024, roughnessMap: grainTexture });

/** 厨房与茶几共用同一张静态微表面，不按食物重复创建纹理。 */
export function homeFoodMicroSurface() { return grainTexture; }

const TAU = Math.PI * 2, BED = 0.014, CAKE_RADIUS = 0.044, PLATE_RADIUS = 0.23;
const CAKE_LEVELS = [0, 0.004, 0.031, 0.039];
const CAKES = [
  { id: 'cheesecake-1-lower', stack: 0, level: 0, x: -0.105, z: -0.074, yaw: -0.08, radius: 0.044, bite: false, bottomY: BED },
  { id: 'cheesecake-1-upper', stack: 0, level: 1, x: -0.1018, z: -0.0722, yaw: 0.14, radius: 0.039, bite: false, bottomY: BED + 0.039 },
  { id: 'cheesecake-2-lower', stack: 1, level: 0, x: 0.002, z: -0.116, yaw: 0.15, radius: 0.044, bite: false, bottomY: BED },
  { id: 'cheesecake-2-upper', stack: 1, level: 1, x: -0.0008, z: -0.1138, yaw: -0.21, radius: 0.040, bite: true, bottomY: BED + 0.039 },
  { id: 'cheesecake-3-lower', stack: 2, level: 0, x: 0.105, z: -0.056, yaw: -0.13, radius: 0.044, bite: false, bottomY: BED },
  { id: 'cheesecake-3-upper', stack: 2, level: 1, x: 0.1072, z: -0.059, yaw: 0.24, radius: 0.0395, bite: false, bottomY: BED + 0.039 },
];
const WHOLES = [{ id: 'cocoa-mochi-1', x: -0.108, z: 0.058, yaw: -0.12, scale: [1.01, 0.97, 0.96] },
  { id: 'cocoa-mochi-2', x: -0.006, z: 0.094, yaw: 0.22, scale: [0.96, 1.03, 1.02] }];
const HALF = { id: 'pistachio-mochi-half', x: 0.103, z: 0.068, yaw: Math.PI - 0.30 };
const outerProfile: FoodSection[] = [[0, 0], [0.021, 0], [0.032, 0.003], [0.040, 0.011],
  [0.044, 0.021], [0.043, 0.032], [0.036, 0.042], [0.024, 0.049], [0, 0.053]];
const innerProfile: FoodSection[] = [[0, 0.005], [0.016, 0.005], [0.025, 0.008], [0.032, 0.015],
  [0.036, 0.024], [0.034, 0.032], [0.027, 0.040], [0.017, 0.045], [0, 0.047]];

function noise(x: number, y: number, z: number) {
  return 0.5 + 0.5 * Math.sin(x * 7183 + y * 5297) * Math.cos(z * 6199 - y * 2999);
}
function cocoaColor(point: { x: number; y: number; z: number }) {
  // 颜色只表现宽缓的可可深浅；毫米微粒由共享纹理承担，避免顶环和极点插值出放射硬棱。
  const variation = 0.5 + 0.25 * Math.sin(point.x * 41 + point.y * 29 + 0.7) * Math.cos(point.z * 37 - point.y * 23)
    + 0.25 * Math.sin(point.x * 67 - point.z * 43 + point.y * 31 + 1.8);
  return new THREE.Color('#613724').lerp(new THREE.Color('#8b5133'), 0.18 + variation * 0.12);
}
function pistachioColor(point: { x: number; y: number; z: number }) {
  return new THREE.Color('#799124').lerp(new THREE.Color('#c1c947'), noise(point.x, point.y, point.z) * 0.65);
}

/** 浅月牙咬口保留圆形轮廓，露出完整三层。 */
function cakeRadius(angle: number, bite: boolean, radius = CAKE_RADIUS) {
  if (!bite) return radius;
  const distance = radius + 0.002, biteRadius = 0.013, projection = distance * Math.cos(angle);
  const discriminant = biteRadius ** 2 - (distance * Math.sin(angle)) ** 2;
  if (projection <= 0 || discriminant <= 0) return radius;
  return Math.min(radius, projection - Math.sqrt(discriminant));
}
function cheesecakeLayer(low: number, high: number, layer: number, cake: typeof CAKES[number]) {
  const r = cake.radius;
  return foodVolume([[0, low], [r - 0.0006, low], [r, low + 0.00065], [r, high - 0.00065],
    [r - 0.0006, high], [r * 0.60, high], [r * 0.30, high], [0, high]],
  point => {
    const grain = noise(point.x, point.y, point.z);
    const colors = [['#713f27', '#9b6745'], ['#f3e3b6', '#e1cfa4'], ['#16110f', '#332722']];
    return new THREE.Color(colors[layer][0]).lerp(new THREE.Color(colors[layer][1]),
      grain * (layer === 1 ? 0.20 : 0.58));
  }, point => {
    const radius = cakeRadius(point.angle, cake.bite, r);
    const factor = radius / r;
    point.x *= factor; point.z *= factor;
  }, 0, TAU, 64).rotateY(cake.yaw).translate(cake.x, cake.bottomY, cake.z);
}

function openHalf(profile: FoodSection[], tint: typeof cocoaColor, inward = false) {
  const geometry = foodVolume(profile, tint, undefined, -Math.PI / 2, Math.PI / 2, 48);
  const capCount = THREE.ShapeUtils.triangulateShape(profile.map(([r, y]) => new THREE.Vector2(r, y)), []).length * 6;
  const index = Array.from(geometry.index!.array).slice(0, -capCount);
  if (inward) for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
  geometry.setIndex(index); geometry.computeVertexNormals(); return geometry;
}
function closedHalfCore() {
  return foodVolume(innerProfile, pistachioColor, undefined, -Math.PI / 2, Math.PI / 2, 48);
}
function sectionOutline(profile: FoodSection[]) {
  return [...profile.map(([r, y]) => new THREE.Vector2(r, y)),
    ...profile.slice(1, -1).reverse().map(([r, y]) => new THREE.Vector2(-r, y))];
}

/** 巧克力壳包含真实内壁和环形切面，所有边缘封闭。 */
function halfChocolateShell() {
  const section = new THREE.Shape(sectionOutline(outerProfile));
  section.holes.push(new THREE.Path(sectionOutline(innerProfile).reverse()));
  const cap = new THREE.ShapeGeometry(section);
  const index = Array.from(cap.index!.array);
  for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
  cap.setIndex(index); cap.computeVertexNormals();
  const p = cap.attributes.position, colors: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const color = new THREE.Color('#442719').lerp(new THREE.Color('#70412a'), noise(p.getX(i), p.getY(i), 0) * 0.25);
    colors.push(color.r, color.g, color.b);
  }
  cap.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return mergeFood([openHalf(outerProfile, cocoaColor), openHalf(innerProfile, cocoaColor, true), cap]);
}
function place(geometry: THREE.BufferGeometry, location: { x: number; z: number; yaw: number; scale?: number[] }) {
  if (location.scale) geometry.scale(...location.scale as [number, number, number]);
  return geometry.rotateY(location.yaw).translate(location.x, BED, location.z);
}
/** 按三角面方向投射纹理，使顶面、断面和侧面的微粒尺度一致。 */
function micrograinUV(geometry: THREE.BufferGeometry) {
  const result = geometry.index ? geometry.toNonIndexed() : geometry;
  if (result !== geometry) geometry.dispose();
  const p = result.attributes.position, uv: number[] = [];
  for (let i = 0; i < p.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(p, i), b = new THREE.Vector3().fromBufferAttribute(p, i + 1);
    const c = new THREE.Vector3().fromBufferAttribute(p, i + 2), n = b.sub(a).cross(c.sub(a));
    const axis = Math.abs(n.y) > Math.max(Math.abs(n.x), Math.abs(n.z)) ? 1 : Math.abs(n.x) > Math.abs(n.z) ? 0 : 2;
    for (let k = i; k < i + 3; k++) uv.push((axis === 0 ? p.getZ(k) : p.getX(k)) * 48,
      (axis === 1 ? p.getZ(k) : p.getY(k)) * 48);
  }
  result.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); return result;
}
function instanceBatch(root: THREE.Group, name: string, count: number) {
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), powder, count);
  mesh.name = name; mesh.castShadow = mesh.receiveShadow = true; root.add(mesh); return mesh;
}

/** 两类点心共用陶瓷拼盘；足圈y=0，接在原茶几0.38米的台面上。 */
export function createHomeDessertPlatter() {
  const root = new THREE.Group(); root.name = 'snacks-plate';
  root.userData.detailProp = 'oreo-cheesecake-mochi'; root.userData.contactY = 0;
  const plate = foodMesh(root, 'dessert-warm-white-footed-platter', foodVolume([[0, 0.006], [0.090, 0.006],
    [0.096, 0], [0.110, 0], [0.123, 0.008], [0.192, 0.012], [0.227, 0.023],
    [PLATE_RADIUS, 0.027], [0.227, 0.030], [0.190, 0.018], [0.181, BED], [0, BED]],
  point => new THREE.Color('#f4edde').lerp(new THREE.Color('#dfd5c1'), point.row < 6 ? 0.12 : 0.025),
  undefined, 0, TAU, 96), ceramic);

  const layerRanges: { start: number; count: number }[][] = [];
  const layers = CAKE_LEVELS.slice(0, 3).map((low, layer) => {
    let start = 0;
    const parts = CAKES.map(cake => cheesecakeLayer(low, CAKE_LEVELS[layer + 1], layer, cake));
    layerRanges.push(parts.map(part => {
      const count = part.index?.count ?? part.attributes.position.count, range = { start, count }; start += count; return range;
    })); return micrograinUV(mergeFood(parts));
  });
  const bases = foodMesh(root, 'dessert-six-mini-cheesecake-thin-brown-bases', layers[0], powder);
  const centres = foodMesh(root, 'dessert-six-mini-cheesecake-thick-ivory-centres', layers[1], soft);
  const tops = foodMesh(root, 'dessert-six-mini-cheesecake-black-crumb-tops', layers[2], powder);
  const topSurface = new DessertSurfaceIndex(tops, new THREE.Vector3(0, -1, 0));
  const supportOrigin = new THREE.Vector3(), supportPoint = new THREE.Vector3();
  const surfaceAt = (surface: DessertSurfaceIndex, x: number, z: number, ceiling = 0.2) => {
    const hit = surface.firstPoint(supportOrigin.set(x, ceiling, z), supportPoint);
    if (!hit) throw new Error(`甜点粉末没有实际食物表面承托: (${x}, ${z})`);
    return hit.y;
  };
  const crumbs = instanceBatch(root, 'dessert-instanced-fine-black-cookie-crumbs', 612);
  const crumbSupports: number[][] = [];
  const crumbRanges: { start: number; count: number }[] = [];
  for (let cakeIndex = 0; cakeIndex < CAKES.length; cakeIndex++) {
    const cake = CAKES[cakeIndex], target = cake.level ? 168 : 36, start = crumbSupports.length;
    let accepted = 0;
    for (let local = 0; accepted < target && local < 6000; local++) {
      const angle = local * 2.399963, size = 0.00078 + local % 5 * 0.00021;
      const radius = cake.level ? Math.sqrt((local * 0.754877666 + 0.43) % 1) *
        (cakeRadius(angle, cake.bite, cake.radius) - size * 2.2 - 0.0006) : cake.radius - size * 1.5 - 0.0008;
      const lx = Math.sin(angle) * radius, lz = Math.cos(angle) * radius;
      const x = cake.x + lx * Math.cos(cake.yaw) + lz * Math.sin(cake.yaw);
      const z = cake.z - lx * Math.sin(cake.yaw) + lz * Math.cos(cake.yaw);
      const upper = CAKES[cakeIndex + 1];
      if (!cake.level && Math.hypot(x - upper.x, z - upper.z) < upper.radius + size * 1.65) continue;
      const support = surfaceAt(topSurface, x, z, cake.bottomY + CAKE_LEVELS[3] + 0.001), i = crumbSupports.length;
      crumbs.setMatrixAt(i, bottomSupportedMatrix(crumbs.geometry, new THREE.Vector3(x, 0, z),
        new THREE.Euler(local * 0.21, angle, local * 0.37), support, new THREE.Vector3(size, size * 0.64, size * 0.83)));
      crumbs.setColorAt(i, new THREE.Color(i % 5 === 0 ? '#362923' : i % 3 ? '#17120f' : '#251b17'));
      crumbSupports.push([x, support, z]); accepted++;
    }
    if (accepted !== target) throw new Error(`下层芝士露出区域无法承托饼碎 ${cake.id}: ${accepted}`);
    crumbRanges.push({ start, count: target });
  }
  crumbs.instanceMatrix.needsUpdate = true;

  const shells = foodMesh(root, 'dessert-whole-and-half-cocoa-mochi-shells', micrograinUV(mergeFood([
    ...WHOLES.map(whole => place(foodVolume(outerProfile, cocoaColor, undefined, 0, TAU, 64), whole)),
    place(halfChocolateShell(), HALF)])), powder);
  const core = foodMesh(root, 'dessert-half-mochi-closed-green-pistachio-core',
    micrograinUV(place(closedHalfCore(), HALF)), soft);
  const shellSurface = new DessertSurfaceIndex(shells, new THREE.Vector3(0, -1, 0));

  const cocoa = instanceBatch(root, 'dessert-instanced-soft-cocoa-surface-powder', 260);
  const cocoaSupports: number[][] = [];
  for (let i = 0; i < cocoa.count; i++) {
    const location = i < 192 ? WHOLES[Math.floor(i / 96)] : HALF, local = i < 192 ? i % 96 : i - 192;
    const angle = i < 192 ? local * 2.399963 : -Math.PI / 2 + 0.065 + ((local * 0.618034) % 1) * (Math.PI - 0.13);
    const radius = Math.sqrt((local + 0.5) / (i < 192 ? 96 : 68)) * 0.039;
    const lx = Math.sin(angle) * radius, lz = Math.cos(angle) * radius;
    const x = location.x + lx * Math.cos(location.yaw) + lz * Math.sin(location.yaw);
    const z = location.z - lx * Math.sin(location.yaw) + lz * Math.cos(location.yaw);
    const support = surfaceAt(shellSurface, x, z), size = 0.00043 + i % 4 * 0.00008;
    cocoa.setMatrixAt(i, bottomSupportedMatrix(cocoa.geometry, new THREE.Vector3(x, 0, z),
      new THREE.Euler(i * 0.31, angle, i * 0.41), support, new THREE.Vector3(size, size * 0.45, size)));
    cocoa.setColorAt(i, new THREE.Color(i % 4 ? '#824a2e' : '#a36641'));
    cocoaSupports.push([x, support, z]);
  }
  cocoa.instanceMatrix.needsUpdate = true;

  // 细颗粒贴在内芯切面上，表现开心果酱的质感。
  const grains = instanceBatch(root, 'dessert-instanced-pistachio-filling-grain', 64);
  const grainSupports: number[][] = [];
  core.updateMatrixWorld(true);
  const outward = new THREE.Vector3(-Math.sin(HALF.yaw), 0, -Math.cos(HALF.yaw));
  const coreSurface = new DessertSurfaceIndex(core, outward.clone().negate());
  for (let i = 0; i < grains.count; i++) {
    const angle = i * 2.399963, radius = Math.sqrt((i + 0.5) / grains.count);
    const lx = Math.cos(angle) * radius * 0.027, y = BED + 0.026 + Math.sin(angle) * radius * 0.014;
    const centre = new THREE.Vector3(HALF.x + lx * Math.cos(HALF.yaw), y, HALF.z - lx * Math.sin(HALF.yaw));
    const hit = coreSurface.firstPoint(supportOrigin.copy(centre).addScaledVector(outward, 0.02), supportPoint);
    if (!hit) throw new Error('开心果碎粒没有实际内芯断面承托');
    const pose = new THREE.Object3D(), size = 0.00065 + i % 3 * 0.00015;
    pose.rotation.set(0, HALF.yaw, 0); pose.scale.set(size, size * 0.75, size * 0.3); pose.updateMatrix();
    let minimum = Infinity; const p = grains.geometry.attributes.position;
    for (let vertex = 0; vertex < p.count; vertex++) minimum = Math.min(minimum,
      new THREE.Vector3().fromBufferAttribute(p, vertex).applyMatrix4(pose.matrix).dot(outward));
    pose.position.copy(hit).addScaledVector(outward, -minimum); pose.updateMatrix();
    grains.setMatrixAt(i, pose.matrix); grains.setColorAt(i, new THREE.Color(i % 3 ? '#abb836' : '#697c22'));
    grainSupports.push(hit.toArray());
  }
  grains.instanceMatrix.needsUpdate = true;
  const items = CAKES.map((cake, i) => ({ ...cake, kind: 'mini-oreo-cheesecake', height: CAKE_LEVELS[3],
    topY: cake.bottomY + CAKE_LEVELS[3], supportedBy: cake.level ? CAKES[i - 1].id : plate.name,
    layers: [bases, centres, tops].map((mesh, layer) => ({ mesh: mesh.name, ...layerRanges[layer][i],
      minY: cake.bottomY + CAKE_LEVELS[layer], maxY: cake.bottomY + CAKE_LEVELS[layer + 1] })),
    crumbs: crumbRanges[i] }));
  const stacks = [0, 1, 2].map(stack => {
    const lower = CAKES[stack * 2], upper = CAKES[stack * 2 + 1], samples: number[][] = [];
    const range = layerRanges[0][stack * 2 + 1], p = bases.geometry.attributes.position;
    for (let i = range.start; i < range.start + range.count; i++) if (Math.abs(p.getY(i) - upper.bottomY) < 0.000001) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), supportY = surfaceAt(topSurface, x, z, upper.bottomY + 0.0001);
      if (Math.abs(y - supportY) > 0.000001) throw new Error('错位堆叠芝士的底点未接触真实下层顶面');
      samples.push([x, y, z, supportY]);
    }
    return { id: `cheesecake-stack-${stack + 1}`, lower: lower.id, upper: upper.id, contactY: upper.bottomY,
      offset: [upper.x - lower.x, upper.z - lower.z], supportSamples: samples,
      maxGap: Math.max(...samples.map(([, y, , support]) => Math.abs(y - support))) };
  });
  const mochiItems = [...WHOLES.map(whole => ({ ...whole, kind: 'whole-cocoa-mochi', bottomY: BED,
    topY: BED + 0.053 * whole.scale[1], radius: 0.044 * Math.max(whole.scale[0], whole.scale[2]), supportedBy: plate.name })),
  { ...HALF, kind: 'half-pistachio-cocoa-mochi', bottomY: BED, topY: BED + 0.053, radius: 0.044,
    supportedBy: plate.name, chocolateBottomThickness: 0.005, cutNormal: outward.toArray() }];
  root.updateMatrixWorld(true);
  const statistics: { name: string; triangles: number; instances: number }[] = [], box = new THREE.Box3();
  let actualRadius = 0;
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const part = object as THREE.Mesh | THREE.InstancedMesh, p = part.geometry.attributes.position;
    const instances = part instanceof THREE.InstancedMesh ? part.count : 1;
    statistics.push({ name: part.name, instances, triangles: (part.geometry.index?.count ?? p.count) / 3 * instances });
    for (let k = 0; k < instances; k++) {
      const matrix = new THREE.Matrix4(); if (part instanceof THREE.InstancedMesh) part.getMatrixAt(k, matrix);
      for (let i = 0; i < p.count; i++) {
        const point = new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(matrix);
        box.expandByPoint(point); actualRadius = Math.max(actualRadius, Math.hypot(point.x, point.z));
      }
    }
  });
  root.userData.food = { plateRadius: PLATE_RADIUS, bedY: BED, cheesecakeCount: 6, wholeMochiCount: 2,
    halfMochiCount: 1, cakeRadius: CAKE_RADIUS, cakeLevels: CAKE_LEVELS, cakes: CAKES, wholes: WHOLES,
    whole: WHOLES[0], half: HALF, outerProfile, innerProfile, crumbSupports, cocoaSupports,
    grainSupports, cutNormal: outward.toArray(), items: [...items, ...mochiItems], stacks,
    audit: { totalPieces: 9, cheesecakeCount: 6, wholeMochiCount: 2, halfMochiCount: 1,
      meshes: statistics.length, triangles: statistics.reduce((sum, part) => sum + part.triangles, 0),
      sharedMaterials: 3, staticTextures: 1, textureBytes: grainPixels.byteLength, lights: 0,
      bounds: { min: box.min.toArray(), max: box.max.toArray() }, actualRadius, statistics,
      stackSampleCount: stacks.reduce((sum, stack) => sum + stack.supportSamples.length, 0),
      maxStackGap: Math.max(...stacks.map(stack => stack.maxGap)),
      supportedCookieCrumbs: crumbs.count, supportedCocoaGrains: cocoa.count, supportedPistachioGrains: grains.count } };
  return root;
}
