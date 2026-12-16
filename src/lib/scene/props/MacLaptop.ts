import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createMacDesktopTexture } from './MacDesktopTexture';

export interface MacLaptopOptions {
  /** 显示屏与键盘夹角，单位为度。 */
  openAngle?: number;
  screenGlow?: number;
  logoGlow?: number;
  screenTexture?: THREE.Texture;
  screenDiagonalInches?: number;
}

const WIDTH = 0.305;
const DEPTH = 0.215;
const HINGE_Y = 0.015;
const HINGE_Z = -0.098;
const LID_HEIGHT = 0.194;

function roundedRectangle(width: number, height: number, radius: number) {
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

function horizontalFace(width: number, depth: number, radius: number) {
  const geometry = new THREE.ShapeGeometry(
    roundedRectangle(width, depth, radius),
    12,
  );
  return geometry.rotateX(-Math.PI / 2);
}

/** 只保留触控板的窄边，避免叠放整片暗面造成斜视时的闪边。 */
function trackpadOutline() {
  const shape = roundedRectangle(0.103, 0.055, 0.004);
  const inner = roundedRectangle(0.1021, 0.0541, 0.0036);
  shape.holes.push(new THREE.Path(inner.getPoints(12).reverse()));
  return new THREE.ShapeGeometry(shape, 12).rotateX(-Math.PI / 2);
}

function joined(parts: THREE.BufferGeometry[]) {
  const geometries = parts.map(part =>
    part.index ? part.toNonIndexed() : part,
  );
  const merged = mergeGeometries(geometries, false);
  for (const geometry of new Set([...parts, ...geometries])) geometry.dispose();
  if (!merged) throw new Error('笔记本金属构件合并失败');
  return merged;
}

/**
 * 苹果轮廓来自 Font Awesome Free 6.7.2 的 brands/apple.svg。
 * Copyright 2024 Fonticons, Inc.；图标 CC BY 4.0；品牌商标属于其所有者。
 * https://github.com/FortAwesome/Font-Awesome/blob/6.x/svgs/brands/apple.svg
 * https://creativecommons.org/licenses/by/4.0/
 * 精确保留上游贝塞尔路径，避免字体、emoji 与贴图缩放造成轮廓变形。
 */
function appleGeometry() {
  const body = new THREE.Shape();
  const leaf = new THREE.Shape();
  const cubic = (
    shape: THREE.Shape,
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
  ) => {
    const { x, y } = shape.currentPoint;
    shape.bezierCurveTo(x + a, y + b, x + c, y + d, x + e, y + f);
  };
  body.moveTo(318.7, 268.7);
  cubic(body, -0.2, -36.7, 16.4, -64.4, 50, -84.8);
  cubic(body, -18.8, -26.9, -47.2, -41.7, -84.7, -44.6);
  cubic(body, -35.5, -2.8, -74.3, 20.7, -88.5, 20.7);
  cubic(body, -15, 0, -49.4, -19.7, -76.4, -19.7);
  body.bezierCurveTo(63.3, 141.2, 4, 184.8, 4, 273.5);
  body.quadraticCurveTo(4, 312.8, 18.4, 354.7);
  cubic(body, 12.8, 36.7, 59, 126.7, 107.2, 125.2);
  cubic(body, 25.2, -0.6, 43, -17.9, 75.8, -17.9);
  cubic(body, 31.8, 0, 48.3, 17.9, 76.4, 17.9);
  cubic(body, 48.6, -0.7, 90.4, -82.5, 102.6, -119.3);
  cubic(body, -65.2, -30.7, -61.7, -90, -61.7, -91.9);
  body.closePath();
  leaf.moveTo(262.1, 104.5);
  cubic(leaf, 27.3, -32.4, 24.8, -61.9, 24, -72.5);
  cubic(leaf, -24.1, 1.4, -52, 16.4, -67.9, 34.9);
  cubic(leaf, -17.5, 19.8, -27.8, 44.3, -25.6, 71.9);
  cubic(leaf, 26.1, 2, 49.9, -11.4, 69.5, -34.3);
  leaf.closePath();
  const geometry = new THREE.ExtrudeGeometry([body, leaf], {
    depth: 8,
    bevelEnabled: false,
    curveSegments: 24,
    steps: 1,
  });
  // SVG 的向下 y 轴转为模型向上 y 轴；背面旋转另由调用处处理。
  geometry.translate(-192, -256, 0);
  geometry.scale(0.0000435, -0.0000435, 0.0000435);
  // 镜像 y 后同步翻转三角形绕序，保留真实背面法线。
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i += 3) {
    for (const name of ['position', 'normal', 'uv']) {
      const attribute = geometry.getAttribute(name);
      const size = attribute.itemSize;
      for (let j = 0; j < size; j++) {
        const a = (i + 1) * size + j;
        const b = (i + 2) * size + j;
        const array = attribute.array;
        const previous = array[a];
        array[a] = array[b];
        array[b] = previous;
      }
    }
  }
  geometry.computeVertexNormals();
  geometry.userData.source = 'Font Awesome Free 6.7.2 brands/apple.svg';
  geometry.userData.pathCount = 2;
  return geometry;
}

