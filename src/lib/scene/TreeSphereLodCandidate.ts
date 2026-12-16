import * as THREE from 'three';
import { measureLightSphere } from './NativeLightSphereLod';
import type { createTree } from './tree';

type Tree = Pick<ReturnType<typeof createTree>, 'root' | 'ornaments' | 'bulbs'>;
type Candidate = { mesh: THREE.Mesh; high: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; count: number; ornament: boolean };
const LEVELS = ['high', '32x24', '24x16', '16x12'] as const;

function maximumScale(matrix: THREE.Matrix4) {
  const e = matrix.elements;
  const a = e[0] ** 2 + e[1] ** 2 + e[2] ** 2, b = e[4] ** 2 + e[5] ** 2 + e[6] ** 2, c = e[8] ** 2 + e[9] ** 2 + e[10] ** 2;
  const ab = Math.abs(e[0] * e[4] + e[1] * e[5] + e[2] * e[6]);
  const ac = Math.abs(e[0] * e[8] + e[1] * e[9] + e[2] * e[10]);
  const bc = Math.abs(e[4] * e[8] + e[5] * e[9] + e[6] * e[10]);
  return Math.sqrt(Math.max(a + ab + ac, b + ab + bc, c + ac + bc));
}

function rigidCamera(matrix: THREE.Matrix4) {
  const e = matrix.elements;
  if (!e.every(Number.isFinite)) return false;
  for (let a = 0; a < 3; a++) for (let b = a; b < 3; b++) {
    let dot = 0; for (let row = 0; row < 3; row++) dot += e[a * 4 + row] * e[b * 4 + row];
    if (Math.abs(dot - (a === b ? 1 : 0)) > 1e-9) return false;
  }
  return e[3] === 0 && e[7] === 0 && e[11] === 0 && e[15] === 1;
}

function standardSphereError(source: THREE.SphereGeometry) {
  const p = source.parameters;
  if (p.phiStart !== 0 || p.phiLength !== Math.PI * 2 || p.thetaStart !== 0 || p.thetaLength !== Math.PI)
    throw new Error('需要完整标准球面');
  const canonical = new THREE.SphereGeometry(p.radius, p.widthSegments, p.heightSegments);
  try {
    // 参数本身不能证明封闭球面；只接受该版本标准球面的原顶点与拓扑。
    for (const [actual, expected] of [[source.getAttribute('position')?.array, canonical.getAttribute('position').array],
      [source.index?.array, canonical.index!.array]]) {
      if (!actual || actual.length !== expected.length) throw new Error('球面顶点或拓扑已改变');
      for (let i = 0; i < actual.length; i++) if (actual[i] !== expected[i]) throw new Error('球面顶点或拓扑已改变');
    }
    return measureLightSphere(source).idealSphereError;
  } finally { canonical.dispose(); }
}

/** 独立四档软件候选；保留原0.25px进入/0.35px退出与原高档引用，不接engine。 */
export class TreeSphereLodCandidate {
  private readonly ornamentLevels = [[32, 24], [24, 16], [16, 12]].map(([w, h]) => new THREE.SphereGeometry(1, w, h));
  private readonly bulbLevels = [[16, 12], [12, 8], [8, 6]].map(([w, h]) => new THREE.SphereGeometry(.028, w, h));
  private readonly candidates: Candidate[] = [];
  private readonly localError = [0, 0, 0, 0];
  private readonly errors = [0, Infinity, Infinity, Infinity];
  private readonly localBox = new THREE.Box3();
  private readonly worldBox = new THREE.Box3();
  private readonly corner = new THREE.Vector3();
  private readonly cameraPosition = new THREE.Vector3();
  private index = 0;
  private holds = 0;
  private heldIndex = 0;
  private disposed = false;
  private fallback: string | null = null;
  private initialFallback: string | null = null;
  readonly ornamentInstances: number;
  readonly bulbInstances: number;
  readonly curveBounds: Array<{ ornament: boolean; level: string; angularBound: number; measuredHighToLowBound: number; usedBound: number }> = [];

