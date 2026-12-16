import * as THREE from 'three';
import { ceramicSurface, fitSurfaceUV } from '../materials';

type ProfilePoint = { radius: number; y: number; zone: string };
const RADIAL_SEGMENTS = 80;

/** A welded revolution: one vertex at each pole, no duplicate seam or zero-area faces. */
function revolve(
  profile: ProfilePoint[],
  colorAt: (point: ProfilePoint) => THREE.Color,
) {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const rings: number[][] = [];
  for (const point of profile) {
    const ring: number[] = [];
    const count = point.radius < 1e-8 ? 1 : RADIAL_SEGMENTS;
    const color = colorAt(point);
    for (let j = 0; j < count; j++) {
      const angle = (j / RADIAL_SEGMENTS) * Math.PI * 2;
      ring.push(positions.length / 3);
      positions.push(
        Math.sin(angle) * point.radius,
        point.y,
        Math.cos(angle) * point.radius,
      );
      colors.push(color.r, color.g, color.b);
    }
    rings.push(ring);
  }
  for (let i = 0; i < rings.length - 1; i++) {
    const lower = rings[i];
    const upper = rings[i + 1];
    for (let j = 0; j < RADIAL_SEGMENTS; j++) {
      const next = (j + 1) % RADIAL_SEGMENTS;
      if (lower.length === 1) indices.push(lower[0], upper[next], upper[j]);
      else if (upper.length === 1)
        indices.push(lower[j], lower[next], upper[0]);
      else
        indices.push(
          lower[j],
          lower[next],
          upper[j],
          lower[next],
          upper[next],
          upper[j],
        );
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return geometry;
}

function cupProfile() {
  const profile: ProfilePoint[] = [{ radius: 0, y: 0.006, zone: 'underside' }];
  const cubic = (
    a: [number, number],
    b: [number, number],
    end: [number, number],
    steps: number,
    zone: string,
  ) => {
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
  };
  cubic([0.02, 0.006], [0.046, 0.006], [0.056, 0.006], 2, 'underside');
  cubic([0.061, 0.006], [0.06, 0], [0.064, 0], 4, 'foot-ring');
  cubic([0.068, 0], [0.067, 0.006], [0.07, 0.009], 4, 'foot-ring');
  cubic([0.073, 0.012], [0.075, 0.01], [0.078, 0.019], 4, 'outer-wall');
  cubic([0.083, 0.034], [0.0935, 0.112], [0.094, 0.137], 12, 'outer-wall');
  cubic([0.0942, 0.146], [0.095, 0.15], [0.089, 0.15], 6, 'rolled-lip');
  cubic([0.083, 0.15], [0.083, 0.146], [0.083, 0.14], 6, 'rolled-lip');
  cubic([0.083, 0.115], [0.074, 0.045], [0.069, 0.029], 10, 'inner-wall');
  cubic([0.066, 0.0194], [0.062, 0.019], [0.053, 0.019], 4, 'inner-floor');
  cubic([0.035, 0.019], [0.012, 0.019], [0, 0.019], 3, 'inner-floor');
  return profile;
}

function radiusAt(profile: ProfilePoint[], y: number, inner: boolean) {
  const points = profile.filter(point =>
    inner
      ? point.zone === 'inner-wall'
      : point.zone === 'outer-wall' || point.zone === 'rolled-lip',
  );
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (
      y >= Math.min(a.y, b.y) &&
      y <= Math.max(a.y, b.y) &&
      Math.abs(b.y - a.y) > 1e-8
    ) {
      return THREE.MathUtils.lerp(a.radius, b.radius, (y - a.y) / (b.y - a.y));
    }
  }
  throw new Error('Cup profile does not cross the requested height');
}

/** Bottom-origin, opaque glazed ceramic mug. Its handle points toward local +X. */
export function createCoffeeCup(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'coffee-cup';
  const profile = cupProfile();
  const sage = new THREE.Color('#e0cfb4');
  const cream = new THREE.Color('#f5ead3');
  const ceramic=ceramicSurface('#efe4d3',true,'satin');
  // 杯身顶点色与釉色相乘，把手使用同一实际外壁颜色，接头避免显得拼接。
  const handleColor = sage.clone().multiply(ceramic.color);
  const handleGlaze=ceramicSurface('#'+handleColor.getHexString(),false,'satin');
  const gold = new THREE.MeshStandardMaterial({
    color: '#bd9853',
    roughness: 0.54,
    metalness: 0.28,
  });
  const add = (
    name: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    audit: Record<string, unknown>,
  ) => {
    if(material===ceramic||material===handleGlaze)fitSurfaceUV(geometry,.16,.16);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData = { detailProp: 'coffee-cup', ...audit };
    root.add(mesh);
    return mesh;
  };
  add(
    'cup-thick-ceramic-shell',
    revolve(profile, point => {
      if (point.zone.startsWith('inner') || point.zone === 'underside')
        return cream;
      if (point.zone === 'rolled-lip') return sage.clone().lerp(cream, 0.56);
      return sage;
    }),
    ceramic,
    {
      part: 'closed-shell',
      radialSegments: RADIAL_SEGMENTS,
      profile,
      continuousCrossSection: true,
      includes: [
        'outer-wall',
        'rolled-lip',
        'inner-wall',
        'inner-floor',
        'foot-ring',
      ],
    },
  );

  // Both endpoints sink into the wall and their rounded joining pads.
  const upperAnchor = new THREE.Vector3(0.091, 0.119, 0);
  const lowerAnchor = new THREE.Vector3(0.085, 0.04, 0);
  const handlePath = new THREE.CurvePath<THREE.Vector3>();
  handlePath.add(
    new THREE.CubicBezierCurve3(
      upperAnchor,
      new THREE.Vector3(0.128, 0.14, 0),
      new THREE.Vector3(0.161, 0.135, 0),
      new THREE.Vector3(0.163, 0.087, 0),
    ),
  );
  handlePath.add(
    new THREE.CubicBezierCurve3(
      new THREE.Vector3(0.163, 0.087, 0),
      new THREE.Vector3(0.165, 0.039, 0),
      new THREE.Vector3(0.122, 0.023, 0),
      lowerAnchor,
    ),
  );
  add(
    'cup-curved-grip',
    new THREE.TubeGeometry(handlePath, 64, 0.0115, 12, false),
    handleGlaze,
    {
      part: 'handle',
      upperAnchor: upperAnchor.toArray(),
      lowerAnchor: lowerAnchor.toArray(),
      tubeRadius: 0.0115,
      fingerHoleCenter: [0.126, 0.081, 0],
    },
  );
  for (const [label, anchor] of [
    ['upper', upperAnchor],
    ['lower', lowerAnchor],
  ] as const) {
    const joint = add(
      `cup-${label}-handle-joint`,
      new THREE.SphereGeometry(1, 20, 12),
      handleGlaze,
      {
        part: 'handle-joint',
        anchor: anchor.toArray(),
        embeddedInWall: true,
      },
    );
    joint.position.copy(anchor).x += 0.005;
    joint.scale.set(0.014, 0.017, 0.014);
  }
  const goldLipY = 0.145;
  const goldLip = add(
    'cup-fine-gold-lip-line',
    new THREE.TorusGeometry(
      radiusAt(profile, goldLipY, false) + 0.0003,
      0.00042,
      6,
      RADIAL_SEGMENTS,
    ),
    gold,
    {
      part: 'gold-line',
      surfaceOffset: 0.0003,
      tubeRadius: 0.00042,
    },
  );
  goldLip.rotation.x = Math.PI / 2;
  goldLip.position.y = goldLipY;

  const coffeeY = 0.1275;
  const coffeeEdgeY = 0.1303;
  const coffeeRadius = radiusAt(profile, coffeeEdgeY, true) - 0.00012;
  const liquidProfile: ProfilePoint[] = [];
  for (let i = 0; i <= 14; i++) {
    const fraction = i / 14;
    const meniscus = 0.0028 * fraction ** 12;
    const ripple =
      0.00009 * Math.sin(fraction * Math.PI * 5) * Math.sin(fraction * Math.PI);
    liquidProfile.push({
      radius: coffeeRadius * fraction,
      y: coffeeY + meniscus + ripple,
      zone: 'coffee',
    });
  }
  // Reverse the radial sweep so the front face and normals point upward.
  liquidProfile.reverse();
  const coffee = add(
    'cup-coffee-meniscus',
    revolve(liquidProfile, point => {
      const fraction = point.radius / coffeeRadius;
      return new THREE.Color('#ffffff').multiplyScalar(
        0.91 + 0.09 * fraction ** 6,
      );
    }),
    new THREE.MeshStandardMaterial({
      color: '#482b1e',
      roughness: 0.24,
      metalness: 0.04,
      vertexColors: true,
    }),
    {
      part: 'liquid',
      centerHeight: coffeeY,
      edgeHeight: coffeeEdgeY,
      radius: coffeeRadius,
      meniscusRise: 0.0028,
      wallClearance: 0.00012,
    },
  );
  coffee.castShadow = false;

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
    detailProp: 'coffee-cup',
    origin: 'bottom-contact-y=0',
    handleDirection: '+X',
    nominalHeight: 0.15,
    nominalOuterRadius: 0.095,
    radialSegments: RADIAL_SEGMENTS,
    wallThickness: 0.01,
    headspace: 0.15 - coffeeEdgeY,
    bounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
    triangleCount: triangles,
    meshCount: root.children.length,
    triangleBudget: 15000,
  };
  return root;
}
