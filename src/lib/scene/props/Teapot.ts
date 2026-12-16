import * as THREE from 'three';

const RADIAL_SEGMENTS = 64;
type ProfilePoint = { radius: number; y: number; zone: string };

function appendCurve(
  profile: ProfilePoint[],
  a: [number, number],
  b: [number, number],
  end: [number, number],
  steps: number,
  zone: string,
) {
  const previous = profile[profile.length - 1];
  const curve = new THREE.CubicBezierCurve(
    new THREE.Vector2(previous.radius, previous.y),
    new THREE.Vector2(...a),
    new THREE.Vector2(...b),
    new THREE.Vector2(...end),
  );
  for (let i = 1; i <= steps; i++) {
    const point = curve.getPoint(i / steps);
    profile.push({ radius: point.x, y: point.y, zone });
  }
}

/** Welded poles and circumference, with paired walls around the pouring port. */
function revolve(
  profile: ProfilePoint[],
  aperture?: { outerStart: number; innerStart: number; wallRows: number },
) {
  const positions: number[] = [];
  const colors: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  const rings: number[][] = [];
  const sage = new THREE.Color('#aab99b');
  const innerGlaze = new THREE.Color('#d0d8c0');
  for (const point of profile) {
    const ring: number[] = [];
    const count = point.radius < 1e-8 ? 1 : RADIAL_SEGMENTS;
    for (let j = 0; j < count; j++) {
      const angle = (j / RADIAL_SEGMENTS) * Math.PI * 2;
      const outer = point.zone === 'outer-wall';
      const throwing = outer
        ? 0.00016 * Math.sin(point.y * 390) +
          0.000055 * Math.sin(angle * 3 + point.y * 18)
        : 0;
      const radius = point.radius + throwing;
      ring.push(positions.length / 3);
      positions.push(
        Math.sin(angle) * radius,
        point.y,
        Math.cos(angle) * radius,
      );
      const color = point.zone.startsWith('inner') ? innerGlaze : sage;
      const variation = 0.988 + 0.012 * Math.sin(angle * 2 + point.y * 7);
      colors.push(
        color.r * variation,
        color.g * variation,
        color.b * variation,
      );
      uv.push(j / RADIAL_SEGMENTS, point.y * 3.5);
    }
    rings.push(ring);
  }
  const removed = new Set<string>();
  if (aperture) {
    for (let row = 0; row < aperture.wallRows - 1; row++) {
      const lower = profile[aperture.outerStart + row];
      const upper = profile[aperture.outerStart + row + 1];
      const y = (lower.y + upper.y) / 2;
      for (let j = 0; j < RADIAL_SEGMENTS; j++) {
        const angle = ((j + 0.5) / RADIAL_SEGMENTS) * Math.PI * 2;
        const z = Math.cos(angle) * ((lower.radius + upper.radius) / 2);
        if (
          Math.sin(angle) > 0.9 &&
          ((y - 0.14) / 0.034) ** 2 + (z / 0.033) ** 2 < 1
        )
          removed.add(`${row}:${j}`);
      }
    }
  }
  const holeCell = (profileRow: number, j: number) => {
    if (!aperture) return false;
    const outerRow = profileRow - aperture.outerStart;
    const innerRow = aperture.innerStart - profileRow - 1;
    return removed.has(`${outerRow}:${j}`) || removed.has(`${innerRow}:${j}`);
  };
  const quad = (a: number, b: number, c: number, d: number) => {
    indices.push(a, b, c, b, d, c);
  };
  for (let row = 0; row < rings.length - 1; row++) {
    const lower = rings[row];
    const upper = rings[row + 1];
    for (let j = 0; j < RADIAL_SEGMENTS; j++) {
      if (holeCell(row, j)) continue;
      const next = (j + 1) % RADIAL_SEGMENTS;
      if (lower.length === 1) indices.push(lower[0], upper[next], upper[j]);
      else if (upper.length === 1)
        indices.push(lower[j], lower[next], upper[0]);
      else quad(lower[j], lower[next], upper[j], upper[next]);
    }
  }
  if (aperture) {
    const outer = (row: number, j: number) =>
      rings[aperture.outerStart + row][j];
    const inner = (row: number, j: number) =>
      rings[aperture.innerStart - row][j];
    // The exposed port edge is real clay, joining each outer edge to its inner edge.
    for (const cell of removed) {
      const [row, j] = cell.split(':').map(Number);
      const next = (j + 1) % RADIAL_SEGMENTS;
      const previous = (j - 1 + RADIAL_SEGMENTS) % RADIAL_SEGMENTS;
      const bridge = (r1: number, j1: number, r2: number, j2: number) =>
        quad(outer(r1, j1), outer(r2, j2), inner(r1, j1), inner(r2, j2));
      if (!removed.has(`${row - 1}:${j}`)) bridge(row, j, row, next);
      if (!removed.has(`${row + 1}:${j}`)) bridge(row + 1, next, row + 1, j);
      if (!removed.has(`${row}:${previous}`)) bridge(row + 1, j, row, j);
      if (!removed.has(`${row}:${next}`)) bridge(row, next, row + 1, next);
    }
  }
  // Discard unused vertices inside the port, which would otherwise have zero normals.
  const used = new Set(indices);
  const remap = new Map<number, number>();
  const compactPositions: number[] = [];
  const compactColors: number[] = [];
  const compactUv: number[] = [];
  for (let i = 0; i < positions.length / 3; i++) {
    if (!used.has(i)) continue;
    remap.set(i, compactPositions.length / 3);
    compactPositions.push(...positions.slice(i * 3, i * 3 + 3));
    compactColors.push(...colors.slice(i * 3, i * 3 + 3));
    compactUv.push(...uv.slice(i * 2, i * 2 + 2));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(compactPositions, 3),
  );
  geometry.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(compactColors, 3),
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(compactUv, 2));
  geometry.setIndex(indices.map(index => remap.get(index) as number));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function bodyProfile() {
  const profile: ProfilePoint[] = [{ radius: 0, y: 0.007, zone: 'underside' }];
  appendCurve(
    profile,
    [0.03, 0.007],
    [0.066, 0.007],
    [0.081, 0.007],
    2,
    'underside',
  );
  appendCurve(profile, [0.085, 0.007], [0.084, 0], [0.09, 0], 4, 'foot-ring');
  appendCurve(
    profile,
    [0.096, 0],
    [0.1, 0.015],
    [0.105, 0.026],
    4,
    'foot-ring',
  );
  const outerStart = profile.length - 1;
  const radiusCurve = new THREE.SplineCurve([
    new THREE.Vector2(0.105, 0.026),
    new THREE.Vector2(0.123, 0.06),
    new THREE.Vector2(0.1435, 0.112),
    new THREE.Vector2(0.142, 0.15),
    new THREE.Vector2(0.124, 0.192),
    new THREE.Vector2(0.09, 0.221),
    new THREE.Vector2(0.072, 0.231),
  ]);
  const sampled = radiusCurve.getPoints(300);
  const wallRows = 37;
  for (let i = 1; i < wallRows; i++) {
    const y = THREE.MathUtils.lerp(0.026, 0.231, i / (wallRows - 1));
    const segment = sampled.findIndex(point => point.y >= y);
    const a = sampled[Math.max(0, segment - 1)];
    const b = sampled[Math.max(1, segment)];
    const radius = THREE.MathUtils.lerp(a.x, b.x, (y - a.y) / (b.y - a.y));
    profile.push({ radius, y, zone: 'outer-wall' });
  }
  profile[outerStart].zone = 'outer-wall';
  appendCurve(
    profile,
    [0.072, 0.235],
    [0.073, 0.238],
    [0.069, 0.238],
    4,
    'rolled-neck',
  );
  appendCurve(
    profile,
    [0.065, 0.238],
    [0.064, 0.235],
    [0.063, 0.231],
    4,
    'lid-seat',
  );
  const innerTop = profile.length - 1;
  for (let i = wallRows - 2; i >= 0; i--) {
    const outer = profile[outerStart + i];
    profile.push({
      radius: outer.radius - 0.009,
      y: outer.y,
      zone: 'inner-wall',
    });
  }
  appendCurve(
    profile,
    [0.092, 0.021],
    [0.076, 0.02],
    [0.06, 0.02],
    3,
    'inner-floor',
  );
  appendCurve(
    profile,
    [0.043, 0.02],
    [0.015, 0.02],
    [0, 0.02],
    3,
    'inner-floor',
  );
  return { profile, outerStart, innerStart: innerTop + wallRows - 1, wallRows };
}

