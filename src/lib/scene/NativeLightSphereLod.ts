import * as THREE from 'three';

export type NativeLightSphereLevel = 'high' | '16x12' | '12x10' | '8x6';
type Level = {
  id: NativeLightSphereLevel;
  geometry: THREE.SphereGeometry;
  triangles: number;
  minRadius: number;
  maxRadius: number;
  idealSphereError: number;
  sourceError: number;
};

/** 实际 indexed 三角面到球心的最小距离与实际顶点的最大半径。 */
export function measureLightSphere(geometry: THREE.SphereGeometry) {
  const p = geometry.getAttribute('position'), index = geometry.index;
  const radius = geometry.parameters.radius;
  if (!index || !p || !Number.isFinite(radius) || radius <= 0 || index.count % 3 !== 0) {
    throw new Error('灯球需要完整索引球面');
  }
  const triangle = new THREE.Triangle(), origin = new THREE.Vector3(), closest = new THREE.Vector3();
  let minRadius = Infinity, maxRadius = 0;
  for (let i = 0; i < p.count; i++) {
    triangle.a.fromBufferAttribute(p, i);
    const length = triangle.a.length();
    if (!Number.isFinite(length)) throw new Error('灯球顶点非有限');
    maxRadius = Math.max(maxRadius, length);
  }
  for (let i = 0; i < index.count; i += 3) {
    triangle.a.fromBufferAttribute(p, index.getX(i));
    triangle.b.fromBufferAttribute(p, index.getX(i + 1));
    triangle.c.fromBufferAttribute(p, index.getX(i + 2));
    triangle.closestPointToPoint(origin, closest);
    const distance = closest.length();
    if (!Number.isFinite(distance) || distance <= 0) throw new Error('灯球三角面无效');
    minRadius = Math.min(minRadius, distance);
  }
  // 完整标准球面是星形封闭表面；每条径向均与球面相交。
  // 每个表面至理想球的 Hausdorff 距离由径向范围界定。
  const numericalGuard = Math.max(1e-8, radius * 1e-6);
  const idealSphereError = Math.max(radius - minRadius, maxRadius - radius, 0) + numericalGuard;
  return { minRadius, maxRadius, idealSphereError, numericalGuard, triangles: index.count / 3 };
}

function maximumScale(matrix: THREE.Matrix4) {
  const e = matrix.elements;
  const a = e[0] ** 2 + e[1] ** 2 + e[2] ** 2;
  const b = e[4] ** 2 + e[5] ** 2 + e[6] ** 2;
  const c = e[8] ** 2 + e[9] ** 2 + e[10] ** 2;
  const ab = Math.abs(e[0] * e[4] + e[1] * e[5] + e[2] * e[6]);
  const ac = Math.abs(e[0] * e[8] + e[1] * e[9] + e[2] * e[10]);
  const bc = Math.abs(e[4] * e[8] + e[5] * e[9] + e[6] * e[10]);
  return Math.sqrt(Math.max(a + ab + ac, b + ab + bc, c + ac + bc));
}

function emptyHook(hook: unknown) {
  return typeof hook === 'function' && /^[^{]*\{\}$/.test(Function.prototype.toString.call(hook)
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n\r]*/g, '').replace(/\s/g, ''));
}

function rigidCamera(matrix: THREE.Matrix4) {
  const e = matrix.elements, tolerance = 1e-9;
  if (!e.every(Number.isFinite) || e[3] !== 0 || e[7] !== 0 || e[11] !== 0 || e[15] !== 1) return false;
  for (let a = 0; a < 3; a++) for (let b = a; b < 3; b++) {
    let dot = 0;
    for (let row = 0; row < 3; row++) dot += e[a * 4 + row] * e[b * 4 + row];
    if (Math.abs(dot - (a === b ? 1 : 0)) > tolerance) return false;
  }
  const determinant = e[0] * (e[5] * e[10] - e[6] * e[9])
    - e[4] * (e[1] * e[10] - e[2] * e[9]) + e[8] * (e[1] * e[6] - e[2] * e[5]);
  return Math.abs(determinant - 1) <= tolerance;
}

