import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import decalData from '../../../assets/keepsakes/brick-polaroid/decals.json';

type V3 = [number, number, number];
type SpriteName = keyof typeof decalData.sprites;
const RADIAL = 96;
const pink = '#efb8bd';
const palePink = '#f1c3c4';
const darkPink = '#d8919d';
const yellow = '#f3d994';
const cream = '#f8ead0';

/** 实拍贴纸的小图集同步解码，避免引入网络请求或展示等待。 */
function decalTexture() {
  const pixels = new Uint8Array(decalData.width * decalData.height * 4);
  let offset = 0;
  for (let i = 0; i < decalData.runs.length; i += 2) {
    const count = decalData.runs[i],
      color = decalData.runs[i + 1] * 4;
    for (let j = 0; j < count; j++) {
      for (let k = 0; k < 4; k++)
        pixels[offset++] = decalData.palette[color + k];
    }
  }
  const texture = new THREE.DataTexture(
    pixels,
    decalData.width,
    decalData.height,
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** 砖体和小陈列按相同釉质合并，保留颜色及真实接缝。 */
function batch(
  root: THREE.Group,
  name: string,
  roughness = 0.38,
  metalness = 0,
) {
  const parts: THREE.BufferGeometry[] = [];
  const add = (geometry: THREE.BufferGeometry, color: string) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    g.deleteAttribute('uv');
    const tint = new THREE.Color(color);
    const p = g.getAttribute('position');
    const values = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++)
      values.set([tint.r, tint.g, tint.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(values, 3));
    parts.push(g);
  };
  return {
    add,
    box(
      color: string,
      at: V3,
      size: V3,
      radius = 0.0006,
      rotation: V3 = [0, 0, 0],
    ) {
      const g = new RoundedBoxGeometry(
        ...size,
        radius >= 0.003 ? 2 : 1,
        Math.min(radius, Math.min(...size) / 3),
      );
      g.applyMatrix4(
        new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)),
      );
      g.translate(...at);
      add(g, color);
    },
    ellipsoid(
      color: string,
      at: V3,
      radii: V3,
      rotation: V3 = [0, 0, 0],
      segments = 32,
    ) {
      const g = new THREE.SphereGeometry(
        1,
        segments,
        Math.max(...radii) < 0.004 ? 12 : 20,
      ).scale(...radii);
      g.applyMatrix4(
        new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)),
      );
      g.translate(...at);
      add(g, color);
    },
    cylinder(
      color: string,
      at: V3,
      radius: number,
      height: number,
      rotation: V3 = [0, 0, 0],
      segments = 48,
    ) {
      const g = new THREE.CylinderGeometry(radius, radius, height, segments);
      g.applyMatrix4(
        new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)),
      );
      g.translate(...at);
      add(g, color);
    },
    torus(
      color: string,
      at: V3,
      radius: number,
      tube: number,
      rotation: V3 = [0, 0, 0],
      arc = Math.PI * 2,
      segments = RADIAL,
    ) {
      const g = new THREE.TorusGeometry(radius, tube, 10, segments, arc);
      g.applyMatrix4(
        new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)),
      );
      g.translate(...at);
      add(g, color);
    },
    tube(color: string, points: V3[], radius: number) {
      const curve = new THREE.CatmullRomCurve3(
        points.map(p => new THREE.Vector3(...p)),
      );
      add(new THREE.TubeGeometry(curve, 40, radius, 8, false), color);
    },
    finish() {
      const geometry = mergeGeometries(parts, false);
      for (const p of parts) p.dispose();
      if (!geometry) throw new Error('积木拍立得曲面合并失败');
      const material = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness,
        metalness,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = name;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.part = name;
      root.add(mesh);
      return mesh;
    },
  };
}

