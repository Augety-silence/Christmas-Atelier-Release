import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { fitSurfaceUV, textileSurface, woodSurface } from '../materials';
import { createCushion, updateCushionNormals } from '../props/Textiles';

/** 保留软壳顶点网格，以真实经纬弧长布置8cm织纹，避免陡直侧翼被平面投影压缩。 */
function fitArcGridUV(geometry: THREE.BufferGeometry, columns: number, rows: number,
  index = (row: number, column: number) => row * columns + column,
  scale = new THREE.Vector3(1, 1, 1)) {
  const positions = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  const distance = (first: number, second: number) =>
    a.fromBufferAttribute(positions, first).multiply(scale)
      .distanceTo(b.fromBufferAttribute(positions, second).multiply(scale));
  for (let row = 0; row < rows; row++) {
    let length = 0;
    for (let column = 0; column < columns; column++) {
      const current = index(row, column);
      if (column) length += distance(current, index(row, column - 1));
      uv.setX(current, length / .08);
    }
  }
  for (let column = 0; column < columns; column++) {
    let length = 0;
    for (let row = 0; row < rows; row++) {
      const current = index(row, column);
      if (row) length += distance(current, index(row - 1, column));
      uv.setY(current, length / .08);
    }
  }
  return geometry;
}

/** 软壳形变后统一UV收口与极点法线，复制布纹顶点不产生可见暗缝。 */
function smoothSoftShellNormals(geometry: THREE.BufferGeometry) {
  geometry.computeVertexNormals();
  const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal');
  const groups = new Map<string, THREE.Vector3>();
  const key = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)].map(value => Math.round(value * 1e6)).join(':');
  for (let i = 0; i < p.count; i++) {
    const id = key(i), total = groups.get(id) ?? new THREE.Vector3();
    total.add(new THREE.Vector3().fromBufferAttribute(n, i)); groups.set(id, total);
  }
  for (const normal of groups.values()) normal.normalize();
  for (let i = 0; i < p.count; i++) {
    const normal = groups.get(key(i));
    if (!normal) throw new Error('软壳焊接顶点缺少法线');
    n.setXYZ(i, normal.x, normal.y, normal.z);
  }
}

/** 圆窝椅的后靠、侧翼与座坑属于同一软壳，避免几块硬垫拼成另一张沙发。 */
export function createHugChair(width: number, depth: number, color: string) {
  const root = new THREE.Group();
  root.name = 'sculpted-hug-chair';
  root.userData.walkObstacle = true;
  root.userData.softSeat = true;
  root.userData.seatingStyle = 'continuous-hug-shell';
  const point = (x: number, y: number, z: number) => {
    const signed = (value: number) => Math.sign(value) * Math.abs(value) ** 0.84;
    const upper = THREE.MathUtils.smoothstep(y, 0, 0.45);
    const back = Math.max(0, -z);
    const pressure = 0.11 * Math.max(0, y) ** 4 * Math.exp(-3 * (x * x + z * z));
    let h = 0.04 + 0.40 * (y + 1) / 2 + 0.48 * back ** 2 * upper - pressure;
    // 平底逐渐过渡到鼓起侧壁，避免下半球在某一纬线突然跳高。
    h *= THREE.MathUtils.smoothstep(y, -0.85, -0.55);
    return new THREE.Vector3(width / 2 * signed(x), h, depth / 2 * signed(z));
  };
  const geometry = new THREE.SphereGeometry(1, 64, 40);
  const positions = geometry.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    const p = point(positions.getX(i), positions.getY(i), positions.getZ(i));
    positions.setXYZ(i, p.x, p.y, p.z);
  }
  fitArcGridUV(geometry, 65, 41);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const body = new THREE.Mesh(geometry, textileSurface(color, 'wool'));
  body.name = 'hug-chair-continuous-soft-shell';
  body.castShadow = body.receiveShadow = true;
  root.add(body);
  class Seam extends THREE.Curve<THREE.Vector3> {
    constructor() { super(); }
    getPoint(t: number, out = new THREE.Vector3()) {
      const angle = t * Math.PI * 2, h = 0.16, r = Math.sqrt(1 - h * h);
      return out.copy(point(r * Math.cos(angle), h, r * Math.sin(angle)));
    }
  }
  const seamGeometry = new THREE.TubeGeometry(new Seam(), 128, 0.0012, 5, true);
  fitArcGridUV(seamGeometry, 129, 6, (row, column) => column * 6 + row);
  const seam = new THREE.Mesh(seamGeometry,
    textileSurface('#b29d82', 'linen'));
  seam.name = 'hug-chair-enclosing-seam';
  seam.castShadow = seam.receiveShadow = true;
  root.add(seam);
  root.userData.dimensions = [width, 0.72, depth];
  root.userData.pressureCenter = [0, 0.33, 0];
  return root;
}