/**
 * 原生不投影灯球的纯候选；不接 engine，不接管95投影球饰，软件 TreeSphereLod 保持原行为。
 * 四档只交换原 mesh.geometry，保留矩阵、材质、发光参数、阴影标记与静态实例。
 * 门槛约束几何轮廓，不代表高光/后处理像素一致性或真实GPU性能。
 */
export class NativeLightSphereLod {
  readonly metadata = {
    version: 1,
    enteringErrorPixels: .25,
    retainedErrorPixels: .35,
    proof: 'actual indexed triangle radial extrema; high/low ideal-sphere Hausdorff sum; finite perspective displacement',
    scope: 'static native non-shadow-casting light spheres; no material or shadow-pass equivalence claim',
  };
  private readonly levels: Level[];
  private readonly original: THREE.SphereGeometry;
  private readonly originalMaterial: THREE.Material | THREE.Material[];
  private readonly instanceAttribute: THREE.InstancedBufferAttribute;
  private readonly instanceVersion: number;
  private readonly instanceCount: number;
  private readonly instanceScale: number;
  private readonly localBox = new THREE.Box3();
  private readonly worldBox = new THREE.Box3();
  private readonly corner = new THREE.Vector3();
  private readonly cameraPosition = new THREE.Vector3();
  private readonly projectionProbe = new THREE.PerspectiveCamera();
  private index = 0;
  private errors = [0, Infinity, Infinity, Infinity];
  private fallbackReason: string | null = null;
  private disposed = false;
  private holds = 0;
  private heldIndex = 0;

  constructor(private readonly bulbs: THREE.InstancedMesh) {
    const high = bulbs.geometry as THREE.SphereGeometry;
    if (!bulbs.isInstancedMesh || bulbs.castShadow || high.type !== 'SphereGeometry'
      || high.parameters?.radius !== .028 || high.parameters.widthSegments !== 24
      || high.parameters.heightSegments !== 16 || high.parameters.phiStart !== 0
      || high.parameters.phiLength !== Math.PI * 2 || high.parameters.thetaStart !== 0
      || high.parameters.thetaLength !== Math.PI || bulbs.count !== 240) {
      throw new Error('原生灯球候选只接管原始240个不投影的24×16灯球');
    }
    this.original = high;
    this.originalMaterial = bulbs.material;
    this.instanceAttribute = bulbs.instanceMatrix;
    this.instanceVersion = bulbs.instanceMatrix.version;
    this.instanceCount = bulbs.count;
    const measures = measureLightSphere(high);
    const localGeometryBox = new THREE.Box3();
    const p = high.getAttribute('position');
    for (let i = 0; i < p.count; i++) localGeometryBox.expandByPoint(this.corner.fromBufferAttribute(p, i));
    const matrix = new THREE.Matrix4();
    let scale = 0;
    for (let i = 0; i < this.instanceCount; i++) {
      bulbs.getMatrixAt(i, matrix);
      if (!matrix.elements.every(Number.isFinite) || matrix.elements[3] !== 0 || matrix.elements[7] !== 0
        || matrix.elements[11] !== 0 || matrix.elements[15] !== 1) throw new Error('灯球实例需要有限仿射矩阵');
      scale = Math.max(scale, maximumScale(matrix));
      this.localBox.union(localGeometryBox.clone().applyMatrix4(matrix));
    }
    this.instanceScale = scale;
    // 先完成输入验证，失败时不分配候选几何；任何后续构造异常释放已分配资源。
    const levels: Level[] = [{ id: 'high', geometry: high, sourceError: 0, ...measures }];
    try {
      for (const [width, height] of [[16, 12], [12, 10], [8, 6]]) {
        const geometry = new THREE.SphereGeometry(.028, width, height);
        try {
          const measured = measureLightSphere(geometry);
          // 三角不等式把 high→理想球→candidate 的实际距离界相加。
          levels.push({ id: `${width}x${height}` as NativeLightSphereLevel, geometry,
            sourceError: measured.idealSphereError + measures.idealSphereError, ...measured });
        } catch (cause) { geometry.dispose(); throw cause; }
      }
    } catch (cause) { for (const level of levels.slice(1)) level.geometry.dispose(); throw cause; }
    this.levels = levels;
  }

