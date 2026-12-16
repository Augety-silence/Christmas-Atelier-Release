import * as THREE from 'three';
import { ceramicSurface, mineralSurface } from '../materials';

const holderMaterials = new Map<string, THREE.MeshStandardMaterial>();
const wickMaterial = new THREE.MeshStandardMaterial({ color: '#261a13', roughness: 1 });
const wickEmberMaterial = new THREE.MeshBasicMaterial({ color: '#ef873c', toneMapped: false });
function holderSurface(kind: 'brass' | 'ceramic') {
  const previous = holderMaterials.get(kind);
  if (previous) return previous;
  const material = kind === 'ceramic' ? ceramicSurface('#ddd4bf').clone() :
    new THREE.MeshStandardMaterial({ color: '#b08b50', metalness: .82,
      roughness: .46, bumpMap: mineralSurface('#ffffff', 'metal').bumpMap,
      roughnessMap: mineralSurface('#ffffff', 'metal').roughnessMap,
      bumpScale: .00007 });
  material.name = 'candle-holder';
  holderMaterials.set(kind, material);
  return material;
}

const SEGMENTS = 64;
const WAX_BASE = 0.017;
const FLAME_BASE = 0.165;
const FLAME_HEIGHT = 0.062;

type Profile = readonly (readonly [number, number])[];

export interface CandleOptions {
  name?: string;
  holder?: 'brass' | 'ceramic';
  burning?: boolean;
}

export interface Candle {
  root: THREE.Group;
  update(time: number, reduced?: boolean): void;
  setBurning(value: boolean): void;
}

