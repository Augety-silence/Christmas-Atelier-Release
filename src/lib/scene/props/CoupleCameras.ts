import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2;
const CIRCLE_SEGMENTS = 96;

type CameraKind = 'sony' | 'fuji';
type CameraSpecification = {
  name: string;
  title: string;
  bodySize: [number, number, number];
  lens: string;
  lensDiameter: number;
  lensLength: number;
  source: string;
  lensSource: string;
};

const specifications: Record<CameraKind, CameraSpecification> = {
  sony: {
    name: 'sony-a7c-ii-keepsake',
    title: 'Sony A7C II',
    bodySize: [0.124, 0.0711, 0.0634],
    lens: 'FE 24–105mm F4 G OSS · SEL24105G',
    lensDiameter: 0.0834,
    lensLength: 0.1133,
    source:
      'https://www.sony.com/electronics/support/e-mount-body-ilce-7-series/ilce-7cm2/specifications',
    lensSource:
      'https://www.sony.co.uk/electronics/camera-lenses/sel24105g/specifications',
  },
  fuji: {
    name: 'fuji-xt50-keepsake',
    title: '富士 X-T50',
    bodySize: [0.1238, 0.084, 0.0488],
    lens: 'XF16–50mmF2.8–4.8 R LM WR',
    lensDiameter: 0.065,
    lensLength: 0.0714,
    source:
      'https://www.fujifilm-x.com/global/products/cameras/x-t50/specifications/',
    lensSource:
      'https://www.fujifilm-x.com/global/products/lenses/xf16-50mmf28-48-r-lm-wr/specifications/',
  },
};

/** 合并同材质的小零件，避免每个拨轮齿和按钮独占绘制。 */
class CameraBuilder {
  private buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  constructor(private root: THREE.Group) {}
  add(geometry: THREE.BufferGeometry, material: THREE.Material) {
    const bucket = this.buckets.get(material) || [];
    bucket.push(geometry);
    this.buckets.set(material, bucket);
  }
  box(
    w: number,
    h: number,
    d: number,
    radius: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
  ) {
    this.add(
      new RoundedBoxGeometry(w, h, d, 2, radius).translate(x, y, z),
      material,
    );
  }
  cylinder(
    radius: number,
    height: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    axis: 'Y' | 'Z' = 'Y',
    segments = CIRCLE_SEGMENTS,
  ) {
    const g = new THREE.CylinderGeometry(radius, radius, height, segments);
    if (axis === 'Z') g.rotateX(Math.PI / 2);
    this.add(g.translate(x, y, z), material);
  }
  ring(
    radius: number,
    tube: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    axis: 'Y' | 'Z' = 'Z',
  ) {
    const g = new THREE.TorusGeometry(radius, tube, 6, CIRCLE_SEGMENTS);
    if (axis === 'Y') g.rotateX(Math.PI / 2);
    this.add(g.translate(x, y, z), material);
  }
  finish() {
    for (const [material, parts] of this.buckets) {
      const geometries = parts.map(g => (g.index ? g.toNonIndexed() : g));
      const merged = mergeGeometries(geometries, false);
      for (const geometry of new Set([...parts, ...geometries]))
        geometry.dispose();
      if (!merged) throw new Error('相机精细构件合并失败');
      const mesh = new THREE.Mesh(merged, material);
      mesh.name = `camera-${material.name}`;
      mesh.castShadow = mesh.receiveShadow = true;
      this.root.add(mesh);
    }
  }
}

let cachedGrainTexture: THREE.Texture | undefined;
let cachedBrushedTexture: THREE.Texture | undefined;
type CameraMaterials = {
  silver: THREE.MeshStandardMaterial; rubber: THREE.MeshStandardMaterial;
  black: THREE.MeshStandardMaterial; chrome: THREE.MeshStandardMaterial;
  red: THREE.MeshStandardMaterial; glass: THREE.MeshPhysicalMaterial;
};
let cachedCameraMaterials: CameraMaterials | undefined;

function grainTexture() {
  if (cachedGrainTexture) return cachedGrainTexture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#757575';
  ctx.fillRect(0, 0, 256, 256);
  let seed = 72619;
  for (let i = 0; i < 14000; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    const x = seed >>> 24;
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    const y = seed >>> 24;
    ctx.fillStyle = i % 3 ? '#939393' : '#454545';
    ctx.fillRect(x, y, 1.3, 1.3);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3.5, 2.5);
  t.anisotropy = 4;
  cachedGrainTexture = t;
  return t;
}

function brushedTexture() {
  if (cachedBrushedTexture) return cachedBrushedTexture;
  // 拉丝高度读R、粗糙度读G；灰度高度不能把缎面金属的粗糙度一同压低。
  const size = 256, pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const offset = (y * size + x) * 4;
    pixels[offset] = 169 + ((y * 47) % 29);
    pixels[offset + 1] = 240 + ((y * 47) % 9);
    pixels[offset + 2] = 128;
    pixels[offset + 3] = 255;
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.name = 'camera-brushed-linear-height-roughness';
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 3);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  cachedBrushedTexture = texture;
  return texture;
}

