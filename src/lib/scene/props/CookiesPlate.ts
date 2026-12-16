import * as THREE from 'three';

type Section = { radius: number; y: number; zone: string };
type Cookie = { x: number; z: number; y: number; yaw: number; support: number };
const SEGMENTS = 64;
const COOKIE_TOP = 0.027;
const WELL_Y = 0.016;
const PORES = Array.from({ length: 15 }, (_, i) => {
  const angle = i * 2.399963;
  const radius = 0.025 + (i % 4) * 0.0052;
  return { x: Math.sin(angle) * radius, z: Math.cos(angle) * radius };
});

/** 饼顶保留中央支撑小面；外圈缓慢拱起，并以真实凹陷表现烘焙细孔。 */
function topAt(x: number, z: number) {
  const radius = Math.hypot(x, z);
  const shoulder = Math.max(0, (radius - 0.016) / 0.031);
  let y = COOKIE_TOP - 0.005 * shoulder ** 2;
  if (radius > 0.02) {
    for (const pore of PORES) {
      const distance = Math.hypot(x - pore.x, z - pore.z);
      y -= 0.00085 * Math.exp(-((distance / 0.0029) ** 2));
    }
    y -= 0.00012 * (1 + Math.sin(x * 570) * Math.cos(z * 620));
  }
  return y;
}

