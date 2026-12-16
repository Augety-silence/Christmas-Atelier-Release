import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  type PlushField,
  createPlushField,
  createPlushSurface,
} from './SofaPlushSurface';

type SoftPart = {
  radius: [number, number, number];
  at: [number, number, number];
  turn?: [number, number, number];
  fibres?: number;
  foldedPigEar?: boolean;
  pigEarLining?: boolean;
};

const UP = new THREE.Vector3(0, 1, 0);
let dogSurfaceTemplate: THREE.BufferGeometry | undefined;
let pigSurfaceTemplate: THREE.BufferGeometry | undefined;

function rng(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function orientation(part: SoftPart) {
  return new THREE.Quaternion().setFromEuler(
    new THREE.Euler(...(part.turn || [0, 0, 0])),
  );
}

function earWidth(radius: number, t: number) {
  return (
    (radius * Math.sin((Math.min(1, t / 0.22) * Math.PI) / 2) * (1 - t) ** 0.62) / 0.86
  );
}

function earFold(x: number, t: number, width: number) {
  const roundedCrease = Math.sqrt((x / width) ** 2 + 0.0064) - 0.08;
  return (
    (roundedCrease * 0.006 - 0.0014) * Math.sin(t * Math.PI) +
    THREE.MathUtils.smoothstep(t, 0.48, 1) * 0.013
  );
}

/** 变形现有闭合球网格：宽耳根、圆润三角尖和向前折下的布面，保留两侧厚度。 */
function foldEarPoint(point: THREE.Vector3, part: SoftPart) {
  if (!part.foldedPigEar) return point;
  const yn = THREE.MathUtils.clamp(point.y / part.radius[1], -1, 1);
  const t = (yn + 1) / 2;
  const circle = Math.sqrt(Math.max(0, 1 - yn * yn));
  point.x =
    circle > 1e-7
      ? (point.x * earWidth(part.radius[0], t)) / (part.radius[0] * circle)
      : 0;
  if (part.pigEarLining) {
    // 内衬顺着同一个外耳曲面贴合，避免红色圆片悬在耳朵前方。
    const outerY = point.y + 0.001;
    const outerT = (outerY / 0.019 + 1) / 2;
    const outerWidth = earWidth(0.027, outerT);
    const outerCircle = Math.sqrt(Math.max(0, 1 - (outerY / 0.019) ** 2));
    const outerDepth =
      0.011 *
      outerCircle *
      Math.sqrt(Math.max(0, 1 - (point.x / outerWidth) ** 2));
    point.z =
      outerDepth +
      earFold(point.x, outerT, 0.027) -
      0.008 +
      0.00045 +
      (point.z / part.radius[2]) * 0.0003;
  } else point.z += earFold(point.x, t, part.radius[0]);
  return point;
}

function softGeometry(part: SoftPart, around = 64, rows = 20) {
  const geometry = new THREE.SphereGeometry(1, around, rows);
  geometry.scale(...part.radius);
  if (part.foldedPigEar) {
    const positions = geometry.getAttribute('position');
    const previousNormals = geometry.getAttribute('normal').clone();
    const point = new THREE.Vector3();
    for (let i = 0; i < positions.count; i++) {
      foldEarPoint(point.fromBufferAttribute(positions, i), part);
      positions.setXYZ(i, point.x, point.y, point.z);
    }
    geometry.computeVertexNormals();
    const normals = geometry.getAttribute('normal');
    for (let i = 0; i < normals.count; i++)
      if (Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i)) < 0.5) {
        normals.setXYZ(
          i,
          previousNormals.getX(i),
          previousNormals.getY(i),
          previousNormals.getZ(i),
        );
      }
  }
  geometry.applyQuaternion(orientation(part));
  geometry.translate(...part.at);
  return geometry;
}

function merge(geometries: THREE.BufferGeometry[]) {
  const result = mergeGeometries(geometries, false)!;
  geometries.forEach(geometry => geometry.dispose());
  return result;
}

function seam(points: THREE.Vector3[], radius = 0.00045, segments = 28) {
  return new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(points),
    segments,
    radius,
    5,
    false,
  );
}