type Key = {
  x: number;
  z: number;
  width: number;
  depth: number;
  label: string;
};

function keyboardLayout(): Key[] {
  const keys: Key[] = [];
  const pitch = 0.0165;
  const keyDepth = 0.0125;
  const addRow = (z: number, row: [string, number][], depth = keyDepth) => {
    const total = row.reduce((sum, [, units]) => sum + units, 0) * pitch;
    let x = -total / 2;
    for (const [label, units] of row) {
      const width = units * pitch - 0.0018;
      keys.push({ x: x + (units * pitch) / 2, z, width, depth, label });
      x += units * pitch;
    }
  };
  addRow(
    -0.075,
    ['esc', '◉', '☀', '▦', '⌘', '◁', '▷', '▹', '◂', '♪', '−', '+', '⌫'].map(
      label => [label, label === 'esc' ? 1.4 : 1],
    ),
    0.0075,
  );
  addRow(-0.0605, [
    ...'`1234567890-='.split('').map(label => [label, 1] as [string, number]),
    ['delete', 1.4],
  ]);
  addRow(-0.045, [
    ['tab', 1.4],
    ...'QWERTYUIOP[]'.split('').map(label => [label, 1] as [string, number]),
    ['\\', 1],
  ]);
  addRow(-0.0295, [
    ['caps', 1.65],
    ..."ASDFGHJKL;'".split('').map(label => [label, 1] as [string, number]),
    ['return', 1.75],
  ]);
  addRow(-0.014, [
    ['shift', 2.1],
    ...'ZXCVBNM,./'.split('').map(label => [label, 1] as [string, number]),
    ['shift', 2.3],
  ]);
  addRow(0.0015, [
    ['fn', 1],
    ['ctrl', 1],
    ['opt', 1],
    ['⌘', 1.3],
    [' ', 5.8],
    ['⌘', 1.3],
    ['◀', 1],
    ['↕', 1],
    ['▶', 1],
  ]);
  return keys;
}

