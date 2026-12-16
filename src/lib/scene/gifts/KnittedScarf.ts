import * as THREE from 'three';
import { ParametricGeometry } from 'three/examples/jsm/geometries/ParametricGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { textileSurface } from '../materials';

/**
 * 几何采样复用 Three.js r170（MIT）的 ParametricGeometry、CurvePath 与 TubeGeometry。
 * 来源：https://github.com/mrdoob/three.js/tree/r170/examples/jsm/geometries
 * 针织颜色与线性微表面复用项目的羊毛纹理，不新增外部模型或逐帧计算。
 */
const LENGTH_STEPS = 112;
const WIDTH_STEPS = 28;
const THICKNESS = 0.008;
const WIDTH = 0.48;
const burgundy = new THREE.Color('#983e49');
const cream = new THREE.Color('#e4d2b3');
let material: THREE.MeshPhysicalMaterial | undefined;

function knitMaterial() {
  if (material) return material;
  const wool = textileSurface('#ffffff', 'wool', true);
  material = new THREE.MeshPhysicalMaterial({
    name: 'burgundy-wool-knit',
    color: '#ffffff',
    vertexColors: true,
    map: wool.map,
    bumpMap: wool.bumpMap,
    roughnessMap: wool.roughnessMap,
    bumpScale: 0.00055,
    roughness: 0.91,
    sheen: 0.85,
    sheenColor: new THREE.Color('#e6c8bd'),
    sheenRoughness: 0.78,
  });
  return material;
}

function path() {
  const result = new THREE.CurvePath<THREE.Vector3>();
  const points = [
    [
      [0, 0.063, 0.13],
      [0, 0.075, 0.045],
      [0, 0.057, -0.07],
      [0, 0.07, -0.145],
    ],
    [
      [0, 0.07, -0.145],
      [0, 0.066, -0.212],
      [0, 0.111, -0.212],
      [0, 0.112, -0.14],
    ],
    [
      [0, 0.112, -0.14],
      [0, 0.108, -0.07],
      [0, 0.126, 0.025],
      [0, 0.126, 0.102],
    ],
    [
      [0, 0.126, 0.102],
      [0, 0.128, 0.185],
      [0, 0.183, 0.186],
      [0, 0.18, 0.105],
    ],
    [
      [0, 0.18, 0.105],
      [0, 0.181, 0.037],
      [0, 0.171, -0.05],
      [0, 0.184, -0.13],
    ],
  ];
  for (const section of points) {
    const [a, b, c, d] = section.map(
      value => new THREE.Vector3(...(value as [number, number, number])),
    );
    result.add(new THREE.CubicBezierCurve3(a, b, c, d));
  }
  result.arcLengthDivisions = 1024;
  return result;
}

function stripe(u: number) {
  return (
    u < 0.052 ||
    (u > 0.083 && u < 0.112) ||
    (u > 0.845 && u < 0.874) ||
    u > 0.928
  );
}

/** 在连续折返路径上展开布幅，细褶沿幅宽起伏，不挤穿相邻折层。 */
function surface(
  center: THREE.CurvePath<THREE.Vector3>,
  u: number,
  v: number,
  target: THREE.Vector3,
) {
  const c = center.getPoint(u);
  const tangent = center.getTangent(u);
  const n = new THREE.Vector3(0, -tangent.z, tangent.y).normalize();
  const side = v - 0.5;
  const taper = 1 - 0.026 * Math.sin(u * Math.PI * 3.4) ** 2;
  const x = side * WIDTH * taper;
  const twist = Math.sin(u * Math.PI * 1.4) * 0.021 + u * 0.011;
  const ripple =
    (Math.sin(v * Math.PI * 8 + u * 3.7) * 0.0028 +
      Math.sin(v * Math.PI * 3 + u * 7) * 0.0017) *
    Math.sin(u * Math.PI);
  target.copy(c).addScaledVector(n, ripple);
  target.x = x + Math.sin(u * 6.5) * 0.006;
  target.y += x * twist;
  target.z += side * side * 0.0035 * Math.sin(u * 7);
}