function cameraMaterials(): CameraMaterials {
  if (cachedCameraMaterials) return cachedCameraMaterials;
  const silver = new THREE.MeshStandardMaterial({
    color: '#aeb5b7',
    metalness: 0.75,
    roughness: 0.43,
    roughnessMap: brushedTexture(),
    bumpMap: brushedTexture(),
    bumpScale: 0.000018,
  });
  silver.name = 'brushed-silver-top-and-controls';
  const rubber = new THREE.MeshStandardMaterial({
    color: '#202221',
    roughness: 0.85,
    bumpMap: grainTexture(),
    bumpScale: 0.00025,
  });
  rubber.name = 'pebbled-black-leather';
  const black = new THREE.MeshStandardMaterial({
    color: '#151a1b',
    metalness: 0.18,
    roughness: 0.4,
  });
  black.name = 'black-metal-barrel';
  const chrome = new THREE.MeshStandardMaterial({
    color: '#a5acae',
    metalness: 0.93,
    roughness: 0.2,
  });
  chrome.name = 'polished-mount-and-hardware';
  const red = new THREE.MeshStandardMaterial({
    color: '#9e2926',
    roughness: 0.48,
  });
  red.name = 'record-and-mount-indices';
  const glass = new THREE.MeshPhysicalMaterial({
    color: '#123944',
    metalness: 0.42,
    roughness: 0.095,
    clearcoat: 1,
    clearcoatRoughness: 0.035,
  });
  glass.name = 'coated-optical-glass';
  cachedCameraMaterials = { silver, rubber, black, chrome, red, glass };
  return cachedCameraMaterials;
}

function label(
  root: THREE.Group,
  text: string,
  w: number,
  h: number,
  x: number,
  y: number,
  z: number,
  options: {
    color?: string;
    background?: string;
    rear?: boolean;
    font?: string;
  } = {},
) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(256, Math.ceil((w / h) * 128));
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  if (options.background) {
    ctx.fillStyle = options.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.fillStyle = options.color || '#e9e9e5';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = options.font || '600 86px Arial, sans-serif';
  ctx.fillText(text, canvas.width / 2, 70, canvas.width * 0.94);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      roughness: 0.52,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  mesh.name = `camera-lettering-${text.replaceAll(' ', '-')}`;
  mesh.position.set(x, y, z);
  if (options.rear) mesh.rotation.y = Math.PI;
  root.add(mesh);
  return mesh;
}

type PanelMark = {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  background?: string;
};