/** 窄长卷扶手，球面端部与圆筒相切，纺织包边跟随真实圆弧。 */
export function createRolledArm(color: string, size = new THREE.Vector3(1, 1, 1)) {
  const root = new THREE.Group();
  root.name = 'sofa-rolled-arm';
  root.userData.armrest = true;
  const geometry = new THREE.CapsuleGeometry(0.15, 0.90, 10, 40);
  geometry.rotateX(Math.PI / 2);
  geometry.scale(0.91, 1, 1);
  const positions = geometry.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    // 原胶囊把42道纬圈全放在端冠；以同一顶点/索引预算腾出16道中段，压痕才有真实顶点。
    const row = i % 42, angle = Math.floor(i / 42) / 40 * Math.PI * 2;
    const cap = row <= 12 ? row / 12 * Math.PI / 2 : row >= 29 ? (41 - row) / 12 * Math.PI / 2 : Math.PI / 2;
    const radius = 0.15 * Math.sin(cap);
    const z = row <= 12 ? -0.45 - 0.15 * Math.cos(cap) : row >= 29 ? 0.45 + 0.15 * Math.cos(cap) :
      -0.45 + (row - 12) / 17 * 0.90;
    const x = radius * Math.sin(angle) * 0.91, y = -radius * Math.cos(angle);
    const middle = 1 - THREE.MathUtils.smoothstep(Math.abs(z), 0.20, 0.44);
    const settling = middle * Math.exp(-(((z + 0.13) / 0.27) ** 2));
    // 手肘所在中段略收腰、压平，保留端部球冠与原包边的连续接触。
    positions.setXYZ(i, x * (1 - 0.055 * settling) + 0.0025 * middle * y / 0.15,
      y * (1 - 0.025 * settling) - 0.018 * settling * Math.max(0, y / 0.15) ** 2, z);
  }
  // 卧榻的窄短扶手先落到真实几何尺寸，再校准织纹；整体缩放会同时缩小纱线。
  if (size.x !== 1 || size.y !== 1 || size.z !== 1) geometry.scale(size.x, size.y, size.z);
  smoothSoftShellNormals(geometry);
  const meridians = geometry.getAttribute('position').count / 41;
  fitArcGridUV(geometry, 41, meridians, (row, column) => column * meridians + row);
  const body = new THREE.Mesh(geometry, textileSurface(color, 'wool'));
  body.name = 'rolled-arm-continuous-upholstery';
  body.castShadow = body.receiveShadow = true;
  root.add(body);
  root.userData.upholsteryFinish = 'settled-elbow-centre-with-unbroken-end-caps';
  const seamGeometry = new THREE.TorusGeometry(0.15, 0.0011, 5, 64);
  if (size.x !== 1 || size.y !== 1 || size.z !== 1) seamGeometry.scale(size.x, size.y, size.z);
  fitArcGridUV(seamGeometry, 65, 6, undefined, new THREE.Vector3(.91, 1, 1));
  const seam = new THREE.Mesh(seamGeometry,
    textileSurface('#859077', 'linen'));
  seam.scale.x = 0.91;
  seam.position.z = 0.449 * size.z;
  seam.name = 'rolled-arm-end-piping';
  seam.castShadow = seam.receiveShadow = true;
  root.add(seam);
  return root;
}

function disposeGeometry(object: THREE.Object3D) {
  object.traverse(part => { if (part instanceof THREE.Mesh) part.geometry.dispose(); });
  object.removeFromParent();
}
function rest(root: THREE.Group, object: THREE.Object3D, x: number, y: number, z: number) {
  object.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(object, true);
  object.position.set(x, y - bounds.min.y, z);
  root.add(object);
}