  constructor(private readonly tree: Tree) {
    const sources = new Set<THREE.Mesh>(), high = new Set<THREE.BufferGeometry>(), sourceMaterials = new Set<THREE.Material | THREE.Material[]>();
    const sourceErrors = new Map<THREE.BufferGeometry, number>();
    for (const ornament of tree.ornaments) ornament.object.traverse(object => {
      const mesh = object as THREE.Mesh, p = (mesh.geometry as THREE.SphereGeometry)?.parameters;
      if (mesh.isMesh && p?.radius === 1 && p.widthSegments === 48 && p.heightSegments === 32) {
        sources.add(mesh); high.add(mesh.geometry); sourceMaterials.add(mesh.material);
      }
    });
    const bulb = tree.bulbs.geometry as THREE.SphereGeometry, bp = bulb.parameters;
    const bulbMatches = bp?.radius === .028 && bp.widthSegments === 24 && bp.heightSegments === 16;
    tree.root.updateWorldMatrix(true, true);
    const inverse = tree.root.matrixWorld.clone().invert(), relative = new THREE.Matrix4(), instance = new THREE.Matrix4(), combined = new THREE.Matrix4();
    let ornaments = 0, bulbs = 0;
    tree.root.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const isInstance = (mesh as THREE.InstancedMesh).isInstancedMesh;
      const ornament = high.has(mesh.geometry) && (sources.has(mesh) ||
        (isInstance && mesh.name === 'animated-ornament-batch' && sourceMaterials.has(mesh.material)));
      if (!ornament && !(bulbMatches && mesh === tree.bulbs)) return;
      const count = isInstance ? (mesh as THREE.InstancedMesh).count : 1;
      this.candidates.push({ mesh, high: mesh.geometry, material: mesh.material, count, ornament });
      if (ornament) ornaments += count; else bulbs += count;
      relative.multiplyMatrices(inverse, mesh.matrixWorld);
      let scale = maximumScale(relative);
      if (isInstance) {
        scale = 0;
        for (let i = 0; i < count; i++) {
          (mesh as THREE.InstancedMesh).getMatrixAt(i, instance); combined.multiplyMatrices(relative, instance);
          scale = Math.max(scale, maximumScale(combined));
        }
      }
      const levels = ornament ? this.ornamentLevels : this.bulbLevels;
      let sourceError: number;
      const source = mesh.geometry as THREE.SphereGeometry;
      try {
        if (!sourceErrors.has(source)) sourceErrors.set(source, standardSphereError(source));
        sourceError = sourceErrors.get(source)!;
      } catch {
        this.initialFallback = 'unsupported-source-geometry'; return;
      }
      levels.forEach((geometry, i) => {
        const p = geometry.parameters;
        const angular = p.radius * (1 - Math.cos(Math.PI / p.widthSegments + Math.PI / (2 * p.heightSegments)));
        const actual = sourceError + measureLightSphere(geometry).idealSphereError;
        const epsilon = Math.max(angular, actual);
        this.localError[i + 1] = Math.max(this.localError[i + 1], epsilon * scale);
        this.curveBounds.push({ ornament, level: LEVELS[i + 1], angularBound: angular, measuredHighToLowBound: actual, usedBound: epsilon });
      });
    });
    this.ornamentInstances = ornaments; this.bulbInstances = bulbs;
    if (ornaments !== 95 || bulbs !== 240 || sources.size !== 95) this.initialFallback = 'unsupported-target-count';
    this.fallback = this.initialFallback;
    if (!this.initialFallback) this.localBox.setFromObject(tree.root).applyMatrix4(inverse);
  }

  get isLowDetail() { return this.index > 0; }
  get estimatedErrorPixels() { return this.errors[this.index || 3]; }
  get level() { return LEVELS[this.index]; }
  stats() { return { level: this.level, errorsPixels: [...this.errors], localErrorsMeters: [...this.localError], fallback: this.fallback,
    ornaments: this.ornamentInstances, bulbs: this.bulbInstances,
    sphereTriangles: this.candidates.reduce((sum, c) => sum + c.count * (c.mesh.geometry.index?.count ?? 0) / 3, 0) }; }

  private owned(geometry: THREE.BufferGeometry) { return this.ornamentLevels.includes(geometry as THREE.SphereGeometry) || this.bulbLevels.includes(geometry as THREE.SphereGeometry); }
  private setLevel(level: number) {
    let changed = false;
    for (const candidate of this.candidates) {
      const current = candidate.mesh.geometry;
      // 后来的其他geometry所有者不属于本候选，保留其引用。
      if (current !== candidate.high && !this.owned(current)) continue;
      const geometry = level ? (candidate.ornament ? this.ornamentLevels : this.bulbLevels)[level - 1] : candidate.high;
      if (current !== geometry) { candidate.mesh.geometry = geometry; changed = true; }
    }
    this.index = level; return changed;
  }

  update(camera: THREE.PerspectiveCamera, pixelHeight: number, forceHigh = false) {
    if (this.disposed) return false;
    this.errors.fill(Infinity, 1);
    const unsupported = this.initialFallback || this.candidates.some(c =>
      c.mesh.material !== c.material || ((c.mesh as THREE.InstancedMesh).isInstancedMesh ? (c.mesh as THREE.InstancedMesh).count : 1) !== c.count ||
      (c.mesh.geometry !== c.high && !this.owned(c.mesh.geometry)));
    const fov = camera.isPerspectiveCamera && typeof camera.getEffectiveFOV === 'function' ? camera.getEffectiveFOV() : NaN;
    if (unsupported || forceHigh || this.holds || !Number.isFinite(pixelHeight) || pixelHeight <= 0 || !Number.isFinite(fov) || fov <= 0 || fov >= 180 ||
      !Number.isFinite(camera.aspect) || camera.aspect <= 0 || !Number.isFinite(camera.near) || camera.near < 0 ||
      camera.view?.enabled || camera.filmOffset !== 0 || camera.coordinateSystem !== THREE.WebGLCoordinateSystem) {
      this.fallback = unsupported ? this.initialFallback || 'unsupported-target-change' : forceHigh || this.holds ? 'forced-high' : 'invalid-camera';
      return this.setLevel(0);
    }
    this.tree.root.updateWorldMatrix(true, false); camera.updateWorldMatrix(true, false);
    if (!rigidCamera(camera.matrixWorld)) { this.fallback = 'invalid-camera-transform'; return this.setLevel(0); }
    this.worldBox.copy(this.localBox).applyMatrix4(this.tree.root.matrixWorld); camera.getWorldPosition(this.cameraPosition);
    if (this.worldBox.isEmpty() || this.worldBox.distanceToPoint(this.cameraPosition) === 0) { this.fallback = 'camera-in-tree-box'; return this.setLevel(0); }
    let depth = Infinity, transverse = 0;
    for (let i = 0; i < 8; i++) {
      this.corner.set(i & 1 ? this.worldBox.max.x : this.worldBox.min.x, i & 2 ? this.worldBox.max.y : this.worldBox.min.y,
        i & 4 ? this.worldBox.max.z : this.worldBox.min.z).applyMatrix4(camera.matrixWorldInverse);
      depth = Math.min(depth, -this.corner.z); transverse = Math.max(transverse, Math.hypot(this.corner.x, this.corner.y));
    }
    const scale = maximumScale(this.tree.root.matrixWorld), focal = pixelHeight / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    for (let level = 1; level < 4; level++) {
      const epsilon = this.localError[level] * scale;
      if (Number.isFinite(epsilon) && Number.isFinite(depth) && Number.isFinite(transverse) && depth - epsilon > Math.max(0, camera.near))
        this.errors[level] = focal * epsilon * (1 + transverse / depth) / (depth - epsilon);
    }
    let next = this.index > 0 && this.errors[this.index] <= .35 ? this.index : 0;
    for (let level = next + 1; level < 4; level++) if (this.errors[level] <= .25) next = level;
    this.fallback = Number.isFinite(this.errors[1]) ? null : 'behind-or-crossing-near-plane';
    return this.setLevel(next);
  }

  holdHighDetail() {
    if (!this.disposed) { if (!this.holds) this.heldIndex = this.index; this.holds++; this.setLevel(0); }
    let released = false;
    return () => { if (released || this.disposed) return; released = true; if (!--this.holds) this.setLevel(this.heldIndex); };
  }
  dispose() { if (this.disposed) return; this.setLevel(0); this.disposed = true; this.holds = 0;
    [...this.ornamentLevels, ...this.bulbLevels].forEach(geometry => geometry.dispose()); }
}

