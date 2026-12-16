import * as THREE from 'three';

type ProfilePoint = { radius: number; y: number; zone: string };
type GeometryData = {
  positions: number[];
  colors: number[];
  indices: number[];
};
const SEGMENTS = 80;

function geometryOf(data: GeometryData) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(data.positions, 3),
  );
  geometry.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(data.colors, 3),
  );
  geometry.setIndex(data.indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return geometry;
}

function append(target: GeometryData, source: GeometryData) {
  const offset = target.positions.length / 3;
  target.positions.push(...source.positions);
  target.colors.push(...source.colors);
  target.indices.push(...source.indices.map(index => index + offset));
}

function addVertex(
  data: GeometryData,
  point: THREE.Vector3,
  color: THREE.Color,
) {
  const index = data.positions.length / 3;
  data.positions.push(point.x, point.y, point.z);
  data.colors.push(color.r, color.g, color.b);
  return index;
}

function potProfile() {
  const points: ProfilePoint[] = [{ radius: 0, y: 0.012, zone: 'underside' }];
  const bend = (
    a: number[],
    b: number[],
    end: number[],
    count: number,
    zone: string,
  ) => {
    const previous = points[points.length - 1];
    const curve = new THREE.CubicBezierCurve(
      new THREE.Vector2(previous.radius, previous.y),
      new THREE.Vector2(a[0], a[1]),
      new THREE.Vector2(b[0], b[1]),
      new THREE.Vector2(end[0], end[1]),
    );
    for (let i = 1; i <= count; i++) {
      const p = curve.getPoint(i / count);
      points.push({ radius: p.x, y: p.y, zone });
    }
  };
  bend([0.04, 0.012], [0.11, 0.012], [0.145, 0.012], 2, 'underside');
  bend([0.151, 0.012], [0.15, 0], [0.157, 0], 4, 'foot-ring');
  bend([0.163, 0], [0.173, 0], [0.176, 0.015], 4, 'foot-ring');
  bend([0.178, 0.026], [0.18, 0.03], [0.184, 0.042], 3, 'outer-wall');
  bend([0.198, 0.092], [0.226, 0.285], [0.237, 0.352], 12, 'outer-wall');
  bend([0.238, 0.36], [0.25, 0.359], [0.25, 0.372], 4, 'rolled-rim');
  bend([0.251, 0.386], [0.244, 0.39], [0.237, 0.39], 4, 'rolled-rim');
  bend([0.226, 0.39], [0.225, 0.382], [0.225, 0.371], 4, 'rolled-rim');
  bend([0.217, 0.321], [0.18, 0.092], [0.168, 0.071], 12, 'inner-wall');
  bend([0.16, 0.057], [0.15, 0.058], [0.134, 0.058], 4, 'inner-floor');
  bend([0.09, 0.058], [0.025, 0.058], [0, 0.058], 3, 'inner-floor');
  return points;
}

function innerRadius(profile: ProfilePoint[], y: number) {
  const points = profile.filter(point => point.zone === 'inner-wall');
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (y <= a.y && y >= b.y)
      return THREE.MathUtils.lerp(a.radius, b.radius, (a.y - y) / (a.y - b.y));
  }
  return points[0].radius;
}

