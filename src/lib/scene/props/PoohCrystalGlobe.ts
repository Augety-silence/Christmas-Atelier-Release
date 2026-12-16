import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import sculptData from '../../../assets/keepsakes/pooh/sculpt.json';

const RADIAL = 96;
const GLASS_RADIUS = 0.102;
const GLASS_Y = 0.145;
const GLASS_BOTTOM = 0.057;
type Vec = [number, number, number];
type Profile = [number, number][];

const colors = {
  blue: '#275bba',
  sky: '#a1c9cd',
  honey: '#f2c948',
  gold: '#e9bf43',
  lightGold: '#edc750',
  red: '#c84632',
  redFold: '#ad382c',
  face: '#735236',
  ink: '#342a23',
  pink: '#e9b2cb',
  palePink: '#f4d2de',
  stripe: '#a43f78',
  tunic: '#d873a5',
};

/** 曲线采样后旋转成型，圆形底座与罩边保留连续曲率。 */
function lathe(profile: Profile, segments = RADIAL) {
  const curve = new THREE.SplineCurve(
    profile.map(p => new THREE.Vector2(...p)),
  );
  const points = curve.getPoints(Math.max(24, profile.length * 4));
  for (const p of points) p.x = Math.max(0, p.x);
  return new THREE.LatheGeometry(points, segments);
}

function tint(geometry: THREE.BufferGeometry, color: string, ceramic = false) {
  const base = new THREE.Color(color);
  const p = geometry.getAttribute('position');
  const values = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const v = ceramic
      ? 0.983 +
        0.017 * Math.sin(p.getY(i) * 278 + p.getX(i) * 63 + p.getZ(i) * 45)
      : 1;
    values[i * 3] = base.r * v;
    values[i * 3 + 1] = base.g * v;
    values[i * 3 + 2] = base.b * v;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(values, 3));
  return geometry;
}

function batch(root: THREE.Group, name: string, roughness = 0.32) {
  const parts: THREE.BufferGeometry[] = [];
  return {
    add(geometry: THREE.BufferGeometry, color: string, ceramic = true) {
      const clean = geometry.index ? geometry.toNonIndexed() : geometry;
      if (clean !== geometry) geometry.dispose();
      clean.deleteAttribute('uv');
      parts.push(tint(clean, color, ceramic));
    },
    ellipsoid(
      color: string,
      at: Vec,
      radii: Vec,
      rotation: Vec = [0, 0, 0],
      segments = 32,
      latitudeSegments = 20,
    ) {
      const small = Math.max(...radii) < 0.006;
      const geometry = new THREE.SphereGeometry(
        1,
        small ? 16 : segments,
        small ? 10 : latitudeSegments,
      );
      geometry.scale(...radii);
      geometry.applyMatrix4(
        new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)),
      );
      geometry.translate(...at);
      this.add(geometry, color);
    },
    tube(color: string, points: Vec[], radius: number, segments = 32, closed = false) {
      const curve = new THREE.CatmullRomCurve3(
        points.map(p => new THREE.Vector3(...p)),
        closed,
      );
      this.add(
        new THREE.TubeGeometry(curve, segments, radius, radius < 0.0015 ? 6 : 8, closed),
        color,
      );
    },
    finish() {
      const geometry = mergeGeometries(parts, false);
      for (const part of parts) part.dispose();
      if (!geometry) throw new Error('维尼水晶球曲面合并失败');
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness,
          metalness: 0,
          color: '#ffffff',
        }),
      );
      mesh.name = name;
      mesh.userData.part = name;
      mesh.castShadow = mesh.receiveShadow = true;
      root.add(mesh);
      return mesh;
    },
  };
}

