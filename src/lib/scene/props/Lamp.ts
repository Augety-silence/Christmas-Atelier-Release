import * as THREE from 'three';
import { fitSurfaceUV, textileSurface } from '../materials';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface LampOptions {
  kind: 'table' | 'floor' | 'pendant';
  height?: number;
  radius?: number;
  color?: string;
}

const RADIAL = 64;
const brass = new THREE.MeshStandardMaterial({
  color: '#b69a69',
  metalness: 0.66,
  roughness: 0.38,
});
const forest = new THREE.MeshStandardMaterial({
  color: '#5f7567',
  roughness: 0.8,
});
const bulbMaterial = new THREE.MeshStandardMaterial({
  color: '#fff2d9',
  emissive: '#ffd49c',
  emissiveIntensity: 0.45,
  roughness: 0.46,
});
function fabric(color: string) {
  return textileSurface(color,'linen',true);
}

function cylinder(top: number, bottom: number, height: number, y: number) {
  return new THREE.CylinderGeometry(top, bottom, height, RADIAL).translate(
    0,
    y,
    0,
  );
}

function ring(radius: number, tube: number, y: number) {
  const geometry = new THREE.TorusGeometry(radius, tube, 8, RADIAL);
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, y, 0);
  return geometry;
}

/** 外壁与内壁经过圆润上下口相连，灯罩保留真正厚度及空腔。 */
function shadeGeometry(radius: number, bottom: number, top: number) {
  const thickness = 0.006;
  const upper = radius * 0.58;
  const points: THREE.Vector2[] = [];
  const sections = 12;
  const at = (t: number) =>
    radius + (upper - radius) * t + Math.sin(Math.PI * t) * radius * 0.045;
  for (let i = 0; i <= sections; i++) {
    const t = i / sections;
    points.push(new THREE.Vector2(at(t), bottom + (top - bottom) * t));
  }
  // 圆口不是两个共面的薄圆片，四分圆截面把两层织物实体连接。
  for (let i = 1; i <= 4; i++) {
    const angle = (i / 4) * Math.PI;
    points.push(
      new THREE.Vector2(
        upper - thickness / 2 + (Math.cos(angle) * thickness) / 2,
        top + (Math.sin(angle) * thickness) / 2,
      ),
    );
  }
  for (let i = sections - 1; i >= 0; i--) {
    const t = i / sections;
    points.push(
      new THREE.Vector2(at(t) - thickness, bottom + (top - bottom) * t),
    );
  }
  for (let i = 1; i <= 4; i++) {
    const angle = Math.PI + (i / 4) * Math.PI;
    points.push(
      new THREE.Vector2(
        radius - thickness / 2 + (Math.cos(angle) * thickness) / 2,
        bottom + (Math.sin(angle) * thickness) / 2,
      ),
    );
  }
  const geometry = new THREE.LatheGeometry(points, RADIAL);
  const positions = geometry.getAttribute('position');
  const colors = new Float32Array(positions.count * 3);
  for (let i = 0; i < positions.count; i++) {
    const angle = Math.atan2(positions.getX(i), positions.getZ(i));
    const y = positions.getY(i);
    // 低对比经纬细纹以顶点色表达，不新增贴图、灯光或高频闪烁。
    const tone =
      0.97 + Math.cos(angle * 32) * 0.017 + Math.cos(y * 120) * 0.007;
    colors.set([tone, tone, tone * 0.988], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  fitSurfaceUV(geometry,.08,.08);
  return geometry;
}

/** 三种灯具共享材质，模型只表达灯具本身，由调用方保留场景照明。 */
export function createLamp(options: LampOptions): THREE.Group {
  const pendant = options.kind === 'pendant';
  const floor = options.kind === 'floor';
  const height = options.height ?? (pendant ? 0.75 : floor ? 1.75 : 0.7);
  const radius = options.radius ?? (pendant ? 0.48 : 0.22);
  if (height < 0.3 || radius < 0.08)
    throw new RangeError('灯具高度须至少 0.3 米，半径须至少 0.08 米');
  const shadeHeight = Math.min(pendant ? 0.27 : 0.26, height * 0.38);
  const top = pendant ? -height + shadeHeight + 0.003 : height - 0.003;
  const bottom = top - shadeHeight;
  const bulbY = bottom + shadeHeight * 0.46;
  const bulbRadius = Math.min(0.048, radius * 0.24);
  const root = new THREE.Group();
  root.name = `${options.kind}-lamp`;
  root.userData.lamp = true;
  root.userData.totalHeight = height;
  root.userData.shade = { bottom, top, radius, thickness: 0.006 };
  root.userData.bulbY = bulbY;
  root.userData.bulbPosition = new THREE.Vector3(0, bulbY, 0);
  root.userData.supportPlane = 0;
  root.userData.support = pendant ? 'ceiling' : 'floor';
  const add = (
    name: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  add(
    'lamp-shade',
    shadeGeometry(radius, bottom, top),
    fabric(options.color ?? '#eee3ce'),
  );

  const fittings: THREE.BufferGeometry[] = [];
  if (pendant) {
    fittings.push(cylinder(0.13, 0.13, 0.035, -0.0175));
    fittings.push(cylinder(0.014, 0.014, -top - 0.025, (top - 0.025) / 2));
  } else {
    const footRadius = floor ? 0.145 : 0.108;
    const footProfile = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(footRadius * 0.94, 0),
    ];
    const footCurve = (
      a: [number, number],
      b: [number, number],
      end: [number, number],
    ) => {
      const path = new THREE.CubicBezierCurve(
        footProfile[footProfile.length - 1],
        new THREE.Vector2(...a),
        new THREE.Vector2(...b),
        new THREE.Vector2(...end),
      );
      footProfile.push(...path.getPoints(4).slice(1));
    };
    footCurve([footRadius, 0], [footRadius, 0.004], [footRadius, 0.01]);
    footProfile.push(new THREE.Vector2(footRadius, 0.024));
    footCurve(
      [footRadius, 0.031],
      [footRadius * 0.98, 0.036],
      [footRadius * 0.93, 0.036],
    );
    footCurve(
      [footRadius * 0.89, 0.04],
      [footRadius * 0.78, 0.042],
      [footRadius * 0.7, 0.042],
    );
    footCurve([footRadius * 0.52, 0.042], [0.04, 0.046], [0.032, 0.046]);
    footProfile.push(new THREE.Vector2(0, 0.046));
    fittings.push(new THREE.LatheGeometry(footProfile, RADIAL));
    const stemTop = bulbY - bulbRadius - 0.004;
    fittings.push(cylinder(0.012, 0.016, stemTop - 0.04, (stemTop + 0.04) / 2));
    // 细弯灯架绕过灯泡连接灯罩上沿，主杆不会从灯泡中穿过。
    const harp = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.021, stemTop, 0),
      new THREE.Vector3(-0.07, bulbY, 0),
      new THREE.Vector3(-0.07, bulbY + 0.055, 0),
      new THREE.Vector3(0, top - 0.008, 0),
      new THREE.Vector3(0.07, bulbY + 0.055, 0),
      new THREE.Vector3(0.07, bulbY, 0),
      new THREE.Vector3(0.021, stemTop, 0),
    ]);
    fittings.push(new THREE.TubeGeometry(harp, 48, 0.003, 8, false));
    fittings.push(cylinder(0.025, 0.025, 0.04, bulbY - bulbRadius - 0.018));
  }
  const spiderY = top - 0.008;
  fittings.push(cylinder(0.022, 0.022, 0.022, spiderY));
  for (let i = 0; i < 3; i++) {
    const angle = (i * Math.PI * 2) / 3;
    const reach = radius * 0.58 - 0.004;
    const leg = new THREE.CylinderGeometry(0.003, 0.003, reach, 12);
    leg.rotateZ(Math.PI / 2);
    leg.translate(reach / 2, spiderY, 0);
    leg.rotateY(angle);
    fittings.push(leg);
  }
  // 吊灯的中心灯座沿吊杆连接到灯泡，台灯则沿主杆自然上行。
  if (pendant)
    fittings.push(
      cylinder(
        0.022,
        0.022,
        spiderY - bulbY - bulbRadius * 0.72,
        (spiderY + bulbY + bulbRadius * 0.72) / 2,
      ),
    );
  const body = mergeGeometries(fittings, false);
  for (const geometry of fittings) geometry.dispose();
  if (!body) throw new Error('灯具金属构件无法合并');
  const fixture = add('lamp-fittings', body, brass);
  fixture.userData.supportKind = pendant ? 'canopy' : 'base';
  fixture.userData.supportPlane = 0;

  const accents = [
    ring(radius - 0.003, 0.003, bottom),
    ring(radius * 0.58 - 0.003, 0.003, top),
  ];
  const trim = mergeGeometries(accents, false);
  for (const geometry of accents) geometry.dispose();
  if (!trim) throw new Error('灯罩缝边无法合并');
  add('lamp-shade-binding', trim, forest);
  const bulb = add(
    'lamp-bulb',
    new THREE.SphereGeometry(bulbRadius, 32, 16),
    bulbMaterial,
  );
  bulb.position.y = bulbY;
  bulb.castShadow = false;
  return root;
}