/** 同B0临时替换已有LOD对象；恢复时不覆盖后来安装的其他对象。 */
export function installTreeSphereLodCandidate(target: { tree: Tree; treeSphereLod?: unknown }) {
  const previous = target.treeSphereLod;
  const releasePrevious = (previous as { holdHighDetail?: () => () => void } | undefined)?.holdHighDetail?.();
  let candidate: TreeSphereLodCandidate;
  try { candidate = new TreeSphereLodCandidate(target.tree); } catch (cause) { releasePrevious?.(); throw cause; }
  target.treeSphereLod = candidate;
  let disposed = false;
  return { candidate, dispose() { if (disposed) return; disposed = true;
    const currentOwner = target.treeSphereLod === candidate;
    if (currentOwner) target.treeSphereLod = previous;
    candidate.dispose();
    // 旧LOD的释放可能无条件写回geometry；已有后来所有者时保留清理后的引用。
    const retained = new Map<THREE.Mesh, THREE.BufferGeometry>();
    if (!currentOwner) target.tree.root.traverse(object => { const mesh = object as THREE.Mesh;
      if (mesh.isMesh) retained.set(mesh, mesh.geometry); });
    releasePrevious?.(); retained.forEach((geometry, mesh) => { mesh.geometry = geometry; }); } };
}