/** 循环贴图负责微观绒面，实体纤维只补充近景和轮廓，不重复乘色。 */
function coatTexture(color: string, curled: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const random = rng(curled ? 819 : 301);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < (curled ? 4200 : 7300); i++) {
    const x = random() * 512;
    const y = random() * 512;
    ctx.lineWidth = curled ? 1.4 : 0.5;
    ctx.strokeStyle = i % 3 ? 'rgba(255,255,255,.16)' : 'rgba(107,76,62,.06)';
    ctx.beginPath();
    if (curled)
      ctx.arc(x, y, 1.2 + random() * 2.9, random() * 2, 4.2 + random(), false);
    else {
      ctx.moveTo(x, y);
      ctx.lineTo(x + random() * 0.5, y + 1.1 + random());
    }
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(curled ? 2 : 3, curled ? 2 : 3);
  return texture;
}

function coatNormal(curled: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#8080ff';
  ctx.fillRect(0, 0, 256, 256);
  const random = rng(curled ? 713 : 406);
  for (let i = 0; i < 1500; i++) {
    const x = random() * 256;
    const y = random() * 256;
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = i % 2 ? 'rgba(159,133,243,.29)' : 'rgba(104,119,249,.29)';
    ctx.beginPath();
    if (curled) ctx.arc(x, y, 1 + random() * 1.8, 0, Math.PI * 1.7);
    else {
      ctx.moveTo(x, y);
      ctx.lineTo(x + 0.6, y + 2);
    }
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 3);
  return texture;
}

function coat(color: string, curled: boolean) {
  return new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    map: coatTexture(color, curled),
    normalMap: coatNormal(curled),
    normalScale: new THREE.Vector2(curled ? 0.25 : 0.12, curled ? 0.25 : 0.12),
    roughness: 0.98,
    metalness: 0,
    sheen: 0.8,
    sheenColor: '#fff4e9',
    sheenRoughness: 0.92,
  });
}