/** A welded, closed surface of revolution, including the recessed top. */
function closedProfile(
  profile: Profile,
  deform?: (radius: number, y: number, angle: number) => THREE.Vector3,
) {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const [radius, y] of profile) {
    for (let i = 0; i < SEGMENTS; i++) {
      const angle = (i / SEGMENTS) * Math.PI * 2;
      const p = deform
        ? deform(radius, y, angle)
        : new THREE.Vector3(
            radius * Math.cos(angle),
            y,
            radius * Math.sin(angle),
          );
      positions.push(p.x, p.y, p.z);
    }
  }
  for (let row = 0; row < profile.length - 1; row++) {
    for (let i = 0; i < SEGMENTS; i++) {
      const next = (i + 1) % SEGMENTS;
      const a = row * SEGMENTS + i;
      const b = row * SEGMENTS + next;
      const c = (row + 1) * SEGMENTS + i;
      const d = (row + 1) * SEGMENTS + next;
      indices.push(a, c, b, b, c, d);
    }
  }
  const bottom = positions.length / 3;
  const bottomCenter = deform?.(0, profile[0][1], 0);
  positions.push(
    bottomCenter?.x ?? 0,
    bottomCenter?.y ?? profile[0][1],
    bottomCenter?.z ?? 0,
  );
  const top = positions.length / 3;
  const topY = profile[profile.length - 1][1];
  const topCenter = deform?.(0, topY, 0);
  positions.push(topCenter?.x ?? 0, topCenter?.y ?? topY, topCenter?.z ?? 0);
  const last = (profile.length - 1) * SEGMENTS;
  for (let i = 0; i < SEGMENTS; i++) {
    const next = (i + 1) % SEGMENTS;
    indices.push(bottom, i, next, top, last + next, last + i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function waxGeometry() {
  const profile: Profile = [
    [0.059, WAX_BASE],
    [0.063, 0.019],
    [0.065, 0.026],
    [0.065, 0.073],
    [0.065, 0.133],
    [0.065, 0.157],
    [0.0647, 0.164],
    [0.0615, 0.168],
    [0.055, 0.165],
    [0.044, 0.1565],
    [0.028, 0.15],
    [0.013, 0.1485],
    [0.004, 0.148],
  ];
  const geometry = closedProfile(profile, (radius, y, angle) => {
    const rim = Math.max(0, Math.min(1, (y - 0.143) / 0.02));
    const waviness =
      Math.sin(angle * 3 + 0.4) * 0.00055 + Math.sin(angle * 7 - 0.3) * 0.00025;
    const r = radius + waviness * Math.min(1, radius / 0.04);
    const top =
      rim *
      (Math.sin(angle * 4 + 0.6) * 0.0012 + Math.sin(angle * 7) * 0.00035);
    return new THREE.Vector3(r * Math.cos(angle), y + top, r * Math.sin(angle));
  });
  // The gloss belongs to the inner pool, with no coplanar overlay disc.
  const poolStart = 9 * SEGMENTS * 6;
  geometry.addGroup(0, poolStart, 0);
  geometry.addGroup(poolStart, 3 * SEGMENTS * 6, 1);
  const capsStart = 12 * SEGMENTS * 6;
  geometry.addGroup(capsStart, SEGMENTS * 6, 0);
  return geometry;
}

function waxTears() {
  const positions: number[] = [];
  const indices: number[] = [];
  // Off-centre tears stay joined to the wall, with a rounded weighted end.
  for (const [angle, length, width] of [
    [-1.04, 0.043, 0.0044],
    [0.63, 0.028, 0.0035],
    [2.83, 0.035, 0.0038],
  ]) {
    const geometry = closedProfile([
      [width * 0.25, 0],
      [width * 0.78, 0.002],
      [width, 0.005],
      [width * 0.8, 0.009],
      [width * 0.38, length * 0.48],
      [width * 0.34, length * 0.84],
      [width * 0.58, length],
    ]);
    const p = geometry.getAttribute('position');
    const offset = positions.length / 3;
    for (let i = 0; i < p.count; i++) {
      // A little more than half the tear embeds into the candle surface.
      positions.push(
        p.getX(i) + Math.cos(angle) * 0.064,
        p.getY(i) + 0.163 - length,
        p.getZ(i) + Math.sin(angle) * 0.064,
      );
    }
    const source = geometry.getIndex();
    if (!source) throw new Error('Wax tear requires an indexed closed surface');
    for (let i = 0; i < source.count; i++)
      indices.push(source.getX(i) + offset);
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

function flameGeometry() {
  const profile: [number, number][] = [];
  for (let row = 0; row <= 28; row++) {
    const t = row / 28;
    // The widest portion is low; the tip tapers without a spherical shoulder.
    const radius =
      0.0135 * Math.sin(Math.PI * t) ** 0.9 * (1 - t * 0.72) + 0.0017 * (1 - t);
    profile.push([Math.max(0.00006, radius), t * FLAME_HEIGHT]);
  }
  const geometry = closedProfile(profile, (radius, y, angle) => {
    const t = y / FLAME_HEIGHT;
    return new THREE.Vector3(
      radius * Math.cos(angle) + 0.006 * t * t,
      y,
      radius * Math.sin(angle) * 0.86 + 0.0015 * t * t,
    );
  });
  const height: number[] = [];
  const p = geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) height.push(p.getY(i) / FLAME_HEIGHT);
  geometry.setAttribute(
    'flameHeight',
    new THREE.Float32BufferAttribute(height, 1),
  );
  return geometry;
}

/** Canonical candle: radius .065, wax height ~.15, holder bottom at local y=0.
 * Scale/position the returned root to place table, mantel and lantern candles.
 * One front surface supplies the core and fading edge; no crossed flame planes.
 */
export function createCandle(options: CandleOptions = {}): Candle {
  const root = new THREE.Group();
  root.name = options.name ?? 'candle';
  root.userData.candle = true;
  root.userData.canonicalSize = {
    waxRadius: 0.065,
    waxBase: WAX_BASE,
    waxLip: 0.168,
    poolY: 0.148,
    wickTip: { x: 0.0016, y: 0.1702, z: -0.0009 },
    flameBase: FLAME_BASE,
    flameHeight: FLAME_HEIGHT,
    holderRadius: 0.089,
    radialSegments: SEGMENTS,
  };
  const waxMaterial = new THREE.MeshStandardMaterial({
    name: 'cream-candle-wax',
    color: '#f2e4c9',
    roughness: 0.72,
    emissive: '#b66a22',
    emissiveIntensity: 0.025,
  });
  const poolMaterial = new THREE.MeshStandardMaterial({
    name: 'melted-wax-pool',
    color: '#dfcda9',
    roughness: 0.28,
    emissive: '#a15c1c',
    emissiveIntensity: 0.035,
  });
  const wax = new THREE.Mesh(waxGeometry(), [waxMaterial, poolMaterial]);
  wax.name = 'candle-wax';
  wax.castShadow = wax.receiveShadow = true;
  root.add(wax);
  const tears = new THREE.Mesh(waxTears(), waxMaterial);
  tears.name = 'candle-wax-tears';
  tears.castShadow = true;
  root.add(tears);
  const holderGeometry = closedProfile([
      [0.069, 0],
      [0.081, 0],
      [0.087, 0.0025],
      [0.089, 0.006],
      [0.088, 0.01],
      [0.083, 0.016],
      [0.078, 0.024],
      [0.0745, 0.026],
      [0.071, 0.024],
      [0.068, 0.018],
      [0.063, WAX_BASE],
      [0.006, WAX_BASE],
    ]);
  // 烛托浅碟使用连续平面织理；不拆旋转体或改变闭合表面。
  const holderPoints = holderGeometry.getAttribute('position');
  const holderUvs: number[] = [];
  for (let i = 0; i < holderPoints.count; i++)
    holderUvs.push(holderPoints.getX(i) / .08, holderPoints.getZ(i) / .08);
  holderGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(holderUvs, 2));
  const holder = new THREE.Mesh(holderGeometry, holderSurface(options.holder ?? 'brass'));
  holder.name = 'candle-holder';
  holder.castShadow = holder.receiveShadow = true;
  root.add(holder);
  const wickCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.1475, 0),
    new THREE.Vector3(-0.0008, 0.154, 0.0002),
    new THREE.Vector3(0.0002, 0.1615, -0.0002),
    new THREE.Vector3(0.0016, 0.1702, -0.0009),
  ]);
  const wick = new THREE.Mesh(
    new THREE.TubeGeometry(wickCurve, 18, 0.00115, 10, false),
    wickMaterial,
  );
  wick.name = 'candle-wick';
  root.add(wick);
  const ember = new THREE.Mesh(
    new THREE.SphereGeometry(0.0014, 12, 8),
    wickEmberMaterial,
  );
  ember.name = 'candle-wick-ember';
  ember.userData.dynamic = true;
  ember.position.copy(wickCurve.getPoint(1));
  root.add(ember);
  const flameMaterial = new THREE.ShaderMaterial({
    name: 'candle-continuous-flame',
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: false,
    uniforms: { glow: { value: 1 } },
    vertexShader: `attribute float flameHeight;
      varying float vHeight; varying vec3 vNormal; varying vec3 vView;
      void main() {
        vHeight = flameHeight;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal); vView = -view.xyz;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `uniform float glow;
      varying float vHeight; varying vec3 vNormal; varying vec3 vView;
      void main() {
        float face = abs(dot(normalize(vNormal), normalize(vView)));
        float edge = smoothstep(0.06, 0.58, face);
        float core = pow(face, 3.0) * (1.0 - smoothstep(0.25, 0.8, vHeight));
        vec3 gold = mix(vec3(1.0, 0.30, 0.025), vec3(1.0, 0.76, 0.21), face);
        gold = mix(gold, vec3(1.0, 0.95, 0.68), core);
        float foot = smoothstep(0.0, 0.035, vHeight);
        float tip = 1.0 - smoothstep(0.86, 1.0, vHeight);
        gl_FragColor = vec4(gold * glow, edge * foot * tip * 0.96);
        #include <colorspace_fragment>
      }`,
  });
  const flamePivot = new THREE.Group();
  flamePivot.name = 'candle-flame-pivot';
  flamePivot.userData.dynamic = true;
  flamePivot.position.set(0.0011, FLAME_BASE, -0.0006);
  const flame = new THREE.Mesh(flameGeometry(), flameMaterial);
  flame.name = 'candle-flame';
  flamePivot.add(flame);
  root.add(flamePivot);
  let burning = options.burning ?? true;
  const update = (time: number, reduced = false) => {
    // CPU 缓慢呼吸，只更新变换与亮度，不重建几何或增加光源。
    const t = reduced || !Number.isFinite(time) ? 0 : time;
    const breath = reduced
      ? 0
      : Math.sin(t * 1.7) * 0.012 + Math.sin(t * 2.31) * 0.004;
    flamePivot.scale.set(1 - breath * 0.3, 1 + breath, 1 - breath * 0.3);
    flamePivot.rotation.set(0, 0, reduced ? 0 : Math.sin(t * 1.13) * 0.012);
    flameMaterial.uniforms.glow.value = 1 + breath * 0.7;
    waxMaterial.emissiveIntensity = burning ? 0.025 + breath * 0.06 : 0;
    poolMaterial.emissiveIntensity = burning ? 0.035 + breath * 0.08 : 0;
  };
  const setBurning = (value: boolean) => {
    burning = value;
    flamePivot.visible = ember.visible = value;
    update(0, true);
  };
  setBurning(burning);
  return { root, update, setBurning };
}