function decals(root: THREE.Group) {
  const parts: THREE.BufferGeometry[] = [];
  return {
    add(
      name: SpriteName,
      at: V3,
      width: number,
      height: number,
      rotation: V3 = [0, 0, 0],
    ) {
      const sprite = decalData.sprites[name];
      const geometry = new THREE.PlaneGeometry(width, height);
      const uv = geometry.getAttribute('uv');
      for (let i = 0; i < uv.count; i++)
        uv.setXY(
          i,
          (sprite.x + uv.getX(i) * sprite.width) / decalData.width,
          (sprite.y + (1 - uv.getY(i)) * sprite.height) / decalData.height,
        );
      geometry.applyMatrix4(
        new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)),
      );
      geometry.translate(...at);
      parts.push(geometry);
    },
    finish() {
      const geometry = mergeGeometries(parts, false);
      for (const p of parts) p.dispose();
      if (!geometry) throw new Error('拍立得贴纸合并失败');
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({
          map: decalTexture(),
          roughness: 0.78,
          transparent: true,
          alphaTest: 0.3,
          depthWrite: true,
          side: THREE.FrontSide,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
      );
      mesh.name = 'brick-polaroid-photo-decals';
      mesh.renderOrder = 1;
      mesh.userData.part = 'individual-photo-stickers-and-figure-face-printing';
      root.add(mesh);
    },
  };
}

/** 上部女孩和背面小人的积木四肢、杯状手掌和头发均有实体厚度。 */
function addFigure(
  root: THREE.Group,
  d: ReturnType<typeof decals>,
  name: string,
  position: V3,
  back = false,
) {
  const figure = new THREE.Group();
  figure.name = name;
  figure.position.set(...position);
  figure.rotation.y = back ? Math.PI : 0;
  const part = batch(figure, `${name}-painted-bricks`, 0.36);
  const outfit = back ? '#b3a0d5' : '#d86665';
  const skin = '#f6d4b5';
  const hair = '#674136';
  for (const side of [-1, 1]) {
    part.box(outfit, [side * 0.0047, 0.0065, 0], [0.0078, 0.012, 0.009], 0.001);
    part.box(
      back ? '#ddd0e8' : cream,
      [side * 0.0047, 0.0018, 0.0018],
      [0.008, 0.0036, 0.011],
      0.0008,
    );
  }
  part.box(outfit, [0, 0.021, 0], [0.02, 0.018, 0.012], 0.002);
  part.box(
    back ? '#d8c7e8' : '#f1a099',
    [0, 0.021, 0.0062],
    [0.009, 0.014, 0.0008],
    0.0002,
  );
  part.box(skin, [0, 0.038, 0], [0.019, 0.019, 0.016], 0.0036);
  part.box(hair, [0, 0.05, -0.002], [0.024, 0.009, 0.02], 0.0035);
  part.ellipsoid(hair, [0, 0.045, -0.0065], [0.0125, 0.016, 0.0065]);
  for (const side of [-1, 1]) {
    part.box(hair, [side * 0.0105, 0.039, 0], [0.0055, 0.027, 0.014], 0.0025, [
      0,
      0,
      side * 0.09,
    ]);
    part.ellipsoid(
      hair,
      [side * 0.007, 0.047, 0.0074],
      [0.004, 0.006, 0.002],
      [0, 0, side * 0.14],
    );
    const lifted = !back && side === 1;
    part.box(
      outfit,
      [side * 0.014, lifted ? 0.026 : 0.018, 0],
      [0.008, 0.015, 0.009],
      0.0018,
      [0, 0, lifted ? -1.05 : side * 0.26],
    );
    part.torus(
      skin,
      [side * (lifted ? 0.023 : 0.016), lifted ? 0.031 : 0.011, 0.002],
      0.0034,
      0.0016,
      [0, 0, lifted ? 0.15 : -0.38],
      Math.PI * 1.5,
      48,
    );
  }
  part.box(
    back ? '#bbaaed' : '#f6c7a7',
    [0, 0.027, 0.0068],
    [0.002, 0.003, 0.0007],
    0.0001,
  );
  part.finish();
  root.add(figure);
  const faceLocal = new THREE.Vector3(0, 0.038, 0.0083);
  figure.localToWorld(faceLocal);
  d.add(
    back ? 'face-back' : 'face-front',
    faceLocal.toArray() as V3,
    0.018,
    0.018,
    [0, back ? Math.PI : 0, 0],
  );
  if (!back) {
    const party = batch(root, 'brick-polaroid-party-hat-and-gift', 0.4);
    const hat = new THREE.ConeGeometry(0.0044, 0.014, 48);
    hat.rotateZ(-0.19);
    hat.translate(position[0] + 0.001, position[1] + 0.059, position[2]);
    party.add(hat, '#e48b79');
    party.torus(
      yellow,
      [position[0] + 0.001, position[1] + 0.052, position[2]],
      0.0047,
      0.001,
      [Math.PI / 2, 0, -0.19],
    );
    party.ellipsoid(
      yellow,
      [position[0] + 0.002, position[1] + 0.066, position[2]],
      [0.0018, 0.0018, 0.0018],
      [0, 0, 0],
      24,
    );
    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const angle = (i / 10) * Math.PI * 2 + Math.PI / 2,
        r = i % 2 ? 0.0032 : 0.006;
      if (i === 0) star.moveTo(Math.cos(angle) * r, Math.sin(angle) * r);
      else star.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
    }
    star.closePath();
    const gift = new THREE.ExtrudeGeometry(star, {
      depth: 0.002,
      bevelEnabled: true,
      bevelThickness: 0.00025,
      bevelSize: 0.00025,
      bevelSegments: 2,
      steps: 1,
    });
    gift.translate(
      position[0] + 0.029,
      position[1] + 0.035,
      position[2] + 0.003,
    );
    party.add(gift, yellow);
    party.finish();
  }
}