function lidProfile() {
  const profile: ProfilePoint[] = [{ radius: 0, y: 0.258, zone: 'inner-lid' }];
  appendCurve(
    profile,
    [0.025, 0.258],
    [0.046, 0.25],
    [0.059, 0.244],
    5,
    'inner-lid',
  );
  appendCurve(
    profile,
    [0.0615, 0.243],
    [0.061, 0.232],
    [0.064, 0.2305],
    3,
    'lid-skirt',
  );
  appendCurve(
    profile,
    [0.067, 0.2305],
    [0.066, 0.238],
    [0.067, 0.241],
    3,
    'lid-skirt',
  );
  appendCurve(
    profile,
    [0.075, 0.24],
    [0.083, 0.2395],
    [0.083, 0.243],
    3,
    'lid-flange',
  );
  appendCurve(
    profile,
    [0.083, 0.247],
    [0.078, 0.247],
    [0.075, 0.248],
    3,
    'lid-flange',
  );
  appendCurve(
    profile,
    [0.054, 0.255],
    [0.032, 0.265],
    [0, 0.265],
    7,
    'lid-dome',
  );
  return profile;
}

function knobProfile() {
  const profile: ProfilePoint[] = [{ radius: 0, y: 0.262, zone: 'knob' }];
  appendCurve(
    profile,
    [0.012, 0.262],
    [0.008, 0.268],
    [0.013, 0.27],
    4,
    'knob',
  );
  appendCurve(
    profile,
    [0.024, 0.275],
    [0.023, 0.296],
    [0.011, 0.298],
    7,
    'knob',
  );
  appendCurve(profile, [0.007, 0.3], [0.003, 0.3], [0, 0.3], 3, 'knob');
  return profile;
}

