import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const SEGMENTS = 64;
type Point = [number, number];

/** 共用极点与周向接缝，闭合实体没有退化三角形。 */
function revolve(points: Point[]) {
  const positions: number[] = [];
  const indices: number[] = [];
  const rings: number[][] = [];
  for (const [radius, y] of points) {
    const ring: number[] = [];
    const count = radius < 1e-9 ? 1 : SEGMENTS;
    for (let j = 0; j < count; j++) {
      const angle = (j / SEGMENTS) * Math.PI * 2;
      ring.push(positions.length / 3);
      positions.push(radius * Math.sin(angle), y, radius * Math.cos(angle));
    }
    rings.push(ring);
  }
  for (let i = 1; i < rings.length; i++) {
    const a = rings[i - 1];
    const b = rings[i];
    for (let j = 0; j < SEGMENTS; j++) {
      const next = (j + 1) % SEGMENTS;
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

function curvedProfile(
  start: Point,
  sections: [Point, Point, Point, number][],
) {
  const points: Point[] = [start];
  for (const [a, b, end, steps] of sections) {
    const previous = points[points.length - 1];
    const curve = new THREE.CubicBezierCurve(
      new THREE.Vector2(...previous),
      new THREE.Vector2(...a),
      new THREE.Vector2(...b),
      new THREE.Vector2(...end),
    );
    for (let i = 1; i <= steps; i++) {
      const p = curve.getPoint(i / steps);
      points.push([p.x, p.y]);
    }
  }
  return points;
}

function colored(geometry: THREE.BufferGeometry, tint: string, grain = false) {
  const position = geometry.getAttribute('position');
  const color = new THREE.Color(tint);
  const colors: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const variation = grain
      ? 0.93 + 0.05 * Math.sin(y * 720 + x * 10 + Math.sin(z * 37))
      : 1;
    colors.push(color.r * variation, color.g * variation, color.b * variation);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

function merged(parts: THREE.BufferGeometry[]) {
  // 统一属性，保留每件微缩摆设的釉色与木纹，同时减少 draw calls。
  const clean = parts.map(part => {
    const geometry = part.index ? part.toNonIndexed() : part.clone();
    geometry.deleteAttribute('uv');
    return geometry;
  });
  return mergeGeometries(clean, false)!;
}

function cube(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  tint: string,
  angle = 0,
) {
  return colored(
    new THREE.BoxGeometry(w, h, d).rotateZ(angle).translate(x, y, z),
    tint,
  );
}

/** 单层玻璃边缘散射；几何与摆设由 CPU 建立，无折射渲染或额外灯光。 */
export function createSnowGlobe(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'snow-globe';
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
  const opaque = (roughness: number, metalness = 0) =>
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness,
      metalness,
    });
  const base = revolve(
    curvedProfile(
      [0, 0],
      [
        [[0.06, 0], [0.12, 0], [0.155, 0], 2],
        [[0.17, 0], [0.171, 0.01], [0.168, 0.02], 8],
        [[0.165, 0.025], [0.15, 0.026], [0.149, 0.032], 6],
        [[0.148, 0.044], [0.147, 0.055], [0.136, 0.061], 8],
        [[0.127, 0.065], [0.115, 0.07], [0.107, 0.078], 6],
        [[0.092, 0.078], [0.04, 0.078], [0, 0.078], 2],
      ],
    ),
  );
  const houseX = -0.047;
  const houseZ = 0.03;
  const wood: THREE.BufferGeometry[] = [colored(base, '#72503b', true)];
  wood.push(cube(0.05, 0.033, 0.043, houseX, 0.1165, houseZ, '#af7953'));
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-0.025, 0.1326);
  gableShape.lineTo(0.025, 0.1326);
  gableShape.lineTo(0, 0.149);
  gableShape.closePath();
  wood.push(
    colored(
      new THREE.ExtrudeGeometry(gableShape, {
        depth: 0.043,
        bevelEnabled: false,
      }).translate(houseX, 0, houseZ - 0.0215),
      '#af7953',
    ),
  );
  for (const side of [-1, 1]) {
    wood.push(
      cube(
        0.041,
        0.006,
        0.055,
        houseX + side * 0.015,
        0.1404,
        houseZ,
        '#644635',
        -side * 0.56,
      ),
    );
  }
  wood.push(
    colored(
      new THREE.CylinderGeometry(0.007, 0.009, 0.067, 24).translate(
        0.025,
        0.132,
        -0.021,
      ),
      '#80543b',
    ),
  );
  add('snow-globe-carved-base-and-cabin', merged(wood), opaque(0.62));

  const gold: THREE.BufferGeometry[] = [];
  for (const [radius, y] of [
    [0.165, 0.018],
    [0.146, 0.036],
    [Math.sqrt(0.159 ** 2 - 0.12 ** 2), 0.078],
  ]) {
    gold.push(
      colored(
        new THREE.TorusGeometry(radius, 0.0018, 6, SEGMENTS)
          .rotateX(Math.PI / 2)
          .translate(0, y, 0),
        '#c2a16c',
      ),
    );
  }
  gold.push(
    colored(
      new THREE.SphereGeometry(0.009, 24, 12).translate(0.025, 0.282, -0.021),
      '#d3b16d',
    ),
  );
  add(
    'snow-globe-brass-inlays-and-tree-topper',
    merged(gold),
    opaque(0.3, 0.68),
  );

  const treeProfile: Point[] = [
    [0, 0.139],
    [0.017, 0.139],
  ];
  // 下垂枝沿与向上收束的树冠均为连续圆弧。
  for (const [radius, y] of [
    [0.056, 0.145],
    [0.044, 0.179],
    [0.03, 0.21],
  ]) {
    const start = treeProfile[treeProfile.length - 1];
    const section = curvedProfile(start, [
      [[radius * 0.7, y - 0.004], [radius, y - 0.007], [radius, y], 3],
      [
        [radius * 0.94, y + 0.004],
        [radius * 0.65, y + 0.021],
        [radius * 0.27, y + 0.034],
        6,
      ],
    ]);
    treeProfile.push(...section.slice(1));
  }
  treeProfile.push(
    ...curvedProfile(treeProfile[treeProfile.length - 1], [
      [[0.008, 0.252], [0.005, 0.265], [0, 0.275], 6],
    ]).slice(1),
  );
  const tree = revolve(treeProfile).translate(0.025, 0, -0.021);
  const treePositions = tree.getAttribute('position');
  const treeColors: number[] = [];
  const green = new THREE.Color('#365944');
  const light = new THREE.Color('#718775');
  for (let i = 0; i < treePositions.count; i++) {
    const y = treePositions.getY(i);
    const radius = Math.hypot(
      treePositions.getX(i) - 0.025,
      treePositions.getZ(i) + 0.021,
    );
    const color = green
      .clone()
      .lerp(light, Math.min(0.5, radius * 6 + (y - 0.14)));
    treeColors.push(color.r, color.g, color.b);
  }
  tree.setAttribute('color', new THREE.Float32BufferAttribute(treeColors, 3));
  add('snow-globe-curved-evergreen', tree, opaque(0.84));

  const snow: THREE.BufferGeometry[] = [
    colored(
      revolve(
        curvedProfile(
          [0, 0.078],
          [
            [[0.045, 0.078], [0.091, 0.078], [0.1, 0.082], 4],
            [[0.113, 0.091], [0.111, 0.1], [0.09, 0.1], 8],
            [[0.06, 0.1], [0.03, 0.1], [0, 0.1], 3],
          ],
        ),
      ),
      '#edece2',
    ),
  ];
  for (const side of [-1, 1]) {
    snow.push(
      cube(
        0.037,
        0.004,
        0.053,
        houseX + side * 0.0136,
        0.1441,
        houseZ,
        '#f7f3e9',
        -side * 0.56,
      ),
    );
  }
  for (const [radius, y] of [
    [0.056, 0.145],
    [0.044, 0.179],
    [0.03, 0.21],
  ]) {
    const drift = revolve(
      curvedProfile(
        [radius * 0.999, y + 0.001],
        [
          [
            [radius * 0.94, y + 0.0055],
            [radius * 0.65, y + 0.0225],
            [radius * 0.27, y + 0.0355],
            5,
          ],
          [
            [radius * 0.25, y + 0.035],
            [radius * 0.25, y + 0.034],
            [radius * 0.27, y + 0.034],
            2,
          ],
          [
            [radius * 0.65, y + 0.021],
            [radius * 0.94, y + 0.004],
            [radius * 0.999, y + 0.001],
            5,
          ],
        ],
      ),
    ).translate(0.025, 0, -0.021);
    // 树冠上的积雪埋入枝叶，不留下浮空的白色圆盘。
    snow.push(colored(drift, '#e9eee7'));
  }
  for (let i = 0; i < 18; i++) {
    const angle = i * 2.399963;
    const radius = 0.063 + (i % 3) * 0.017;
    const y = 0.148 + (i % 5) * 0.032;
    snow.push(
      colored(
        new THREE.SphereGeometry(0.0013 + (i % 3) * 0.00035, 8, 6).translate(
          Math.sin(angle) * radius,
          y,
          Math.cos(angle) * radius,
        ),
        '#ffffff',
      ),
    );
  }
  add('snow-globe-snow-field-and-flakes', merged(snow), opaque(0.9));
  const windows = [
    cube(
      0.01,
      0.012,
      0.0015,
      houseX - 0.012,
      0.1205,
      houseZ + 0.022,
      '#ffcf82',
    ),
    cube(
      0.01,
      0.012,
      0.0015,
      houseX + 0.012,
      0.1205,
      houseZ + 0.022,
      '#ffcf82',
    ),
    cube(0.012, 0.022, 0.0015, houseX, 0.111, houseZ + 0.022, '#584437'),
  ];
  const windowMaterial = opaque(0.5);
  windowMaterial.emissive.set('#d49b50');
  windowMaterial.emissiveIntensity = 0.24;
  add('snow-globe-cabin-windows-and-door', merged(windows), windowMaterial);

  const glassRadius = 0.159;
  const glassCenterY = 0.198;
  const glassBottomTheta = Math.acos((0.078 - glassCenterY) / glassRadius);
  const shell: Point[] = [];
  for (let i = 0; i <= 36; i++) {
    const theta = glassBottomTheta * (1 - i / 36);
    shell.push([
      Math.sin(theta) * glassRadius,
      glassCenterY + Math.cos(theta) * glassRadius,
    ]);
  }
  const glassMaterial = new THREE.ShaderMaterial({
    uniforms: {
      tint: { value: new THREE.Color('#afc9c4') },
      giftOpacity: { value: 1 },
    },
    vertexShader: `varying vec3 viewNormal; varying vec3 viewDirection;
      void main() { vec4 p = modelViewMatrix * vec4(position, 1.0);
        viewNormal = normalize(normalMatrix * normal); viewDirection = normalize(-p.xyz);
        gl_Position = projectionMatrix * p; }`,
    fragmentShader: `uniform vec3 tint; uniform float giftOpacity; varying vec3 viewNormal; varying vec3 viewDirection;
      void main() { float edge = pow(clamp(1.0 - abs(dot(normalize(viewNormal), normalize(viewDirection))), 0.0, 1.0), 3.0);
        float glint = pow(max(dot(normalize(viewNormal), normalize(vec3(-0.44, 0.52, 0.73))), 0.0), 38.0);
        gl_FragColor = vec4(mix(tint, vec3(1.0), glint), (0.035 + edge * 0.38 + glint * 0.46) * giftOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  const glass = add(
    'snow-globe-single-glass-shell',
    revolve(shell),
    glassMaterial,
  );
  glass.castShadow = glass.receiveShadow = false;
  glass.renderOrder = 4;
  glass.userData.opening = 'neck-seated-in-brass-ring';
  glass.userData.neckRadius = shell[0][0];
  root.updateMatrixWorld(true);
  let triangles = 0;
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    triangles +=
      (object.geometry.index?.count ??
        object.geometry.getAttribute('position').count) / 3;
  });
  const bounds = new THREE.Box3().setFromObject(root);
  root.userData = {
    detailProp: 'snow-globe',
    radialSegments: SEGMENTS,
    glassRadius,
    glassCenterY,
    triangleCount: triangles,
    drawCalls: root.children.length,
    origin: 'cabinet-contact-y=0',
    bounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
  };
  return root;
}