function addFrontLens(root: THREE.Group) {
  const lens = new THREE.Group();
  lens.name = 'brick-polaroid-large-cream-lens';
  const creamy = batch(
    lens,
    'brick-polaroid-lens-barrel-and-quadrant-tiles',
    0.29,
  );
  creamy.cylinder(
    yellow,
    [0.024, 0.064, 0.048],
    0.043,
    0.022,
    [Math.PI / 2, 0, 0],
    RADIAL,
  );
  creamy.torus('#f5dda0', [0.024, 0.064, 0.064], 0.039, 0.0048);
  const annulus = new THREE.RingGeometry(0.022, 0.0378, RADIAL, 1);
  annulus.translate(0.024, 0.064, 0.068);
  creamy.add(annulus, cream);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    creamy.box(
      '#d3bd90',
      [0.024 + Math.sin(a) * 0.0303, 0.064 + Math.cos(a) * 0.0303, 0.06815],
      [0.0005, 0.0152, 0.0004],
      0.0001,
      [0, 0, -a],
    );
  }
  for (const side of [-1, 1])
    for (const y of [0.046, 0.064, 0.082])
      creamy.box(
        yellow,
        [0.024 + side * 0.043, y, 0.047],
        [0.004, 0.008, 0.016],
        0.0008,
      );
  creamy.finish();
  const hardware = batch(
    lens,
    'brick-polaroid-lens-black-and-gold-inlays',
    0.23,
    0.32,
  );
  hardware.torus('#4f463e', [0.024, 0.064, 0.0694], 0.0212, 0.002);
  hardware.torus('#c3a770', [0.024, 0.064, 0.0712], 0.0176, 0.0019);
  hardware.torus('#f5e9cf', [0.024, 0.064, 0.0724], 0.0151, 0.0011);
  const dark = new THREE.CircleGeometry(0.0143, RADIAL);
  dark.translate(0.024, 0.064, 0.072);
  hardware.add(dark, '#907954');
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    hardware.ellipsoid(
      '#f1d898',
      [0.024 + Math.cos(a) * 0.0045, 0.064 + Math.sin(a) * 0.0045, 0.0733],
      [0.0036, 0.0023, 0.0012],
      [0, 0, a],
      24,
    );
  }
  hardware.ellipsoid(
    '#edd9b4',
    [0.024, 0.064, 0.0742],
    [0.0028, 0.0028, 0.0011],
    [0, 0, 0],
    24,
  );
  hardware.finish();
  const glass = new THREE.Mesh(
    new THREE.SphereGeometry(1, 64, 24).scale(0.0143, 0.0143, 0.0017),
    new THREE.MeshStandardMaterial({
      color: '#d8e7e1',
      roughness: 0.13,
      metalness: 0.05,
      transparent: true,
      opacity: 0.15,
      depthWrite: false,
      side: THREE.FrontSide,
    }),
  );
  glass.position.set(0.024, 0.064, 0.0748);
  glass.name = 'brick-polaroid-lens-glass';
  glass.renderOrder = 3;
  lens.add(glass);
  lens.userData.radialSegments = RADIAL;
  root.add(lens);
}

