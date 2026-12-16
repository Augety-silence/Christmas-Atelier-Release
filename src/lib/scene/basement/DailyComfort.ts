import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { fitSurfaceUV, textileSurface } from '../materials';
import { createRolledBlanket } from '../home/RolledBlanket';
import { restOn } from './CozyDetails';
import { refineReadingSofa } from '../home/SculptedSeating';
import { restOnFloor } from '../home/FurniturePlacement';

/** 缩放后的软拖鞋按真实椭圆周长展开，保持原几何与支撑面。 */
function slipperTextileUV(mesh: THREE.Mesh) {
  const circumference = (a: number, b: number) => {
    const h = ((a - b) / (a + b)) ** 2;
    return Math.PI * (a + b) * (1 + 3 * h / (10 + Math.sqrt(4 - 3 * h)));
  };
  const uv = mesh.geometry.getAttribute('uv');
  const across = circumference(mesh.scale.x, mesh.scale.z);
  const along = circumference((mesh.scale.x + mesh.scale.z) / 2, mesh.scale.y) / 2;
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, uv.getX(i) * across / 0.08, uv.getY(i) * along / 0.08);
}

/** 薄织毯没有家具式硬侧壁，边缘略收，织纹按真实尺寸复用。 */
export function createWovenRug(width: number, depth: number, material: THREE.Material) {
  const nx = 32, nz = 48;
  const layer = (nx + 1) * (nz + 1);
  const p: number[] = [], uv: number[] = [], index: number[] = [];
  for (const upper of [true, false]) {
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const u = i / nx * 2 - 1, v = j / nz * 2 - 1;
      const corner = Math.max(0, Math.abs(u) + Math.abs(v) - 1.86);
      const x = u * (width / 2 - corner * 0.10);
      const z = v * (depth / 2 - corner * 0.10);
      const edge = Math.max(Math.abs(u), Math.abs(v));
      const y = upper ? 0.0026 - 0.0006 * edge ** 10 +
        0.0002 * Math.sin(7 * u + 2 * v) * Math.sin(8 * v) : 0.0001;
      p.push(x, y, z); uv.push(x / 0.08, z / 0.08);
    }
    const offset = upper ? 0 : layer;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = offset + j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      index.push(a, upper ? c : b, upper ? b : c, b, upper ? c : d, upper ? d : c);
    }
  }
  const rim: number[] = [];
  for (let i = 0; i < nx; i++) rim.push(i);
  for (let j = 0; j < nz; j++) rim.push(j * (nx + 1) + nx);
  for (let i = nx; i > 0; i--) rim.push(nz * (nx + 1) + i);
  for (let j = nz; j > 0; j--) rim.push(j * (nx + 1));
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i], b = rim[(i + 1) % rim.length];
    index.push(a, b, a + layer, b, b + layer, a + layer);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index); geometry.computeVertexNormals();
  const rug = new THREE.Mesh(geometry, material);
  rug.receiveShadow = true;
  return rug;
}