function spoutPath() {
  const path = new THREE.CurvePath<THREE.Vector3>();
  path.add(
    new THREE.CubicBezierCurve3(
      new THREE.Vector3(0.098, 0.124, 0),
      new THREE.Vector3(0.162, 0.128, 0),
      new THREE.Vector3(0.199, 0.179, 0),
      new THREE.Vector3(0.22, 0.218, 0),
    ),
  );
  path.add(
    new THREE.CubicBezierCurve3(
      new THREE.Vector3(0.22, 0.218, 0),
      new THREE.Vector3(0.234, 0.244, 0),
      new THREE.Vector3(0.247, 0.248, 0),
      new THREE.Vector3(0.25, 0.266, 0),
    ),
  );
  return path;
}

function hollowSpout(path: THREE.CurvePath<THREE.Vector3>) {
  const steps = 32;
  const positions: number[] = [];
  const colors: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  const sections: {
    center: number[];
    tangent: number[];
    outer: number;
    inner: number;
  }[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const center = path.getPointAt(t);
    const tangent = path.getTangentAt(t).normalize();
    const normal = new THREE.Vector3(-tangent.y, tangent.x, 0);
    const outer = THREE.MathUtils.lerp(0.041, 0.0215, t ** 0.65);
    const inner = outer - THREE.MathUtils.lerp(0.0075, 0.0042, t);
    sections.push({
      center: center.toArray(),
      tangent: tangent.toArray(),
      outer,
      inner,
    });
    for (const radius of [outer, inner]) {
      const color = new THREE.Color(radius === outer ? '#aab99b' : '#c8d0b7');
      for (let j = 0; j < RADIAL_SEGMENTS; j++) {
        const angle = (j / RADIAL_SEGMENTS) * Math.PI * 2;
        const p = center
          .clone()
          .addScaledVector(normal, Math.cos(angle) * radius);
        p.z += Math.sin(angle) * radius;
        positions.push(p.x, p.y, p.z);
        colors.push(color.r, color.g, color.b);
        uv.push(j / RADIAL_SEGMENTS, t);
      }
    }
  }
  const vertex = (row: number, wall: number, j: number) =>
    (row * 2 + wall) * RADIAL_SEGMENTS + j;
  const quad = (a: number, b: number, c: number, d: number) =>
    indices.push(a, b, c, b, d, c);
  for (let row = 0; row < steps; row++) {
    for (let j = 0; j < RADIAL_SEGMENTS; j++) {
      const next = (j + 1) % RADIAL_SEGMENTS;
      quad(
        vertex(row, 0, next),
        vertex(row, 0, j),
        vertex(row + 1, 0, next),
        vertex(row + 1, 0, j),
      );
      quad(
        vertex(row, 1, j),
        vertex(row, 1, next),
        vertex(row + 1, 1, j),
        vertex(row + 1, 1, next),
      );
    }
  }
  for (let j = 0; j < RADIAL_SEGMENTS; j++) {
    const next = (j + 1) % RADIAL_SEGMENTS;
    quad(
      vertex(0, 0, j),
      vertex(0, 0, next),
      vertex(0, 1, j),
      vertex(0, 1, next),
    );
    quad(
      vertex(steps, 0, next),
      vertex(steps, 0, j),
      vertex(steps, 1, next),
      vertex(steps, 1, j),
    );
  }
  // This frame uses normal × binormal = tangent; reverse the ring sweep outward.
  for (let i = 0; i < indices.length; i += 3) {
    const previous = indices[i + 1];
    indices[i + 1] = indices[i + 2];
    indices[i + 2] = previous;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return { geometry, sections, steps };
}

function mergeParts(geometries: THREE.BufferGeometry[]) {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const geometry of geometries) {
    const offset = positions.length / 3;
    const p = geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++)
      positions.push(p.getX(i), p.getY(i), p.getZ(i));
    const index = geometry.getIndex();
    if (index)
      for (let i = 0; i < index.count; i++)
        indices.push(index.getX(i) + offset);
    geometry.dispose();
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

function glazeTexture() {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const grain =
        Math.sin(x * 2.31 + Math.sin(y * 1.73)) * Math.cos(y * 2.67 + x * 0.79);
      const value = Math.round(128 + grain * 18);
      const offset = (y * size + x) * 4;
      pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = value;
      pixels[offset + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** Bottom-origin stoneware teapot; the pouring mouth faces local +X and upward. */
export function createTeapot(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'teapot';
  const ceramic = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.3,
    metalness: 0,
    clearcoat: 0.34,
    clearcoatRoughness: 0.25,
    bumpMap: glazeTexture(),
    bumpScale: 0.00016,
  });
  const gripGlaze = new THREE.MeshPhysicalMaterial({
    color: '#aab99b',
    roughness: 0.3,
    metalness: 0,
    clearcoat: 0.34,
    clearcoatRoughness: 0.25,
  });
  const gold = new THREE.MeshStandardMaterial({
    color: '#c1a167',
    roughness: 0.3,
    metalness: 0.65,
  });
  const add = (
    name: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    audit: Record<string, unknown>,
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData = { detailProp: 'teapot', ...audit };
    root.add(mesh);
    return mesh;
  };
  const body = bodyProfile();
  add('teapot-hollow-body', revolve(body.profile, body), ceramic, {
    part: 'ceramic-shell',
    radialSegments: RADIAL_SEGMENTS,
    bodyPort: { center: [0.139, 0.14, 0], halfHeight: 0.034, halfWidth: 0.033 },
    wallThickness: 0.009,
    footContactY: 0,
    innerFloorY: 0.02,
    continuousCrossSection: true,
    ...body,
  });
  add('teapot-seated-domed-lid', revolve(lidProfile()), ceramic, {
    part: 'lid',
    rimY: 0.238,
    flangeBottomY: 0.2402,
    seamClearance: 0.0022,
    skirtBottomY: 0.2305,
    skirtOuterRadius: 0.067,
    bodySeatRadius: 0.069,
  });
  add('teapot-round-lid-knob', revolve(knobProfile()), ceramic, {
    part: 'knob',
    baseY: 0.262,
    topY: 0.3,
  });
  const path = spoutPath();
  const spout = hollowSpout(path);
  add('teapot-open-curved-spout', spout.geometry, ceramic, {
    part: 'hollow-spout',
    sections: spout.sections,
    steps: spout.steps,
    radialSegments: RADIAL_SEGMENTS,
    mouthOpen: true,
    inletOpen: true,
  });
  const upperAnchor = new THREE.Vector3(-0.111, 0.192, 0);
  const lowerAnchor = new THREE.Vector3(-0.104, 0.051, 0);
  const handlePath = new THREE.CurvePath<THREE.Vector3>();
  handlePath.add(
    new THREE.CubicBezierCurve3(
      upperAnchor,
      new THREE.Vector3(-0.183, 0.227, 0),
      new THREE.Vector3(-0.231, 0.205, 0),
      new THREE.Vector3(-0.231, 0.139, 0),
    ),
  );
  handlePath.add(
    new THREE.CubicBezierCurve3(
      new THREE.Vector3(-0.231, 0.139, 0),
      new THREE.Vector3(-0.231, 0.068, 0),
      new THREE.Vector3(-0.181, 0.032, 0),
      lowerAnchor,
    ),
  );
  add(
    'teapot-curved-handle',
    new THREE.TubeGeometry(handlePath, 48, 0.0145, 16, false),
    gripGlaze,
    {
      part: 'handle',
      upperAnchor: upperAnchor.toArray(),
      lowerAnchor: lowerAnchor.toArray(),
      tubeRadius: 0.0145,
      fingerHoleCenter: [-0.185, 0.134, 0],
    },
  );
  for (const [label, anchor] of [
    ['upper', upperAnchor],
    ['lower', lowerAnchor],
  ] as const) {
    const joint = add(
      `teapot-${label}-handle-joint`,
      new THREE.SphereGeometry(1, 20, 12),
      gripGlaze,
      {
        part: 'handle-joint',
        anchor: anchor.toArray(),
        embeddedInWall: true,
      },
    );
    joint.position.copy(anchor).x -= 0.006;
    joint.scale.set(0.022, 0.025, 0.024);
  }
  const lidLine = new THREE.TorusGeometry(0.08, 0.00055, 6, RADIAL_SEGMENTS);
  lidLine.rotateX(Math.PI / 2);
  lidLine.translate(0, 0.2476, 0);
  const knobLine = new THREE.TorusGeometry(0.0106, 0.00045, 6, RADIAL_SEGMENTS);
  knobLine.rotateX(Math.PI / 2);
  knobLine.translate(0, 0.267, 0);
  const tip = spout.sections[spout.sections.length - 1];
  const mouthLine = new THREE.TorusGeometry(
    tip.outer - 0.00025,
    0.00048,
    6,
    RADIAL_SEGMENTS,
  );
  mouthLine.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(...tip.tangent),
    ),
  );
  mouthLine.translate(...(tip.center as [number, number, number]));
  add(
    'teapot-fine-warm-gold-lines',
    mergeParts([lidLine, knobLine, mouthLine]),
    gold,
    {
      part: 'gold-lines',
      lineRadii: [0.00055, 0.00045, 0.00048],
    },
  );
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  let triangles = 0;
  root.traverse(object => {
    if (object instanceof THREE.Mesh)
      triangles +=
        (object.geometry.index?.count ??
          object.geometry.getAttribute('position').count) / 3;
  });
  root.userData = {
    detailProp: 'teapot',
    origin: 'bottom-contact-y=0',
    spoutDirection: '+X/up',
    nominalHeight: 0.3,
    nominalBodyRadius: 0.145,
    radialSegments: RADIAL_SEGMENTS,
    triangleCount: triangles,
    meshCount: root.children.length,
    triangleBudget: 30000,
    drawBudget: 10,
    bounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
  };
  return root;
}