function addRearRoom(root: THREE.Group, d: ReturnType<typeof decals>) {
  const room = new THREE.Group();
  room.name = 'brick-polaroid-rear-miniature-room';
  room.userData.frontAxis = '-Z';
  const wall = batch(room, 'brick-polaroid-miniature-golden-brick-wall', 0.51);
  for (let row = 0; row < 9; row++) {
    const y = 0.024 + row * 0.0132;
    let x = -0.052;
    const widths =
      row % 2
        ? [0.011, 0.027, 0.025, 0.027, 0.014]
        : [0.027, 0.021, 0.027, 0.029];
    for (const width of widths) {
      wall.box(
        row < 3 ? '#b46b41' : row % 3 === 0 ? '#ca9254' : '#d5a161',
        [x + width / 2, y, 0.014],
        [width - 0.0003, 0.01285, 0.004],
        0.0003,
      );
      x += width;
    }
  }
  wall.box('#c68b52', [-0.054, 0.078, -0.006], [0.004, 0.122, 0.041], 0.0002);
  wall.box('#c99a56', [0.054, 0.078, -0.006], [0.004, 0.122, 0.041], 0.0002);
  for (let i = 0; i < 7; i++)
    wall.box(
      '#bb824d',
      [-0.046 + i * 0.0153, 0.0165, -0.007],
      [0.0151, 0.003, 0.044],
      0.00015,
    );
  wall.finish();
  const objects = batch(
    room,
    'brick-polaroid-room-shelves-books-and-floor-keepsakes',
    0.42,
  );
  objects.box('#af4d3f', [0.03, 0.094, 0.001], [0.046, 0.0042, 0.017], 0.0004);
  for (const [x, color] of [
    [0.015, '#70a4c6'],
    [0.022, '#d99f68'],
    [0.029, '#f0e4cf'],
  ] as const)
    objects.box(color, [x, 0.107, 0.004], [0.006, 0.021, 0.006], 0.00035);
  objects.cylinder(
    '#d6b760',
    [0.044, 0.102, 0.001],
    0.004,
    0.01,
    [0, 0, 0],
    32,
  );
  objects.tube(
    '#78a75f',
    [
      [0.044, 0.106, 0.001],
      [0.044, 0.117, 0.001],
      [0.044, 0.124, 0.001],
    ],
    0.001,
  );
  objects.ellipsoid(
    '#80b374',
    [0.04, 0.122, 0.001],
    [0.005, 0.002, 0.0013],
    [0, 0, -0.45],
    24,
  );
  objects.ellipsoid(
    '#8abd7d',
    [0.048, 0.123, 0.001],
    [0.005, 0.002, 0.0013],
    [0, 0, 0.45],
    24,
  );
  objects.box('#ad523b', [0.043, 0.065, 0.001], [0.022, 0.004, 0.019], 0.0003);
  objects.ellipsoid(
    '#e8c4b8',
    [0.043, 0.071, 0.001],
    [0.009, 0.004, 0.007],
    [0, 0, 0],
    24,
  );
  objects.box(
    '#ad4939',
    [-0.012, 0.022, -0.018],
    [0.033, 0.008, 0.016],
    0.0006,
  );
  for (const x of [-0.043, 0.011])
    objects.cylinder(
      '#a74e36',
      [x, 0.026, -0.011],
      0.004,
      0.017,
      [0, 0, 0],
      32,
    );
  objects.ellipsoid(
    '#eed9aa',
    [0.022, 0.022, -0.014],
    [0.008, 0.006, 0.008],
    [0, 0, 0],
    24,
  );
  objects.ellipsoid(
    '#e4c9a6',
    [0.038, 0.022, -0.018],
    [0.01, 0.007, 0.007],
    [0, 0, 0],
    24,
  );
  objects.box('#f0ddbc', [-0.042, 0.026, -0.019], [0.012, 0.006, 0.011], 0.001);
  objects.finish();
  const projector = batch(
    room,
    'brick-polaroid-miniature-projector-and-tripod',
    0.28,
    0.18,
  );
  projector.cylinder(
    '#515556',
    [0.047, 0.041, -0.018],
    0.0022,
    0.045,
    [0, 0, 0],
    32,
  );
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    projector.tube(
      '#555a56',
      [
        [0.047, 0.03, -0.018],
        [0.047 + Math.sin(a) * 0.006, 0.0185, -0.018 + Math.cos(a) * 0.006],
      ],
      0.001,
    );
  }
  projector.box(
    '#c4c0a9',
    [0.047, 0.063, -0.017],
    [0.014, 0.011, 0.014],
    0.001,
  );
  projector.torus('#d1ae66', [0.047, 0.071, -0.023], 0.008, 0.0013);
  projector.cylinder(
    '#6a6458',
    [0.047, 0.063, -0.027],
    0.0036,
    0.008,
    [Math.PI / 2, 0, 0],
    48,
  );
  projector.finish();
  root.add(room);
  d.add('happy', [-0.043, 0.109, 0.01175], 0.009, 0.02, [0, Math.PI, 0]);
  d.add('spring', [-0.017, 0.112, 0.01175], 0.022, 0.031, [0, Math.PI, 0]);
  d.add('poster', [-0.029, 0.087, 0.01175], 0.014, 0.02, [0, Math.PI, 0]);
  addFigure(
    root,
    d,
    'brick-polaroid-purple-room-figure',
    [-0.01, 0.026, -0.011],
    true,
  );
}