/** 合并三段纤维卡片；狗的纤维随法线扭成小卷，猪为极短柔绒。 */
function fibres(
  parts: SoftPart[],
  color: string,
  curled: boolean,
  field?: PlushField,
) {
  const vertices: number[] = [];
  const colors: number[] = [];
  const random = rng(curled ? 8991 : 7428);
  const tint = new THREE.Color(color);
  for (const part of parts) {
    const rotation = orientation(part);
    const center = new THREE.Vector3(...part.at);
    for (let i = 0; i < (part.fibres || 0); i++) {
      const azimuth = random() * Math.PI * 2;
      const y = random() * 2 - 1;
      const ring = Math.sqrt(1 - y * y);
      const normal = new THREE.Vector3(
        (ring * Math.sin(azimuth)) / part.radius[0],
        y / part.radius[1],
        (ring * Math.cos(azimuth)) / part.radius[2],
      )
        .normalize()
        .applyQuaternion(rotation);
      const start = foldEarPoint(
        new THREE.Vector3(
          ring * Math.sin(azimuth) * part.radius[0],
          y * part.radius[1],
          ring * Math.cos(azimuth) * part.radius[2],
        ),
        part,
      )
        .applyQuaternion(rotation)
        .add(center);
      if (field && !part.foldedPigEar) {
        if (!field.project(start)) continue;
        field.normal(start, normal);
      }
      if (start.y < 0.004 || normal.y < -0.85) continue;
      // 绣线、鼻头与嘴部前方让出空间，避免毛发覆盖表情。
      if (
        start.z > (curled ? 0.205 : 0.141) &&
        Math.abs(start.x) < (curled ? 0.048 : 0.073) &&
        start.y < 0.094
      )
        continue;
      const tangent =
        Math.abs(normal.dot(UP)) > 0.9
          ? new THREE.Vector3(1, 0, 0).cross(normal).normalize()
          : UP.clone().cross(normal).normalize();
      const binormal = normal.clone().cross(tangent).normalize();
      const length = curled
        ? 0.003 + random() * 0.0035
        : 0.0006 + random() * 0.0009;
      const width = curled ? 0.00045 : 0.00018;
      const phase = random() * Math.PI * 2;
      const points: THREE.Vector3[] = [];
      for (let j = 0; j <= 3; j++) {
        const u = j / 3;
        const angle = phase + u * (curled ? 4.6 : 0.4);
        points.push(
          start
            .clone()
            .addScaledVector(normal, length * u * (curled ? 0.58 : 0.85))
            .addScaledVector(
              tangent,
              (Math.cos(angle) - Math.cos(phase)) *
                length *
                (curled ? 0.34 : 0.09),
            )
            .addScaledVector(
              binormal,
              (Math.sin(angle) - Math.sin(phase)) *
                length *
                (curled ? 0.34 : 0.09),
            ),
        );
      }
      const shade = 0.97 + random() * 0.055;
      for (let j = 0; j < 3; j++) {
        const side = tangent.clone().multiplyScalar(width * (1 - j * 0.12));
        const nextSide = tangent
          .clone()
          .multiplyScalar(width * (0.88 - j * 0.12));
        const quad = [
          points[j].clone().sub(side),
          points[j].clone().add(side),
          points[j + 1].clone().sub(nextSide),
          points[j].clone().add(side),
          points[j + 1].clone().add(nextSide),
          points[j + 1].clone().sub(nextSide),
        ];
        for (const point of quad) {
          vertices.push(point.x, point.y, point.z);
          colors.push(tint.r * shade, tint.g * shade, tint.b * shade);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(vertices, 3),
  );
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function add(
  root: THREE.Group,
  name: string,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.userData.part = name;
  mesh.castShadow = mesh.receiveShadow = true;
  root.add(mesh);
  return mesh;
}

function addCoat(
  root: THREE.Group,
  parts: SoftPart[],
  color: string,
  curled: boolean,
) {
  const core = curled ? parts : parts.filter(part => !part.foldedPigEar);
  const field = createPlushField(core, curled ? 0.014 : 0.018);
  let geometry: THREE.BufferGeometry;
  if (curled) {
    dogSurfaceTemplate ??= createPlushSurface(field);
    geometry = dogSurfaceTemplate.clone();
  } else {
    pigSurfaceTemplate ??= createPlushSurface(field);
    geometry = pigSurfaceTemplate.clone();
  }
  add(
    root,
    curled ? 'dog-curled-cream-cloth-shell' : 'pig-soft-pink-cloth-shell',
    geometry,
    coat(color, curled),
  );
  if (!curled)
    add(
      root,
      'pig-folded-soft-cloth-ears',
      merge(
        parts.filter(part => part.foldedPigEar).map(part => softGeometry(part)),
      ),
      coat(color, false),
    );
  const fuzz = add(
    root,
    curled ? 'dog-curled-silhouette-fibres' : 'pig-short-velvet-fibres',
    fibres(parts, color, curled, field),
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 1,
      metalness: 0,
      side: THREE.DoubleSide,
    }),
  );
  fuzz.userData.fibreStyle = curled ? 'curled' : 'short-velvet';
  fuzz.userData.colorAppliedOnce = true;
  return field;
}

function finish(
  root: THREE.Group,
  dimensions: [number, number, number],
  measured: boolean,
) {
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  const size = bounds.getSize(new THREE.Vector3());
  const scale = new THREE.Vector3(
    dimensions[0] / size.x,
    dimensions[1] / size.y,
    dimensions[2] / size.z,
  );
  const center = bounds.getCenter(new THREE.Vector3());
  for (const object of root.children) {
    if (!(object instanceof THREE.Mesh)) continue;
    object.geometry.translate(-center.x, -bounds.min.y, -center.z);
    object.geometry.scale(scale.x, scale.y, scale.z);
    object.geometry.computeBoundingBox();
    object.geometry.computeBoundingSphere();
  }
  root.updateMatrixWorld(true);
  root.userData.dimensions = dimensions;
  root.userData.dimensionsMeasured = measured;
  root.userData.reference = root.name.includes('pig')
    ? '用户附件的小猪 B-BO；按用户要求增厚为饱满软枕'
    : '用户附件的乳白卷毛趴趴狗；尺度按照片估计';
  if (root.userData.connectionGuides) {
    root.userData.connectionGuides = root.userData.connectionGuides.map(
      (guide: { name: string; points: number[][] }) => ({
        name: guide.name,
        points: guide.points.map(point =>
          new THREE.Vector3(...(point as [number, number, number]))
            .add(new THREE.Vector3(-center.x, -bounds.min.y, -center.z))
            .multiply(scale)
            .toArray(),
        ),
      }),
    );
  }
  let triangles = 0;
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    triangles +=
      (object.geometry.index?.count ??
        object.geometry.getAttribute('position').count) / 3;
  });
  root.userData.triangleCount = triangles;
  root.userData.drawCalls = root.children.length;
  root.userData.softKeepsake = true;
  return root;
}

