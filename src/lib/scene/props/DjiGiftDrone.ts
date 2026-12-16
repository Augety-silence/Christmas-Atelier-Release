import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2;
const RADIAL_SEGMENTS = 112;
const ROTOR_RADIUS = 0.029;
const ROTOR_CENTRES = [
  [-0.033, 0.0408],
  [0.033, 0.0408],
  [-0.033, -0.0408],
  [0.033, -0.0408],
] as const;

/** 保留圆环与光顺截面，灰色零件按材质合并，模型的单位为米。 */
function combined(parts: THREE.BufferGeometry[]) {
  const normalized = parts.map(g => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(normalized, false);
  for (const g of new Set([...parts, ...normalized])) g.dispose();
  if (!merged) throw new Error('无人机零件合并失败');
  return merged;
}

function cylinder(
  radius: number,
  height: number,
  x: number,
  y: number,
  z: number,
) {
  return new THREE.CylinderGeometry(radius, radius, height, 48).translate(
    x,
    y,
    z,
  );
}

function rounded(
  w: number,
  h: number,
  d: number,
  r: number,
  x: number,
  y: number,
  z: number,
) {
  return new RoundedBoxGeometry(w, h, d, 2, r).translate(x, y, z);
}

function torus(radius: number, tube: number, x: number, y: number, z: number) {
  return new THREE.TorusGeometry(radius, tube, 6, RADIAL_SEGMENTS)
    .rotateX(-Math.PI / 2)
    .translate(x, y, z);
}

function connector(a: THREE.Vector3, b: THREE.Vector3, radius: number) {
  const geometry = new THREE.CylinderGeometry(
    radius,
    radius,
    a.distanceTo(b),
    12,
  );
  geometry.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      b.clone().sub(a).normalize(),
    ),
  );
  geometry.translate(...a.clone().add(b).multiplyScalar(0.5).toArray());
  return geometry;
}

/** 相片里的长条机壳：连续椭圆截面，自后盖到前方相机肩部平滑收放。 */
function hullCurve() {
  const controls = [
    new THREE.Vector3(-0.0782, 0.00005, 0.00005),
    new THREE.Vector3(-0.074, 0.01, 0.008),
    new THREE.Vector3(-0.067, 0.0161, 0.0135),
    new THREE.Vector3(-0.037, 0.0158, 0.0138),
    new THREE.Vector3(0.008, 0.0148, 0.0124),
    new THREE.Vector3(0.042, 0.0165, 0.0152),
    new THREE.Vector3(0.053, 0.016, 0.014),
    new THREE.Vector3(0.063, 0.013, 0.011),
    new THREE.Vector3(0.069, 0.00005, 0.00005),
  ];
  return new THREE.CatmullRomCurve3(controls, false, 'centripetal');
}

function hull() {
  const curve = hullCurve();
  const sections = 56;
  const radial = 40;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= sections; row++) {
    const p = curve.getPoint(row / sections);
    for (let j = 0; j <= radial; j++) {
      const angle = (j / radial) * TAU;
      // 稍平的顶面与大圆角侧肩，避免全机看起来像胶囊。
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      positions.push(
        Math.sign(c) * Math.pow(Math.abs(c), 0.78) * Math.max(p.y, 0.00005),
        0.0282 +
          Math.sign(s) * Math.pow(Math.abs(s), 0.72) * Math.max(p.z, 0.00005),
        p.x,
      );
      uvs.push(j / radial, row / sections);
      if (row < sections && j < radial) {
        const a = row * (radial + 1) + j;
        const b = a + radial + 1;
        indices.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function guardBand() {
  const section = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0.0287, 0.0128, 0),
      new THREE.Vector3(0.0291, 0.0118, 0),
      new THREE.Vector3(0.0305, 0.0119, 0),
      new THREE.Vector3(0.0313, 0.014, 0),
      new THREE.Vector3(0.0318, 0.027, 0),
      new THREE.Vector3(0.0312, 0.0305, 0),
      new THREE.Vector3(0.0301, 0.031, 0),
      new THREE.Vector3(0.029, 0.0298, 0),
      new THREE.Vector3(0.0284, 0.018, 0),
    ],
    true,
    'centripetal',
  );
  const profile = section.getPoints(24).map(p => new THREE.Vector2(p.x, p.y));
  return new THREE.LatheGeometry(profile, RADIAL_SEGMENTS);
}