/** 用户拼给女朋友的粉色拍立得积木，正背均是可旋转的真实立体场景。 */
export function createBrickPolaroid(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'brick-polaroid-keepsake';
  const d = decals(root);
  const body = batch(root, 'brick-polaroid-pink-body-bricks', 0.38);
  // 主机身的正面由不同宽度砖块铺成，背面留出真正的微缩房间凹槽。
  const left = -0.04;
  for (let row = 0; row < 7; row++) {
    const y = 0.018 + row * 0.019;
    const widths = row % 2 ? [0.018, 0.03, 0.03, 0.033] : [0.04, 0.039, 0.032];
    let x = left;
    for (const width of widths) {
      body.box(
        row % 3 === 1 ? palePink : pink,
        [x + width / 2, y, 0.031],
        [width - 0.0003, 0.0187, 0.013],
        0.00045,
      );
      x += width;
    }
  }
  body.box(pink, [-0.057, 0.077, 0], [0.035, 0.142, 0.07], 0.005);
  for (let row = 0; row < 6; row++)
    body.box(
      row % 2 ? palePink : pink,
      [-0.057, 0.023 + row * 0.021, 0.0355],
      [0.034, 0.02065, 0.0032],
      0.0005,
    );
  for (let side = -1; side <= 1; side += 2)
    for (let row = 0; row < 6; row++)
      body.box(
        row % 2 ? palePink : pink,
        [side * 0.0635, 0.027 + row * 0.021, -0.01],
        [0.015, 0.0207, 0.053],
        0.0005,
      );
  for (const y of [0.0075, 0.1455]) {
    for (let i = 0; i < 5; i++)
      body.box(
        i % 2 ? palePink : pink,
        [-0.052 + i * 0.027, y, -0.006],
        [0.0267, 0.015, 0.056],
        0.0005,
      );
  }
  body.box(palePink, [-0.023, 0.151, -0.009], [0.082, 0.006, 0.022], 0.001);
  body.box(
    '#92726c',
    [-0.023, 0.15405, -0.009],
    [0.075, 0.001, 0.0024],
    0.0002,
  );
  body.box(cream, [-0.018, 0.177, -0.0105], [0.081, 0.051, 0.0015], 0.0005);
  for (const x of [-0.053, -0.034, -0.014, 0.006, 0.026, 0.064])
    body.cylinder(palePink, [x, 0.1546, 0.016], 0.0036, 0.0027, [0, 0, 0], 48);
  body.box(palePink, [-0.015, 0.124, 0.04], [0.015, 0.039, 0.008], 0.002);
  for (let i = 0; i < 14; i++)
    body.box(
      '#e1a9ae',
      [-0.015, 0.107 + i * 0.00245, 0.04405],
      [0.012, 0.0007, 0.0003],
      0.0001,
    );
  body.box('#f5c1a4', [0.009, 0.119, 0.039], [0.007, 0.014, 0.006], 0.001);
  for (const y of [0.115, 0.122])
    body.cylinder(
      '#d86e6d',
      [0.009, y, 0.0423],
      0.0012,
      0.0007,
      [Math.PI / 2, 0, 0],
      32,
    );
  body.box('#c6bab2', [-0.037, 0.109, 0.0385], [0.008, 0.012, 0.003], 0.0003);
  body.cylinder(
    '#2d3c37',
    [-0.037, 0.109, 0.0403],
    0.0027,
    0.0011,
    [Math.PI / 2, 0, 0],
    48,
  );
  body.torus(cream, [-0.037, 0.109, 0.041], 0.0028, 0.00065);
  body.box(darkPink, [0.065, 0.117, 0.04], [0.008, 0.012, 0.008], 0.0008);
  body.tube(
    pink,
    [
      [0.074, 0.123, -0.002],
      [0.084, 0.091, -0.002],
      [0.084, 0.044, -0.002],
      [0.072, 0.008, -0.002],
    ],
    0.0028,
  );
  body.cylinder(yellow, [-0.06, 0.158, -0.012], 0.0016, 0.011, [0, 0, 0], 32);
  body.ellipsoid(
    yellow,
    [-0.06, 0.165, -0.012],
    [0.0048, 0.0048, 0.0048],
    [0, 0, 0],
    32,
  );
  body.finish();
  d.add('card', [-0.018, 0.177, -0.0096], 0.0808, 0.05);
  d.add('ducks', [-0.057, 0.062, 0.03725], 0.025, 0.027);
  d.add('cherries', [-0.057, 0.087, 0.03725], 0.021, 0.023);
  d.add('flower', [0.022, 0.143, 0.038], 0.023, 0.026);
  d.add('badge', [-0.07465, 0.085, 0.006], 0.01, 0.027, [0, -Math.PI / 2, 0]);
  d.add('cat', [-0.07465, 0.041, 0.006], 0.012, 0.027, [0, -Math.PI / 2, 0]);
  addFrontLens(root);
  addFigure(root, d, 'brick-polaroid-red-party-girl', [0.045, 0.148, 0.016]);
  addRearRoom(root, d);
  const mini = batch(root, 'brick-polaroid-top-rear-pink-camera', 0.32);
  mini.box(cream, [0.055, 0.144, -0.034], [0.035, 0.026, 0.01], 0.0035);
  mini.box('#ec8a9e', [0.055, 0.142, -0.0394], [0.032, 0.019, 0.0024], 0.002);
  mini.torus('#ed748f', [0.06, 0.143, -0.0418], 0.007, 0.0016);
  mini.cylinder(
    '#242622',
    [0.06, 0.143, -0.043],
    0.0035,
    0.0018,
    [Math.PI / 2, 0, 0],
    48,
  );
  mini.ellipsoid(
    cream,
    [0.061, 0.144, -0.044],
    [0.0014, 0.0014, 0.0005],
    [0, 0, 0],
    24,
  );
  mini.finish();
  d.finish();
  const model = new THREE.Group();
  model.name = 'brick-polaroid-complete-front-and-rear';
  for (const child of [...root.children]) model.add(child);
  model.scale.z = 0.74;
  root.add(model);
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root, true);
  if (Math.abs(bounds.min.y) > 1e-7)
    for (const child of root.children) child.position.y -= bounds.min.y;
  root.updateMatrixWorld(true);
  const actual = new THREE.Box3().setFromObject(root, true);
  let triangles = 0,
    draws = 0;
  root.traverse(object => {
    if (object instanceof THREE.Mesh) {
      triangles +=
        (object.geometry.index?.count ??
          object.geometry.attributes.position.count) / 3;
      draws++;
    }
  });
  root.userData = {
    inspectName: '我为你拼的拍立得',
    inspectable: true,
    frontAxis: '+Z',
    detailProp: 'brick-polaroid',
    radialSegments: RADIAL,
    dimensions: actual.getSize(new THREE.Vector3()).toArray(),
    triangleCount: triangles,
    drawCalls: draws,
    source:
      '用户提供的拍立得积木正背照片，小贴纸精确裁切；机身镜头与房间为独立三维结构',
    origin: 'cabinet-contact-y=0',
  };
  return root;
}