/** 焊接旋转体只有一个极点，接缝共用顶点，不产生零面积三角形。 */
function revolve(profile: Section[], cookie = false) {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const rings: number[][] = [];
  const pale = new THREE.Color(cookie ? '#e5b47b' : '#efe8d5');
  const toasted = new THREE.Color(cookie ? '#a85e30' : '#aab69b');
  for (const point of profile) {
    const ring: number[] = [];
    const count = point.radius === 0 ? 1 : SEGMENTS;
    for (let j = 0; j < count; j++) {
      const angle = (j / SEGMENTS) * Math.PI * 2;
      const ripple = cookie
        ? (0.00042 * Math.sin(angle * 7 + 0.6) +
            0.00023 * Math.sin(angle * 11)) *
          Math.min(1, (point.radius / 0.04) ** 2)
        : 0;
      const radius = point.radius + ripple;
      const x = Math.sin(angle) * radius;
      const z = Math.cos(angle) * radius;
      const y = cookie && point.zone === 'top' ? topAt(x, z) : point.y;
      ring.push(positions.length / 3);
      positions.push(x, y, z);
      let blend: number;
      if (cookie) {
        const edge = Math.min(1, (radius / 0.0518) ** 5);
        blend = point.zone === 'bottom' ? 0.67 : 0.12 + edge * 0.57;
        blend += 0.035 * Math.sin(angle * 5 + radius * 280);
        if (point.zone === 'top') {
          blend += Math.max(0, COOKIE_TOP - y) * 8;
        }
      } else {
        blend = point.zone === 'rim' ? 0.65 : point.zone === 'foot' ? 0.32 : 0;
      }
      const color = pale.clone().lerp(toasted, blend);
      colors.push(color.r, color.g, color.b);
    }
    rings.push(ring);
  }
  for (let i = 0; i < rings.length - 1; i++) {
    const lower = rings[i];
    const upper = rings[i + 1];
    for (let j = 0; j < SEGMENTS; j++) {
      const next = (j + 1) % SEGMENTS;
      if (lower.length === 1) indices.push(lower[0], upper[next], upper[j]);
      else if (upper.length === 1)
        indices.push(lower[j], lower[next], upper[0]);
      else
        indices.push(
          lower[j],
          lower[next],
          upper[j],
          lower[next],
          upper[next],
          upper[j],
        );
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return geometry;
}

function plateProfile() {
  const profile: Section[] = [{ radius: 0, y: 0.008, zone: 'underside' }];
  const curve = (
    a: [number, number],
    b: [number, number],
    end: [number, number],
    steps: number,
    zone: string,
  ) => {
    const previous = profile[profile.length - 1];
    const path = new THREE.CubicBezierCurve(
      new THREE.Vector2(previous.radius, previous.y),
      new THREE.Vector2(...a),
      new THREE.Vector2(...b),
      new THREE.Vector2(...end),
    );
    for (let i = 1; i <= steps; i++) {
      const p = path.getPoint(i / steps);
      profile.push({ radius: p.x, y: p.y, zone });
    }
  };
  curve([0.035, 0.008], [0.075, 0.008], [0.102, 0.008], 2, 'underside');
  curve([0.107, 0.008], [0.105, 0], [0.11, 0], 4, 'foot');
  curve([0.113, 0], [0.116, 0], [0.119, 0], 2, 'foot');
  curve([0.125, 0], [0.121, 0.008], [0.128, 0.01], 4, 'foot');
  curve([0.15, 0.012], [0.169, 0.024], [0.186, 0.029], 6, 'outer');
  curve([0.191, 0.03], [0.192, 0.037], [0.185, 0.037], 5, 'rim');
  curve([0.177, 0.037], [0.158, 0.023], [0.145, 0.018], 6, 'rim');
  curve([0.141, WELL_Y], [0.138, WELL_Y], [0.135, WELL_Y], 3, 'well');
  curve([0.09, WELL_Y], [0.04, WELL_Y], [0, WELL_Y], 3, 'well');
  return profile;
}

function cookieProfile(): Section[] {
  const profile: Section[] = [
    { radius: 0, y: 0, zone: 'bottom' },
    { radius: 0.038, y: 0, zone: 'bottom' },
    { radius: 0.044, y: 0.0004, zone: 'edge' },
    { radius: 0.0485, y: 0.002, zone: 'edge' },
    { radius: 0.051, y: 0.0055, zone: 'edge' },
    { radius: 0.0518, y: 0.01, zone: 'edge' },
    { radius: 0.0513, y: 0.015, zone: 'edge' },
    { radius: 0.0495, y: 0.019, zone: 'edge' },
  ];
  for (const radius of [
    0.047, 0.045, 0.042, 0.039, 0.036, 0.033, 0.03, 0.027, 0.024, 0.021, 0.018,
    0.016, 0.014, 0,
  ]) {
    profile.push({ radius, y: COOKIE_TOP, zone: 'top' });
  }
  return profile;
}

/** 底部 y=0 接触桌面，五块曲面烤饼与浅陶瓷碟为一个可直接定位的组件。 */
export function createCookiesPlate(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'snacks-plate';
  const ceramic = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.29,
    metalness: 0.015,
    vertexColors: true,
  });
  const dough = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.88,
    vertexColors: true,
  });
  const plate = new THREE.Mesh(revolve(plateProfile()), ceramic);
  plate.name = 'cookies-thick-ceramic-plate';
  plate.userData = {
    part: 'plate',
    flatWellRadius: 0.135,
    wellY: WELL_Y,
    includes: ['concave-well', 'rounded-rim', 'closed-underside', 'foot-ring'],
  };
  root.add(plate);

  // 细线压入釉面，具有独立厚度，避免与盘沿共面闪烁。
  const lip = new THREE.Mesh(
    new THREE.TorusGeometry(0.1845, 0.00055, 6, SEGMENTS),
    new THREE.MeshStandardMaterial({
      color: '#b89c67',
      roughness: 0.36,
      metalness: 0.5,
    }),
  );
  lip.name = 'cookies-plate-glaze-line';
  lip.userData = { part: 'glaze-line' };
  lip.rotation.x = Math.PI / 2;
  lip.position.y = 0.037;
  root.add(lip);

  const cookies: Cookie[] = [
    { x: 0.073, z: -0.026, y: WELL_Y, yaw: -0.25, support: -1 },
    { x: -0.049, z: -0.064, y: WELL_Y, yaw: 0.55, support: -1 },
    { x: -0.027, z: 0.069, y: WELL_Y, yaw: -1, support: -1 },
    { x: 0.083, z: -0.02, y: WELL_Y + COOKIE_TOP, yaw: 0.88, support: 0 },
    { x: -0.041, z: -0.073, y: WELL_Y + COOKIE_TOP, yaw: -0.8, support: 1 },
  ];
  const body = new THREE.InstancedMesh(
    revolve(cookieProfile(), true),
    dough,
    5,
  );
  body.name = 'cookies-rounded-baked-bodies';
  body.userData = {
    part: 'cookie-bodies',
    cookies,
    topHeight: COOKIE_TOP,
    flatSupportRadius: 0.014,
    pores: PORES,
    poreDepth: 0.00085,
    includes: [
      'domed-top',
      'rounded-edge',
      'baked-gradient',
      'geometric-pores',
    ],
  };
  const pose = new THREE.Object3D();
  const matrices: THREE.Matrix4[] = [];
  cookies.forEach((cookie, i) => {
    pose.position.set(cookie.x, cookie.y, cookie.z);
    pose.rotation.set(0, cookie.yaw, 0);
    pose.updateMatrix();
    matrices.push(pose.matrix.clone());
    body.setMatrixAt(i, pose.matrix);
    body.setColorAt(
      i,
      new THREE.Color('#ffffff').multiplyScalar(1 - i * 0.018),
    );
  });
  body.instanceMatrix.needsUpdate = true;
  root.add(body);

  const chips: THREE.Matrix4[] = [];
  const almonds: THREE.Matrix4[] = [];
  const sugar: THREE.Matrix4[] = [];
  const smallPose = new THREE.Object3D();
  const append = (
    target: THREE.Matrix4[],
    i: number,
    x: number,
    z: number,
    size: [number, number, number],
    yaw: number,
    lift: number,
  ) => {
    smallPose.position.set(x, topAt(x, z) + lift, z);
    smallPose.rotation.set(0.12, yaw, -0.08);
    smallPose.scale.set(...size);
    smallPose.updateMatrix();
    target.push(
      new THREE.Matrix4().multiplyMatrices(matrices[i], smallPose.matrix),
    );
  };
  cookies.forEach((cookie, i) => {
    // 底饼的装饰只放在露出的月牙区域，叠饼底面及支撑点不夹杂巧克力。
    const exposed = (x: number, z: number, margin: number) => {
      const world = new THREE.Vector3(x, 0, z).applyMatrix4(matrices[i]);
      return cookies.every(
        other =>
          other.support !== i ||
          Math.hypot(world.x - other.x, world.z - other.z) > 0.052 + margin,
      );
    };
    for (let j = 0; j < 15; j++) {
      const angle = j * 2.399963 + i * 0.67;
      const radius = i < 2 ? 0.046 : 0.011 + (j % 5) * 0.0074;
      const x = Math.sin(angle) * radius;
      const z = Math.cos(angle) * radius;
      if (!exposed(x, z, 0.002)) continue;
      const size = 0.0025 + (j % 3) * 0.00055;
      append(chips, i, x, z, [size, 0.0018, size * 0.85], angle, 0.0007);
    }
    if (i >= 2) {
      for (let j = 0; j < 3; j++) {
        const angle = j * 2.2 + i;
        const x = Math.sin(angle) * 0.026;
        const z = Math.cos(angle) * 0.026;
        append(almonds, i, x, z, [0.0082, 0.00155, 0.0031], angle, 0.001);
      }
      for (let j = 0; j < 8; j++) {
        const angle = j * 2.399963 + i;
        const radius = 0.01 + (j % 4) * 0.008;
        append(
          sugar,
          i,
          Math.sin(angle) * radius,
          Math.cos(angle) * radius,
          [0.00065, 0.00045, 0.00065],
          angle,
          0.0003,
        );
      }
    }
  });
  const details = (
    name: string,
    geometry: THREE.BufferGeometry,
    material: THREE.MeshStandardMaterial,
    instances: THREE.Matrix4[],
    part: string,
  ) => {
    const mesh = new THREE.InstancedMesh(geometry, material, instances.length);
    mesh.name = name;
    mesh.userData = { part, embeddedDepth: 0.0008 };
    instances.forEach((matrix, i) => {
      mesh.setMatrixAt(i, matrix);
      if (part === 'chocolate')
        mesh.setColorAt(
          i,
          new THREE.Color('#ffffff').multiplyScalar(0.78 + (i % 4) * 0.06),
        );
    });
    mesh.instanceMatrix.needsUpdate = true;
    root.add(mesh);
  };
  details(
    'cookies-chocolate-pieces',
    new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({ color: '#493020', roughness: 0.74 }),
    chips,
    'chocolate',
  );
  const almondGeometry = new THREE.SphereGeometry(1, 12, 6);
  const almondPositions = almondGeometry.getAttribute('position');
  const almondColors: number[] = [];
  for (let i = 0; i < almondPositions.count; i++) {
    // 杏仁两端收尖，背部细沟和暖色条纹来自曲面自身。
    const x = almondPositions.getX(i);
    const z = almondPositions.getZ(i);
    almondPositions.setZ(i, z * (0.75 + 0.25 * (1 - Math.abs(x))));
    almondPositions.setY(
      i,
      almondPositions.getY(i) * (1 - 0.07 * Math.cos(z * 22)),
    );
    const color = new THREE.Color('#e5c392').lerp(
      new THREE.Color('#a97947'),
      0.12 + 0.23 * Math.abs(x) + 0.12 * (1 + Math.cos(z * 22)),
    );
    almondColors.push(color.r, color.g, color.b);
  }
  almondGeometry.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(almondColors, 3),
  );
  almondGeometry.computeVertexNormals();
  details(
    'cookies-almond-slivers',
    almondGeometry,
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.83,
      vertexColors: true,
    }),
    almonds,
    'almond',
  );
  details(
    'cookies-sparse-icing-grains',
    new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({ color: '#fff5df', roughness: 0.91 }),
    sugar,
    'icing',
  );

  let triangles = 0;
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    object.castShadow = object.receiveShadow = true;
    const count = object instanceof THREE.InstancedMesh ? object.count : 1;
    triangles +=
      ((object.geometry.index?.count ??
        object.geometry.getAttribute('position').count) /
        3) *
      count;
  });
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  root.userData = {
    detailProp: 'cookies-plate',
    origin: 'table-contact-y=0',
    cookieCount: 5,
    radialSegments: SEGMENTS,
    wellY: WELL_Y,
    bounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
    triangleCount: triangles,
    drawCalls: root.children.length,
    triangleBudget: 25000,
  };
  return root;
}
