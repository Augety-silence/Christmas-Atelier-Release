import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const WIDTH = 0.077;
const HEIGHT = 0.1615;
const DEPTH = 0.0138;
const FACE_Z = 0.00535;
const LEGEND_Z = 0.00685;
const DISPLAY_TEXT = 'xr + zjr = 520';
const OFFICIAL_URL =
  'https://www.casio.com.cn/scientific-calculators/product.FX-82ESPLUSA-2-WE/';

type Key = {
  name: string;
  label: string;
  shift?: string;
  alpha?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  family: 'function' | 'number' | 'lime' | 'control';
  shape?: 'circle' | 'replay';
  turn?: number;
};

function roundedRect(width: number, height: number, radius: number) {
  const x = width / 2;
  const y = height / 2;
  const r = Math.min(radius, x, y);
  const k = 0.552284749831;
  const shape = new THREE.Shape();
  shape.moveTo(-x + r, -y);
  shape.lineTo(x - r, -y);
  shape.bezierCurveTo(x - r + r * k, -y, x, -y + r - r * k, x, -y + r);
  shape.lineTo(x, y - r);
  shape.bezierCurveTo(x, y - r + r * k, x - r + r * k, y, x - r, y);
  shape.lineTo(-x + r, y);
  shape.bezierCurveTo(-x + r - r * k, y, -x, y - r + r * k, -x, y - r);
  shape.lineTo(-x, -y + r);
  shape.bezierCurveTo(-x, -y + r - r * k, -x + r - r * k, -y, -x + r, -y);
  shape.closePath();
  return shape;
}

function merged(parts: THREE.BufferGeometry[]) {
  const input = parts.map(part => (part.index ? part.toNonIndexed() : part));
  const geometry = mergeGeometries(input, false)!;
  for (const part of new Set([...parts, ...input])) part.dispose();
  return geometry;
}

function texturedFace(width: number, height: number, radius: number) {
  const geometry = new THREE.ShapeGeometry(
    roundedRect(width, height, radius),
    24,
  );
  const positions = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < positions.count; i++)
    uv.setXY(
      i,
      positions.getX(i) / width + 0.5,
      positions.getY(i) / height + 0.5,
    );
  return geometry;
}

function capGeometry(key: Key) {
  let geometry: THREE.BufferGeometry;
  if (key.shape === 'circle') {
    geometry = new THREE.CylinderGeometry(
      key.width / 2,
      key.width / 2,
      0.00145,
      36,
      1,
      false,
    );
    geometry.rotateX(Math.PI / 2);
    geometry.translate(0, 0, FACE_Z + 0.000725);
  } else {
    let shape = roundedRect(key.width - 0.00054, key.height - 0.00054, 0.00125);
    if (key.shape === 'replay') {
      shape = new THREE.Shape();
      shape.moveTo(-0.00245, -0.0019);
      shape.bezierCurveTo(-0.00245, -0.0028, -0.001, -0.00385, 0, -0.00385);
      shape.bezierCurveTo(0.001, -0.00385, 0.00245, -0.0028, 0.00245, -0.0019);
      shape.lineTo(0.00245, 0.00225);
      shape.bezierCurveTo(0.00245, 0.00325, 0.0018, 0.00365, 0.001, 0.00365);
      shape.lineTo(-0.001, 0.00365);
      shape.bezierCurveTo(
        -0.0018,
        0.00365,
        -0.00245,
        0.00325,
        -0.00245,
        0.00225,
      );
      shape.closePath();
    }
    geometry = new THREE.ExtrudeGeometry(shape, {
      depth: 0.00105,
      bevelEnabled: true,
      bevelThickness: 0.0002,
      bevelSize: 0.00027,
      bevelSegments: key.shape === 'replay' ? 3 : 2,
      curveSegments: key.shape === 'replay' ? 8 : 5,
      steps: 1,
    });
    if (key.turn) geometry.rotateZ(key.turn);
    geometry.translate(0, 0, FACE_Z + 0.0002);
  }
  geometry.translate(key.x, key.y, 0);
  return geometry;
}

