import * as THREE from 'three';

export type ChristmasStockingVariant = 'burgundy' | 'forest' | 'sage';

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;

// The entire leg, ankle, heel and toe share one curved, inflated cloth surface.
// The opening is at y=0; +z faces the room and the toe points towards +x.
const spine = new THREE.CatmullRomCurve3(
  [
    new THREE.Vector3(0, -0.014, 0),
    new THREE.Vector3(-0.006, -0.16, 0.001),
    new THREE.Vector3(-0.012, -0.3, 0.003),
    new THREE.Vector3(-0.002, -0.395, 0.004),
    new THREE.Vector3(0.054, -0.445, 0.006),
    new THREE.Vector3(0.155, -0.462, 0.01),
    new THREE.Vector3(0.25, -0.467, 0.013),
    new THREE.Vector3(0.317, -0.467, 0.014),
  ],
  false,
  'centripetal',
);
spine.arcLengthDivisions = 400;
const clothLength = spine.getLength();

function clothPoint(t: number, angle: number, offset = 0) {
  const center = spine.getPointAt(clamp(t, 0, 1));
  const tangent = spine.getTangentAt(clamp(t, 0, 1));
  const across = new THREE.Vector3(-tangent.y, tangent.x, 0).normalize();
  const front = new THREE.Vector3().crossVectors(tangent, across).normalize();
  // A hemispherical toe closes with a tangent continuous profile, rather than
  // the flat cap of an extrusion. A relaxed calf and ankle have separate fullness.
  const toeProgress = clamp((t - 0.84) / 0.16, 0, 1);
  const toe = Math.sqrt(1 - toeProgress * toeProgress);
  const calf = Math.exp(-(((t - 0.24) / 0.22) ** 2));
  const ankle = Math.exp(-(((t - 0.57) / 0.12) ** 2));
  const crease =
    0.0032 *
      Math.exp(-(((t - 0.35) / 0.035) ** 2)) *
      Math.sin(angle * 2 + 0.6) +
    0.004 * Math.exp(-(((t - 0.51) / 0.043) ** 2)) * Math.sin(angle * 2 - 0.9) +
    0.003 * Math.exp(-(((t - 0.64) / 0.037) ** 2)) * Math.sin(angle * 3 + 0.8);
  const width = (0.086 + calf * 0.007 - ankle * 0.007) * toe;
  const thickness = (0.052 + calf * 0.008 + ankle * 0.005) * toe;
  const radiusOffset = crease * toe + offset;
  center.addScaledVector(across, (width + radiusOffset) * Math.cos(angle));
  center.addScaledVector(front, (thickness + radiusOffset) * Math.sin(angle));
  // Very slight cloth sag in front; this also stops embroidery looking planar.
  center.y -= 0.0017 * Math.sin(angle) ** 2 * Math.sin(t * Math.PI);
  return center;
}