/** 生活用品放在衣柜旁与床侧，避开中央步行与电影光路。 */
export function addDailyComfort(root: THREE.Group) {
  const readingSofa = root.getObjectByName('basement-reading-sofa') as THREE.Group;
  if (!readingSofa.userData.importedFurniture) refineReadingSofa(readingSofa);
  restOnFloor(root, readingSofa, 0.026);
  // 圆茶几底盘和落地灯一并贴阅读毯，整件移动，杯书继续留在原支撑上。
  for (const name of ['basement-reading-table', 'basement-floor-lamp'])
    restOnFloor(root, root.getObjectByName(name)!, 0.026);
  const oatmeal = textileSurface('#c0aa88', 'wool');
  const slippers = new THREE.Group();
  slippers.name = 'basement-bedside-slippers';
  for (const side of [-1, 1]) {
    const slipper = new THREE.Group();
    slipper.name = 'basement-soft-slipper';
    const sole = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12),
      textileSurface('#a9917e', 'velvet'));
    sole.scale.set(0.10, 0.018, 0.22); sole.position.y = 0.018;
    slipperTextileUV(sole);
    slipper.add(sole);
    const upper = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), oatmeal);
    upper.scale.set(0.098, 0.055, 0.138); upper.position.set(0, 0.042, 0.068);
    slipperTextileUV(upper);
    slipper.add(upper);
    // 深色低凹口围在后半足床，鞋面与鞋底连续相接。
    const footbed = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12),
      textileSurface('#786457', 'velvet'));
    footbed.scale.set(0.078, 0.009, 0.078); footbed.position.set(0, 0.037, -0.102);
    slipperTextileUV(footbed);
    slipper.add(footbed);
    slipper.rotation.y = side < 0 ? -0.11 : 0.17;
    restOn(slippers, slipper, side * 0.13, 0, 0);
  }
  restOn(root, slippers, -1.8, 0.024, -2.5);

  const basket = new THREE.Group();
  basket.name = 'basement-blanket-basket';
  basket.userData.walkObstacle = true;
  // 连续薄壁剖面，口部开放；底面真实落地。
  const profile = [new THREE.Vector2(0, 0), new THREE.Vector2(0.26, 0),
    new THREE.Vector2(0.285, 0.025), new THREE.Vector2(0.325, 0.36),
    new THREE.Vector2(0.325, 0.39), new THREE.Vector2(0.308, 0.39),
    new THREE.Vector2(0.272, 0.035), new THREE.Vector2(0, 0.035)];
  const container = new THREE.Mesh(new THREE.LatheGeometry(profile, 48), oatmeal);
  const basketUV = container.geometry.getAttribute('uv');
  const meridian = [0];
  for (let i = 1; i < profile.length; i++)
    meridian.push(meridian[i - 1] + profile[i].distanceTo(profile[i - 1]));
  for (let i = 0; i < basketUV.count; i++) {
    const pointIndex = i % profile.length;
    basketUV.setXY(i, basketUV.getX(i) * Math.PI * 2 * 0.325 / 0.08,
      meridian[pointIndex] / 0.08);
  }
  container.castShadow = container.receiveShadow = true;
  basket.add(container);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.3165, 0.009, 6, 48), oatmeal);
  const lipUV = lip.geometry.getAttribute('uv');
  for (let i = 0; i < lipUV.count; i++)
    lipUV.setXY(i, lipUV.getX(i) * Math.PI * 2 * 0.3165 / 0.08,
      lipUV.getY(i) * Math.PI * 2 * 0.009 / 0.08);
  lip.rotation.x = Math.PI / 2; lip.position.y = 0.382;
  basket.add(lip);
  const blanket = createRolledBlanket();
  blanket.rotation.y = 0.26;
  restOn(basket, blanket, 0, 0.035, 0);
  restOn(root, basket, -5.35, 0.024, 3.3);
}

/** 薄纺织吸音板贴北墙，降低电影房硬反射，保持床后与投影无遮挡。 */
export function addBedroomAcousticBacking(root: THREE.Group, wood: THREE.Material) {
  const group = new THREE.Group();
  group.name = 'basement-bedroom-acoustic-backing';
  root.add(group);
  const colors = ['#d2c7b3', '#aeb5a0', '#d2c7b3'];
  for (let i = 0; i < 3; i++) {
    const geometry = new RoundedBoxGeometry(0.78, 1.18, 0.055, 3, 0.016);
    fitSurfaceUV(geometry, 0.08, 0.08);
    const panel = new THREE.Mesh(geometry, textileSurface(colors[i], 'wool'));
    panel.name = 'basement-north-wall-felt-panel';
    panel.position.set(-3.75 + (i - 1) * 0.87, 2.17, -4.7075);
    panel.castShadow = panel.receiveShadow = true;
    group.add(panel);
  }
  // 挂条背面-4.76与既有北墙内面相接，前面承托三块板体。
  const rail = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.025), wood);
  rail.name = 'basement-acoustic-backing-hidden-rail';
  rail.position.set(-3.75, 2.17, -4.7475);
  group.add(rail);
}