/** 保留 23 cm 宽、37 cm 长；按用户要求把软枕体积增厚到 18.5 cm。 */
export function createSofaPigPlush(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'sofa-pig-plush-keepsake';
  root.userData.inspectName = '你送我的趴趴猪';
  root.userData.earStyle = 'soft-rounded-folded-leaf';
  root.userData.referenceDimensions = [0.23, 0.14, 0.37];
  root.userData.volumeAdjustment = '按用户要求增加高度，使抱枕饱满圆润';
  root.userData.bodyConstruction = 'single-smooth-body-and-legs';
  root.userData.connectionGuides = [];
  const pink = '#f3cbd2';
  const parts: SoftPart[] = [
    // 后身保留长枕比例，前端有圆额头和软颊吻；不是一根长椭球贴表情。
    { radius: [0.086, 0.065, 0.135], at: [0, 0.068, -0.025], fibres: 1900 },
    { radius: [0.096, 0.06, 0.076], at: [0, 0.067, 0.091], fibres: 850 },
    { radius: [0.043, 0.027, 0.033], at: [0, 0.049, 0.151], fibres: 90 },
  ];
  for (const side of [-1, 1]) {
    // 肩到爪用一段长软体承接，避免双椭球在近侧肩根形成鼓结。
    parts.push({
      radius: [0.038, 0.028, 0.058],
      at: [side * 0.086, 0.032, 0.102],
      turn: [0, side * 0.3, 0],
      fibres: 145,
    });
    parts.push({
      radius: [0.038, 0.027, 0.054],
      at: [side * 0.082, 0.031, -0.11],
      turn: [0, side * -0.24, 0],
      fibres: 115,
    });
    root.userData.connectionGuides.push({
      name: side < 0 ? 'left-foreleg' : 'right-foreleg',
      points: [
        [side * 0.052, 0.049, 0.058],
        [side * 0.079, 0.034, 0.094],
        [side * 0.103, 0.025, 0.119],
      ],
    });
    root.userData.connectionGuides.push({
      name: side < 0 ? 'left-hindleg' : 'right-hindleg',
      points: [
        [side * 0.052, 0.051, -0.068],
        [side * 0.075, 0.034, -0.101],
        [side * 0.097, 0.024, -0.123],
      ],
    });
    parts.push({
      radius: [0.027, 0.019, 0.011],
      at: [side * 0.068, 0.119, 0.095],
      turn: [0.48, side * 0.22, side * -0.38],
      fibres: 90,
      foldedPigEar: true,
    });
  }
  const pigField = addCoat(root, parts, pink, false);
  const onPigCoat = (point: THREE.Vector3) => {
    pigField.project(point);
    return point.addScaledVector(pigField.normal(point), 0.0005);
  };
  // 用正面射线式求根将刺绣贴在额头实际最前表面；投影失败不留悬空线。
  const facePoint = (x: number, y: number, lift = 0.0006) => {
    let outside = 0.24, inside = outside;
    for (let z = outside - 0.002; z > -0.02; z -= 0.002) {
      if (pigField.value(x, y, z) <= 0) { inside = z; break; }
      outside = z;
    }
    for (let i = 0; i < 16; i++) {
      const z = (outside + inside) / 2;
      if (pigField.value(x, y, z) > 0) outside = z; else inside = z;
    }
    return new THREE.Vector3(x, y, (outside + inside) / 2 + lift);
  };
  const innerEars: THREE.BufferGeometry[] = [];
  const stitchLines: THREE.BufferGeometry[] = [];
  const eyes: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    innerEars.push(
      softGeometry(
        {
          radius: [0.017, 0.0135, 0.003],
          at: [side * 0.068, 0.12, 0.103],
          turn: [0.48, side * 0.22, side * -0.38],
          foldedPigEar: true,
          pigEarLining: true,
        },
        48,
        16,
      ),
    );
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      points.push(facePoint(
        side * 0.039 + (t - 0.5) * 0.027,
        0.079 - Math.sin(t * Math.PI) * 0.0065,
      ));
    }

    eyes.push(seam(points, 0.0013, 22));
    for (const toe of [-1, 1]) {
      stitchLines.push(
        seam(
          [
            onPigCoat(
              new THREE.Vector3(side * 0.11 + toe * 0.005, 0.012, 0.15),
            ),
            onPigCoat(
              new THREE.Vector3(side * 0.11 + toe * 0.005, 0.019, 0.153),
            ),
            onPigCoat(
              new THREE.Vector3(side * 0.11 + toe * 0.005, 0.027, 0.15),
            ),
          ],
          0.00033,
          12,
        ),
      );
    }
  }
  add(
    root,
    'pig-folded-rosy-ear-linings',
    merge(innerEars),
    new THREE.MeshStandardMaterial({ color: '#ee9995', roughness: 0.98 }),
  );
  add(
    root,
    'pig-sleepy-brown-embroidered-eyes',
    merge(eyes),
    new THREE.MeshStandardMaterial({ color: '#583833', roughness: 1 }),
  );
  const noseY = 0.05;
  const noseZ = facePoint(0, noseY, 0).z + 0.002;
  const nose = add(
    root, 'pig-pink-oval-snout',
    softGeometry({ radius: [0.03, 0.015, 0.012], at: [0, noseY, noseZ] }),
    new THREE.MeshStandardMaterial({ color: '#e992a5', roughness: 0.97 }),
  );
  nose.userData.softMuzzleDepth = 0.024;
  const nostrils = [-1, 1].map(side =>
    softGeometry({ radius: [0.0021, 0.0035, 0.001], at: [side * 0.0075, noseY, noseZ + 0.0116] }, 32, 12),
  );
  add(root, 'pig-small-embroidered-nostrils', merge(nostrils), new THREE.MeshStandardMaterial({ color: '#69413c', roughness: 1 }));
  const smile = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    smile.push(facePoint((t - 0.5) * 0.018, 0.028 - Math.sin(t * Math.PI) * 0.0028, 0.0007));
  }
  stitchLines.push(seam(smile, 0.0005, 24));
  const blushCanvas = document.createElement('canvas');
  blushCanvas.width = blushCanvas.height = 128;
  const ctx = blushCanvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(64, 64, 2, 64, 64, 60);
  gradient.addColorStop(0, 'rgba(229,122,135,.38)');
  gradient.addColorStop(0.65, 'rgba(233,135,144,.18)');
  gradient.addColorStop(1, 'rgba(240,183,190,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const blushMap = new THREE.CanvasTexture(blushCanvas);
  blushMap.colorSpace = THREE.SRGBColorSpace;
  const cheeks: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const cheek = new THREE.PlaneGeometry(0.038, 0.029, 12, 10);
    const positions = cheek.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i) + side * 0.05;
      const y = positions.getY(i) + 0.047;
      const point = facePoint(x, y, 0.00065);
      positions.setXYZ(i, point.x, point.y, point.z);
    }
    cheek.computeVertexNormals();
    cheeks.push(cheek);
  }
  add(
    root,
    'pig-soft-blended-rosy-cheeks',
    merge(cheeks),
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: blushMap,
      transparent: true,
      depthWrite: false,
      roughness: 1,
    }),
  );
  const centerSeam: THREE.Vector3[] = [];
  for (let i = 0; i <= 18; i++) {
    const angle = (i / 18) * 1.5;
    centerSeam.push(
      onPigCoat(
        new THREE.Vector3(
          0,
          0.067 - Math.cos(angle) * 0.0662,
          Math.sin(angle) * 0.1682,
        ),
      ),
    );
  }
  stitchLines.push(seam(centerSeam, 0.00035));
  add(
    root,
    'pig-soft-fabric-seams-and-toes',
    merge(stitchLines),
    new THREE.MeshStandardMaterial({ color: '#e8c4c1', roughness: 1 }),
  );
  const tail: THREE.Vector3[] = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const angle = t * Math.PI * 3.3;
    tail.push(
      new THREE.Vector3(
        Math.sin(angle) * 0.008 * t,
        0.077 + Math.cos(angle) * 0.007 * t,
        -0.158 - t * 0.025,
      ),
    );
  }
  add(
    root,
    'pig-little-curled-fabric-tail',
    seam(tail, 0.0026, 60),
    coat(pink, false),
  );
  return finish(root, [0.23, 0.185, 0.37], false);
}

