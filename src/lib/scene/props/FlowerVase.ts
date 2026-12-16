import * as THREE from 'three';
import { ceramicSurface, fitSurfaceUV } from '../materials';

type Data = { positions: number[]; colors: number[]; indices: number[] };
type Section = { r: number; y: number; zone: string };
const RADIAL = 80;
const empty = (): Data => ({ positions: [], colors: [], indices: [] });
function vertex(data: Data, p: THREE.Vector3, color: THREE.Color) {
  const index = data.positions.length / 3;
  data.positions.push(p.x, p.y, p.z);
  data.colors.push(color.r, color.g, color.b);
  return index;
}
function geometry(data: Data) {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(data.positions, 3),
  );
  g.setAttribute('color', new THREE.Float32BufferAttribute(data.colors, 3));
  g.setIndex(data.indices);
  g.computeVertexNormals();
  g.computeBoundingBox();
  return g;
}
function profile() {
  const points: Section[] = [{ r: 0, y: 0.008, zone: 'underside' }];
  const curve = (
    a: number[],
    b: number[],
    end: number[],
    n: number,
    zone: string,
  ) => {
    const last = points[points.length - 1];
    const path = new THREE.CubicBezierCurve(
      new THREE.Vector2(last.r, last.y),
      new THREE.Vector2(a[0], a[1]),
      new THREE.Vector2(b[0], b[1]),
      new THREE.Vector2(end[0], end[1]),
    );
    for (let i = 1; i <= n; i++) {
      const p = path.getPoint(i / n);
      points.push({ r: p.x, y: p.y, zone });
    }
  };
  // 连续足圈、壶腹、颈口、内壁及内底组成真正闭合的厚陶壳。
  curve([0.025, 0.008], [0.045, 0.008], [0.05, 0.008], 2, 'underside');
  curve([0.052, 0.008], [0.052, 0], [0.056, 0], 3, 'foot');
  curve([0.06, 0], [0.065, 0], [0.066, 0.012], 3, 'foot');
  curve([0.07, 0.022], [0.093, 0.068], [0.09, 0.105], 10, 'outer');
  curve([0.087, 0.159], [0.06, 0.209], [0.036, 0.237], 12, 'outer');
  curve([0.034, 0.245], [0.034, 0.255], [0.034, 0.266], 4, 'neck');
  curve([0.038, 0.266], [0.039, 0.278], [0.033, 0.28], 5, 'rim');
  curve([0.026, 0.282], [0.024, 0.276], [0.025, 0.266], 5, 'rim');
  curve([0.025, 0.255], [0.025, 0.245], [0.028, 0.237], 4, 'inner');
  curve([0.051, 0.207], [0.078, 0.157], [0.079, 0.105], 12, 'inner');
  curve([0.083, 0.066], [0.063, 0.031], [0.049, 0.024], 10, 'inner');
  curve([0.04, 0.021], [0.017, 0.022], [0, 0.022], 4, 'floor');
  return points;
}
function shell(points: Section[]) {
  const data = empty();
  const rings: number[][] = [];
  const glaze = new THREE.Color('#a86d58');
  const lighter = new THREE.Color('#d5a58a');
  for (const p of points) {
    const row: number[] = [];
    for (let j = 0; j < (p.r === 0 ? 1 : RADIAL); j++) {
      const theta = (j * Math.PI * 2) / RADIAL;
      const tone = glaze.clone().lerp(lighter, p.zone === 'rim' ? 0.25 : 0.07);
      tone.multiplyScalar(
        1 +
          0.013 * Math.sin(p.y * 580) +
          0.008 * Math.cos(theta * 31 + p.y * 377),
      );
      if (p.zone === 'inner' || p.zone === 'floor') tone.multiplyScalar(0.8);
      row.push(
        vertex(
          data,
          new THREE.Vector3(p.r * Math.sin(theta), p.y, p.r * Math.cos(theta)),
          tone,
        ),
      );
    }
    rings.push(row);
  }
  for (let k = 1; k < rings.length; k++)
    for (let j = 0; j < RADIAL; j++) {
      const next = (j + 1) % RADIAL;
      const a = rings[k - 1];
      const b = rings[k];
      if (a.length === 1) data.indices.push(a[0], b[next], b[j]);
      else if (b.length === 1) data.indices.push(a[j], a[next], b[0]);
      else data.indices.push(a[j], a[next], b[j], a[next], b[next], b[j]);
    }
  return geometry(data);
}
function tube(
  data: Data,
  path: THREE.Curve<THREE.Vector3>,
  steps: number,
  sides: number,
  radius: number,
  color: THREE.Color,
) {
  const offset = data.positions.length / 3;
  const frames = path.computeFrenetFrames(steps, false);
  for (let i = 0; i <= steps; i++) {
    const p = path.getPointAt(i / steps);
    const r = radius * (1 - (0.3 * i) / steps);
    for (let j = 0; j < sides; j++) {
      const angle = (j * Math.PI * 2) / sides;
      vertex(
        data,
        p
          .clone()
          .addScaledVector(frames.normals[i], Math.cos(angle) * r)
          .addScaledVector(frames.binormals[i], Math.sin(angle) * r),
        color,
      );
    }
  }
  for (let i = 0; i < steps; i++)
    for (let j = 0; j < sides; j++) {
      const a = offset + i * sides + j;
      const b = offset + i * sides + ((j + 1) % sides);
      data.indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
  const first = vertex(data, path.getPointAt(0), color);
  const last = vertex(data, path.getPointAt(1), color);
  for (let j = 0; j < sides; j++) {
    const next = (j + 1) % sides;
    data.indices.push(
      first,
      offset + next,
      offset + j,
      last,
      offset + steps * sides + j,
      offset + steps * sides + next,
    );
  }
}
function leaf(
  data: Data,
  base: THREE.Vector3,
  direction: THREE.Vector3,
  length: number,
  width: number,
  tone: number,
) {
  const across = new THREE.Vector3(-direction.z, 0, direction.x).normalize();
  const normal = new THREE.Vector3()
    .crossVectors(across, direction)
    .normalize();
  const point = (t: number, s: number, face: number) => {
    const envelope = Math.sin(Math.PI * t);
    const p = base
      .clone()
      .addScaledVector(direction, length * t)
      .addScaledVector(across, width * envelope ** 0.82 * s);
    return p.addScaledVector(
      normal,
      0.008 * envelope +
        0.004 * (1 - Math.abs(s)) * envelope -
        0.006 * t * t +
        (face === 0 ? 1 : -1) * 0.00045 * envelope * (1 - s * s),
    );
  };
  const green = new THREE.Color('#879c78').multiplyScalar(tone);
  const back = new THREE.Color('#60785a').multiplyScalar(tone);
  const start = vertex(data, point(0, 0, 0), green);
  const end = vertex(data, point(1, 0, 0), green);
  const faces: number[][][] = [[], []];
  for (let f = 0; f < 2; f++) {
    faces[f].push([start]);
    for (let i = 1; i < 20; i++) {
      const row: number[] = [];
      for (let j = 0; j <= 8; j++) {
        if (f === 1 && (j === 0 || j === 8)) {
          row.push(faces[0][i][j]);
          continue;
        }
        const s = j / 4 - 1;
        const tint = (f === 0 ? green : back)
          .clone()
          .multiplyScalar(
            1 +
              0.12 * Math.exp(-Math.abs(s) * 12) +
              0.018 * Math.cos((i / 20 - Math.abs(s) * 0.17) * Math.PI * 16),
          );
        row.push(vertex(data, point(i / 20, s, f), tint));
      }
      faces[f].push(row);
    }
    faces[f].push([end]);
    const tri = (a: number, b: number, c: number) => {
      if (f === 0) data.indices.push(a, b, c);
      else data.indices.push(a, c, b);
    };
    for (let i = 1; i <= 20; i++)
      for (let j = 0; j < 8; j++) {
        const a = faces[f][i - 1];
        const b = faces[f][i];
        if (a.length === 1) tri(a[0], b[j + 1], b[j]);
        else if (b.length === 1) tri(a[j], a[j + 1], b[0]);
        else {
          tri(a[j], a[j + 1], b[j]);
          tri(a[j + 1], b[j + 1], b[j]);
        }
      }
  }
  return { base: base.toArray(), end: point(1, 0, 0).toArray(), length, width };
}

/** 暖陶土厚壁瓶与鼠尾草叶、酒红莓果；足圈接触面为局部 y=0。 */
export function createFlowerVase(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'flower-vase';
  const glaze = ceramicSurface('#ffffff',true);
  const organic = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.82,
  });
  const add = (
    name: string,
    g: THREE.BufferGeometry,
    m: THREE.Material,
    part: string,
  ) => {
    if(m===glaze)fitSurfaceUV(g,.16,.16);
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    mesh.userData = { detailProp: 'flower-vase', part };
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  const sections = profile();
  const vase = add(
    'vase-thick-ceramic-shell',
    shell(sections),
    glaze,
    'closed-shell',
  );
  vase.userData.profile = sections;
  vase.userData.radialSegments = RADIAL;
  const stems = empty();
  const leaves = empty();
  const contacts: Record<string, unknown>[] = [];
  const berries: THREE.Vector3[] = [];
  for (let i = 0; i < 3; i++) {
    const angle = i * 2.39996 + 0.4;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const bottom = new THREE.Vector3((i - 1) * 0.005, 0.022, 0);
    const mouth = new THREE.Vector3(dx * 0.009, 0.286, dz * 0.009);
    const upper = new THREE.CubicBezierCurve3(
      mouth,
      mouth.clone().add(new THREE.Vector3(dx * 0.009, 0.055, dz * 0.009)),
      new THREE.Vector3(dx * 0.051, 0.419 + i * 0.012, dz * 0.051),
      new THREE.Vector3(dx * 0.063, 0.472 + i * 0.018, dz * 0.063),
    );
    const path = new THREE.CurvePath<THREE.Vector3>();
    path.add(
      new THREE.CubicBezierCurve3(
        bottom,
        new THREE.Vector3(bottom.x, 0.13, 0),
        new THREE.Vector3(mouth.x, 0.23, mouth.z),
        mouth,
      ),
    );
    path.add(upper);
    tube(stems, path, 48, 8, 0.0025, new THREE.Color('#6f7954'));
    const records = [];
    for (let j = 0; j < 3; j++) {
      const t = 0.2 + j * 0.245;
      const anchor = upper.getPoint(t);
      const side = j % 2 === 0 ? 1 : -1;
      const outward = new THREE.Vector3(
        Math.cos(angle + side * 0.9),
        0.4,
        Math.sin(angle + side * 0.9),
      ).normalize();
      const base = anchor.clone().addScaledVector(outward, 0.011);
      tube(
        stems,
        new THREE.CubicBezierCurve3(
          anchor,
          anchor.clone().addScaledVector(outward, 0.003),
          base.clone().addScaledVector(outward, -0.004),
          base.clone().addScaledVector(outward, 0.003),
        ),
        12,
        6,
        0.00115,
        new THREE.Color('#7d8e65'),
      );
      const audit = leaf(
        leaves,
        base,
        outward,
        0.052 + (j % 2) * 0.005,
        0.018,
        0.94 + i * 0.04,
      );
      records.push({ anchor: anchor.toArray(), ...audit });
    }
    // 莓果长在分枝末端，短柄埋入果体，避免悬浮的小球。
    const branchRoot = upper.getPoint(0.83);
    for (let j = 0; j < 3; j++) {
      const theta = angle + j * 2.0944;
      const fruit = upper
        .getPoint(0.89 + j * 0.035)
        .add(
          new THREE.Vector3(
            Math.cos(theta) * 0.014,
            0.003,
            Math.sin(theta) * 0.014,
          ),
        );
      tube(
        stems,
        new THREE.CubicBezierCurve3(
          branchRoot,
          branchRoot.clone().lerp(fruit, 0.35),
          fruit.clone().add(new THREE.Vector3(0, -0.009, 0)),
          fruit,
        ),
        12,
        6,
        0.001,
        new THREE.Color('#736448'),
      );
      berries.push(fruit);
    }
    contacts.push({
      bottom: bottom.toArray(),
      mouth: mouth.toArray(),
      tip: upper.getPoint(1).toArray(),
      leaves: records,
    });
  }
  const stemMesh = add(
    'vase-connected-curved-stems',
    geometry(stems),
    organic,
    'stems',
  );
  stemMesh.userData.contacts = contacts;
  const leafMesh = add(
    'vase-thin-eucalyptus-leaves',
    geometry(leaves),
    organic,
    'leaves',
  );
  leafMesh.userData.leafCount = 9;
  leafMesh.userData.closedThinSurfaces = true;
  const fruits = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.0075, 16, 10),
    new THREE.MeshStandardMaterial({ color: '#9c3d48', roughness: 0.42 }),
    berries.length,
  );
  fruits.name = 'vase-burgundy-berries';
  fruits.userData = {
    detailProp: 'flower-vase',
    part: 'berries',
    centers: berries.map(p => p.toArray()),
  };
  const transform = new THREE.Object3D();
  for (let i = 0; i < berries.length; i++) {
    transform.position.copy(berries[i]);
    transform.scale.setScalar(1 + (i % 3) * 0.07);
    transform.updateMatrix();
    fruits.setMatrixAt(i, transform.matrix);
    fruits.setColorAt(i, new THREE.Color(i % 2 ? '#ac4650' : '#843641'));
  }
  fruits.castShadow = true;
  root.add(fruits);
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  let triangles = 0;
  root.traverse(o => {
    if (o instanceof THREE.Mesh)
      triangles +=
        ((o.geometry.index?.count ??
          o.geometry.getAttribute('position').count) /
          3) *
        (o instanceof THREE.InstancedMesh ? o.count : 1);
  });
  root.userData = {
    detailProp: 'flower-vase',
    triangleCount: triangles,
    drawCalls: 4,
    leafCount: 9,
    berryCount: 9,
    bounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
  };
  return root;
}