/** 宽叶尖、细叶根与轻微扭转的三叶桨，避免扁椭圆代替真实桨片。 */
function propellerBlade() {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const rows = 28;
  const cols = 8;
  for (let side = 0; side < 2; side++) {
    for (let row = 0; row <= rows; row++) {
      const t = row / rows;
      const radius = 0.0035 + t * (ROTOR_RADIUS - 0.0045);
      const width =
        (0.002 + Math.sin(Math.PI * t) * 0.005) *
        Math.max(0.07, Math.pow(1 - Math.pow(t, 9), 0.5));
      const sweep = -0.001 + t * t * 0.004;
      const twist = 0.28 - t * 0.16;
      for (let col = 0; col <= cols; col++) {
        const cross = col / cols - 0.5;
        positions.push(
          sweep + cross * width,
          cross * width * twist +
            Math.sin((col / cols) * Math.PI) * 0.0004 +
            (side === 0 ? 1 : -1) * 0.00012,
          radius,
        );
        uvs.push(col / cols, t);
        if (row < rows && col < cols) {
          const a = side * (rows + 1) * (cols + 1) + row * (cols + 1) + col;
          const b = a + cols + 1;
          if (side === 0) indices.push(a, b, a + 1, b, b + 1, a + 1);
          else indices.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function labelsTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 2048;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 2048);
  // 顶部模式按钮依照片顺序排布，独立贴层不会拉伸整块机壳 UV。
  ctx.strokeStyle = '#8f9697';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(64, 110, 384, 665, 35);
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(176, 154, 160, 66, 19);
  ctx.stroke();
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const x = 138 + col * 120;
      const y = 367 + row * 174;
      ctx.beginPath();
      ctx.arc(x, y, 22, 0, TAU);
      ctx.stroke();
      if (col === 0) {
        for (let ray = 0; ray < 4; ray++) {
          const a = (ray * Math.PI) / 2;
          ctx.beginPath();
          ctx.moveTo(x + Math.cos(a) * 31, y + Math.sin(a) * 31);
          ctx.lineTo(x + Math.cos(a) * 43, y + Math.sin(a) * 43);
          ctx.stroke();
        }
      } else if (col === 1) {
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, TAU);
        ctx.stroke();
      } else {
        ctx.strokeRect(x - 27, y - 30, 54, 60);
      }
    }
  }
  ctx.fillStyle = '#919a99';
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(173 + i * 53, 673, 8, 0, TAU);
    ctx.fill();
  }
  // 白色 dji 以连续斜切路径绘制，避免浏览器字体造成品牌轮廓变形。
  ctx.save();
  ctx.translate(135, 1510);
  ctx.transform(1, 0, -0.17, 1, 0, 0);
  ctx.fillStyle = '#f6f8f7';
  ctx.beginPath();
  ctx.moveTo(71, 0);
  ctx.lineTo(95, 0);
  ctx.lineTo(95, 90);
  ctx.bezierCurveTo(95, 111, 77, 118, 54, 118);
  ctx.lineTo(15, 118);
  ctx.bezierCurveTo(4, 118, 0, 110, 0, 98);
  ctx.lineTo(0, 67);
  ctx.bezierCurveTo(0, 48, 15, 37, 33, 37);
  ctx.lineTo(65, 37);
  ctx.lineTo(65, 60);
  ctx.lineTo(31, 60);
  ctx.lineTo(25, 66);
  ctx.lineTo(25, 95);
  ctx.lineTo(61, 95);
  ctx.lineTo(71, 87);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(112, 38);
  ctx.lineTo(136, 38);
  ctx.lineTo(136, 112);
  ctx.bezierCurveTo(136, 143, 120, 157, 87, 157);
  ctx.lineTo(72, 157);
  ctx.lineTo(72, 133);
  ctx.lineTo(88, 133);
  ctx.bezierCurveTo(107, 133, 112, 127, 112, 109);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(112, 0, 24, 24);
  ctx.fillRect(153, 38, 24, 80);
  ctx.fillRect(153, 0, 24, 24);
  ctx.restore();
  ctx.strokeStyle = '#9ba3a0';
  ctx.beginPath();
  ctx.roundRect(179, 1850, 154, 90, 26);
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function createDjiGiftDrone(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'dji-gift-drone';
  root.userData.inspectName = '你送我的大疆';
  root.userData.inspectable = true;
  root.userData.frontAxis = '+Z';
  root.userData.radialSegments = RADIAL_SEGMENTS;
  root.userData.rotorCentres = ROTOR_CENTRES.map(([x, z]) => [x, 0.0235, z]);
  root.userData.propellerRadius = ROTOR_RADIUS;
  root.userData.reference = '用户提供的正面、顶部和底部实拍照片';
  const shellMaterial = new THREE.MeshStandardMaterial({
    color: '#bfc7c5',
    roughness: 0.48,
    metalness: 0.04,
  });
  const charcoal = new THREE.MeshStandardMaterial({
    color: '#171e20',
    roughness: 0.39,
    metalness: 0.16,
  });
  const metal = new THREE.MeshStandardMaterial({
    color: '#868f91',
    metalness: 0.78,
    roughness: 0.27,
  });
  const shellParts: THREE.BufferGeometry[] = [hull()];
  const darkParts: THREE.BufferGeometry[] = [];
  const metalParts: THREE.BufferGeometry[] = [];
  const add = (
    name: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.part = name;
    root.add(mesh);
    return mesh;
  };

  for (const [index, [x, z]] of ROTOR_CENTRES.entries()) {
    const parts: THREE.BufferGeometry[] = [guardBand().translate(x, 0, z)];
    parts.push(torus(0.0225, 0.00052, x, 0.0341, z));
    parts.push(torus(0.0193, 0.00055, x, 0.0092, z));
    for (const angle of [0.12, 0.12 + TAU / 3, 0.12 + (2 * TAU) / 3]) {
      for (const y of [0.0088, 0.0341]) {
        const a = new THREE.Vector3(x, y, z);
        const b = new THREE.Vector3(
          x + Math.sin(angle) * 0.03,
          y,
          z + Math.cos(angle) * 0.03,
        );
        parts.push(connector(a, b, y > 0.02 ? 0.0008 : 0.00115));
      }
    }
    parts.push(cylinder(0.0042, 0.0025, x, 0.0095, z));
    parts.push(cylinder(0.0037, 0.002, x, 0.0341, z));
    const guard = add(
      `drone-propeller-guard-${index}`,
      combined(parts),
      shellMaterial,
    );
    guard.userData.radialSegments = RADIAL_SEGMENTS;
    guard.userData.radius = 0.0318;
    darkParts.push(cylinder(0.0042, 0.0098, x, 0.0168, z));
    darkParts.push(cylinder(0.003, 0.0026, x, 0.024, z));
    metalParts.push(cylinder(0.001, 0.002, x, 0.0261, z));
    for (let hole = 0; hole < 3; hole++) {
      const angle = (hole / 3) * TAU;
      darkParts.push(
        cylinder(
          0.00065,
          0.00018,
          x + Math.sin(angle) * 0.0021,
          0.03515,
          z + Math.cos(angle) * 0.0021,
        ),
      );
    }
    // 内侧机臂为宽圆角实体，下方有轻微凹陷接缝。
    const arm = rounded(0.025, 0.008, 0.011, 0.0024, 0, 0, 0);
    arm.rotateY(x * z > 0 ? -0.32 : 0.32);
    arm.translate(x * 0.59, 0.0215, z * 0.95);
    shellParts.push(arm);
    shellParts.push(rounded(0.006, 0.0028, 0.008, 0.001, x * 1.62, 0.032, z));
  }
  // 同侧两环之间的结构桥，与环体连为一个外形。
  for (const x of [-0.033, 0.033]) {
    shellParts.push(rounded(0.017, 0.0045, 0.016, 0.0013, x, 0.026, 0));
    shellParts.push(
      rounded(0.0025, 0.009, 0.016, 0.0008, x + Math.sign(x) * 0.007, 0.021, 0),
    );
  }
  // 前置云台两侧肩臂，镜头从机壳鼻端真正露出。
  for (const x of [-0.0136, 0.0136]) {
    shellParts.push(rounded(0.004, 0.027, 0.026, 0.0017, x, 0.02, 0.06));
    metalParts.push(
      new THREE.CylinderGeometry(0.0034, 0.0034, 0.003, 48)
        .rotateZ(Math.PI / 2)
        .translate(x, 0.0178, 0.064),
    );
  }
  shellParts.push(rounded(0.029, 0.004, 0.007, 0.0016, 0, 0.004, 0.066));
  darkParts.push(rounded(0.022, 0.024, 0.0225, 0.0038, 0, 0.018, 0.0663));
  const frontRing = new THREE.TorusGeometry(0.00655, 0.00065, 12, 96).translate(
    0,
    0.019,
    0.0771,
  );
  metalParts.push(frontRing);
  darkParts.push(
    new THREE.CylinderGeometry(0.0059, 0.0059, 0.0015, 72)
      .rotateX(Math.PI / 2)
      .translate(0, 0.019, 0.077),
  );

  const lens = add(
    'drone-camera-optical-glass',
    new THREE.SphereGeometry(0.00515, 56, 28)
      .scale(1, 1, 0.16)
      .translate(0, 0.019, 0.078),
    new THREE.MeshPhysicalMaterial({
      color: '#123b49',
      metalness: 0.55,
      roughness: 0.11,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
    }),
  );
  lens.userData.frontFacing = true;
  const glint = new THREE.MeshStandardMaterial({
    color: '#cbd9db',
    metalness: 0.2,
    roughness: 0.19,
    emissive: '#819897',
    emissiveIntensity: 0.13,
  });
  add(
    'drone-camera-inner-reflection',
    new THREE.SphereGeometry(0.0007, 16, 12)
      .scale(1, 0.5, 0.16)
      .translate(-0.0011, 0.0202, 0.0787),
    glint,
  );
  // 机底的电池分界、传感器窗口、格栅和真实落地支脚。
  shellParts.push(rounded(0.03, 0.013, 0.089, 0.0047, 0, 0.012, -0.015));
  darkParts.push(rounded(0.022, 0.0005, 0.016, 0.0002, 0, 0.006, 0.032));
  for (const x of [-0.0064, 0.0064])
    darkParts.push(cylinder(0.0026, 0.0005, x, 0.0057, 0.035));
  darkParts.push(cylinder(0.00125, 0.0005, 0, 0.0057, 0.029));
  for (let slot = 0; slot < 7; slot++)
    darkParts.push(
      rounded(
        0.001,
        0.0003,
        0.007,
        0.00012,
        -0.0069 + slot * 0.0023,
        0.0054,
        0.015,
      ),
    );
  for (let slot = 0; slot < 6; slot++)
    darkParts.push(
      rounded(
        0.001,
        0.0003,
        0.005,
        0.00012,
        -0.0058 + slot * 0.0023,
        0.0061,
        -0.054,
      ),
    );
  for (const z of [-0.055, 0.025])
    for (const x of [-0.011, 0.011])
      darkParts.push(rounded(0.0035, 0.003, 0.007, 0.0008, x, 0.0015, z));
  // 顶部按钮和后方可更换电池的接缝。
  shellParts.push(rounded(0.0112, 0.0018, 0.0064, 0.0014, 0, 0.0438, 0.044));
  for (const x of [-0.0107, 0.0107])
    darkParts.push(rounded(0.0004, 0.0006, 0.055, 0.0001, x, 0.0407, -0.024));
  add('drone-continuous-grey-airframe', combined(shellParts), shellMaterial);
  add('drone-motors-camera-sensors-and-seams', combined(darkParts), charcoal);
  add('drone-gimbal-metal-and-fasteners', combined(metalParts), metal);

  const blades = new THREE.InstancedMesh(propellerBlade(), charcoal, 12);
  blades.name = 'drone-three-blade-propellers';
  blades.userData.part = '十二片扭转桨叶';
  const transform = new THREE.Object3D();
  for (const [rotor, [x, z]] of ROTOR_CENTRES.entries()) {
    for (let blade = 0; blade < 3; blade++) {
      transform.position.set(x, 0.0235, z);
      transform.rotation.y = (blade / 3) * TAU + rotor * 0.24;
      transform.updateMatrix();
      blades.setMatrixAt(rotor * 3 + blade, transform.matrix);
    }
  }
  blades.instanceMatrix.needsUpdate = true;
  blades.castShadow = true;
  root.add(blades);
  const labelGeometry = new THREE.PlaneGeometry(0.0238, 0.121, 16, 96);
  labelGeometry.rotateX(-Math.PI / 2).translate(0, 0, -0.006);
  const surface = hullCurve().getPoints(600);
  const labelVertices = labelGeometry.getAttribute('position');
  // 同行顶点的Float32 z完全相同，复用原遍历顺序找到的最近曲面点。
  const rowSurface = new Map<number, THREE.Vector3>();
  for (let i = 0; i < labelVertices.count; i++) {
    const x = labelVertices.getX(i);
    const z = labelVertices.getZ(i);
    let nearest = rowSurface.get(z);
    if (!nearest) {
      nearest = surface.reduce((best, point) =>
        Math.abs(point.x - z) < Math.abs(best.x - z) ? point : best,
      );
      rowSurface.set(z, nearest);
    }
    const c = Math.min(1, Math.pow(Math.abs(x) / nearest.y, 1 / 0.78));
    labelVertices.setY(
      i,
      0.0282 + Math.pow(1 - c * c, 0.72 / 2) * nearest.z + 0.00018,
    );
  }
  labelGeometry.computeVertexNormals();
  const labelUv = labelGeometry.getAttribute('uv');
  for (let i = 0; i < labelUv.count; i++)
    labelUv.setXY(i, 1 - labelUv.getX(i), 1 - labelUv.getY(i));
  const label = new THREE.Mesh(
    labelGeometry,
    new THREE.MeshStandardMaterial({
      map: labelsTexture(),
      transparent: true,
      depthWrite: false,
      roughness: 0.62,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  label.name = 'drone-top-dji-and-mode-panel';
  label.userData.part = '顶部模式面板与白色标识';
  root.add(label);
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  root.userData.dimensions = bounds.getSize(new THREE.Vector3()).toArray();
  root.userData.bounds = {
    min: bounds.min.toArray(),
    max: bounds.max.toArray(),
  };
  let triangles = 0;
  let draws = 0;
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const count =
      (object.geometry.index?.count ??
        object.geometry.getAttribute('position').count) / 3;
    triangles +=
      count * (object instanceof THREE.InstancedMesh ? object.count : 1);
    draws++;
  });
  root.userData.triangleCount = triangles;
  root.userData.meshCount = draws;
  return root;
}