function legendTexture(keys: Key[]) {
  const canvas = document.createElement('canvas');
  canvas.width = 1536;
  canvas.height = 576;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ded8cf';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const key of keys) {
      ctx.font = `${key.label.length > 2 ? 13 : 21}px -apple-system, Arial, sans-serif`;
      ctx.fillText(
        key.label,
        ((key.x + 0.12) / 0.24) * canvas.width,
        ((key.z + 0.086) / 0.094) * canvas.height,
      );
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** 顶面补一次三角形采样，使浅窝真实存在；边缘倒角与底面保持原几何。 */
function recessKeyTop(source: THREE.BufferGeometry, width: number, depth: number) {
  const p = source.getAttribute('position'), n = source.getAttribute('normal');
  const uv = source.getAttribute('uv');
  const positions: number[] = [], normals: number[] = [], textureUV: number[] = [];
  const emit = (point: THREE.Vector3, normal: THREE.Vector3, tex: THREE.Vector2, top: boolean) => {
    if (top) {
      const cx = Math.cos(Math.PI * point.x / width), cy = Math.cos(Math.PI * point.y / depth);
      point.z -= 0.000045 * cx * cx * cy * cy;
      const dx = 0.000045 * Math.PI / width * Math.sin(2 * Math.PI * point.x / width) * cy * cy;
      const dy = 0.000045 * Math.PI / depth * Math.sin(2 * Math.PI * point.y / depth) * cx * cx;
      normal.set(-dx, -dy, 1).normalize();
    }
    positions.push(point.x, point.y, point.z); normals.push(normal.x, normal.y, normal.z);
    textureUV.push(tex.x, tex.y);
  };
  for (let i = 0; i < p.count; i += 3) {
    const points = [0, 1, 2].map(corner => new THREE.Vector3().fromBufferAttribute(p, i + corner));
    const norms = [0, 1, 2].map(corner => new THREE.Vector3().fromBufferAttribute(n, i + corner));
    const tex = [0, 1, 2].map(corner => new THREE.Vector2(uv.getX(i + corner), uv.getY(i + corner)));
    const top = norms.every(normal => normal.z > 0.999) && points.every(point => point.z > 0.0007);
    if (!top) { for (let corner = 0; corner < 3; corner++) emit(points[corner], norms[corner], tex[corner], false); continue; }
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
      points.push(points[a].clone().lerp(points[b], 0.5));
      norms.push(norms[a].clone().lerp(norms[b], 0.5));
      tex.push(tex[a].clone().lerp(tex[b], 0.5));
    }
    for (const ids of [[0, 3, 5], [3, 1, 4], [5, 4, 2], [3, 4, 5]])
      for (const id of ids) emit(points[id].clone(), norms[id].clone(), tex[id], true);
  }
  source.dispose();
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  result.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  result.setAttribute('uv', new THREE.Float32BufferAttribute(textureUV, 2));
  return result;
}

/**
 * 真实桌面尺度的铝合金 Mac 笔记本。底脚底面 y=0，键盘前沿朝 +z。
 * 模型自身不创建灯光，屏幕及苹果采用独立的低强度自发光材质。
 */