function gridGeometry(
  rows: number,
  columns: number,
  point: (v: number, u: number) => THREE.Vector3,
  inward = false,
  closeEnd?: THREE.Vector3,
) {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const lastRow = closeEnd ? rows - 1 : rows;
  for (let i = 0; i <= lastRow; i++) {
    for (let j = 0; j <= columns; j++) {
      const p = point(i / rows, j / columns);
      positions.push(p.x, p.y, p.z);
      uvs.push(j / columns, i / rows);
    }
  }
  for (let i = 0; i < lastRow; i++) {
    for (let j = 0; j < columns; j++) {
      const a = i * (columns + 1) + j;
      const b = a + 1;
      const d = a + columns + 1;
      const c = d + 1;
      indices.push(...(inward ? [a, c, b, a, d, c] : [a, b, c, a, c, d]));
    }
  }
  if (closeEnd) {
    const pole = positions.length / 3;
    positions.push(closeEnd.x, closeEnd.y, closeEnd.z);
    uvs.push(0.5, 1);
    for (let j = 0; j < columns; j++) {
      const a = lastRow * (columns + 1) + j;
      indices.push(...(inward ? [a, pole, a + 1] : [a, a + 1, pole]));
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
  // UV duplication must not leave a visible lighting seam along the cloth.
  const normals = geometry.getAttribute('normal');
  const first = new THREE.Vector3();
  const last = new THREE.Vector3();
  for (let i = 0; i <= lastRow; i++) {
    const a = i * (columns + 1);
    const b = a + columns;
    first.fromBufferAttribute(normals, a);
    last.fromBufferAttribute(normals, b);
    first.add(last).normalize();
    normals.setXYZ(a, first.x, first.y, first.z);
    normals.setXYZ(b, first.x, first.y, first.z);
  }
  if (!closeEnd) {
    const vertices = geometry.getAttribute('position');
    for (let j = 0; j <= columns; j++) {
      const a = j;
      const b = lastRow * (columns + 1) + j;
      first.fromBufferAttribute(vertices, a);
      last.fromBufferAttribute(vertices, b);
      if (first.distanceToSquared(last) < 1e-12) {
        first.fromBufferAttribute(normals, a);
        last.fromBufferAttribute(normals, b);
        first.add(last).normalize();
        normals.setXYZ(a, first.x, first.y, first.z);
        normals.setXYZ(b, first.x, first.y, first.z);
      }
    }
  }
  geometry.computeBoundingBox();
  return geometry;
}

let knitSource: THREE.DataTexture | undefined;
let fleeceSource: THREE.DataTexture | undefined;

function textileTexture(fleece = false) {
  let source = fleece ? fleeceSource : knitSource;
  if (!source) {
    const size = fleece ? 64 : 128;
    const data = new Uint8Array(size * size * 4);
    let seed = fleece ? 113 : 877;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const distanceToLine = (
      x: number,
      y: number,
      ax: number,
      ay: number,
      bx: number,
      by: number,
    ) => {
      const dx = bx - ax;
      const dy = by - ay;
      const t = clamp(
        ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy),
        0,
        1,
      );
      return Math.hypot(x - ax - dx * t, y - ay - dy * t);
    };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let shade: number;
        if (fleece) {
          shade = 228 + random() * 25 + Math.sin(x * 1.7 + y * 0.65) * 2;
        } else {
          const cellW = size / 4;
          const cellH = size / 6;
          const row = Math.floor(y / cellH);
          const px = ((x + (row % 2) * cellW * 0.07) % cellW) / cellW;
          const py = (y % cellH) / cellH;
          // Paired diagonal yarn strands form recognisable interlocking knit V's.
          const d = Math.min(
            distanceToLine(px, py, 0.19, 0.12, 0.5, 0.88),
            distanceToLine(px, py, 0.81, 0.12, 0.5, 0.88),
          );
          const strand = Math.exp(-(((d - 0.018) / 0.051) ** 2));
          const shadow = Math.exp(-(((d - 0.095) / 0.039) ** 2));
          shade = 216 + strand * 35 - shadow * 29 + (random() - 0.5) * 6;
        }
        const i = (y * size + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = Math.round(clamp(shade, 0, 255));
        data[i + 3] = 255;
      }
    }
    source = new THREE.DataTexture(data, size, size);
    source.name = fleece
      ? 'stocking-fleece-fibres'
      : 'stocking-interlocking-knit';
    source.wrapS = source.wrapT = THREE.RepeatWrapping;
    source.magFilter = THREE.LinearFilter;
    source.minFilter = THREE.LinearMipmapLinearFilter;
    source.generateMipmaps = true;
    source.colorSpace = THREE.SRGBColorSpace;
    source.anisotropy = 4;
    if (fleece) fleeceSource = source;
    else knitSource = source;
  }
  // Each stocking owns the clone, matching the scene's disposal convention.
  const texture = source.clone();
  texture.repeat.set(fleece ? 5 : 8, fleece ? 2 : 10);
  texture.needsUpdate = true;
  return texture;
}