  get level(): NativeLightSphereLevel { return this.levels[this.index].id; }
  get isLowDetail() { return this.index > 0; }
  get estimatedErrorPixels() { return this.errors[this.index]; }
  get stats() {
    return { level: this.level, instanceCount: this.instanceCount, estimatedErrorPixels: this.estimatedErrorPixels,
      fallbackReason: this.fallbackReason, holds: this.holds,
      submittedTriangles: this.levels[this.index].triangles * this.instanceCount,
      originalTriangles: this.levels[0].triangles * this.instanceCount,
      levels: this.levels.map((level, i) => ({ id: level.id,
        widthSegments: level.geometry.parameters.widthSegments, heightSegments: level.geometry.parameters.heightSegments,
        trianglesEach: level.triangles, triangles: level.triangles * this.instanceCount,
        minRadius: level.minRadius, maxRadius: level.maxRadius, idealSphereError: level.idealSphereError,
        sourceErrorMeters: level.sourceError, estimatedErrorPixels: this.errors[i] })) };
  }

  private unsupported(): string | null {
    if (this.bulbs.castShadow) return 'shadow-casting';
    if (this.bulbs.material !== this.originalMaterial) return 'replaced-material';
    if (!this.levels.some(level => level.geometry === this.bulbs.geometry)) return 'replaced-geometry';
    if (this.bulbs.count !== this.instanceCount || this.bulbs.instanceMatrix !== this.instanceAttribute
      || this.bulbs.instanceMatrix.version !== this.instanceVersion) return 'changed-static-instances';
    if (this.bulbs.instanceColor || this.bulbs.morphTexture) return 'additional-instance-data';
    if (!emptyHook(this.bulbs.onBeforeRender)) return 'custom-object-render-hook';
    const materials = Array.isArray(this.bulbs.material) ? this.bulbs.material : [this.bulbs.material];
    for (const material of materials) {
      const standard = material as THREE.MeshStandardMaterial;
      if (!standard.isMeshStandardMaterial || standard.displacementMap
        || !emptyHook(material.onBeforeCompile) || !emptyHook(material.onBeforeRender)) return 'unsupported-material-hook';
    }
    return null;
  }