/** 共面的铭文和小标记使用单张透明贴花，不把每个字变成独立 draw call。 */
function panelLettering(
  root: THREE.Group,
  name: string,
  marks: PanelMark[],
  rear = false,
) {
  const width = 0.122;
  const height = 0.07;
  const centerY = 0.035;
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1176;
  const ctx = canvas.getContext('2d')!;
  const px = (x: number) => (x / width + 0.5) * canvas.width;
  const py = (y: number) => (0.5 - (y - centerY) / height) * canvas.height;
  for (const mark of marks) {
    const x = px(rear ? -mark.x : mark.x);
    const y = py(mark.y);
    const w = (mark.width / width) * canvas.width;
    const h = (mark.height / height) * canvas.height;
    if (mark.background) {
      ctx.fillStyle = mark.background;
      ctx.fillRect(x - w / 2, y - h / 2, w, h);
    }
    ctx.fillStyle = mark.color || '#e8eae6';
    ctx.font = `600 ${Math.round(h * 0.91)}px Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(mark.text, x, y, w * 0.97);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const panel = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshStandardMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      roughness: 0.56,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  panel.name = name;
  panel.position.set(0, centerY, rear ? -0.0272 : 0.0187);
  if (rear) panel.rotation.y = Math.PI;
  panel.userData.markings = marks.map(mark => mark.text);
  root.add(panel);
}

/** 真曲线掌托截面与柔和边缘；前端宽、后端贴合机壳，避免长方体手柄。 */
function sculptedGrip(
  builder: CameraBuilder,
  kind: CameraKind,
  material: THREE.Material,
) {
  const shape = new THREE.Shape();
  shape.moveTo(-0.0595, -0.016);
  shape.lineTo(-0.0325, -0.016);
  shape.bezierCurveTo(-0.031, -0.01, -0.0305, 0.008, -0.0315, 0.016);
  const tip = kind === 'sony' ? 0.031 : 0.025;
  shape.bezierCurveTo(-0.0325, tip - 0.002, -0.039, tip + 0.001, -0.046, tip);
  shape.bezierCurveTo(
    -0.055,
    tip - 0.0003,
    -0.0605,
    tip - 0.005,
    -0.061,
    0.012,
  );
  shape.quadraticCurveTo(-0.0615, -0.001, -0.0595, -0.016);
  shape.closePath();
  const height = kind === 'sony' ? 0.046 : 0.039;
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelSegments: 4,
    bevelSize: 0.0008,
    bevelThickness: 0.0008,
    steps: 1,
    curveSegments: 24,
  });
  geometry.rotateX(Math.PI / 2).translate(0, height + 0.003, 0);
  builder.add(geometry, material);
}

/** 机壳接缝、螺钉和接口盖均为静态实体，按现有材质进入合并桶。 */
function bodyPrecisionDetails(
  root: THREE.Group,
  builder: CameraBuilder,
  kind: CameraKind,
  m: ReturnType<typeof cameraMaterials>,
) {
  const width = specifications[kind].bodySize[0];
  const shoulderY = kind === 'sony' ? 0.0497 : 0.0518;
  // 皮革蒙皮与肩壳交界的窄凹缝；前后各一条，留出曲面握柄位置。
  builder.box(
    0.09,
    0.00052,
    0.00042,
    0.00013,
    0.015,
    shoulderY,
    0.0179,
    m.black,
  );
  builder.box(
    0.118,
    0.00052,
    0.00042,
    0.00013,
    0,
    shoulderY + 0.0005,
    -0.0221,
    m.black,
  );
  // 正面接环锁钮与定位螺钉，避开镜头接环光路。
  builder.cylinder(0.0024, 0.0013, -0.024, 0.0205, 0.0182, m.black, 'Z', 32);
  for (const [x, y] of [
    [0.041, 0.009],
    [-0.028, 0.009],
    [0.045, 0.053],
  ]) {
    builder.cylinder(0.00085, 0.00035, x, y, 0.0181, m.chrome, 'Z', 24);
    builder.box(0.0011, 0.00022, 0.00015, 0.00006, x, y, 0.0184, m.black);
  }
  // 右侧机身（正面观看左侧的相反面）包含 USB-C / HDMI / MIC 盖板，闭合缝隙可辨。
  const sideX = width / 2 - 0.0008;
  for (const [y, height] of [
    [0.014, 0.012],
    [0.031, 0.017],
    [0.048, 0.011],
  ]) {
    builder.box(0.0011, height, 0.022, 0.00042, sideX, y, -0.0015, m.black);
    builder.box(
      0.00125,
      height - 0.0012,
      0.0195,
      0.00043,
      sideX + 0.0004,
      y,
      -0.0015,
      m.rubber,
    );
    builder.box(
      0.0014,
      0.003,
      0.0015,
      0.0004,
      sideX + 0.00055,
      y,
      0.0077,
      m.black,
    );
  }
  // LCD 铰链轴和上下轴座连接后屏与机身，而不是浮在背部。
  const hinge = new THREE.CylinderGeometry(0.0013, 0.0013, 0.03, 32);
  builder.add(hinge.translate(0.051, 0.03, -0.024), m.black);
  for (const y of [0.0138, 0.0462])
    builder.box(0.003, 0.0032, 0.004, 0.0006, 0.051, y, -0.0232, m.silver);
  // 后置 AE/AF 锁键及拨轮下的拇指承托；富士另外有短杆式对焦摇杆。
  builder.cylinder(0.0026, 0.0011, -0.026, 0.059, -0.0255, m.black, 'Z', 32);
  builder.cylinder(0.0026, 0.0011, 0.028, 0.059, -0.0255, m.black, 'Z', 32);
  if (kind === 'fuji') {
    builder.cylinder(0.0031, 0.0011, -0.047, 0.042, -0.026, m.black, 'Z', 32);
    builder.cylinder(0.0018, 0.0021, -0.047, 0.042, -0.0275, m.rubber, 'Z', 32);
    for (let j = 0; j < 5; j++)
      builder.add(
        new THREE.BoxGeometry(0.012, 0.00055, 0.0006).translate(
          -0.049,
          0.055 + j * 0.0012,
          -0.0268,
        ),
        m.rubber,
      );
  }
  // 顶部麦克风孔以窄实体暗孔排列，不为每个孔新增材质或 draw call。
  for (const x of [-0.009, -0.007, -0.005, 0.022, 0.024, 0.026])
    builder.box(0.00055, 0.0004, 0.0023, 0.00018, x, 0.0662, 0.0055, m.black);
  root.userData.bodyDetailFeatures = [
    'sculpted-bezier-palm-grip',
    'brushed-top-shell',
    'body-panel-seams',
    'recessed-screw-heads',
    'closed-usb-hdmi-mic-covers',
    'lcd-hinge-axis',
    'ae-af-lock-controls',
    ...(kind === 'fuji' ? ['focus-joystick'] : []),
  ];
  root.userData.referenceViews =
    kind === 'sony'
      ? 'https://helpguide.sony.net/ilc/2360/v1/en/contents/231h_names_of_parts_ilc2360_ilc2370_front.html'
      : 'https://fujifilm-dsc.com/en/manual/x-t50/about_this_camera/parts/';
}

function knurledDial(
  builder: CameraBuilder,
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  material: THREE.Material,
  teeth = 64,
) {
  builder.cylinder(radius, height, x, y, z, material);
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * TAU;
    const g = new THREE.BoxGeometry(0.00065, height * 0.78, 0.00085);
    g.rotateY(a).translate(
      x + Math.sin(a) * radius,
      y,
      z + Math.cos(a) * radius,
    );
    builder.add(g, material);
  }
}

function dialFace(
  root: THREE.Group,
  x: number,
  y: number,
  z: number,
  radius: number,
  labels: string[],
  kind: CameraKind,
) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = kind === 'sony' ? '#161919' : '#bcc1bf';
  ctx.beginPath();
  ctx.arc(256, 256, 253, 0, TAU);
  ctx.fill();
  ctx.fillStyle = kind === 'sony' ? '#e2e6e3' : '#252d2d';
  ctx.font = '600 36px Arial';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  labels.forEach((text, i) => {
    const a = (i / labels.length) * TAU - Math.PI / 2;
    ctx.save();
    ctx.translate(256 + Math.cos(a) * 171, 256 + Math.sin(a) * 171);
    ctx.rotate(a + Math.PI / 2);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  });
  ctx.fillStyle = '#e4e5e1';
  ctx.fillRect(250, 15, 12, 36);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.95, 64),
    new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.45,
      metalness: 0.2,
    }),
  );
  face.name = 'camera-engraved-dial-face';
  face.rotation.x = -Math.PI / 2;
  face.position.set(x, y, z);
  root.add(face);
}

function lensLettering(
  root: THREE.Group,
  upper: string,
  lower: string,
  x: number,
  y: number,
  z: number,
  radius: number,
) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#d8dad7';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '500 28px Arial';
  const curved = (
    text: string,
    start: number,
    sweep: number,
    reverse: boolean,
  ) => {
    [...text].forEach((letter, i) => {
      const a = start + (i / Math.max(1, text.length - 1)) * sweep;
      ctx.save();
      ctx.translate(512 + Math.cos(a) * 416, 512 + Math.sin(a) * 416);
      ctx.rotate(a + Math.PI / 2 + (reverse ? Math.PI : 0));
      ctx.fillText(letter, 0, 0);
      ctx.restore();
    });
  };
  curved(upper, -Math.PI * 0.83, Math.PI * 0.66, false);
  curved(lower, Math.PI * 0.83, -Math.PI * 0.66, true);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  const mark = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshStandardMaterial({
      map: t,
      transparent: true,
      depthWrite: false,
      roughness: 0.5,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  mark.name = 'camera-annular-front-lens-lettering';
  mark.position.set(x, y, z);
  root.add(mark);
}

function lensProfile(kind: CameraKind, r: number, length: number) {
  const rows =
    kind === 'sony'
      ? [
          [r * 0.68, 0],
          [r * 0.79, 0.009],
          [r * 0.96, 0.019],
          [r, 0.025],
          [r, 0.058],
          [r * 0.97, 0.06],
          [r * 0.97, 0.099],
          [r * 0.96, 0.103],
          [r * 0.96, length],
          [r * 0.84, length],
          [r * 0.84, length - 0.004],
          [r * 0.81, length - 0.007],
        ]
      : [
          [r * 0.76, 0],
          [r * 0.9, 0.003],
          [r * 0.95, 0.009],
          [r * 0.95, 0.022],
          [r, 0.024],
          [r, 0.051],
          [r * 0.96, 0.053],
          [r * 0.96, length - 0.003],
          [r * 0.91, length],
          [r * 0.77, length],
          [r * 0.77, length - 0.004],
        ];
  return new THREE.LatheGeometry(
    rows.map(([radius, z]) => new THREE.Vector2(radius, z)),
    CIRCLE_SEGMENTS,
  ).rotateX(Math.PI / 2);
}

/** 原厂 ALC-SH152 花瓣罩；封闭的薄壁、光顺弧线和内消光面。 */
function petalHoodGeometry() {
  const positions: number[] = [];
  const indices: number[] = [];
  const uvs: number[] = [];
  const sections = [
    [0.0411, 0],
    [0.0435, 0.32],
    [0.0474, 0.88],
    [0.0485, 1],
    [0.0471, 1],
    [0.046, 0.88],
    [0.0421, 0.32],
    [0.0397, 0],
  ];
  for (const [radius, fraction] of sections) {
    for (let i = 0; i < CIRCLE_SEGMENTS; i++) {
      const a = (i / CIRCLE_SEGMENTS) * TAU;
      const reach = 0.021 + 0.008 * Math.cos(a * 2) + 0.007 * Math.cos(a * 4);
      positions.push(
        radius * Math.sin(a),
        radius * Math.cos(a),
        reach * fraction,
      );
      uvs.push(i / CIRCLE_SEGMENTS, fraction);
    }
  }
  for (let row = 0; row < sections.length; row++)
    for (let i = 0; i < CIRCLE_SEGMENTS; i++) {
      const next = (i + 1) % CIRCLE_SEGMENTS;
      const upper = (row + 1) % sections.length;
      const a = row * CIRCLE_SEGMENTS + i;
      const b = row * CIRCLE_SEGMENTS + next;
      const c = upper * CIRCLE_SEGMENTS + i;
      const d = upper * CIRCLE_SEGMENTS + next;
      indices.push(a, c, b, b, c, d);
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

function buildLens(
  root: THREE.Group,
  builder: CameraBuilder,
  kind: CameraKind,
  m: ReturnType<typeof cameraMaterials>,
) {
  const specification = specifications[kind];
  const x = kind === 'sony' ? 0.0085 : 0.006;
  const y = kind === 'sony' ? 0.0345 : 0.0357;
  const z = kind === 'sony' ? 0.0205 : 0.0228;
  const radius = specification.lensDiameter / 2;
  const length = specification.lensLength;
  // 接环颈贯穿机身前壁与金属卡口，避免侧看时镜头与机身之间留空气缝。
  const bodyFront = kind === 'sony' ? 0.0175 : 0.0167;
  const mountBack = z - 0.0015;
  builder.cylinder(
    0.0265,
    mountBack - bodyFront + 0.0008,
    x,
    y,
    (bodyFront + mountBack) / 2,
    m.black,
    'Z',
  );
  builder.cylinder(0.0268, 0.003, x, y, z, m.chrome, 'Z');
  const lensRoot = new THREE.Group();
  lensRoot.name =
    kind === 'sony'
      ? 'sony-fe-24-105-g-oss-standard-zoom'
      : 'fuji-xf16-50-standard-zoom';
  lensRoot.position.set(x, y, z);
  lensRoot.userData.lens = specification.lens;
  lensRoot.userData.externalDimensions = {
    diameter: specification.lensDiameter,
    length,
  };
  const body = new THREE.Mesh(lensProfile(kind, radius, length), m.black);
  body.name = 'camera-continuous-stepped-lens-barrel';
  body.castShadow = body.receiveShadow = true;
  lensRoot.add(body);
  root.add(lensRoot);
  const grooves =
    kind === 'sony'
      ? [
          { start: 0.026, end: 0.057, r: radius + 0.0002, n: 104 },
          { start: 0.071, end: 0.097, r: radius * 0.97 + 0.0002, n: 96 },
        ]
      : [
          { start: 0.011, end: 0.019, r: radius * 0.95 + 0.0002, n: 80 },
          { start: 0.028, end: 0.049, r: radius + 0.0002, n: 104 },
          { start: 0.058, end: 0.067, r: radius * 0.96 + 0.0002, n: 80 },
        ];
  for (const groove of grooves) {
    for (let i = 0; i < groove.n; i++) {
      const angle = (i / groove.n) * TAU;
      const g = new THREE.BoxGeometry(
        0.0005,
        0.00038,
        groove.end - groove.start,
      );
      g.rotateZ(angle).translate(
        x + Math.sin(angle) * groove.r,
        y + Math.cos(angle) * groove.r,
        z + (groove.start + groove.end) / 2,
      );
      builder.add(g, m.rubber);
    }
  }
  builder.ring(
    radius * (kind === 'sony' ? 0.96 : 0.91),
    0.00032,
    x,
    y,
    z + length - 0.0004,
    m.black,
  );
  builder.ring(
    radius * (kind === 'sony' ? 0.88 : 0.73),
    0.00036,
    x,
    y,
    z + length - 0.0032,
    m.chrome,
  );
  builder.ring(
    radius * (kind === 'sony' ? 0.82 : 0.635),
    0.0003,
    x,
    y,
    z + length - 0.0065,
    m.black,
  );
  builder.cylinder(
    radius * 0.59,
    0.0008,
    x,
    y,
    z + length - 0.0068,
    m.black,
    'Z',
  );
  const optical = new THREE.Mesh(
    new THREE.SphereGeometry(
      radius * (kind === 'sony' ? 0.815 : 0.575),
      64,
      24,
    ).scale(1, 1, 0.095),
    m.glass,
  );
  optical.name = 'camera-recessed-coated-front-element';
  optical.position.set(0, 0, length - 0.0064);
  lensRoot.add(optical);
  if (kind === 'fuji') {
    // 前镜片与镜筒内缘之间有实体遮光环，避免直接看到深处镀铬卡口。
    const inner = radius * 0.57;
    const outer = radius * 0.788;
    const baffleProfile = [
      new THREE.Vector2(inner, length - 0.0072),
      new THREE.Vector2(outer, length - 0.0072),
      new THREE.Vector2(outer, length - 0.0048),
      new THREE.Vector2(inner, length - 0.0048),
      new THREE.Vector2(inner, length - 0.0072),
    ];
    const baffle = new THREE.Mesh(
      new THREE.LatheGeometry(baffleProfile, CIRCLE_SEGMENTS).rotateX(
        Math.PI / 2,
      ),
      m.black,
    );
    baffle.name = 'camera-front-element-annular-light-baffle';
    baffle.castShadow = baffle.receiveShadow = true;
    lensRoot.add(baffle);
  }
  // 细薄的偏色镀膜环和轻反射来自镜片几何与材质，不增加场景光源。
  const coat = new THREE.MeshStandardMaterial({
    color: '#34607b',
    emissive: '#154455',
    emissiveIntensity: 0.09,
    metalness: 0.5,
    roughness: 0.22,
  });
  coat.name = 'blue-violet-lens-coating';
  builder.ring(radius * 0.49, 0.0003, x, y, z + length - 0.0047, coat);
  lensLettering(
    root,
    kind === 'sony' ? 'SONY FE 4 / 24-105 G OSS' : 'FUJINON ASPHERICAL LENS',
    kind === 'sony' ? 'Ø77' : 'SUPER EBC XF 16-50 1:2.8-4.8 R LM WR Ø58',
    x,
    y,
    z + length + 0.00015,
    radius * (kind === 'sony' ? 0.98 : 1),
  );
  if (kind === 'sony') {
    const hoodMaterial = new THREE.MeshStandardMaterial({
      color: '#131617',
      roughness: 0.91,
    });
    const hood = new THREE.Mesh(petalHoodGeometry(), hoodMaterial);
    hood.name = 'sony-alc-sh152-petal-lens-hood';
    hood.position.z = length - 0.003;
    hood.castShadow = hood.receiveShadow = true;
    hood.userData.accessory = 'ALC-SH152';
    hood.userData.shape = 'smooth-four-petal-closed-shell';
    lensRoot.add(hood);
    root.userData.hoodFront = z + length + 0.033;
    const g = label(
      root,
      'G',
      0.0085,
      0.0085,
      x + 0.0403,
      y + 0.005,
      z + 0.064,
      {
        color: '#e1e3df',
        background: '#222727',
        font: '700 96px Arial',
      },
    );
    g.name = 'sony-g-lens-badge';
    g.rotation.y = Math.PI / 2;
    const scale = label(
      root,
      '24   35   50   70   105',
      0.048,
      0.0046,
      x,
      y + 0.041,
      z + 0.062,
      {
        color: '#e5e5df',
        font: '600 72px Arial',
      },
    );
    scale.name = 'sony-zoom-focal-length-scale';
    scale.rotation.x = -Math.PI / 2;
    const title = label(
      root,
      'FE 4 / 24-105 G OSS',
      0.034,
      0.0045,
      x,
      y + 0.0404,
      z + 0.019,
      {
        color: '#e8e8e1',
        font: '600 70px Arial',
      },
    );
    title.rotation.x = -Math.PI / 2;
    // 左侧 AF/MF 与 OSS 滑钮和对焦保持按钮不额外增加绘制调用。
    builder.box(
      0.0018,
      0.017,
      0.023,
      0.001,
      x + 0.0394,
      y - 0.006,
      z + 0.052,
      m.black,
    );
    for (const switchZ of [0.046, 0.058])
      builder.box(
        0.0024,
        0.006,
        0.0042,
        0.0007,
        x + 0.041,
        y - 0.005,
        z + switchZ,
        m.rubber,
      );
    const focusHold = new THREE.CylinderGeometry(0.0041, 0.0041, 0.002, 48);
    focusHold.rotateZ(Math.PI / 2).translate(x + 0.0405, y + 0.004, z + 0.068);
    builder.add(focusHold, m.rubber);
  }
  builder.cylinder(
    0.00105,
    0.0006,
    x - 0.0205,
    y + 0.02,
    z - 0.001,
    m.red,
    'Z',
    24,
  );
  root.userData.lensCenter = [x, y, z];
  root.userData.lensFront = z + length;
}

function rearScreen(
  root: THREE.Group,
  builder: CameraBuilder,
  kind: CameraKind,
  m: ReturnType<typeof cameraMaterials>,
) {
  const z = kind === 'sony' ? -0.0234 : -0.0234;
  const x = 0.008;
  const w = kind === 'sony' ? 0.08 : 0.078;
  builder.box(w + 0.007, 0.0508, 0.0048, 0.0023, x, 0.0302, z, m.black);
  builder.box(w, 0.0455, 0.001, 0.0013, x, 0.0302, z - 0.0028, m.glass);
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 600;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#131d24';
  ctx.fillRect(0, 0, 960, 600);
  const grad = ctx.createLinearGradient(0, 60, 0, 570);
  grad.addColorStop(0, '#122534');
  grad.addColorStop(0.6, '#416263');
  grad.addColorStop(1, '#b5a083');
  ctx.fillStyle = grad;
  ctx.fillRect(12, 54, 936, 492);
  ctx.fillStyle = '#293e3f';
  ctx.beginPath();
  ctx.moveTo(0, 460);
  ctx.lineTo(210, 190);
  ctx.lineTo(380, 395);
  ctx.lineTo(645, 270);
  ctx.lineTo(960, 468);
  ctx.lineTo(960, 560);
  ctx.lineTo(0, 560);
  ctx.fill();
  ctx.strokeStyle = '#d4ddd8';
  ctx.lineWidth = 2;
  ctx.strokeRect(432, 235, 96, 92);
  ctx.fillStyle = '#e5e7df';
  ctx.font = '26px Arial';
  ctx.fillText('M  1/125  F4.0  ISO 400', 30, 37);
  ctx.fillText(
    kind === 'sony' ? 'RAW   33M' : 'RAW   40M  CLASSIC CHROME',
    30,
    585,
  );
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(w - 0.001, 0.044),
    new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.22,
      emissiveMap: texture,
      emissive: '#acb9b9',
      emissiveIntensity: 0.1,
    }),
  );
  screen.name = 'camera-articulating-rear-lcd';
  screen.position.set(x, 0.0302, z - 0.0034);
  screen.rotation.y = Math.PI;
  root.add(screen);
  const buttonX = -0.047;
  for (const [i, y] of [0.013, 0.024, 0.05, 0.06].entries()) {
    builder.cylinder(
      i === 1 ? 0.0055 : 0.002,
      0.0013,
      buttonX,
      y,
      z - 0.0018,
      m.black,
      'Z',
      48,
    );
  }
  for (const [i, angle] of [
    0,
    Math.PI / 2,
    Math.PI,
    (3 * Math.PI) / 2,
  ].entries()) {
    builder.box(
      0.0025,
      0.001,
      0.0004,
      0.00015,
      buttonX + Math.sin(angle) * 0.004,
      0.024 + Math.cos(angle) * 0.004,
      z - 0.0026,
      m.chrome,
    );
  }
  panelLettering(
    root,
    'camera-rear-control-lettering-atlas',
    [
      { text: 'MENU', x: -0.046, y: 0.06, width: 0.009, height: 0.0028 },
      { text: 'DISP', x: -0.046, y: 0.035, width: 0.006, height: 0.002 },
      {
        text: kind === 'sony' ? 'AF-ON' : 'AF-L',
        x: -0.026,
        y: 0.063,
        width: 0.01,
        height: 0.002,
      },
      {
        text: kind === 'sony' ? 'C1' : 'AE-L',
        x: 0.028,
        y: 0.063,
        width: 0.008,
        height: 0.002,
      },
      { text: 'Fn', x: -0.047, y: 0.046, width: 0.004, height: 0.002 },
      { text: '▶', x: -0.047, y: 0.009, width: 0.003, height: 0.002 },
      ...(kind === 'fuji'
        ? [
            {
              text: 'FUJIFILM',
              x: -0.004,
              y: 0.0066,
              width: 0.02,
              height: 0.003,
            },
          ]
        : []),
    ],
    true,
  );
  builder.box(0.002, 0.038, 0.004, 0.001, 0.053, 0.031, z - 0.0007, m.silver);
}

function strapLugs(
  builder: CameraBuilder,
  kind: CameraKind,
  m: ReturnType<typeof cameraMaterials>,
) {
  const w = specifications[kind].bodySize[0];
  for (const side of [-1, 1]) {
    builder.box(
      0.0025,
      0.007,
      0.009,
      0.001,
      side * (w / 2 - 0.002),
      0.055,
      0.005,
      m.chrome,
    );
    const ring = new THREE.TorusGeometry(0.0036, 0.00065, 6, 48);
    ring.rotateY(Math.PI / 2).translate(side * (w / 2 + 0.0012), 0.052, 0.005);
    builder.add(ring, m.chrome);
  }
}

function buildSony(
  root: THREE.Group,
  builder: CameraBuilder,
  m: ReturnType<typeof cameraMaterials>,
) {
  builder.box(0.124, 0.049, 0.039, 0.0065, 0, 0.026, -0.002, m.rubber);
  builder.box(0.123, 0.017, 0.0395, 0.0045, 0, 0.0577, -0.0021, m.silver);
  builder.box(0.124, 0.0044, 0.039, 0.0019, 0, 0.0022, -0.002, m.black);
  // 大手柄向机身前方鼓出，右手食指凹位和银色肩部保留圆滑连续感。
  sculptedGrip(builder, 'sony', m.rubber);
  builder.box(0.03, 0.009, 0.048, 0.0035, -0.045, 0.059, 0.0064, m.silver);
  builder.box(0.012, 0.02, 0.005, 0.002, -0.05, 0.042, 0.0301, m.rubber);
  // 无中央军舰部的旁轴式平顶；取景器位于机背左上。
  builder.box(0.0225, 0.016, 0.018, 0.0032, 0.0465, 0.059, -0.0243, m.black);
  builder.box(0.0145, 0.0085, 0.002, 0.0018, 0.0465, 0.0593, -0.0333, m.glass);
  builder.box(0.018, 0.0023, 0.021, 0.0005, 0.012, 0.0665, -0.004, m.black);
  for (const x of [0.005, 0.019])
    builder.box(0.0012, 0.0022, 0.018, 0.0002, x, 0.0679, -0.004, m.chrome);
  for (const [x, z, radius, y, h] of [
    [-0.02, -0.006, 0.0105, 0.067, 0.005],
    [-0.047, -0.012, 0.0081, 0.0679, 0.0064],
  ])
    knurledDial(builder, x, y, z, radius, h, m.silver, 64);
  dialFace(
    root,
    -0.02,
    0.0697,
    -0.006,
    0.0102,
    ['P', 'A', 'S', 'M', '1', '2', '3', 'AUTO'],
    'fuji',
  );
  dialFace(root, -0.047, 0.07115, -0.012, 0.0078, [''], 'fuji');
  builder.cylinder(0.0058, 0.0027, -0.047, 0.0662, 0.019, m.black);
  builder.cylinder(0.004, 0.0013, -0.047, 0.0682, 0.019, m.chrome);
  builder.cylinder(0.0022, 0.0015, -0.028, 0.067, 0.0205, m.black);
  builder.cylinder(0.001, 0.0006, -0.028, 0.068, 0.0205, m.red, 'Y', 24);
  builder.box(0.009, 0.0034, 0.0027, 0.001, -0.034, 0.0515, 0.0318, m.black);
  // 银色顶板上三个标志分别保留官方字形比例与站位。
  panelLettering(root, 'sony-front-body-lettering-atlas', [
    { text: 'SONY', x: -0.02, y: 0.0575, width: 0.0206, height: 0.0058 },
    { text: 'α', x: 0.049, y: 0.0575, width: 0.009, height: 0.0067 },
    {
      text: '7C',
      x: 0.048,
      y: 0.0485,
      width: 0.01,
      height: 0.0045,
      background: '#151a1a',
    },
    {
      text: 'E-mount',
      x: 0.046,
      y: 0.025,
      width: 0.013,
      height: 0.002,
      color: '#b1b5b1',
    },
  ]);
  const topMark = label(root, 'α7C II', 0.0148, 0.0041, 0.045, 0.06635, 0.007, {
    color: '#333a38',
    font: '600 83px Arial',
  });
  topMark.rotation.x = -Math.PI / 2;
  builder.cylinder(0.00125, 0.0004, 0.05, 0.0375, 0.0182, m.red, 'Z', 24);
  const orange = new THREE.MeshStandardMaterial({
    color: '#b94e21',
    metalness: 0.48,
    roughness: 0.35,
  });
  orange.name = 'sony-orange-mount-border';
  builder.ring(0.0302, 0.0004, 0.0085, 0.0345, 0.02, orange);
  builder.box(0.018, 0.037, 0.004, 0.005, -0.052, 0.0305, -0.0241, m.rubber);
}

function buildFuji(
  root: THREE.Group,
  builder: CameraBuilder,
  m: ReturnType<typeof cameraMaterials>,
) {
  builder.box(0.1238, 0.052, 0.036, 0.007, 0, 0.0273, -0.0013, m.rubber);
  builder.box(0.1225, 0.0125, 0.0368, 0.0054, 0, 0.0585, -0.0012, m.silver);
  builder.box(0.1235, 0.005, 0.0368, 0.0022, 0, 0.0025, -0.0012, m.silver);
  sculptedGrip(builder, 'fuji', m.rubber);
  builder.box(0.025, 0.014, 0.013, 0.005, -0.0465, 0.038, 0.0195, m.rubber);
  // 圆肩和微斜军舰部，而不是在相机顶堆一个矩形盒。
  const shoulder = new THREE.Shape();
  shoulder.moveTo(-0.026, 0.063);
  shoulder.bezierCurveTo(-0.026, 0.071, -0.018, 0.073, -0.014, 0.078);
  shoulder.quadraticCurveTo(-0.012, 0.0825, -0.008, 0.083);
  shoulder.lineTo(0.014, 0.083);
  shoulder.quadraticCurveTo(0.018, 0.0825, 0.02, 0.078);
  shoulder.bezierCurveTo(0.024, 0.073, 0.03, 0.071, 0.03, 0.063);
  shoulder.closePath();
  const shoulderGeometry = new THREE.ExtrudeGeometry(shoulder, {
    depth: 0.028,
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize: 0.0008,
    bevelThickness: 0.0008,
    curveSegments: 32,
  });
  shoulderGeometry.translate(0, 0, -0.0173);
  builder.add(shoulderGeometry, m.silver);
  // 按本轮纪念物布局，机背观察的左侧为 +X；眼杯贴合肩壳，中央保留闪光灯。
  const viewfinderX = 0.0438;
  const viewfinderY = 0.068;
  builder.box(
    0.025,
    0.019,
    0.012,
    0.004,
    viewfinderX,
    viewfinderY - 0.0005,
    -0.0215,
    m.black,
  );
  const eyecup = new THREE.Mesh(
    new THREE.TorusGeometry(0.0088, 0.00155, 10, CIRCLE_SEGMENTS),
    m.rubber,
  );
  eyecup.name = 'fuji-left-round-evf-eyecup';
  eyecup.position.set(viewfinderX, viewfinderY, -0.0273);
  root.add(eyecup);
  const evfGlass = new THREE.Mesh(
    new THREE.CircleGeometry(0.0069, CIRCLE_SEGMENTS),
    m.glass,
  );
  evfGlass.name = 'fuji-left-electronic-viewfinder';
  evfGlass.position.set(viewfinderX, viewfinderY, -0.029);
  evfGlass.rotation.y = Math.PI;
  root.add(evfGlass);
  const flash = new THREE.Mesh(
    new RoundedBoxGeometry(0.034, 0.002, 0.01, 2, 0.0007),
    m.silver,
  );
  flash.name = 'fuji-top-integrated-pop-up-flash-lid';
  flash.position.set(0.0035, 0.0833, 0.0076);
  flash.userData.state = 'closed';
  root.add(flash);
  root.userData.viewfinder = {
    position: 'rear-left',
    type: 'circular-EVF',
    layoutReference: '用户指定的左侧取景器与中央闪光灯布局',
    partsSource:
      'https://fujifilm-dsc.com/en/manual/x-t50/about_this_camera/parts/',
  };
  root.userData.flash = {
    position: 'top-center',
    type: 'integrated-pop-up',
    state: 'closed',
  };
  builder.box(0.022, 0.002, 0.0135, 0.0006, 0.004, 0.0839, -0.0045, m.black);
  for (const x of [-0.0045, 0.0125])
    builder.box(0.0013, 0.002, 0.013, 0.0002, x, 0.0843, -0.0045, m.chrome);
  // 左侧胶片模拟拨盘，右侧快门速度、曝光补偿与快门按钮。
  knurledDial(builder, 0.041, 0.0677, -0.003, 0.012, 0.0067, m.silver, 64);
  dialFace(
    root,
    0.041,
    0.0712,
    -0.003,
    0.0117,
    ['C', 'FS1', 'FS2', 'FS3', 'STD', 'V', 'AST', 'CC', 'NC', 'RE'],
    'fuji',
  );
  knurledDial(builder, -0.026, 0.068, -0.001, 0.0108, 0.0072, m.silver, 64);
  dialFace(
    root,
    -0.026,
    0.0717,
    -0.001,
    0.0104,
    [
      'A',
      '4000',
      '2000',
      '1000',
      '500',
      '250',
      '125',
      '60',
      '30',
      '15',
      'B',
      'T',
    ],
    'fuji',
  );
  knurledDial(builder, -0.05, 0.0675, -0.009, 0.008, 0.006, m.silver, 48);
  dialFace(
    root,
    -0.05,
    0.0707,
    -0.009,
    0.0077,
    ['C', '0', '1', '2', '3', '-3', '-2', '-1'],
    'fuji',
  );
  builder.cylinder(0.005, 0.0025, -0.049, 0.065, 0.017, m.black);
  builder.cylinder(0.0034, 0.0014, -0.049, 0.067, 0.017, m.chrome);
  builder.ring(0.00105, 0.0002, -0.049, 0.06775, 0.017, m.black, 'Y');
  builder.box(0.009, 0.0032, 0.0025, 0.0012, -0.045, 0.048, 0.0257, m.black);
  label(root, 'FUJIFILM', 0.032, 0.0053, 0.003, 0.0734, 0.0125, {
    color: '#242c2a',
    font: '700 81px Arial',
  });
  label(root, 'X-T50', 0.0148, 0.0039, 0.046, 0.058, 0.0176, {
    color: '#252e2b',
    font: '600 82px Arial',
  });
  builder.cylinder(0.0011, 0.0004, 0.047, 0.045, 0.0177, m.black, 'Z', 24);
  builder.cylinder(0.0063, 0.002, 0.046, 0.0168, 0.0186, m.black, 'Z');
  builder.box(0.0012, 0.0078, 0.0012, 0.0005, 0.046, 0.0168, 0.02, m.chrome);
  label(root, 'S C M', 0.012, 0.0022, 0.046, 0.0235, 0.02, {
    color: '#d7dbd7',
  });
  const gold = new THREE.MeshStandardMaterial({
    color: '#ae9b3f',
    metalness: 0.55,
    roughness: 0.35,
  });
  gold.name = 'fuji-front-yellow-function-button';
  builder.cylinder(0.0021, 0.0007, -0.0215, 0.057, 0.0178, gold, 'Z', 32);
}

function createCamera(kind: CameraKind) {
  const specification = specifications[kind];
  const root = new THREE.Group();
  root.name = specification.name;
  root.userData.inspectName = specification.title;
  root.userData.inspectable = true;
  root.userData.frontAxis = '+Z';
  root.userData.specification = specification;
  root.userData.radialSegments = CIRCLE_SEGMENTS;
  const m = cameraMaterials();
  const builder = new CameraBuilder(root);
  if (kind === 'sony') buildSony(root, builder, m);
  else buildFuji(root, builder, m);
  bodyPrecisionDetails(root, builder, kind, m);
  buildLens(root, builder, kind, m);
  rearScreen(root, builder, kind, m);
  strapLugs(builder, kind, m);
  // 标准1/4英寸脚架孔、底部电池盖与小橡胶接触边。
  builder.cylinder(0.00155, 0.0005, 0.01, 0.00055, 0, m.black);
  builder.ring(0.00175, 0.00024, 0.01, 0.0004, 0, m.chrome, 'Y');
  builder.box(0.023, 0.0004, 0.02, 0.0018, -0.041, 0.0004, 0.005, m.black);
  builder.finish();
  root.updateMatrixWorld(true);
  const original = new THREE.Box3().setFromObject(root);
  // 镜头不低于底面，相机通过自身底框落在玻璃层板上。
  for (const child of root.children) child.position.y -= original.min.y;
  root.userData.lensCenter[1] -= original.min.y;
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  root.userData.dimensions = bounds.getSize(new THREE.Vector3()).toArray();
  root.userData.bounds = {
    min: bounds.min.toArray(),
    max: bounds.max.toArray(),
  };
  let triangles = 0;
  let meshCount = 0;
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    meshCount++;
    triangles +=
      (o.geometry.index?.count ?? o.geometry.getAttribute('position').count) /
      3;
  });
  root.userData.triangleCount = triangles;
  root.userData.meshCount = meshCount;
  return root;
}

export function createSonyA7CII(): THREE.Group {
  return createCamera('sony');
}

export function createFujiXT50(): THREE.Group {
  return createCamera('fuji');
}