/** 木框承托主沙发的软基座，四脚按各自地板/地毯落点接地；上座与毛毯不移动。 */
export function refineFamilySofa(root: THREE.Group, floorY: number, rug?: {
  minX: number; maxX: number; minZ: number; maxZ: number; surfaceY: number;
}) {
  const base = root.children.find(part => part.userData.dimensions?.[0] === 3.48);
  const body = base?.getObjectByName('cushion-soft-body') as THREE.Mesh | undefined;
  if (!base || !body) throw new Error('主沙发需要原软基座才能接入承托');
  const frameBottom = 0.06, frameHeight = 0.055, frameTop = frameBottom + frameHeight;
  const positions = body.geometry.getAttribute('position');
  // 只切平木框上方的下表面，原顶面、三块坐垫和靠背保持原位置。
  for (let i = 0; i < positions.count; i++)
    positions.setY(i, Math.max(positions.getY(i), frameTop - base.position.y));
  positions.needsUpdate = true;
  updateCushionNormals(body.geometry);
  body.geometry.computeBoundingBox();
  body.geometry.computeBoundingSphere();
  for (const part of [...root.children])
    if (part.name === 'sofa-low-support-foot' || part.name === 'family-sofa-walnut-support-frame')
      disposeGeometry(part);
  const wood = woodSurface('#695039', 948);
  const frame = new THREE.Mesh(new RoundedBoxGeometry(3.34, frameHeight, 1.28, 3, 0.009), wood);
  fitSurfaceUV(frame.geometry);
  frame.name = 'family-sofa-walnut-support-frame';
  frame.position.set(0, frameBottom + frameHeight / 2, 0);
  frame.castShadow = frame.receiveShadow = true;
  root.add(frame);
  root.updateWorldMatrix(true, false);
  const inverse = root.matrixWorld.clone().invert();
  // 接地点靠近承托框四角，低视角也能看见短脚与地面相接。
  for (const x of [-1.56, 1.56]) for (const z of [-0.55, 0.55]) {
    const world = root.localToWorld(new THREE.Vector3(x, 0, z));
    const onRug = rug && world.x >= rug.minX && world.x <= rug.maxX &&
      world.z >= rug.minZ && world.z <= rug.maxZ;
    const surfaceY = onRug ? rug.surfaceY : floorY;
    const bottom = new THREE.Vector3(world.x, surfaceY, world.z).applyMatrix4(inverse).y;
    const top = frameBottom + 0.005;
    if (bottom >= top) throw new Error('沙发承托框低于脚下表面');
    const foot = new THREE.Mesh(new RoundedBoxGeometry(0.20, top - bottom, 0.18, 3, 0.003), wood);
    fitSurfaceUV(foot.geometry);
    foot.name = 'sofa-low-support-foot';
    foot.position.set(x, (bottom + top) / 2, z);
    foot.userData.supportSurface = { y: surfaceY, name: onRug ? 'living-woven-rug' : 'upper-floor-boards' };
    foot.castShadow = foot.receiveShadow = true;
    root.add(foot);
  }
  root.userData.seatingStyle = 'three-seat-sofa-on-walnut-frame-and-four-feet';
  root.userData.supportFrame = { bottom: frameBottom, top: frameTop, feet: 4 };
}

/** 地下阅读座使用矮背与木承托，保留上座尺寸，已贴合的毛毯随整体移动。 */
export function refineReadingSofa(root: THREE.Group) {
  root.userData.seatingStyle = 'low-linen-reading-sofa-on-oak-platform';
  const base = root.children.find(part => part.userData.dimensions?.[0] === 3.48);
  if (!base) throw new Error('阅读沙发需要原软基座');
  const baseBody = base.getObjectByName('cushion-soft-body') as THREE.Mesh;
  const p = baseBody.geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++)
    p.setY(i, Math.max(p.getY(i), 0.075 - base.position.y));
  p.needsUpdate = true;
  updateCushionNormals(baseBody.geometry);
  baseBody.geometry.computeBoundingBox();
  baseBody.geometry.computeBoundingSphere();
  for (const part of [...root.children]) {
    if (part.userData.armrest ||
      (part.userData.seamOrientation === 'vertical' && part.userData.dimensions?.[0] === 1.55))
      disposeGeometry(part);
  }
  for (const x of [-0.80, 0.80]) {
    const back = createCushion({ width: 1.54, height: x < 0 ? 0.48 : 0.52, depth: 0.33,
      color: '#b29a83', orientation: 'vertical', materialStyle: 'linen', softness: 0.18,
      creasePhase: x < 0 ? 0.19 : -0.13, fillProfile: 'settled',
      indentationMeters: x < 0 ? 0.016 : 0.019, seamScale: 0.75 });
    back.rotation.set(-0.24, 0, x < 0 ? 0.027 : -0.022);
    rest(root, back, x, 0.39, -0.49);
  }
  for (const x of [-1.65, 1.65]) {
    const arm = createCushion({ width: 0.28, height: 0.27, depth: 1.10,
      color: '#9d826c', orientation: 'horizontal', materialStyle: 'linen', softness: 0.16,
      fillProfile: 'settled', indentationMeters: 0.009, seamScale: 0.78 });
    arm.name = 'reading-sofa-low-soft-arm';
    rest(root, arm, x, 0.27, 0.02);
  }
  // 宽低木台承托整块布座，实体底面可量取，消除圆鼓底座的悬浮感。
  const platform = new THREE.Mesh(new RoundedBoxGeometry(3.42, 0.075, 1.32, 3, 0.008),
    woodSurface('#876747', 948));
  fitSurfaceUV(platform.geometry);
  platform.name = 'reading-sofa-oak-support-platform';
  platform.position.set(0, 0.0375, 0);
  platform.castShadow = platform.receiveShadow = true;
  root.add(platform);
  for (const part of [base, ...root.children.filter(child => child.userData.dimensions?.[0] === 1.065)]) {
    part.traverse(mesh => {
      if (!(mesh instanceof THREE.Mesh) || !mesh.geometry.getAttribute('color')) return;
      const colors = mesh.geometry.getAttribute('color');
      const tint = new THREE.Color(part === base ? '#8a7562' : '#c1ae95');
      for (let i = 0; i < colors.count; i++) colors.setXYZ(i, tint.r, tint.g, tint.b);
      colors.needsUpdate = true;
    });
  }
}