function keyLayout(): Key[] {
  const keys: Key[] = [];
  const functions = [
    [
      ['Abs', '', ''],
      ['x³', '', ':'],
      null,
      null,
      ['x⁻¹', 'x!', ''],
      ['logₐ□', '', ''],
    ],
    [
      ['▰/▱', '▰▱/▱', ''],
      ['√□', '³√□', ''],
      ['x²', '', ''],
      ['x^□', '□√□', ''],
      ['log', '10^□', ''],
      ['ln', 'e^□', ''],
    ],
    [
      ['(−)', '', 'A'],
      ['°′″', 'FACT', 'B'],
      ['hyp', '', 'C'],
      ['sin', 'sin⁻¹', 'D'],
      ['cos', 'cos⁻¹', 'E'],
      ['tan', 'tan⁻¹', 'F'],
    ],
    [
      ['RCL', 'STO', ''],
      ['ENG', '←', ''],
      ['(', '%', ''],
      [')', ',', 'X'],
      ['S⇔D', 'a b/c⇔d/c', 'Y'],
      ['M+', 'M−', 'M'],
    ],
  ];
  functions.forEach((row, r) =>
    row.forEach((entry, c) => {
      if (!entry) return;
      keys.push({
        name: `function-${r}-${c}`,
        label: entry[0],
        shift: entry[1],
        alpha: entry[2],
        x: (c - 2.5) * 0.01075,
        y: 0.0816 - r * 0.00925,
        width: 0.009,
        height: 0.00565,
        family: 'function',
      });
    }),
  );
  const numbers = [
    ['7', '8', '9', 'DEL', 'AC'],
    ['4', '5', '6', '×', '÷'],
    ['1', '2', '3', '+', '−'],
    ['0', '.', '×10ˣ', 'Ans', '='],
  ];
  const shifts = [
    ['', '', 'CLR', 'INS', 'OFF'],
    ['', '', '', 'nPr', 'nCr'],
    ['STAT', '', '', 'Pol', 'Rec'],
    ['Rnd', 'Ran#', 'π', 'DRG▶', ''],
  ];
  const alphas = [
    ['', '', '', '', ''],
    ['', '', '', '', ''],
    ['', '', '', '', ''],
    ['', 'RanInt', 'e', '', ''],
  ];
  numbers.forEach((row, r) =>
    row.forEach((label, c) =>
      keys.push({
        name: `number-${r}-${c}`,
        label,
        shift: shifts[r][c],
        alpha: alphas[r][c],
        x: (c - 2) * 0.01245,
        y: 0.0419 - r * 0.0104,
        width: 0.01065,
        height: 0.00745,
        family: label === 'DEL' || label === 'AC' ? 'lime' : 'number',
      }),
    ),
  );
  for (const [name, x, shift, alpha] of [
    ['SHIFT', -0.027, 'SHIFT', ''],
    ['ALPHA', -0.0168, '', 'ALPHA'],
    ['MODE', 0.0172, 'SETUP', ''],
    ['ON', 0.0278, '', ''],
  ] as const) {
    keys.push({
      name,
      label: '',
      shift,
      alpha,
      x,
      y: 0.0946,
      width: 0.0065,
      height: 0.0065,
      family: 'control',
      shape: 'circle',
    });
  }
  for (const [name, x, y, turn] of [
    ['replay-up', 0, 0.0951, 0],
    ['replay-down', 0, 0.0847, Math.PI],
    ['replay-left', -0.008, 0.0899, Math.PI / 2],
    ['replay-right', 0.008, 0.0899, -Math.PI / 2],
  ] as const) {
    keys.push({
      name,
      label: '',
      x,
      y,
      turn,
      width: 0.00544,
      height: 0.00804,
      family: 'control',
      shape: 'replay',
    });
  }
  return keys;
}