/** 焊接极点的封闭旋转实体，可沿周向雕出连续蜜滴边。 */
function mouldedRevolve(
  profile: Profile,
  deform: (r: number, y: number, a: number) => [number, number],
) {
  const curve = new THREE.SplineCurve(
    profile.map(p => new THREE.Vector2(...p)),
  );
  const points = curve.getPoints(Math.max(40, profile.length * 4));
  const positions: number[] = [];
  const indices: number[] = [];
  const rings: number[][] = [];
  for (const [i, p] of points.entries()) {
    const radius =
      i === 0 || i === points.length - 1 ? 0 : Math.max(0.000001, p.x);
    const count = radius === 0 ? 1 : RADIAL;
    const ring: number[] = [];
    for (let j = 0; j < count; j++) {
      const angle = (j / RADIAL) * Math.PI * 2;
      const [r, y] = deform(radius, p.y, angle);
      ring.push(positions.length / 3);
      positions.push(Math.sin(angle) * r, y, Math.cos(angle) * r);
    }
    rings.push(ring);
  }
  for (let i = 1; i < rings.length; i++) {
    const a = rings[i - 1];
    const b = rings[i];
    for (let j = 0; j < RADIAL; j++) {
      const next = (j + 1) % RADIAL;
      if (a.length === 1) indices.push(a[0], b[next], b[j]);
      else if (b.length === 1) indices.push(a[j], a[next], b[0]);
      else indices.push(a[j], a[next], b[j], a[next], b[next], b[j]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** 上半底座由一件完整厚蜜罩覆盖，只有底边形成不规则圆润滴垂。 */
function honeyMantle() {
  const profile: Profile = [
    [0, 0.04],
    [0.071, 0.04],
    [0.093, 0.036],
    [0.098, 0.036],
    [0.103, 0.041],
    [0.105, 0.049],
    [0.103, 0.055],
    [0.098, 0.059],
    [0.08, 0.061],
    [0.038, 0.062],
    [0, 0.062],
  ];
  return mouldedRevolve(profile, (radius, y, angle) => {
    const drip = (centre: number, width: number, depth: number) => {
      const d = Math.atan2(Math.sin(angle - centre), Math.cos(angle - centre));
      return depth * Math.exp(-((d / width) ** 2));
    };
    const depth =
      drip(-0.46, 0.25, 0.021) +
      drip(1.16, 0.29, 0.025) +
      drip(2.93, 0.29, 0.023) +
      drip(-2.16, 0.31, 0.013);
    const weight =
      THREE.MathUtils.smoothstep(radius, 0.077, 0.096) *
      (1 - THREE.MathUtils.smoothstep(y, 0.038, 0.057));
    return [radius, y - depth * weight];
  });
}

/** 球顶蜜块同样闭合，边缘厚约一厘米，三片圆润大瓣沿玻璃自然下淌。 */
function honeyCrown() {
  const profile: Profile = [
    [0, 0.244],
    [0.028, 0.242],
    [0.052, 0.233],
    [0.073, 0.224],
    [0.08, 0.227],
    [0.081, 0.232],
    [0.076, 0.24],
    [0.06, 0.249],
    [0.034, 0.254],
    [0, 0.255],
  ];
  return mouldedRevolve(profile, (radius, y, angle) => {
    const lobe = ((Math.cos(angle * 3 - 0.45) + 1) / 2) ** 1.7;
    const reach = THREE.MathUtils.smoothstep(radius, 0.03, 0.07);
    return [radius * (0.83 + 0.23 * lobe), y - 0.009 * lobe * reach];
  });
}

/** Base64 + ZigZag 差分只压缩存储，不改变任何量化坐标。 */
function unpack(encoded: string, count: number, stride: number) {
  const alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array((encoded.length / 4) * 3 - padding);
  let bits = 0;
  let buffer = 0;
  let offset = 0;
  for (let i = 0; i < encoded.length - padding; i++) {
    buffer = (buffer << 6) | alphabet.indexOf(encoded[i]);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[offset++] = (buffer >>> bits) & 255;
    }
  }
  const values = new Int32Array(count);
  const previous = new Int32Array(stride);
  let cursor = 0;
  for (let i = 0; i < count; i++) {
    let value = 0;
    let shift = 0;
    let byte: number;
    do {
      if (cursor >= bytes.length || shift > 28)
        throw new Error('维尼雕塑数据损坏');
      byte = bytes[cursor++];
      value |= (byte & 127) << shift;
      shift += 7;
    } while (byte & 128);
    const channel = i % stride;
    previous[channel] += (value >>> 1) ^ -(value & 1);
    values[i] = previous[channel];
  }
  if (cursor !== bytes.length) throw new Error('维尼雕塑数据长度不匹配');
  return values;
}

/** 预生成的连续曲面在 CPU 解码一次，运行时只上传缓冲。 */
const sculptCache = new Map<
  keyof typeof sculptData.parts,
  {
    position: Float32Array;
    normal: Float32Array;
    index: Uint16Array;
  }
>();
function sculptGeometry(name: keyof typeof sculptData.parts) {
  let data = sculptCache.get(name);
  if (!data) {
    const packed = sculptData.parts[name];
    data = {
      position: Float32Array.from(
        unpack(packed.position, packed.vertexCount * 3, 3),
        n => n / sculptData.positionScale,
      ),
      normal: Float32Array.from(
        unpack(packed.normal, packed.vertexCount * 3, 3),
        n => n / 10000,
      ),
      index: Uint16Array.from(unpack(packed.index, packed.indexCount, 1)),
    };
    sculptCache.set(name, data);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(data.position, 3),
  );
  geometry.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(data.normal, 3),
  );
  geometry.setIndex(new THREE.Uint16BufferAttribute(data.index, 1));
  geometry.userData.sculpture = 'continuous-sdf-surface';
  return geometry;
}

function createPooh() {
  const root = new THREE.Group();
  root.name = 'pooh-hugging-piglet';
  root.userData.insideGlobe = true;
  const skin = batch(root, 'pooh-golden-sculpture', 0.46);
  skin.add(sculptGeometry('poohBody'), colors.gold);
  skin.add(sculptGeometry('poohHead'), colors.lightGold);
  skin.finish();

  const shirt = batch(root, 'pooh-red-shirt-and-collar', 0.52);
  shirt.add(sculptGeometry('poohShirt'), colors.red);
  // 衣缝由最终衣身曲面采样，侧面也贴合胸肩而不会悬空。
  shirt.tube(colors.redFold, sculptData.shirtFeatures.hem as Vec[], 0.00045, 40);
  shirt.tube('#d65a40', sculptData.shirtFeatures.collar as Vec[], 0.0005, 36);
  for (const cuff of sculptData.shirtFeatures.cuffs)
    shirt.tube(colors.redFold, cuff as Vec[], 0.0004, 40, true);
  shirt.finish();

  const face = batch(root, 'pooh-face-eyes-brows-and-smile', 0.55);
  // 鼻背与周缘沿实际吻部曲面埋入，前部仅保留轻微圆润浮雕。
  face.add(sculptGeometry('poohNose'), colors.ink);
  for (const at of sculptData.poohFeatures.eyes)
    face.ellipsoid(colors.ink, at as Vec, [0.0016, 0.0021, 0.0012]);
  for (const row of sculptData.poohFeatures.brows)
    face.tube(colors.ink, row as Vec[], 0.0005, 32);
  face.tube(colors.ink, sculptData.poohFeatures.smile as Vec[], 0.00042, 44);
  face.finish();
  return root;
}

function createPiglet() {
  const root = new THREE.Group();
  root.name = 'piglet-in-pooh-embrace';
  root.userData.insideGlobe = true;
  const skin = batch(root, 'piglet-pink-sculpture', 0.48);
  skin.add(sculptGeometry('piglet'), colors.palePink);
  skin.finish();
  const dress = batch(root, 'piglet-striped-pink-tunic', 0.58);
  dress.ellipsoid(
    colors.tunic,
    sculptData.pigletFeatures.bodyCentre as Vec,
    [0.0118, 0.0218, 0.0131],
    [0, 0, 0],
    40,
    48,
  );
  // 条纹染在衣料表面，替代凸起圆管，保持侧面的柔和身形。
  const tunic = dress.finish();
  const tunicPositions = tunic.geometry.getAttribute('position');
  const tunicColors = tunic.geometry.getAttribute('color');
  const basePink = new THREE.Color(colors.tunic);
  const stripePink = new THREE.Color(colors.stripe);
  const dyed = new THREE.Color();
  for (let i = 0; i < tunicPositions.count; i++) {
    const y = tunicPositions.getY(i);
    const distance = Math.min(...[0.079, 0.087, 0.095, 0.103].map(band => Math.abs(y - band)));
    const stripe = 1 - THREE.MathUtils.smoothstep(distance, 0.0005, 0.0009);
    dyed.copy(basePink).lerp(stripePink, stripe * 0.88);
    tunicColors.setXYZ(i, dyed.r, dyed.g, dyed.b);
  }
  const face = batch(root, 'piglet-face-and-ear-centres', 0.55);
  for (const ear of sculptData.pigletFeatures.ears)
    face.ellipsoid(
      '#d889ad', ear.centre as Vec, [0.0044, 0.010, 0.0006],
      ear.rotation as Vec, 40,
    );
  for (const at of sculptData.pigletFeatures.eyes)
    face.ellipsoid(colors.ink, at as Vec, [0.00105, 0.0013, 0.0007],
      sculptData.pigletFeatures.headRotation as Vec);
  face.ellipsoid('#c98b9e', sculptData.pigletFeatures.nose as Vec, [0.002, 0.0013, 0.0008],
    sculptData.pigletFeatures.headRotation as Vec);
  face.tube(colors.ink, sculptData.pigletFeatures.smile as Vec[], 0.0003, 32);
  for (const row of sculptData.pigletFeatures.brows)
    face.tube('#bb906f', row as Vec[], 0.00035, 24);
  face.finish();
  // 小猪转头倚靠维尼，绕躯干中心侧倾，脚底仍落在蜜色底台。
  const centre = new THREE.Vector3(...sculptData.pigletFeatures.bodyCentre as Vec);
  root.rotation.z = 0.25;
  root.position.copy(centre).sub(centre.clone().applyEuler(root.rotation));
  root.position.y -= 0.0008;
  root.userData.embraceLean = 0.25;
  return root;
}

function createBee() {
  const root = new THREE.Group();
  root.name = 'honey-crown-little-bee';
  const body = batch(root, 'bee-yellow-body-and-brown-bands', 0.31);
  body.ellipsoid(colors.honey, [0.004, 0.261, 0.002], [0.017, 0.012, 0.012]);
  body.ellipsoid(colors.honey, [-0.017, 0.265, 0.006], [0.011, 0.011, 0.011]);
  for (const x of [-0.001, 0.009]) {
    const ring = new THREE.TorusGeometry(0.0115, 0.0019, 10, 64);
    ring.rotateY(Math.PI / 2);
    ring.translate(x, 0.261, 0.002);
    body.add(ring, '#a57535');
  }
  body.ellipsoid(colors.face, [-0.019, 0.267, 0.015], [0.0013, 0.0015, 0.0009]);
  body.ellipsoid(colors.face, [-0.025, 0.267, 0.011], [0.0011, 0.0014, 0.0008]);
  body.tube(
    colors.honey,
    [
      [-0.022, 0.273, 0.003],
      [-0.025, 0.279, 0.004],
      [-0.025, 0.282, 0.006],
    ],
    0.0012,
  );
  body.tube(
    colors.honey,
    [
      [-0.013, 0.275, 0.003],
      [-0.011, 0.281, 0.003],
      [-0.012, 0.284, 0.004],
    ],
    0.0012,
  );
  body.finish();
  // 翅膀用光滑浅蓝釉质，和照片中半透明翼同样保留实体厚度。
  const wings = batch(root, 'bee-pale-blue-wings', 0.2);
  wings.ellipsoid(
    '#bad7dc',
    [0.004, 0.279, -0.01],
    [0.012, 0.016, 0.004],
    [-0.36, 0.08, -0.16],
  );
  wings.ellipsoid(
    '#c9dee0',
    [-0.002, 0.279, 0.015],
    [0.011, 0.015, 0.0035],
    [0.44, 0.08, 0.26],
  );
  wings.finish();
  return root;
}

function addGlitter(root: THREE.Group) {
  const positions: number[] = [];
  const values: number[] = [];
  let seed = 129742;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const palette = ['#efd18b', '#e9a9cd', '#93dbc8', '#c6c2ec', '#f5eac4'];
  for (let i = 0; i < 360; i++) {
    let x: number;
    let y: number;
    let z: number;
    do {
      x = (rand() - 0.5) * 0.186;
      y = 0.059 + rand() * 0.18;
      z = (rand() - 0.5) * 0.186;
    } while (Math.hypot(x, y - GLASS_Y, z) > GLASS_RADIUS - 0.004);
    positions.push(x, y, z);
    const color = new THREE.Color(palette[i % palette.length]);
    values.push(color.r, color.g, color.b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(values, 3));
  const material = new THREE.PointsMaterial({
    size: 0.00095,
    vertexColors: true,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'pooh-globe-iridescent-glitter';
  points.renderOrder = 3;
  root.add(points);
}

function addGlass(root: THREE.Group) {
  const theta = Math.acos((GLASS_BOTTOM - GLASS_Y) / GLASS_RADIUS);
  const geometry = new THREE.SphereGeometry(
    GLASS_RADIUS,
    RADIAL,
    48,
    0,
    Math.PI * 2,
    0,
    theta,
  );
  geometry.translate(0, GLASS_Y, 0);
  // 共用已有雪景球的单层边缘反射方式，不用整幅透射 pass。
  const material = new THREE.ShaderMaterial({
    uniforms: {
      tint: { value: new THREE.Color('#b9d5d9') },
      giftOpacity: { value: 1 },
    },
    vertexShader: `varying vec3 viewNormal; varying vec3 viewDirection;
      void main() { vec4 p = modelViewMatrix * vec4(position, 1.0);
        viewNormal = normalize(normalMatrix * normal); viewDirection = normalize(-p.xyz);
        gl_Position = projectionMatrix * p; }`,
    fragmentShader: `uniform vec3 tint; uniform float giftOpacity;
      varying vec3 viewNormal; varying vec3 viewDirection;
      void main() { float edge = pow(clamp(1.0 - abs(dot(normalize(viewNormal), normalize(viewDirection))), 0.0, 1.0), 3.6);
        float glint = pow(max(dot(normalize(viewNormal), normalize(vec3(-0.5, 0.58, 0.65))), 0.0), 72.0);
        vec3 color = mix(tint, vec3(1.0), glint);
        gl_FragColor = vec4(color, (0.022 + edge * 0.34 + glint * 0.47) * giftOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  const glass = new THREE.Mesh(geometry, material);
  glass.name = 'pooh-single-glass-shell';
  glass.renderOrder = 4;
  glass.userData.part = 'glass';
  glass.userData.opening = 'seated-in-honey-collar';
  root.add(glass);
}

/** 根据用户正背照片复刻的维尼与小猪水晶球，单位为米，正面 +Z。 */
export function createPoohCrystalGlobe(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'pooh-crystal-keepsake';
  const base = batch(root, 'pooh-blue-base-and-cyan-middle', 0.22);
  base.add(
    lathe([
      [0, 0],
      [0.09, 0],
      [0.094, 0.003],
      [0.095, 0.009],
      [0.093, 0.014],
      [0.087, 0.016],
      [0, 0.016],
    ]),
    colors.blue,
  );
  base.add(
    lathe([
      [0, 0.014],
      [0.085, 0.014],
      [0.091, 0.02],
      [0.091, 0.035],
      [0.087, 0.043],
      [0, 0.043],
    ]),
    colors.sky,
  );
  base.finish();
  const honey = batch(root, 'pooh-continuous-honey-drips-and-crown', 0.25);
  honey.add(honeyMantle(), colors.honey);
  honey.add(honeyCrown(), colors.honey);
  honey.finish();
  root.add(createPooh(), createPiglet(), createBee());
  addGlitter(root);
  addGlass(root);
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root, true);
  // SplineCurve 会在平底周边有微量过冲，校准真实最低点再放到层板。
  if (Math.abs(bounds.min.y) > 1e-7) {
    for (const child of root.children) child.position.y -= bounds.min.y;
    root.updateMatrixWorld(true);
  }
  const finalBounds = new THREE.Box3().setFromObject(root, true);
  let triangles = 0;
  let drawCalls = 0;
  root.traverse(object => {
    if (object instanceof THREE.Mesh) {
      triangles +=
        (object.geometry.index?.count ??
          object.geometry.getAttribute('position').count) / 3;
      drawCalls++;
    } else if (object instanceof THREE.Points) drawCalls++;
  });
  root.userData = {
    inspectName: '维尼与小猪水晶球',
    detailProp: 'pooh-crystal-globe',
    radialSegments: RADIAL,
    glassRadius: GLASS_RADIUS,
    glassCenterY: GLASS_Y - bounds.min.y,
    source: '用户提供的正面与背面实拍照片',
    frontAxis: '+Z',
    triangleCount: triangles,
    drawCalls,
    dimensions: finalBounds.getSize(new THREE.Vector3()).toArray(),
    origin: 'cabinet-contact-y=0',
  };
  return root;
}