function colorize(g: THREE.BufferGeometry, tint: THREE.Color) {
  const color: number[] = [];
  for (let i = 0; i < g.attributes.position.count; i++)
    color.push(tint.r, tint.g, tint.b);
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return g;
}

/** 给成熟 TubeGeometry 补上端面，流苏端部不留空心截口。 */
function sealedTube(
  curve: THREE.Curve<THREE.Vector3>,
  steps: number,
  radius: number,
  radial = 8,
) {
  const tube = new THREE.TubeGeometry(curve, steps, radius, radial, false);
  const textureUV = tube.getAttribute('uv');
  const length = curve.getLength(), circumference = Math.PI * 2 * radius;
  for (let i = 0; i < textureUV.count; i++)
    textureUV.setXY(i, textureUV.getX(i) * length / .08,
      textureUV.getY(i) * circumference / .08);
  const p = Array.from(tube.attributes.position.array);
  const n = Array.from(tube.attributes.normal.array);
  const uv = Array.from(tube.attributes.uv.array);
  const indices = Array.from(tube.index!.array);
  for (const end of [0, 1]) {
    const center = p.length / 3;
    const point = curve.getPoint(end);
    const normal = curve.getTangent(end).multiplyScalar(end ? 1 : -1);
    p.push(point.x, point.y, point.z);
    n.push(normal.x, normal.y, normal.z);
    uv.push(end * length / .08, .5 * circumference / .08);
    const row = end * steps * (radial + 1);
    for (let j = 0; j < radial; j++) {
      if (end) indices.push(center, row + j + 1, row + j);
      else indices.push(center, row + j, row + j + 1);
    }
  }
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  result.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  result.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  result.setIndex(indices);
  tube.dispose();
  return result;
}

function add(root: THREE.Group, geometry: THREE.BufferGeometry, name: string) {
  const mesh = new THREE.Mesh(geometry, knitMaterial());
  mesh.name = name;
  mesh.castShadow = mesh.receiveShadow = true;
  root.add(mesh);
  return mesh;
}