/** 乳白卷绒趴趴狗；长身、四短爪、长垂耳和闭眼，正面朝 +Z。 */
export function createSofaDogPlush(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'sofa-dog-plush-keepsake';
  root.userData.inspectName = '你送我的趴趴狗';
  root.userData.bodyConstruction = 'single-smooth-union';
  root.userData.connectionGuides = [];
  const ivory = '#f5eee5';
  const parts: SoftPart[] = [
    { radius: [0.071, 0.052, 0.173], at: [0, 0.063, -0.043], fibres: 1500 },
    {
      radius: [0.06, 0.048, 0.069],
      at: [0, 0.068, 0.148],
      turn: [-0.12, 0.05, -0.08],
      fibres: 620,
    },
    {
      radius: [0.02, 0.037, 0.035],
      at: [0, 0.078, -0.198],
      turn: [-0.52, 0, 0.2],
      fibres: 90,
    },
  ];
  for (const side of [-1, 1]) {
    // 肩部和后腿根有真实填充体积，四爪从连续的躯干布面里伸出。
    parts.push({
      radius: [0.036, 0.036, 0.057],
      at: [side * 0.04, 0.051, 0.116],
      turn: [0, side * 0.1, 0],
    });
    parts.push({
      radius: [0.037, 0.036, 0.055],
      at: [side * 0.044, 0.046, -0.143],
      turn: [0, side * -0.18, 0],
    });
    root.userData.connectionGuides.push({
      name: side < 0 ? 'left-foreleg' : 'right-foreleg',
      points: [
        [side * 0.031, 0.061, 0.098],
        [side * 0.04, 0.048, 0.145],
        [side * 0.047, 0.026, 0.19],
      ],
    });
    root.userData.connectionGuides.push({
      name: side < 0 ? 'left-hindleg' : 'right-hindleg',
      points: [
        [side * 0.025, 0.063, -0.112],
        [side * 0.044, 0.045, -0.145],
        [side * 0.061, 0.024, -0.163],
      ],
    });
    parts.push({
      radius: [0.026, 0.023, 0.049],
      at: [side * 0.047, 0.023, 0.19],
      turn: [0, side * 0.12, 0],
      fibres: 140,
    });
    parts.push({
      radius: [0.027, 0.02, 0.042],
      at: [side * 0.062, 0.021, -0.163],
      turn: [0, side * -0.42, 0],
      fibres: 100,
    });
    parts.push({
      radius: [0.029, 0.048, 0.022],
      at: [side * 0.062, 0.053, 0.149],
      turn: [-0.2, side * 0.12, side * 0.23],
      fibres: 230,
    });
    parts.push({
      radius: [0.026, 0.021, 0.028],
      at: [side * 0.017, 0.046, 0.201],
      fibres: 50,
    });
  }
  const bodyField = addCoat(root, parts, ivory, true)!;
  const onCoat = (point: THREE.Vector3) => {
    bodyField.project(point);
    return point.addScaledVector(bodyField.normal(point), 0.0007);
  };
  const eyes: THREE.BufferGeometry[] = [];
  const pawStitches: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      points.push(
        onCoat(
          new THREE.Vector3(
            side * 0.028 + (t - 0.5) * 0.018,
            0.079 - Math.sin(t * Math.PI) * 0.0026,
            0.208 - Math.abs(t - 0.5) * 0.002,
          ),
        ),
      );
    }
    eyes.push(seam(points, 0.0009, 20));
    for (const toe of [-1, 1]) {
      pawStitches.push(
        seam(
          [
            new THREE.Vector3(side * 0.047 + toe * 0.006, 0.013, 0.235),
            new THREE.Vector3(side * 0.047 + toe * 0.006, 0.019, 0.237),
            new THREE.Vector3(side * 0.047 + toe * 0.006, 0.025, 0.234),
          ],
          0.00042,
          12,
        ),
      );
    }
  }
  const black = new THREE.MeshStandardMaterial({
    color: '#292729',
    roughness: 0.95,
  });
  add(root, 'dog-sleepy-embroidered-eyes', merge(eyes), black);
  const nose = softGeometry(
    { radius: [0.012, 0.009, 0.005], at: [-0.002, 0.049, 0.229] },
    64,
    20,
  );
  add(
    root,
    'dog-small-rounded-black-nose',
    nose,
    new THREE.MeshStandardMaterial({ color: '#232224', roughness: 0.63 }),
  );
  const mouth = [
    seam(
      [
        new THREE.Vector3(-0.002, 0.043, 0.232),
        new THREE.Vector3(-0.002, 0.037, 0.232),
        new THREE.Vector3(-0.007, 0.036, 0.229),
      ],
      0.0006,
      16,
    ),
  ];
  add(root, 'dog-tiny-embroidered-mouth', merge(mouth), black);
  add(
    root,
    'dog-cream-paw-seams',
    merge(pawStitches),
    new THREE.MeshStandardMaterial({ color: '#d9cdc1', roughness: 1 }),
  );
  return finish(root, [0.22, 0.15, 0.5], false);
}