function mergedTubes(paths: THREE.Vector3[][], radius: number, segments = 6) {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (const path of paths) {
    const curve = new THREE.CatmullRomCurve3(path);
    const geometry = new THREE.TubeGeometry(
      curve,
      Math.max(4, path.length * 2),
      radius,
      segments,
      false,
    );
    const offset = positions.length / 3;
    positions.push(...geometry.getAttribute('position').array);
    normals.push(...geometry.getAttribute('normal').array);
    uvs.push(...geometry.getAttribute('uv').array);
    if (geometry.index)
      for (const i of geometry.index.array) indices.push(i + offset);
    geometry.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

export function createChristmasStocking(
  variant: ChristmasStockingVariant = 'burgundy',
) {
  const root = new THREE.Group();
  root.name = `christmas-stocking-${variant}`;
  root.userData.christmasStocking = true;
  root.userData.variant = variant;
  root.userData.openingDepth = 0.145;
  root.userData.hangingAnchor = [-0.072, 0.079, -0.02];
  const color =
    variant === 'burgundy'
      ? '#843344'
      : variant === 'sage'
        ? '#617d65'
        : '#345949';
  const knit = textileTexture();
  const cloth = new THREE.MeshStandardMaterial({
    name: `stocking-${variant}-knitted-wool`,
    color,
    map: knit,
    bumpMap: knit,
    bumpScale: 0.0017,
    roughness: 0.95,
    vertexColors: true,
  });
  const fleece = textileTexture(true);
  const cream = new THREE.MeshStandardMaterial({
    name: 'stocking-cream-fleece',
    color: '#f1e4ce',
    map: fleece,
    bumpMap: fleece,
    bumpScale: 0.0014,
    roughness: 1,
  });
  const embroidery = new THREE.MeshStandardMaterial({
    color: '#ebdcc0',
    roughness: 0.95,
  });
  const gold = new THREE.MeshStandardMaterial({
    color: '#c7a363',
    metalness: 0.6,
    roughness: 0.4,
  });
  const addMesh = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    name: string,
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };

  const bodyGeometry = gridGeometry(
    88,
    56,
    (t, u) => clothPoint(t, u * TAU),
    false,
    spine.getPointAt(1),
  );
  const colors: number[] = [];
  const bodyUV = bodyGeometry.getAttribute('uv');
  for (let i = 0; i < bodyUV.count; i++) {
    const t = bodyUV.getY(i);
    const shade =
      0.95 +
      Math.sin(t * Math.PI) * 0.045 -
      0.045 * Math.exp(-(((t - 0.93) / 0.075) ** 2));
    colors.push(shade, shade, shade);
  }
  bodyGeometry.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(colors, 3),
  );
  const body = addMesh(bodyGeometry, cloth, 'stocking-soft-body');
  body.userData.surface =
    'continuous curved elliptical cloth with closed round toe';
  body.userData.foldBands = [0.35, 0.51, 0.64];

  const lining = new THREE.MeshStandardMaterial({
    name: 'stocking-deep-inner-wool',
    color: new THREE.Color(color).multiplyScalar(0.48),
    map: knit,
    roughness: 1,
  });
  addMesh(
    gridGeometry(
      18,
      48,
      (v, u) => {
        const taper =
          v < 0.72 ? 1 : Math.cos(((v - 0.72) / 0.28) * Math.PI * 0.5);
        return new THREE.Vector3(
          0.072 * taper * Math.cos(u * TAU),
          -0.006 - v * 0.139,
          0.044 * taper * Math.sin(u * TAU),
        );
      },
      true,
      new THREE.Vector3(0, -0.145, 0),
    ),
    lining,
    'stocking-open-inner-lining',
  );

  const cuffPoint = (v: number, u: number) => {
    const theta = u * TAU;
    const roll = v * TAU;
    const softness = 1 + 0.026 * Math.sin(theta * 7 + 0.5);
    return new THREE.Vector3(
      (0.091 + 0.02 * Math.cos(roll) * softness) * Math.cos(theta),
      -0.035 + 0.044 * Math.sin(roll) * softness,
      (0.06 + 0.015 * Math.cos(roll) * softness) * Math.sin(theta),
    );
  };
  // The roll is a complete toroidal surface: a thick edge surrounding a clear hole.
  const cuff = addMesh(
    gridGeometry(24, 64, cuffPoint, true),
    cream,
    'stocking-plush-rolled-cuff',
  );
  cuff.userData.openingRadii = [0.071, 0.045];

  const tuftGeometry = new THREE.SphereGeometry(1, 8, 6);
  const tufts = new THREE.InstancedMesh(tuftGeometry, cream, 112);
  tufts.name = 'stocking-fleece-tufts';
  tufts.castShadow = tufts.receiveShadow = true;
  const transform = new THREE.Object3D();
  for (let i = 0; i < tufts.count; i++) {
    const theta = i * 2.399963229728653;
    const roll = (i % 7) / 7;
    transform.position.copy(cuffPoint(roll, theta / TAU));
    transform.position.x += 0.0025 * Math.cos(theta) * Math.cos(roll * TAU);
    transform.position.z += 0.0025 * Math.sin(theta) * Math.cos(roll * TAU);
    transform.scale.set(0.0058 + (i % 3) * 0.0008, 0.008, 0.0057);
    transform.rotation.set(0, theta, Math.sin(i * 3.4) * 0.3);
    transform.updateMatrix();
    tufts.setMatrixAt(i, transform.matrix);
  }
  root.add(tufts);

  const seamPaths = [0.075 * Math.PI, 0.925 * Math.PI].map(angle =>
    Array.from({ length: 50 }, (_, i) =>
      clothPoint(0.11 + (i / 49) * 0.855, angle, 0.0018),
    ),
  );
  addMesh(
    mergedTubes(seamPaths, 0.00085, 5),
    embroidery,
    'stocking-side-tailored-seams',
  );

  // Embroidered strokes follow the actual front surface, including ankle curvature.
  const stitchPaths: THREE.Vector3[][] = [];
  const stitchPoint = (t: number, dx: number, dy: number) =>
    clothPoint(t - dy / clothLength, Math.PI / 2 - dx / 0.091, 0.002);
  for (const [t, size] of [
    [0.305, 0.034],
    [0.565, 0.021],
  ]) {
    for (let arm = 0; arm < 6; arm++) {
      const angle = (arm * TAU) / 6;
      const ax = Math.cos(angle);
      const ay = Math.sin(angle);
      stitchPaths.push(
        Array.from({ length: 7 }, (_, i) =>
          stitchPoint(t, (ax * size * i) / 6, (ay * size * i) / 6),
        ),
      );
      for (const sign of [-1, 1]) {
        const bx = ax * size * 0.58;
        const by = ay * size * 0.58;
        const branchAngle = angle + (sign * Math.PI) / 3;
        stitchPaths.push(
          Array.from({ length: 3 }, (_, i) =>
            stitchPoint(
              t,
              bx + (Math.cos(branchAngle) * size * 0.28 * i) / 2,
              by + (Math.sin(branchAngle) * size * 0.28 * i) / 2,
            ),
          ),
        );
      }
    }
  }
  addMesh(
    mergedTubes(stitchPaths, 0.00115, 5),
    embroidery,
    'stocking-embroidered-snowflakes',
  );

  const dots = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 8, 6),
    gold,
    13,
  );
  dots.name = 'stocking-small-gold-stitches';
  for (let i = 0; i < dots.count; i++) {
    const t = i < 7 ? 0.155 + (i % 2) * 0.016 : 0.42 + (i % 2) * 0.013;
    const angle =
      Math.PI / 2 + ((i < 7 ? i : i - 7) - (i < 7 ? 3 : 2.5)) * 0.155;
    transform.position.copy(clothPoint(t, angle, 0.0022));
    transform.rotation.set(0, 0, 0);
    transform.scale.set(0.0018, 0.0018, 0.0013);
    transform.updateMatrix();
    dots.setMatrixAt(i, transform.matrix);
  }
  root.add(dots);

  // A flat but softly rounded woven strap rises to the mantel attachment, with
  // two tails entering the rear-left cuff instead of floating above the stocking.
  const loopCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.076, -0.022, -0.046),
    new THREE.Vector3(-0.082, 0.031, -0.045),
    new THREE.Vector3(-0.077, 0.071, -0.031),
    new THREE.Vector3(-0.069, 0.077, -0.018),
    new THREE.Vector3(-0.063, 0.052, -0.007),
    new THREE.Vector3(-0.066, -0.017, -0.012),
  ]);
  const loopGeometry = new THREE.TubeGeometry(loopCurve, 38, 0.0052, 8, false);
  const loopPositions = loopGeometry.getAttribute('position');
  for (let i = 0; i < loopPositions.count; i++) {
    const center = loopCurve.getPointAt(Math.floor(i / 9) / 38);
    loopPositions.setZ(i, center.z + (loopPositions.getZ(i) - center.z) * 0.46);
  }
  loopGeometry.computeVertexNormals();
  const strapMaterial = new THREE.MeshStandardMaterial({
    name: 'stocking-knitted-hanging-loop',
    color,
    map: knit,
    bumpMap: knit,
    bumpScale: 0.0008,
    roughness: 0.94,
  });
  addMesh(loopGeometry, strapMaterial, 'stocking-fabric-hanging-loop');
  const button = addMesh(
    new THREE.SphereGeometry(0.0037, 12, 8),
    gold,
    'stocking-loop-gold-button',
  );
  button.position.set(-0.074, -0.038, 0.056);
  button.scale.z = 0.42;
  return root;
}