export function createMacLaptop(options: MacLaptopOptions = {}): THREE.Group {
  const screenDiagonal = options.screenDiagonalInches ?? 13;
  if (!Number.isFinite(screenDiagonal) || screenDiagonal < 13 || screenDiagonal > 17)
    throw new RangeError('笔记本屏幕尺寸须为 13 至 17 英寸');
  const openAngle = options.openAngle ?? 112;
  if (!Number.isFinite(openAngle) || openAngle < 95 || openAngle > 140)
    throw new RangeError('笔记本开盖角度须为 95° 至 140°');
  for (const value of [options.screenGlow, options.logoGlow])
    if (
      value !== undefined &&
      (!Number.isFinite(value) || value < 0 || value > 3)
    )
      throw new RangeError('笔记本发光强度须为 0 至 3');
  const root = new THREE.Group();
  root.name = 'mac-laptop';
  const material = (
    name: string,
    values: THREE.MeshStandardMaterialParameters,
  ) => {
    const result = new THREE.MeshStandardMaterial(values);
    result.name = name;
    return result;
  };
  const aluminum = material('Mac · 缎面铝合金', {
    color: '#bdb6aa',
    metalness: 0.58,
    roughness: 0.54,
    envMapIntensity: 0.65,
  });
  const dark = material('Mac · 键盘井与端口', {
    color: '#191715',
    roughness: 0.68,
    metalness: 0.25,
  });
  const keysMaterial = material('Mac · 磨砂键帽', {
    color: '#282523',
    roughness: 0.71,
  });
  const trackMaterial = material('Mac · 玻璃触控板', {
    color: '#c8c0b2',
    metalness: 0.18,
    roughness: 0.54,
    envMapIntensity: 0.35,
  });
  const add = (
    parent: THREE.Group,
    name: string,
    geometry: THREE.BufferGeometry,
    surface: THREE.Material,
  ) => {
    const mesh = new THREE.Mesh(geometry, surface);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const chassis = add(
    root,
    'mac-chassis',
    new RoundedBoxGeometry(WIDTH, 0.0115, DEPTH, 4, 0.0012),
    aluminum,
  );
  chassis.position.y = 0.00875;

  const details: THREE.BufferGeometry[] = [];
  const feet: {
    center: [number, number, number];
    radius: number;
    height: number;
  }[] = [];
  for (const x of [-0.121, 0.121]) {
    for (const z of [-0.078, 0.078]) {
      details.push(
        new THREE.CylinderGeometry(0.011, 0.011, 0.003, 48).translate(
          x,
          0.0015,
          z,
        ),
      );
      feet.push({ center: [x, 0.0015, z], radius: 0.011, height: 0.003 });
    }
  }
  details.push(
    horizontalFace(0.2405, 0.094, 0.004).translate(0, 0.01454, -0.039),
  );
  const hinge = new THREE.CylinderGeometry(0.0031, 0.0031, 0.234, 48);
  hinge.rotateZ(Math.PI / 2).translate(0, HINGE_Y - 0.002, HINGE_Z);
  details.push(hinge);
  // USB-C / 音频孔使用独立深色内壁，离侧壳 0.08mm，避免共面闪烁。
  for (const x of [-WIDTH / 2 - 0.00008, WIDTH / 2 + 0.00008]) {
    for (const z of [-0.073, -0.051]) {
      const port = new THREE.ShapeGeometry(
        roundedRectangle(0.0084, 0.00265, 0.0012),
        12,
      );
      port.rotateY(x < 0 ? -Math.PI / 2 : Math.PI / 2);
      port.translate(x, 0.0092, z);
      details.push(port);
    }
  }
  const jack = new THREE.CircleGeometry(0.00175, 32);
  jack.rotateY(Math.PI / 2).translate(WIDTH / 2 + 0.0001, 0.0088, 0.043);
  details.push(jack);
  details.push(
    trackpadOutline().translate(0, 0.0146, 0.057),
  );
  const thumbEdge = new THREE.ShapeGeometry(roundedRectangle(0.028, 0.0012, 0.0006), 12);
  thumbEdge.translate(0, 0.0125, DEPTH / 2 + 0.00008);
  details.push(thumbEdge);
  const fittings = add(root, 'mac-dark-fittings', joined(details), dark);
  fittings.userData.thumbEdge = { width: 0.028, height: 0.0012, y: 0.0125, z: DEPTH / 2 + 0.00008 };

  const keys = keyboardLayout();
  // 本次工厂内复用相同尺寸的真实浅窝，克隆后再逐键变换；不跨电脑共享可释放几何。
  const keyTemplates = new Map<string, THREE.BufferGeometry>();
  const capGeometries = keys.map(key => {
    const size = `${key.width}:${key.depth}`;
    let template = keyTemplates.get(size);
    if (!template) {
      const shell = new THREE.ExtrudeGeometry(
        roundedRectangle(key.width - 0.00024, key.depth - 0.00024, 0.0009),
        {
          depth: 0.00065,
          bevelEnabled: true,
          bevelSize: 0.00012,
          bevelThickness: 0.00012,
          bevelSegments: 1,
          curveSegments: 4,
          steps: 1,
        },
      );
      template = recessKeyTop(shell, key.width, key.depth);
      keyTemplates.set(size, template);
    }
    const geometry = template.clone();
    geometry.rotateX(-Math.PI / 2).translate(key.x, 0.01477, key.z);
    return geometry;
  });
  const caps = add(root, 'mac-keycaps', joined(capGeometries), keysMaterial);
  for (const template of keyTemplates.values()) template.dispose();
  caps.userData.topIndentationMetres = 0.000045;
  const labelsMaterial = new THREE.MeshStandardMaterial({
    name: 'Mac · 键帽字符',
    map: legendTexture(keys),
    color: '#ffffff',
    roughness: 0.8,
    transparent: true,
    alphaTest: 0.2,
    depthWrite: false,
  });
  const labels = add(
    root,
    'mac-key-legends',
    new THREE.PlaneGeometry(0.24, 0.094),
    labelsMaterial,
  );
  labels.rotation.x = -Math.PI / 2;
  labels.position.set(0, 0.01572, -0.039);
  labels.castShadow = false;

  const track = horizontalFace(0.1021, 0.0541, 0.0036).translate(
    0,
    0.01472,
    0.057,
  );
  // 窄暗边与玻璃分离0.12mm，边界不叠放在玻璃下方。
  add(root, 'mac-trackpad', track, trackMaterial);

  const holes = new THREE.InstancedMesh(
    new THREE.CircleGeometry(0.00034, 12),
    dark,
    320,
  );
  holes.name = 'mac-speaker-perforations';
  const transform = new THREE.Object3D();
  let holeIndex = 0;
  for (const side of [-1, 1]) {
    for (let column = 0; column < 5; column++) {
      for (let row = 0; row < 32; row++) {
        transform.position.set(
          side * (0.127 + column * 0.0019),
          0.01458,
          -0.077 + row * 0.00235,
        );
        transform.rotation.x = -Math.PI / 2;
        transform.updateMatrix();
        holes.setMatrixAt(holeIndex++, transform.matrix);
      }
    }
  }
  holes.instanceMatrix.needsUpdate = true;
  root.add(holes);

  const lid = new THREE.Group();
  lid.name = 'mac-lid';
  lid.position.set(0, HINGE_Y, HINGE_Z);
  lid.rotation.x = -THREE.MathUtils.degToRad(openAngle - 90);
  root.add(lid);
  const frame = add(
    lid,
    'mac-screen-frame',
    new RoundedBoxGeometry(0.298, LID_HEIGHT, 0.006, 4, 0.002),
    aluminum,
  );
  frame.position.y = LID_HEIGHT / 2;
  const bezelGeometry = new THREE.ShapeGeometry(
    roundedRectangle(0.291, 0.182, 0.004),
    16,
  );
  bezelGeometry.translate(0, 0.1, 0.00316);
  const cameraGeometry = new THREE.CircleGeometry(0.00105, 32);
  cameraGeometry.translate(0, 0.188, 0.00332);
  const bezel = add(
    lid,
    'mac-screen-bezel',
    joined([bezelGeometry, cameraGeometry]),
    dark,
  );
  bezel.userData.cameraPosition = new THREE.Vector3(0, 0.188, 0.00332);
  const desktop = options.screenTexture ?? createMacDesktopTexture();
  const screenMaterial = material('Mac · 暖色桌面屏幕', {
    color: '#ffffff', map: desktop, emissiveMap: desktop,
    emissive: '#ffffff',
    emissiveIntensity: options.screenGlow ?? 0.48,
    roughness: 0.34,
    metalness: 0.06,
  });
  const screen = add(
    lid,
    'mac-screen',
    new THREE.ShapeGeometry(roundedRectangle(0.28, 0.175, 0.0025), 16),
    screenMaterial,
  );
  screen.position.set(0, 0.098, 0.00332);
  const screenUv = screen.geometry.getAttribute('uv');
  const screenPosition = screen.geometry.getAttribute('position');
  for (let i = 0; i < screenUv.count; i++)
    screenUv.setXY(i, screenPosition.getX(i) / .28 + .5, screenPosition.getY(i) / .175 + .5);
  screenUv.needsUpdate = true;
  screen.userData.desktop = { static: true, kind: options.screenTexture ? 'provided' : 'warm', externalImages: 0 };
  screen.castShadow = false;
  const logoMaterial = material('Mac · 发光苹果标志', {
    color: '#fff9ee',
    emissive: '#fff4df',
    emissiveIntensity: options.logoGlow ?? 1.1,
    roughness: 0.3,
    metalness: 0.03,
  });
  const logo = add(lid, 'mac-apple-logo', appleGeometry(), logoMaterial);
  logo.rotation.y = Math.PI;
  logo.position.set(0, 0.106, -0.00312);
  logo.castShadow = false;

  root.scale.setScalar(screenDiagonal / 13);
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  const size = bounds.getSize(new THREE.Vector3());
  const screenLightPosition = root.worldToLocal(lid.localToWorld(
    new THREE.Vector3(0, 0.098, 0.023),
  ));
  Object.assign(root.userData, {
    screenDiagonalInches: Math.hypot(0.28, 0.175) / 0.0254 * root.scale.x,
    inspectable: true,
    inspectName: 'Mac笔记本',
    supportPlane: 0,
    support: 'table',
    openAngle,
    placementSize: size,
    placementBounds: { min: bounds.min.clone(), max: bounds.max.clone() },
    screenLightPosition,
    bulbPosition: screenLightPosition.clone(),
    feet,
    keyboard: keys,
    parts: {
      chassis: 'mac-chassis',
      screen: 'mac-screen',
      logo: 'mac-apple-logo',
      feet: 'mac-dark-fittings',
      keyboard: 'mac-keycaps',
      trackpad: 'mac-trackpad',
    },
    source: 'Font Awesome Free 6.7.2 brands/apple.svg · CC BY 4.0',
  });
  return root;
}