function ceramicShell(profile: ProfilePoint[]) {
  const data: GeometryData = { positions: [], colors: [], indices: [] };
  const rings: number[][] = [];
  const clay = new THREE.Color('#bb7655');
  const pale = new THREE.Color('#d39571');
  for (const p of profile) {
    const ring: number[] = [];
    for (let i = 0; i < (p.radius === 0 ? 1 : SEGMENTS); i++) {
      const angle = (i * Math.PI * 2) / SEGMENTS;
      // 拉坯纹与细颗粒只改变顶点色，保持柔顺的陶盆外轮廓。
      const grain = Math.sin(angle * 29 + p.y * 971) * 0.013;
      const wheel = Math.sin(p.y * 280) * 0.012;
      const color = clay
        .clone()
        .lerp(pale, p.zone === 'rolled-rim' ? 0.32 : 0.08);
      color.multiplyScalar(1 + grain + wheel);
      if (p.zone.startsWith('inner')) color.multiplyScalar(0.84);
      if (p.zone === 'foot-ring' || p.zone === 'underside')
        color.multiplyScalar(0.87);
      ring.push(
        addVertex(
          data,
          new THREE.Vector3(
            Math.sin(angle) * p.radius,
            p.y,
            Math.cos(angle) * p.radius,
          ),
          color,
        ),
      );
    }
    rings.push(ring);
  }
  for (let r = 1; r < rings.length; r++) {
    const a = rings[r - 1];
    const b = rings[r];
    for (let i = 0; i < SEGMENTS; i++) {
      const j = (i + 1) % SEGMENTS;
      if (a.length === 1) data.indices.push(a[0], b[j], b[i]);
      else if (b.length === 1) data.indices.push(a[i], a[j], b[0]);
      else data.indices.push(a[i], a[j], b[i], a[j], b[j], b[i]);
    }
  }
  return geometryOf(data);
}

function soilHeight(x: number, z: number) {
  const radial = Math.min(1, Math.hypot(x, z) / 0.222);
  return (
    0.348 +
    0.008 * (1 - radial * radial) +
    0.0022 * Math.sin(x * 17) * Math.cos(z * 21) +
    0.0016 * Math.sin(z * 34 + x * 9) * (1 - radial)
  );
}

function soilSurface(profile: ProfilePoint[]) {
  const data: GeometryData = { positions: [], colors: [], indices: [] };
  const base = new THREE.Color('#594333');
  const center = addVertex(
    data,
    new THREE.Vector3(0, soilHeight(0, 0), 0),
    base,
  );
  let previous = [center];
  for (let ring = 1; ring <= 10; ring++) {
    const current: number[] = [];
    for (let i = 0; i < SEGMENTS; i++) {
      const angle = (i * Math.PI * 2) / SEGMENTS;
      const probeX = Math.cos(angle) * 0.222;
      const probeZ = Math.sin(angle) * 0.222;
      const outer = innerRadius(profile, soilHeight(probeX, probeZ)) + 0.0007;
      const radius = (outer * ring) / 10;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const color = base
        .clone()
        .multiplyScalar(1 + 0.09 * Math.sin(i * 23 + ring * 31));
      current.push(
        addVertex(data, new THREE.Vector3(x, soilHeight(x, z), z), color),
      );
    }
    for (let i = 0; i < SEGMENTS; i++) {
      const j = (i + 1) % SEGMENTS;
      if (previous.length === 1)
        data.indices.push(center, current[j], current[i]);
      else
        data.indices.push(
          previous[i],
          previous[j],
          current[i],
          previous[j],
          current[j],
          current[i],
        );
    }
    previous = current;
  }
  // 土块的侧面与底面埋入内壁；开口边缘没有悬浮的平面圆片。
  const bottom = addVertex(data, new THREE.Vector3(0, 0.31, 0), base);
  const lower: number[] = [];
  for (let i = 0; i < SEGMENTS; i++) {
    const angle = (i * Math.PI * 2) / SEGMENTS;
    const radius = innerRadius(profile, 0.31) + 0.0007;
    lower.push(
      addVertex(
        data,
        new THREE.Vector3(
          Math.cos(angle) * radius,
          0.31,
          Math.sin(angle) * radius,
        ),
        base,
      ),
    );
  }
  for (let i = 0; i < SEGMENTS; i++) {
    const j = (i + 1) % SEGMENTS;
    data.indices.push(
      previous[i],
      previous[j],
      lower[i],
      previous[j],
      lower[j],
      lower[i],
      bottom,
      lower[i],
      lower[j],
    );
  }
  return geometryOf(data);
}