function labelAtlas(keys: Key[]) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2048;
  const ctx = canvas.getContext('2d')!;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const labels: THREE.BufferGeometry[] = [];
  keys.forEach((key, index) => {
    if (!key.label) return;
    const col = index % 8;
    const row = Math.floor(index / 8);
    const x = col * 256 + 128;
    const y = row * 256 + 128;
    ctx.fillStyle = key.family === 'function' ? '#3e4442' : '#ecede4';
    const fontSize =
      key.family === 'function'
        ? key.label.length > 3
          ? 81
          : 101
        : key.label.length > 2
          ? 101
          : 160;
    ctx.font = `${fontSize}px "Arial", "Noto Sans", sans-serif`;
    if (key.label === '▰/▱') {
      ctx.fillRect(x - 45, y - 70, 90, 37);
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(x - 65, y - 12);
      ctx.lineTo(x + 65, y - 12);
      ctx.strokeStyle = ctx.fillStyle;
      ctx.stroke();
      ctx.lineWidth = 8;
      ctx.strokeRect(x - 45, y + 15, 90, 47);
    } else if (key.label === 'x^□') {
      ctx.font = 'italic 143px Arial';
      ctx.fillText('x', x - 21, y + 14);
      ctx.fillRect(x + 32, y - 58, 29, 29);
    } else ctx.fillText(key.label, x, y);
    const geometry = new THREE.PlaneGeometry(
      key.width * 0.84,
      key.height * 0.84,
    );
    const uv = geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i);
      const v = uv.getY(i);
      uv.setXY(i, (col + u) / 8, 1 - (row + 1 - v) / 8);
    }
    geometry.translate(key.x, key.y, LEGEND_Z);
    labels.push(geometry);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, geometry: merged(labels) };
}