export function createKnittedScarf(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'knitted-scarf-gift';
  root.userData.source =
    'Three.js r170 ParametricGeometry + TubeGeometry (MIT); project fabric texture';
  const center = path();
  const base = new ParametricGeometry(
    (u, v, target) => surface(center, u, v, target),
    LENGTH_STEPS,
    WIDTH_STEPS,
  );
  const layer = base.attributes.position.count;
  const positions: number[] = [];
  const colors: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  for (const side of [1, -1]) {
    for (let i = 0; i < layer; i++) {
      const p = new THREE.Vector3().fromBufferAttribute(
        base.attributes.position,
        i,
      );
      const n = new THREE.Vector3().fromBufferAttribute(
        base.attributes.normal,
        i,
      );
      p.addScaledVector(n, (side * THICKNESS) / 2);
      positions.push(p.x, p.y, p.z);
      const u = base.attributes.uv.getX(i);
      const v = base.attributes.uv.getY(i);
      const c = stripe(u) ? cream : burgundy;
      const fiber = 0.97 + 0.03 * Math.cos(v * Math.PI * 16 + u * 4);
      colors.push(c.r * fiber, c.g * fiber, c.b * fiber);
      uv.push(u * 12, v * 5.6);
    }
    const offset = side > 0 ? 0 : layer;
    for (let i = 0; i < base.index!.count; i += 3) {
      const a = base.index!.getX(i) + offset;
      const b = base.index!.getX(i + 1) + offset;
      const c = base.index!.getX(i + 2) + offset;
      indices.push(a, side > 0 ? b : c, side > 0 ? c : b);
    }
  }
  const boundary: number[] = [];
  for (let u = 0; u < LENGTH_STEPS; u++) boundary.push(u);
  for (let v = 0; v < WIDTH_STEPS; v++)
    boundary.push(v * (LENGTH_STEPS + 1) + LENGTH_STEPS);
  for (let u = LENGTH_STEPS; u > 0; u--)
    boundary.push(WIDTH_STEPS * (LENGTH_STEPS + 1) + u);
  for (let v = WIDTH_STEPS; v > 0; v--) boundary.push(v * (LENGTH_STEPS + 1));
  for (let i = 0; i < boundary.length; i++) {
    const a = boundary[i];
    const b = boundary[(i + 1) % boundary.length];
    indices.push(a, a + layer, b, b, a + layer, b + layer);
  }
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  body.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  body.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  body.setIndex(indices);
  body.computeVertexNormals();
  add(root, body, 'scarf-continuous-thick-cloth');
  base.dispose();

  const border: THREE.BufferGeometry[] = [];
  for (const v of [0, 1]) {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= LENGTH_STEPS; i++) {
      const p = new THREE.Vector3();
      surface(center, i / LENGTH_STEPS, v, p);
      points.push(p);
    }
    border.push(
      colorize(
        sealedTube(new THREE.CatmullRomCurve3(points), 160, 0.0043, 10),
        burgundy.clone().multiplyScalar(0.88),
      ),
    );
  }
  const edge = mergeGeometries(border, false)!;
  for (const part of border) part.dispose();
  add(root, edge, 'scarf-knit-rolled-selvedge');

  const fibers: THREE.BufferGeometry[] = [];
  // 上层明显可见的 V 形织针，沿真实布面采样，薄纱线略嵌进布面。
  for (let row = 0; row < 6; row++) {
    const u = 0.74 + row * 0.037;
    for (let col = 0; col < 9; col++) {
      const v = 0.105 + col * 0.099;
      const points: THREE.Vector3[] = [];
      for (const [du, dv] of [
        [-0.006, -0.013],
        [0.004, 0],
        [-0.006, 0.013],
      ]) {
        const p = new THREE.Vector3();
        surface(center, u + du, v + dv, p);
        const t = center.getTangent(u + du);
        p.addScaledVector(new THREE.Vector3(0, -t.z, t.y).normalize(), 0.0042);
        points.push(p);
      }
      const stitchColor = stripe(u)
        ? cream.clone().multiplyScalar(0.91)
        : burgundy.clone().multiplyScalar(1.12);
      fibers.push(
        colorize(
          sealedTube(new THREE.CatmullRomCurve3(points), 8, 0.00075, 6),
          stitchColor,
        ),
      );
    }
  }
  // 两端流苏随布幅落向地面，逐条改变弯曲而非直圆柱阵列。
  for (const end of [0, 1]) {
    for (let i = 0; i < 18; i++) {
      const start = new THREE.Vector3();
      surface(center, end, (i + 0.5) / 18, start);
      const direction = center.getTangent(end).multiplyScalar(end ? 1 : -1);
      const control = start
        .clone()
        .addScaledVector(direction, 0.025)
        .add(new THREE.Vector3(Math.sin(i * 1.8) * 0.004, -0.008, 0));
      const finish = start
        .clone()
        .addScaledVector(direction, 0.043 + (i % 3) * 0.002)
        .add(
          new THREE.Vector3(
            Math.sin(i * 2.2) * 0.008,
            -0.018 - (i % 4) * 0.0015,
            0,
          ),
        );
      const curve = new THREE.QuadraticBezierCurve3(start, control, finish);
      fibers.push(
        colorize(
          sealedTube(curve, 12, 0.0015, 8),
          cream.clone().multiplyScalar(0.94),
        ),
      );
    }
  }
  const yarn = mergeGeometries(fibers, false)!;
  for (const part of fibers) part.dispose();
  add(root, yarn, 'scarf-loop-stitches-and-curved-fringe');
  root.userData.thickness = THICKNESS;
  root.userData.surfaceLayerCount = layer;
  root.userData.fringeCount = 36;
  root.userData.stitchCount = 54;
  root.userData.foldCount = 3;
  root.userData.minimumY = new THREE.Box3().setFromObject(root).min.y;
  return root;
}