/** 焊接截面、封闭端点的柔弯细管；统一合并，避免每条叶脉一次绘制。 */
function curvedTube(
  curve: THREE.Curve<THREE.Vector3>,
  steps: number,
  sides: number,
  radiusAt: (t: number) => number,
  color: THREE.Color,
): GeometryData {
  const data: GeometryData = { positions: [], colors: [], indices: [] };
  const frame = curve.computeFrenetFrames(steps, false);
  for (let i = 0; i <= steps; i++) {
    const center = curve.getPointAt(i / steps);
    const radius = radiusAt(i / steps);
    for (let j = 0; j < sides; j++) {
      const angle = (j * Math.PI * 2) / sides;
      const point = center
        .clone()
        .addScaledVector(frame.normals[i], Math.cos(angle) * radius)
        .addScaledVector(frame.binormals[i], Math.sin(angle) * radius);
      addVertex(data, point, color);
    }
  }
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < sides; j++) {
      const next = (j + 1) % sides;
      const a = i * sides + j;
      const b = i * sides + next;
      data.indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  const start = addVertex(data, curve.getPointAt(0), color);
  const end = addVertex(data, curve.getPointAt(1), color);
  for (let j = 0; j < sides; j++) {
    const next = (j + 1) % sides;
    data.indices.push(
      start,
      next,
      j,
      end,
      steps * sides + j,
      steps * sides + next,
    );
  }
  return data;
}

type LeafSpec = {
  base: THREE.Vector3;
  direction: THREE.Vector3;
  across: THREE.Vector3;
  normal: THREE.Vector3;
  length: number;
  width: number;
  phase: number;
};

function leafPoint(leaf: LeafSpec, t: number, s: number) {
  const envelope = Math.max(0, Math.sin(Math.PI * t)) ** 0.82;
  const width =
    leaf.width * envelope * (1 + 0.045 * s * Math.sin(t * 8 + leaf.phase));
  const arch = 0.027 * Math.sin(Math.PI * t) - 0.021 * t * t;
  const ridge = 0.008 * (1 - Math.abs(s)) * envelope;
  const curledEdge = 0.009 * Math.abs(s) ** 5 * envelope;
  const twist = 0.008 * s * (2 * t - 1) * envelope;
  return leaf.base
    .clone()
    .addScaledVector(leaf.direction, leaf.length * t)
    .addScaledVector(leaf.across, width * s)
    .addScaledVector(leaf.normal, arch + ridge + curledEdge + twist);
}

function leafSurface(leaf: LeafSpec, hue: number) {
  const data: GeometryData = { positions: [], colors: [], indices: [] };
  const top = new THREE.Color('#7d9668').multiplyScalar(hue);
  const back = new THREE.Color('#566b48').multiplyScalar(hue);
  const rows: number[][][] = [[], []];
  const start = addVertex(data, leafPoint(leaf, 0, 0), top);
  const end = addVertex(data, leafPoint(leaf, 1, 0), back);
  for (let face = 0; face < 2; face++) {
    rows[face].push([start]);
    for (let i = 1; i < 24; i++) {
      const row: number[] = [];
      const t = i / 24;
      for (let j = 0; j <= 10; j++) {
        const s = j / 5 - 1;
        // 上下表面在边缘焊接，叶腹有真实薄厚；不是椭球或单一平片。
        if (face === 1 && (j === 0 || j === 10)) {
          row.push(rows[0][i][j]);
          continue;
        }
        const thickness = 0.00075 * Math.sin(Math.PI * t) * (1 - s * s);
        const point = leafPoint(leaf, t, s).addScaledVector(
          leaf.normal,
          face === 0 ? thickness : -thickness,
        );
        const veinTone = Math.exp(-Math.abs(s) * 18) * 0.1;
        const fineVein =
          Math.max(0, Math.cos((t - Math.abs(s) * 0.16) * Math.PI * 14)) ** 14 *
          0.028;
        const color = (face === 0 ? top : back)
          .clone()
          .multiplyScalar(1 + veinTone + fineVein - 0.075 * Math.abs(s));
        row.push(addVertex(data, point, color));
      }
      rows[face].push(row);
    }
    rows[face].push([end]);
    const triangle = (a: number, b: number, c: number) => {
      if (face === 0) data.indices.push(a, b, c);
      else data.indices.push(a, c, b);
    };
    for (let i = 1; i <= 24; i++) {
      const a = rows[face][i - 1];
      const b = rows[face][i];
      for (let j = 0; j < 10; j++) {
        if (a.length === 1) triangle(a[0], b[j + 1], b[j]);
        else if (b.length === 1) triangle(a[j], a[j + 1], b[0]);
        else {
          triangle(a[j], a[j + 1], b[j]);
          triangle(a[j + 1], b[j + 1], b[j]);
        }
      }
    }
  }
  return data;
}