function bodyPrinting(keys: Key[]) {
  const canvas = document.createElement('canvas');
  canvas.width = 1536;
  canvas.height = 3072;
  const ctx = canvas.getContext('2d')!;
  const px = (x: number) => (x / WIDTH + 0.5) * canvas.width;
  const py = (y: number) => (1 - y / HEIGHT) * canvas.height;
  ctx.textBaseline = 'middle';
  const print = (
    text: string,
    x: number,
    y: number,
    size: number,
    color = '#767e77',
    align: CanvasTextAlign = 'center',
    bold = false,
  ) => {
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.font = `${bold ? 'bold ' : ''}${size}px Arial, "Noto Sans SC", sans-serif`;
    if (text.includes('^')) {
      const [base, power] = text.split('^');
      ctx.font = `${size}px Arial, sans-serif`;
      ctx.textAlign = 'right';
      ctx.fillText(base, px(x) + size * 0.12, py(y));
      ctx.font = `${size * 0.62}px Arial, sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText(power, px(x) + size * 0.14, py(y) - size * 0.29);
    } else ctx.fillText(text, px(x), py(y));
  };
  print('CASIO', -0.0297, 0.1518, 101, '#737b70', 'left', true);
  print('fx-82ES PLUS A', 0.0091, 0.1517, 59, '#6e7970', 'center', true);
  print('学生用计算器', 0.0005, 0.1459, 67, '#647469');
  ctx.save();
  ctx.translate(px(0.0003), py(0.1415));
  ctx.transform(1, 0, -0.16, 1, 0, 0);
  ctx.fillStyle = '#68736d';
  ctx.font = 'bold 76px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('NATURAL-V.P.A.M.', 0, 0);
  ctx.restore();
  print('2nd edition', 0.0262, 0.139, 45, '#6c736c');
  for (const key of keys) {
    if (key.shape === 'replay') continue;
    const y = key.y + key.height / 2 + 0.0015;
    if (key.family === 'control') {
      if (key.name === 'MODE') {
        print('MODE', key.x - 0.0026, y + 0.0002, 45, '#6b726c');
        print('SETUP', key.x + 0.0039, y + 0.0002, 43, '#bd9749');
      } else
        print(
          key.name,
          key.x,
          y + 0.0002,
          53,
          key.name === 'SHIFT'
            ? '#bd9749'
            : key.name === 'ALPHA'
              ? '#c77183'
              : '#69746f',
        );
      continue;
    }
    if (key.shift)
      print(
        key.shift,
        key.alpha ? key.x - 0.0018 : key.x,
        y,
        key.shift.length > 7 ? 31 : 45,
        '#bf9645',
      );
    if (key.alpha)
      print(
        key.alpha,
        key.shift ? key.x + key.width * 0.37 : key.x + key.width * 0.29,
        y,
        key.alpha.length > 2 ? 32 : 43,
        '#c0687a',
      );
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function messageLcdTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#a6bb9d';
  ctx.fillRect(0, 0, 1024, 512);
  const reflection = ctx.createLinearGradient(0, 0, 880, 500);
  reflection.addColorStop(0, 'rgba(246,248,234,.27)');
  reflection.addColorStop(0.22, 'rgba(238,246,227,.09)');
  reflection.addColorStop(0.64, 'rgba(128,162,139,.03)');
  reflection.addColorStop(1, 'rgba(104,136,117,.13)');
  ctx.fillStyle = reflection;
  ctx.fillRect(0, 0, 1024, 512);
  ctx.fillStyle = '#263b2b';
  ctx.font = '66px "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(DISPLAY_TEXT, 512, 260);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.userData.displayText = DISPLAY_TEXT;
  return texture;
}

/** 官方尺寸的 fx-82ES PLUS A 2nd edition，LCD 留下两个人的纪念式。 */
export function createCasioCalculator(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'casio-calculator-keepsake';
  root.userData.inspectName = '你送我的卡西欧';
  root.userData.inspectable = true;
  root.userData.officialURL = OFFICIAL_URL;
  root.userData.dimensions = [WIDTH, HEIGHT, DEPTH];
  root.userData.model = 'fx-82ES PLUS A · 2nd edition';
  root.userData.displayState = 'message';
  root.userData.displayText = DISPLAY_TEXT;
  const keys = keyLayout();
  root.userData.keys = keys;
  const add = (
    name: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.userData.part = name;
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  const shellMaterial = new THREE.MeshPhysicalMaterial({
    color: '#e2e5dc',
    roughness: 0.52,
    metalness: 0,
    clearcoat: 0.13,
    clearcoatRoughness: 0.6,
  });
  const shell = new THREE.ExtrudeGeometry(
    roundedRect(WIDTH - 0.0014, HEIGHT - 0.0014, 0.009),
    {
      depth: 0.0109,
      bevelEnabled: true,
      bevelThickness: 0.0007,
      bevelSize: 0.0007,
      bevelSegments: 3,
      curveSegments: 16,
      steps: 1,
    },
  );
  shell.translate(0, HEIGHT / 2, -0.00625);
  add('casio-rounded-ivory-curved-shell', shell, shellMaterial);

  const lcdFrameShape = roundedRect(0.0656, 0.0304, 0.0024);
  const lcdHole = roundedRect(0.0619, 0.0255, 0.00075);
  lcdFrameShape.holes.push(new THREE.Path(lcdHole.getPoints(24)));
  const frame = new THREE.ExtrudeGeometry(lcdFrameShape, {
    depth: 0.00032,
    bevelEnabled: true,
    bevelSize: 0.00032,
    bevelThickness: 0.00023,
    bevelSegments: 2,
    curveSegments: 12,
    steps: 1,
  });
  frame.translate(0, 0.123, FACE_Z + 0.00008);
  add(
    'casio-lcd-recessed-bevel-frame',
    frame,
    new THREE.MeshStandardMaterial({ color: '#aeb9ad', roughness: 0.55 }),
  );
  const lcd = texturedFace(0.0623, 0.026, 0.0011);
  lcd.translate(0, 0.123, FACE_Z + 0.00016);
  const screen = add(
    'casio-green-lcd',
    lcd,
    new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: messageLcdTexture(),
      roughness: 0.32,
      metalness: 0.03,
      clearcoat: 0.6,
      clearcoatRoughness: 0.26,
    }),
  );
  screen.userData.displayState = 'message';
  screen.userData.displayText = DISPLAY_TEXT;

  const replayBase = new THREE.CylinderGeometry(
    0.00965,
    0.00965,
    0.00012,
    48,
    1,
    false,
  );
  replayBase.rotateX(Math.PI / 2);
  replayBase.translate(0, 0.0899, FACE_Z + 0.00009);
  add(
    'casio-replay-embossed-support',
    replayBase,
    new THREE.MeshStandardMaterial({ color: '#d2d8d0', roughness: 0.55 }),
  );
  const materials = {
    function: new THREE.MeshStandardMaterial({
      color: '#e2e6df',
      roughness: 0.65,
    }),
    number: new THREE.MeshStandardMaterial({
      color: '#7f908c',
      roughness: 0.62,
    }),
    lime: new THREE.MeshStandardMaterial({ color: '#a0bc3c', roughness: 0.65 }),
    control: new THREE.MeshStandardMaterial({
      color: '#94a5a1',
      roughness: 0.66,
    }),
  };
  const wells = keys
    .filter(key => key.family !== 'control')
    .map(key => {
      const geometry = new THREE.ShapeGeometry(
        roundedRect(key.width + 0.0003, key.height + 0.0003, 0.00145),
        6,
      );
      geometry.translate(key.x, key.y, FACE_Z + 0.000025);
      return geometry;
    });
  add(
    'casio-subtle-individual-key-recesses',
    merged(wells),
    new THREE.MeshStandardMaterial({ color: '#a2ada6', roughness: 0.7 }),
  );
  for (const family of ['function', 'number', 'lime', 'control'] as const) {
    const capKeys = keys.filter(key => key.family === family);
    const caps = add(
      `casio-${family}-rounded-raised-keycaps`,
      merged(capKeys.map(capGeometry)),
      materials[family],
    );
    caps.userData.keyCount = capKeys.length;
    caps.userData.keyLabels = capKeys.map(key => key.label || key.name);
  }
  const atlas = labelAtlas(keys);
  add(
    'casio-legible-keycap-legend-atlas',
    atlas.geometry,
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: atlas.texture,
      transparent: true,
      alphaTest: 0.08,
      depthWrite: false,
      roughness: 0.8,
    }),
  );
  const printing = texturedFace(WIDTH - 0.0014, HEIGHT - 0.0014, 0.009);
  // 标签画布与整个机身使用相同米坐标，避免 UV 裁切后出现偏移或镜像。
  const uv = printing.getAttribute('uv');
  const positions = printing.getAttribute('position');
  for (let i = 0; i < positions.count; i++)
    uv.setXY(
      i,
      positions.getX(i) / WIDTH + 0.5,
      positions.getY(i) / HEIGHT + 0.5,
    );
  printing.translate(0, HEIGHT / 2, FACE_Z + 0.000045);
  add(
    'casio-model-brand-and-function-printing',
    printing,
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: bodyPrinting(keys),
      transparent: true,
      alphaTest: 0.08,
      depthWrite: false,
      roughness: 0.82,
    }),
  );

  const foilCanvas = document.createElement('canvas');
  foilCanvas.width = 256;
  foilCanvas.height = 128;
  const ctx = foilCanvas.getContext('2d')!;
  const gold = ctx.createLinearGradient(0, 0, 256, 128);
  gold.addColorStop(0, '#e1cc68');
  gold.addColorStop(0.32, '#fff2a9');
  gold.addColorStop(0.58, '#dac778');
  gold.addColorStop(1, '#c7c97a');
  ctx.fillStyle = gold;
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = 'rgba(239,245,207,.35)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 18; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 18 - 70, 0);
    ctx.lineTo(i * 18 + 20, 128);
    ctx.stroke();
  }
  ctx.font = 'bold 33px Arial';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(127,130,72,.19)';
  ctx.fillText('CASIO', 128, 66);
  const foilMap = new THREE.CanvasTexture(foilCanvas);
  foilMap.colorSpace = THREE.SRGBColorSpace;
  const foil = texturedFace(0.0098, 0.0054, 0.0007);
  foil.translate(-0.025, 0.1463, FACE_Z + 0.0001);
  add(
    'casio-yellow-holographic-authenticity-sticker',
    foil,
    new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: foilMap,
      metalness: 0.55,
      roughness: 0.32,
      clearcoat: 0.55,
    }),
  );

  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  root.userData.bounds = { min: box.min.toArray(), max: box.max.toArray() };
  let triangles = 0;
  let draws = 0;
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    triangles +=
      (object.geometry.index?.count ??
        object.geometry.getAttribute('position').count) / 3;
    draws++;
  });
  root.userData.triangleCount = triangles;
  root.userData.drawCalls = draws;
  return root;
}
