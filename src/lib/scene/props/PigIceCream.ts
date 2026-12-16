import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const SEGMENTS = 96;
const HAT_RISE = 0.033;
const HAT_Y = 0.231 + HAT_RISE;
const HINGE_Z = -0.051;
const BODY_RADIUS = new THREE.Vector3(0.108, 0.089, 0.095);
const BODY_CENTER_Y = 0.161;
const FACE_RISE = 0.019;

function plushSurface(point: THREE.Vector3) {
  const noise =
    1 +
    0.006 * Math.sin(point.x * 110 + point.z * 80) * Math.cos(point.y * 120);
  point.multiplyScalar(noise);
  // 柔软颊吻直接长在头部轮廓上，侧面仍是连续绒团，不是贴脸的平片。
  const muzzle = Math.exp(-((point.x / 0.045) ** 2) - (((point.y - 0.003) / 0.032) ** 2));
  point.z += 0.008 * muzzle * THREE.MathUtils.smoothstep(point.z, 0.035, 0.075);
  return point;
}

/** 用户实拍的毛绒冰淇淋戒指盒；厘米尺度换算为米，正面朝 +Z。 */
function revolve(points: [number, number][], segments = SEGMENTS) {
  const positions: number[] = [];
  const indices: number[] = [];
  const uvs: number[] = [];
  const rows: number[][] = [];
  for (const [radius, y] of points) {
    const row: number[] = [];
    for (let j = 0; j < (radius === 0 ? 1 : segments); j++) {
      const angle = (j / segments) * Math.PI * 2;
      row.push(positions.length / 3);
      positions.push(radius * Math.sin(angle), y, radius * Math.cos(angle));
      uvs.push(j / segments, y * 5);
    }
    rows.push(row);
  }
  for (let i = 0; i < rows.length - 1; i++) {
    const lower = rows[i];
    const upper = rows[i + 1];
    if (lower.length === 1 && upper.length === 1) continue;
    for (let j = 0; j < segments; j++) {
      const n = (j + 1) % segments;
      if (lower.length === 1) indices.push(lower[0], upper[n], upper[j]);
      else if (upper.length === 1) indices.push(lower[j], lower[n], upper[0]);
      else
        indices.push(
          lower[j],
          lower[n],
          upper[j],
          lower[n],
          upper[n],
          upper[j],
        );
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function random(seed: number) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function textileTexture(color: string, seed: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 256, 256);
  const rng = random(seed);
  ctx.lineWidth = 0.7;
  for (let i = 0; i < 2700; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    ctx.strokeStyle = i % 2 ? 'rgba(255,255,255,.18)' : 'rgba(91,59,53,.09)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 1.5, y - 0.5, x + 1, y + 3 + rng() * 4);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 3);
  return texture;
}

function ellipsoid(rx: number, ry: number, rz: number) {
  const radius = Math.max(rx, ry, rz);
  const [widthSegments, heightSegments] = radius >= .08 ? [64, 24]
    : radius >= .04 ? [48, 20] : radius >= .02 ? [36, 18]
      : radius >= .008 ? [28, 14] : [20, 10];
  const geometry = new THREE.SphereGeometry(1, widthSegments, heightSegments);
  geometry.scale(rx, ry, rz);
  return geometry;
}

function merged(geometries: THREE.BufferGeometry[]) {
  for (const item of geometries)
    if (!item.getAttribute('uv')) {
      item.setAttribute(
        'uv',
        new THREE.Float32BufferAttribute(
          new Float32Array(item.getAttribute('position').count * 2),
          2,
        ),
      );
    }
  const geometry = mergeGeometries(geometries, false)!;
  geometries.forEach(item => item.dispose());
  return geometry;
}

function tube(points: THREE.Vector3[], radius: number, segments = 40) {
  return new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(points),
    segments,
    radius,
    6,
    false,
  );
}

/** 一次绘制的短绒纤维，沿真实椭球法线生长，避开刺绣脸部。 */
function plushFibres() {
  const positions: number[] = [];
  const colors: number[] = [];
  const rng = random(28721);
  const baseColor = new THREE.Color('#efbfcd');
  const v = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  for (let i = 0; i < 5100; i++) {
    const y = rng() * 2 - 1;
    const angle = rng() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    plushSurface(
      v.set(
        r * Math.cos(angle) * BODY_RADIUS.x,
        y * BODY_RADIUS.y,
        r * Math.sin(angle) * BODY_RADIUS.z,
      ),
    ).y += BODY_CENTER_Y;
    if (v.z > 0.074 && Math.abs(v.x) < 0.074 && v.y > 0.13 && v.y < 0.22)
      continue;
    if (v.y < 0.086) continue;
    normal
      .set(
        v.x / BODY_RADIUS.x ** 2,
        (v.y - BODY_CENTER_Y) / BODY_RADIUS.y ** 2,
        v.z / BODY_RADIUS.z ** 2,
      )
      .normalize();
    tangent.set(Math.cos(angle + 1.5), 0.3, Math.sin(angle + 1.5)).normalize();
    tangent.addScaledVector(normal, -tangent.dot(normal)).normalize();
    side
      .crossVectors(normal, tangent)
      .normalize()
      .multiplyScalar(0.00014 + rng() * 0.00015);
    const length = 0.0012 + rng() * 0.0011;
    const start = v.clone().addScaledVector(normal, -0.00015);
    const middle = v
      .clone()
      .addScaledVector(normal, length * 0.45)
      .addScaledVector(tangent, length * 0.13);
    const end = v
      .clone()
      .addScaledVector(normal, length * 0.88)
      .addScaledVector(tangent, length * 0.5);
    const vertices = [
      start.clone().sub(side),
      start.clone().add(side),
      middle.clone().sub(side),
      start.clone().add(side),
      middle.clone().add(side),
      middle.clone().sub(side),
      middle.clone().sub(side),
      middle.clone().add(side),
      end,
    ];
    const brightness = 0.95 + rng() * 0.1;
    for (const point of vertices) {
      positions.push(point.x, point.y, point.z);
      colors.push(
        baseColor.r * brightness,
        baseColor.g * brightness,
        baseColor.b * brightness,
      );
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function bowGeometry() {
  const loops: THREE.BufferGeometry[] = [];
  for (const direction of [-1, 1]) {
    const vertices: number[] = [];
    const indices: number[] = [];
    const columns = 24;
    const rows = 14;
    for (let i = 0; i <= columns; i++) {
      const u = i / columns;
      const x = direction * (0.004 + u * 0.023);
      const height = 0.003 + Math.sin((u * Math.PI) / 2) * 0.008;
      for (let j = 0; j <= rows; j++) {
        const t = (j / rows) * 2 - 1;
        vertices.push(
          x,
          t * height + direction * Math.sin(u * Math.PI) * 0.002,
          0.002 +
            Math.sin(u * Math.PI) * 0.006 +
            Math.cos(t * Math.PI) * 0.0018,
        );
      }
    }
    for (let i = 0; i < columns; i++)
      for (let j = 0; j < rows; j++) {
        const a = i * (rows + 1) + j;
        indices.push(a, a + 1, a + rows + 1, a + 1, a + rows + 2, a + rows + 1);
      }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(vertices, 3),
    );
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    loops.push(geometry);
  }
  loops.push(ellipsoid(0.006, 0.006, 0.0036));
  return merged(loops);
}

/** 白色绒衬上立放的宽银戒指，真正的内孔和圆润外缘。 */
function createInsetRing() {
  const root = new THREE.Group();
  root.name = 'pig-hat-diamond-ring';
  const silver = new THREE.MeshStandardMaterial({
    color: '#dfe2e5',
    metalness: 1,
    roughness: 0.19,
  });
  const band = new THREE.Mesh(
    revolve(
      [
        [0.019, -0.004],
        [0.019, 0.004],
        [0.0193, 0.0048],
        [0.0202, 0.0052],
        [0.023, 0.0052],
        [0.024, 0.0048],
        [0.0245, 0.0038],
        [0.0245, -0.0038],
        [0.024, -0.0048],
        [0.023, -0.0052],
        [0.0202, -0.0052],
        [0.0193, -0.0048],
        [0.019, -0.004],
      ],
      128,
    ),
    silver,
  );
  band.name = 'pig-ring-rounded-silver-band';
  band.rotation.x = Math.PI / 2;
  root.add(band);
  const stoneGeometries: THREE.BufferGeometry[] = [];
  const settingGeometries: THREE.BufferGeometry[] = [];
  const stoneAngles = [-1.02, -0.6, -0.22, -0.06, 0.1, 0.49, 0.87, 1.21];
  stoneAngles.forEach((angle, i) => {
    const radius = i >= 2 && i <= 4 ? 0.0016 : 0.002;
    const direction = new THREE.Vector3(Math.sin(angle), Math.cos(angle), 0);
    const position = direction.clone().multiplyScalar(0.0246);
    const stone = new THREE.CylinderGeometry(
      radius * 0.78,
      radius * 0.34,
      0.0011,
      10,
      1,
      false,
    );
    const matrix = new THREE.Matrix4().compose(
      position,
      new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        direction,
      ),
      new THREE.Vector3(1, 1, 1),
    );
    stone.applyMatrix4(matrix);
    stoneGeometries.push(stone);
    const setting = new THREE.TorusGeometry(radius * 0.9, 0.00024, 6, 24);
    setting.applyMatrix4(
      new THREE.Matrix4().compose(
        position.clone().addScaledVector(direction, -0.00026),
        new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 0, 1),
          direction,
        ),
        new THREE.Vector3(1, 1, 1),
      ),
    );
    settingGeometries.push(setting);
  });
  const stones = new THREE.Mesh(
    merged(stoneGeometries),
    new THREE.MeshPhysicalMaterial({
      color: '#fcffff',
      metalness: 0.05,
      roughness: 0.055,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      emissive: '#d9ebf7',
      emissiveIntensity: 0.035,
    }),
  );
  stones.name = 'pig-ring-eight-inset-diamonds';
  stones.userData.diamondCount = stoneAngles.length;
  root.add(stones);
  const settings = new THREE.Mesh(merged(settingGeometries), silver);
  settings.name = 'pig-ring-flush-silver-settings';
  root.add(settings);
  root.rotation.x = -0.24;
  root.position.set(0, 0.246 + HAT_RISE, 0.004);
  return root;
}

/** 只移动帽顶；帽檐、红缎带、白绒衬和戒指均留在原位。可直接作用于 clone。 */
export function setPigHatOpen(root: THREE.Object3D, progress: number) {
  const pivot = root.getObjectByName('pig-hat-lid-pivot');
  if (!pivot) return;
  const amount = THREE.MathUtils.clamp(progress, 0, 1);
  pivot.rotation.x = amount === 0 ? 0 : -amount * 1.72;
  const ring = root.getObjectByName('pig-hat-diamond-ring');
  if (ring) ring.visible = amount > 0.025;
  root.userData.pigHatProgress = amount;
  root.updateMatrixWorld(true);
}

export function createPigIceCream(
  options: { coneHeightScale?: number } = {},
): THREE.Group {
  const root = new THREE.Group();
  root.name = 'pig-ice-cream-keepsake';
  root.userData.inspectName = '猪猪冰淇淋';
  root.userData.detailInteraction = 'pig-hat';
  root.userData.hatPivotName = 'pig-hat-lid-pivot';
  root.userData.radialSegments = SEGMENTS;
  root.userData.reference = '用户提供的正面、背面和开帽实拍照片';
  const pink = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    map: textileTexture('#f2c6d2', 41),
    roughness: 0.98,
    sheen: 0.8,
    sheenColor: '#ffe4ed',
    sheenRoughness: 0.9,
  });
  const cream = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: textileTexture('#dbcba8', 60),
    roughness: 0.91,
  });
  const yellow = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: textileTexture('#e2bb62', 89),
    roughness: 0.98,
  });
  const snoutMaterial = new THREE.MeshStandardMaterial({
    color: '#df8fa6',
    roughness: 0.96,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: '#604949',
    roughness: 0.9,
  });
  const white = new THREE.MeshStandardMaterial({
    color: '#faf7ee',
    roughness: 1,
  });
  const red = new THREE.MeshPhysicalMaterial({
    color: '#c82d35',
    roughness: 0.58,
    sheen: 0.8,
    sheenColor: '#ff8c6f',
    side: THREE.DoubleSide,
  });
  const burgundy = new THREE.MeshStandardMaterial({
    color: '#9b4358',
    map: textileTexture('#bd687a', 90),
    roughness: 0.8,
  });
  const add = (
    name: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    parent: THREE.Object3D = root,
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.userData.part = name;
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const cone = add(
    'pig-waffle-cone-soft-shell',
    revolve([
      [0, 0],
      [0.002, 0.0004],
      [0.005, 0.002],
      [0.012, 0.007],
      [0.024, 0.017],
      [0.043, 0.033],
      [0.064, 0.051],
      [0.082, 0.067],
      [0.088, 0.075],
      [0.088, 0.078],
      [0, 0.078],
    ]),
    cream,
  );
  cone.userData.supportFoot = true;
  const waffleLines: THREE.BufferGeometry[] = [];
  for (const direction of [-1, 1])
    for (let j = 0; j < 12; j++) {
      const points: THREE.Vector3[] = [];
      for (let i = 0; i <= 40; i++) {
        const y = 0.005 + (i / 40) * 0.069;
        const radius = y * 1.14 + 0.003;
        const angle = (j / 12) * Math.PI * 2 + direction * (y / 0.074) * 1.75;
        points.push(
          new THREE.Vector3(
            Math.sin(angle) * radius,
            y,
            Math.cos(angle) * radius,
          ),
        );
      }
      waffleLines.push(tube(points, 0.00052, 40));
    }
  add(
    'pig-waffle-cone-diagonal-stitching',
    merged(waffleLines),
    new THREE.MeshStandardMaterial({ color: '#cbb892', roughness: 1 }),
  );

  add(
    'pig-yellow-cute-pig-band',
    revolve([
      [0, 0.073],
      [0.095, 0.073],
      [0.1, 0.075],
      [0.103, 0.078],
      [0.105, 0.084],
      [0.104, 0.092],
      [0.101, 0.097],
      [0.095, 0.099],
      [0, 0.099],
    ]),
    yellow,
  ).scale.z = 0.84;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 1024, 256);
  ctx.fillStyle = '#fff2cd';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '110px "Trebuchet MS", sans-serif';
  ctx.fillText('Cute Pig', 512, 132);
  const lettering = new THREE.CanvasTexture(canvas);
  lettering.colorSpace = THREE.SRGBColorSpace;
  const text = add(
    'pig-cute-pig-embroidered-lettering',
    new THREE.CylinderGeometry(0.1048, 0.1048, 0.019, 64, 1, true, -0.82, 1.64),
    new THREE.MeshStandardMaterial({
      map: lettering,
      transparent: true,
      alphaTest: 0.08,
      roughness: 1,
      depthWrite: false,
    }),
  );
  text.position.y = 0.086;
  text.scale.z = 0.845;
  // 外表是饱满绒团，底缘略有自然不均匀，避免硬球形的塑料感。
  const body = ellipsoid(BODY_RADIUS.x, BODY_RADIUS.y, BODY_RADIUS.z);
  const positions = body.getAttribute('position');
  const surfacePoint = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    plushSurface(surfacePoint.fromBufferAttribute(positions, i));
    positions.setXYZ(i, surfacePoint.x, surfacePoint.y, surfacePoint.z);
  }
  body.computeVertexNormals();
  const bodyNormals = body.getAttribute('normal');
  const bodyNormal = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++)
    if (
      Math.hypot(
        bodyNormals.getX(i),
        bodyNormals.getY(i),
        bodyNormals.getZ(i),
      ) < 0.5
    ) {
      bodyNormal
        .set(
          positions.getX(i) / BODY_RADIUS.x ** 2,
          positions.getY(i) / BODY_RADIUS.y ** 2,
          positions.getZ(i) / BODY_RADIUS.z ** 2,
        )
        .normalize();
      bodyNormals.setXYZ(i, bodyNormal.x, bodyNormal.y, bodyNormal.z);
    }
  const plushBody = add('pig-pink-soft-plush-body', body, pink);
  plushBody.position.y = BODY_CENTER_Y;
  plushBody.userData.softVolume = {
    radius: BODY_RADIUS.toArray(),
    centerY: BODY_CENTER_Y,
  };
  root.userData.plushProportions = {
    width: BODY_RADIUS.x * 2,
    height: BODY_RADIUS.y * 2,
    depth: BODY_RADIUS.z * 2,
  };
  add(
    'pig-soft-silhouette-fibres',
    plushFibres(),
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 1,
      side: THREE.DoubleSide,
    }),
  );
  const ears: THREE.BufferGeometry[] = [];
  const earLining: THREE.BufferGeometry[] = [];
  const earShape = (lining: boolean) => {
    const geometry = ellipsoid(lining ? 0.014 : 0.025, lining ? 0.021 : 0.031, lining ? 0.0014 : 0.014);
    const vertices = geometry.getAttribute('position');
    const oldNormals = geometry.getAttribute('normal').clone();
    for (let i = 0; i < vertices.count; i++) {
      const x = vertices.getX(i), y = vertices.getY(i);
      const t = THREE.MathUtils.clamp((y / 0.031 + 1) / 2, 0, 1);
      const taper = 1.05 - t * 0.54;
      const bend = 0.012 * THREE.MathUtils.smoothstep(t, 0.35, 1);
      let z = vertices.getZ(i) + bend;
      if (lining) z += 0.014 * Math.sqrt(Math.max(0, 1 - (x / 0.025) ** 2 - (y / 0.031) ** 2)) + 0.0005;
      vertices.setXYZ(i, x * taper, y, z);
    }
    geometry.computeVertexNormals();
    const normals = geometry.getAttribute('normal');
    for (let i = 0; i < normals.count; i++)
      if (Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i)) < 0.5)
        normals.setXYZ(i, oldNormals.getX(i), oldNormals.getY(i), oldNormals.getZ(i));
    return geometry;
  };
  for (const side of [-1, 1]) {
    const ear = earShape(false);
    ear.rotateZ(-side * 0.5);
    ear.translate(side * 0.089, 0.204, 0.018);
    ears.push(ear);
    const lining = earShape(true);
    lining.rotateZ(-side * 0.5);
    lining.translate(side * 0.089, 0.204, 0.018);
    earLining.push(lining);
  }
  add('pig-plush-ears', merged(ears), pink);
  add('pig-rosy-ear-lining', merged(earLining), snoutMaterial);
  const front = (x: number, y: number) => {
    const localY = y - BODY_CENTER_Y;
    const z = BODY_RADIUS.z * Math.sqrt(Math.max(0, 1 - (x / BODY_RADIUS.x) ** 2 - (localY / BODY_RADIUS.y) ** 2));
    return plushSurface(new THREE.Vector3(x, localY, z)).add(new THREE.Vector3(0, BODY_CENTER_Y, 0));
  };
  const faceNormal = (x: number, y: number) => {
    const e = 0.0002;
    return new THREE.Vector3(
      -(front(x + e, y).z - front(x - e, y).z) / (2 * e),
      -(front(x, y + e).z - front(x, y - e).z) / (2 * e), 1,
    ).normalize();
  };
  const snoutY = 0.156 + FACE_RISE;
  const snoutCenter = front(0, snoutY).add(new THREE.Vector3(0, 0, -0.0035));
  const snout = add('pig-embroidered-oval-snout', ellipsoid(0.026, 0.017, 0.011), snoutMaterial);
  snout.position.copy(snoutCenter);
  snout.userData.softMuzzleDepth = 0.022;
  const eyes: THREE.BufferGeometry[] = [];
  const highlights: THREE.BufferGeometry[] = [];
  const nostrils: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const x = side * 0.038, y = 0.169 + FACE_RISE;
    const normal = faceNormal(x, y);
    const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    const center = front(x, y).addScaledVector(normal, 0.0014);
    const eye = ellipsoid(0.0108, 0.0105, 0.0036);
    eye.rotateZ(side * 0.24);
    eye.applyQuaternion(rotation).translate(center.x, center.y, center.z);
    eyes.push(eye);
    for (const [gx, gy, rx, ry] of [[-0.0023, 0.0028, 0.0034, 0.0041], [0.0032, -0.0025, 0.0014, 0.0018]]) {
      const gleam = ellipsoid(rx, ry, 0.0007);
      gleam.translate(gx, gy, 0.0035);
      gleam.applyQuaternion(rotation).translate(center.x, center.y, center.z);
      highlights.push(gleam);
    }
    const nostril = ellipsoid(0.0025, 0.004, 0.001);
    nostril.translate(side * 0.007, snoutY - 0.0005, snoutCenter.z + 0.0105);
    nostrils.push(nostril);
  }
  add('pig-dark-embroidered-eyes', merged(eyes), dark);
  add('pig-white-embroidered-eye-glints', merged(highlights), white);
  add('pig-paired-embroidered-nostrils', merged(nostrils), dark);
  const stitches: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 32; i++) {
    const angle = (i / 32) * Math.PI * 2;
    const x = Math.cos(angle) * 0.0247, y = Math.sin(angle) * 0.01615;
    const z = snoutCenter.z + 0.0036;
    stitches.push(tube([
      new THREE.Vector3(x, snoutY + y, z),
      new THREE.Vector3(x * 1.018, snoutY + y * 1.018, z - 0.0005),
    ], 0.00022, 2));
  }
  add('pig-snout-real-embroidery-stitches', merged(stitches), new THREE.MeshStandardMaterial({ color: '#f1b5c4', roughness: 1 }));

  const brim = add(
    'pig-cream-broad-hat-brim',
    revolve([
      [0, 0.205],
      [0.063, 0.205],
      [0.092, 0.206],
      [0.102, 0.208],
      [0.106, 0.211],
      [0.105, 0.214],
      [0.099, 0.216],
      [0.08, 0.214],
      [0.065, 0.211],
      [0, 0.211],
    ]),
    cream,
  );
  brim.scale.z = 0.84;
  add(
    'pig-hat-fixed-burgundy-ribbon',
    revolve([
      [0.053, 0.214],
      [0.061, 0.214],
      [0.0615, 0.218],
      [0.061, 0.2305],
      [0.0595, 0.232],
      [0.053, 0.232],
      [0.053, 0.214],
    ]),
    burgundy,
  );
  const bow = add('pig-red-satin-bow', bowGeometry(), red);
  bow.position.set(0, 0.224, 0.061);
  add(
    'pig-hat-cream-ring-box-rim',
    revolve([
      [0.049, 0.224],
      [0.057, 0.224],
      [0.06, 0.226],
      [0.0604, 0.231],
      [0.0585, 0.234],
      [0.051, 0.234],
      [0.049, 0.231],
      [0.049, 0.224],
    ]),
    cream,
  );
  const cushion = add(
    'pig-white-velvet-ring-cushion',
    ellipsoid(0.049, 0.009, 0.048),
    white,
  );
  cushion.position.y = 0.225;
  const slit = add(
    'pig-ring-cushion-slit',
    ellipsoid(0.019, 0.0008, 0.0014),
    new THREE.MeshStandardMaterial({ color: '#d6d5c8', roughness: 1 }),
  );
  slit.position.set(0, 0.2337, 0.003);
  const ring = createInsetRing();
  root.add(ring);

  const pivot = new THREE.Group();
  pivot.name = 'pig-hat-lid-pivot';
  pivot.position.set(0, HAT_Y, HINGE_Z);
  pivot.userData.pigHatLid = true;
  pivot.userData.inspectAction = 'pig-hat';
  root.add(pivot);
  const domeProfile: [number, number][] = [
    [0.0585, 0],
    [0.059, 0.001],
  ];
  for (let i = 1; i <= 24; i++) {
    const angle = ((i / 24) * Math.PI) / 2;
    domeProfile.push([
      i === 24 ? 0 : 0.059 * Math.cos(angle),
      0.047 * Math.sin(angle) + 0.001,
    ]);
  }
  // 内壁反向回到帽沿，形成有厚度的真实布面罩壳。
  domeProfile.push([0, 0.045]);
  for (let i = 23; i >= 0; i--) {
    const angle = ((i / 24) * Math.PI) / 2;
    domeProfile.push([
      0.0558 * Math.cos(angle),
      0.0435 * Math.sin(angle) + 0.001,
    ]);
  }
  domeProfile.push([0.0585, 0]);
  const dome = add(
    'pig-hat-opening-cream-dome',
    revolve(domeProfile),
    cream,
    pivot,
  );
  dome.userData.inspectAction = 'pig-hat';
  dome.position.z = -HINGE_Z;
  const lining = add(
    'pig-hat-lid-ivory-inner-lining',
    revolve([
      [0.0555, 0.0018],
      [0.052, 0.021],
      [0.043, 0.034],
      [0.026, 0.042],
      [0, 0.044],
    ]),
    white,
    pivot,
  );
  lining.position.z = -HINGE_Z;
  lining.material = white.clone();
  (lining.material as THREE.MeshStandardMaterial).side = THREE.BackSide;
  const hinge = add(
    'pig-hat-flexible-fabric-hinge',
    new THREE.BoxGeometry(0.018, 0.003, 0.01),
    cream,
  );
  hinge.position.set(0, HAT_Y - 0.001, HINGE_Z + 0.001);

  for (const child of root.children) {
    if (
      child.name === 'pig-cream-broad-hat-brim' ||
      child.name === 'pig-hat-fixed-burgundy-ribbon' ||
      child.name === 'pig-red-satin-bow' ||
      child.name === 'pig-hat-cream-ring-box-rim' ||
      child.name === 'pig-white-velvet-ring-cushion' ||
      child.name === 'pig-ring-cushion-slit'
    )
      child.position.y += HAT_RISE;
  }

  // 只拉长甜筒；绒团、刺绣、帽盖和戒指整体抬高，保留各自比例。
  const coneHeightScale = (options.coneHeightScale ?? 1) * 1.15;
  const coneRise = 0.078 * (coneHeightScale - 1);
  for (const child of root.children) {
    if (
      child.name === 'pig-waffle-cone-soft-shell' ||
      child.name === 'pig-waffle-cone-diagonal-stitching'
    )
      child.scale.y *= coneHeightScale;
    else child.position.y += coneRise;
  }
  root.userData.coneHeightScale = coneHeightScale;
  root.userData.coneHeight = 0.078 * coneHeightScale;
  root.userData.hatSeatRadius = 0.05;

  setPigHatOpen(root, 0);
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  root.userData.closedBounds = {
    min: bounds.min.toArray(),
    max: bounds.max.toArray(),
  };
  let triangles = 0;
  let drawCalls = 0;
  root.traverse(item => {
    if (!(item instanceof THREE.Mesh)) return;
    triangles +=
      (item.geometry.index?.count ??
        item.geometry.getAttribute('position').count) / 3;
    drawCalls++;
  });
  root.userData.triangleCount = triangles;
  root.userData.drawCalls = drawCalls;
  return root;
}