/** 窗边暖陶土盆栽：根在 y=0，整个物件直接返回 Group。 */
export function createPottedPlant(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'window-plant';
  root.userData.walkObstacle = true;
  const profile = potProfile();
  const ceramic = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.76,
    metalness: 0,
  });
  const earth = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 1,
  });
  const green = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.83,
  });
  const stone = new THREE.MeshStandardMaterial({
    color: '#ad9e83',
    roughness: 0.94,
  });
  const add = (
    name: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    part: string,
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData = { detailProp: 'potted-plant', part };
    root.add(mesh);
    return mesh;
  };
  const shell = add(
    'plant-thick-terracotta-shell',
    ceramicShell(profile),
    ceramic,
    'closed-shell',
  );
  shell.userData.profile = profile;
  shell.userData.radialSegments = SEGMENTS;
  const soil = add('plant-recessed-soil', soilSurface(profile), earth, 'soil');
  soil.userData.headspace = 0.39 - 0.36;

  const pebble = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 12, 8),
    stone,
    7,
  );
  pebble.name = 'plant-soil-pebbles';
  pebble.userData = {
    detailProp: 'potted-plant',
    part: 'pebbles',
    contacts: [],
  };
  pebble.castShadow = pebble.receiveShadow = true;
  const transform = new THREE.Object3D();
  for (let i = 0; i < 7; i++) {
    const angle = i * 2.4 + 0.7;
    const radius = 0.115 + (i % 3) * 0.025;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const height = 0.006 + (i % 2) * 0.002;
    const y = soilHeight(x, z);
    transform.position.set(x, y + height * 0.45, z);
    transform.scale.set(
      0.013 + (i % 3) * 0.004,
      height,
      0.01 + (i % 2) * 0.004,
    );
    transform.rotation.set(0, angle, 0);
    transform.updateMatrix();
    pebble.setMatrixAt(i, transform.matrix);
    pebble.setColorAt(i, new THREE.Color(i % 3 === 0 ? '#cab797' : '#95876f'));
    pebble.userData.contacts.push([x, y, z]);
  }
  root.add(pebble);

  const stems: GeometryData = { positions: [], colors: [], indices: [] };
  const leaves: GeometryData = { positions: [], colors: [], indices: [] };
  const veins: GeometryData = { positions: [], colors: [], indices: [] };
  const audits: Record<string, unknown>[] = [];
  const heights = [0.62, 0.727, 0.81, 0.6, 0.758, 0.871, 0.675, 0.835, 0.735];
  const lengths = [
    0.245, 0.228, 0.205, 0.242, 0.225, 0.205, 0.235, 0.195, 0.225,
  ];
  for (let i = 0; i < 9; i++) {
    const angle = i * 2.39996 + 0.2;
    const reach = 0.075 + (i % 3) * 0.021;
    const base = new THREE.Vector3(
      Math.cos(angle) * reach,
      heights[i],
      Math.sin(angle) * reach,
    );
    const rise = i === 5 ? 0.55 : 0.08 + (i % 3) * 0.07;
    const direction = new THREE.Vector3(
      Math.cos(angle),
      rise,
      Math.sin(angle),
    ).normalize();
    const across = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle));
    const normal = new THREE.Vector3()
      .crossVectors(across, direction)
      .normalize();
    const leaf: LeafSpec = {
      base,
      direction,
      across,
      normal,
      length: lengths[i],
      width: 0.065 + (i % 3) * 0.007,
      phase: i,
    };
    const rootPoint = new THREE.Vector3(
      Math.cos(angle) * 0.024,
      0,
      Math.sin(angle) * 0.024,
    );
    rootPoint.y = soilHeight(rootPoint.x, rootPoint.z) - 0.007;
    const petiole = base.clone().addScaledVector(direction, -0.032);
    const leafContact = leafPoint(leaf, 0.035, 0);
    const path = new THREE.CurvePath<THREE.Vector3>();
    path.add(
      new THREE.CubicBezierCurve3(
        rootPoint,
        new THREE.Vector3(
          rootPoint.x - Math.sin(angle) * 0.028,
          0.47,
          rootPoint.z + Math.cos(angle) * 0.028,
        ),
        petiole
          .clone()
          .addScaledVector(direction, -0.048)
          .add(new THREE.Vector3(0, -0.075, 0)),
        petiole,
      ),
    );
    path.add(
      new THREE.CubicBezierCurve3(
        petiole,
        petiole.clone().addScaledVector(direction, 0.016),
        base.clone(),
        leafContact,
      ),
    );
    append(
      stems,
      curvedTube(
        path,
        32,
        8,
        t => 0.0058 * (1 - 0.82 * t),
        new THREE.Color('#687b50'),
      ),
    );
    const vertexStart = leaves.positions.length / 3;
    const indexStart = leaves.indices.length;
    append(leaves, leafSurface(leaf, 0.94 + (i % 3) * 0.045));
    audits.push({
      base: base.toArray(),
      direction: direction.toArray(),
      across: across.toArray(),
      normal: normal.toArray(),
      length: leaf.length,
      width: leaf.width,
      phase: i,
      root: rootPoint.toArray(),
      leafContact: leafContact.toArray(),
      vertexStart,
      vertexCount: leaves.positions.length / 3 - vertexStart,
      indexStart,
      indexCount: leaves.indices.length - indexStart,
    });
    // 主脉与侧脉沿真实叶面取样，轻微抬起，全部合并为一个细件网格。
    const veinPoint = (t: number, s: number) =>
      leafPoint(leaf, t, s).addScaledVector(
        normal,
        0.00075 * Math.sin(Math.PI * t) * (1 - s * s) + 0.00013,
      );
    const midrib = new THREE.CatmullRomCurve3(
      Array.from({ length: 13 }, (_, j) =>
        veinPoint(0.025 + (j / 12) * 0.945, 0),
      ),
    );
    append(
      veins,
      curvedTube(
        midrib,
        20,
        5,
        t => 0.00125 * (1 - 0.75 * t),
        new THREE.Color('#9caf7c'),
      ),
    );
    for (let row = 0; row < 5; row++) {
      for (const side of [-1, 1]) {
        const t = 0.16 + row * 0.13;
        const path = new THREE.CatmullRomCurve3(
          Array.from({ length: 5 }, (_, j) =>
            veinPoint(t + (j / 4) * 0.145, ((side * j) / 4) * 0.86),
          ),
        );
        append(
          veins,
          curvedTube(
            path,
            6,
            5,
            u => 0.00065 * (1 - 0.65 * u),
            new THREE.Color('#91a374'),
          ),
        );
      }
    }
  }
  const stemMesh = add(
    'plant-flexible-stems-and-petioles',
    geometryOf(stems),
    green,
    'stems',
  );
  stemMesh.userData.contacts = audits.map(audit => ({
    root: audit.root,
    leaf: audit.leafContact,
  }));
  const leafMesh = add(
    'plant-curved-leaf-blades',
    geometryOf(leaves),
    green,
    'leaves',
  );
  leafMesh.userData.leaves = audits;
  leafMesh.userData.closedThinSurfaces = true;
  add('plant-raised-leaf-veins', geometryOf(veins), green, 'veins');

  let triangleCount = 0;
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const count = object instanceof THREE.InstancedMesh ? object.count : 1;
    triangleCount +=
      ((object.geometry.index?.count ??
        object.geometry.getAttribute('position').count) /
        3) *
      count;
  });
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  root.userData = {
    ...root.userData,
    detailProp: 'potted-plant',
    triangleCount,
    drawCalls: 6,
    leafCount: 9,
    radialSegments: SEGMENTS,
    bounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
  };
  return root;
}