  update(camera: THREE.PerspectiveCamera, renderPixelHeight: number, forceHigh = false): boolean {
    if (this.disposed) return false;
    this.errors = [0, Infinity, Infinity, Infinity];
    this.fallbackReason = this.unsupported();
    if (forceHigh || this.holds) this.fallbackReason = 'high-detail-request';
    const fov = camera.isPerspectiveCamera && typeof camera.getEffectiveFOV === 'function' ? camera.getEffectiveFOV() : NaN;
    if (!camera.isPerspectiveCamera || camera.coordinateSystem !== THREE.WebGLCoordinateSystem || camera.view?.enabled
      || !Number.isFinite(renderPixelHeight) || renderPixelHeight <= 0 || !Number.isFinite(fov) || fov <= 0 || fov >= 180
      || !Number.isFinite(camera.aspect) || camera.aspect <= 0 || !Number.isFinite(camera.near)
      || !Number.isFinite(camera.far) || camera.near <= 0 || camera.far <= camera.near) this.fallbackReason = 'unsupported-camera-or-size';
    if (this.fallbackReason) return this.setLevel(0);
    const probe = this.projectionProbe;
    probe.fov = camera.fov; probe.aspect = camera.aspect; probe.near = camera.near; probe.far = camera.far;
    probe.zoom = camera.zoom; probe.filmGauge = camera.filmGauge; probe.filmOffset = camera.filmOffset;
    probe.updateProjectionMatrix();
    if (camera.projectionMatrix.elements.some((value, i) => !Number.isFinite(value)
      || !Number.isFinite(probe.projectionMatrix.elements[i])
      || Math.abs(value - probe.projectionMatrix.elements[i]) > 1e-12 * Math.max(1, Math.abs(value)))) {
      this.fallbackReason = 'custom-projection-matrix'; return this.setLevel(0);
    }
    this.bulbs.updateWorldMatrix(true, false);
    camera.updateWorldMatrix(true, false);
    if (!rigidCamera(camera.matrixWorld)) {
      this.fallbackReason = 'nonrigid-camera-transform'; return this.setLevel(0);
    }
    const m = this.bulbs.matrixWorld;
    if (!m.elements.every(Number.isFinite) || m.elements[3] !== 0 || m.elements[7] !== 0
      || m.elements[11] !== 0 || m.elements[15] !== 1) {
      this.fallbackReason = 'nonaffine-or-nonfinite-world-transform'; return this.setLevel(0);
    }
    this.worldBox.copy(this.localBox).applyMatrix4(m);
    camera.getWorldPosition(this.cameraPosition);
    if (this.worldBox.isEmpty() || this.worldBox.distanceToPoint(this.cameraPosition) === 0) {
      this.fallbackReason = 'camera-in-light-box'; return this.setLevel(0);
    }
    let depth = Infinity, transverse = 0;
    for (let i = 0; i < 8; i++) {
      this.corner.set(i & 1 ? this.worldBox.max.x : this.worldBox.min.x,
        i & 2 ? this.worldBox.max.y : this.worldBox.min.y,
        i & 4 ? this.worldBox.max.z : this.worldBox.min.z).applyMatrix4(camera.matrixWorldInverse);
      depth = Math.min(depth, -this.corner.z);
      transverse = Math.max(transverse, Math.hypot(this.corner.x, this.corner.y));
    }
    const scale = this.instanceScale * maximumScale(m);
    const focal = renderPixelHeight / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    for (let i = 1; i < this.levels.length; i++) {
      const epsilon = this.levels[i].sourceError * scale;
      if (Number.isFinite(epsilon) && Number.isFinite(depth) && Number.isFinite(transverse)
        && depth - epsilon > Math.max(0, camera.near)) {
        this.errors[i] = focal * epsilon * (1 + transverse / depth) / (depth - epsilon);
      }
    }
    let selected = this.index > 0 && this.errors[this.index] <= .35 ? this.index : 0;
    for (let i = 1; i < this.levels.length; i++) if (this.errors[i] <= .25 && i > selected) selected = i;
    if (!Number.isFinite(this.errors[1])) this.fallbackReason = 'behind-or-crossing-camera-near-plane';
    return this.setLevel(selected);
  }

  private setLevel(index: number): boolean {
    const geometry = this.levels[index].geometry;
    const changed = this.bulbs.geometry !== geometry;
    if (changed) this.bulbs.geometry = geometry;
    this.index = index;
    return changed;
  }

  /** 近景/摄影使用原几何；最后一个hold释放时恢复原档，包含原滞回档位。 */
  holdHighDetail(): () => void {
    if (!this.disposed) {
      if (!this.holds) this.heldIndex = this.index;
      this.holds++;
      this.setLevel(0);
    }
    let released = false;
    return () => {
      if (released || this.disposed) return;
      released = true;
      this.holds--;
      if (!this.holds) this.setLevel(this.unsupported() ? 0 : this.heldIndex);
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.setLevel(0);
    this.disposed = true;
    this.holds = 0;
    for (const level of this.levels.slice(1)) level.geometry.dispose();
  }
}
