import * as THREE from 'three';
import type { createTree } from './tree';

type Tree = Pick<ReturnType<typeof createTree>, 'root' | 'ornaments' | 'bulbs'>;
type Candidate = { mesh: THREE.Mesh; high: THREE.BufferGeometry; low: THREE.SphereGeometry };

/** 最大奇异值的Gershgorin上界，覆盖非均匀缩放与父级组合产生的剪切。 */
function maximumScale(matrix: THREE.Matrix4) {
  const e = matrix.elements;
  const a = e[0] * e[0] + e[1] * e[1] + e[2] * e[2];
  const b = e[4] * e[4] + e[5] * e[5] + e[6] * e[6];
  const c = e[8] * e[8] + e[9] * e[9] + e[10] * e[10];
  const ab = Math.abs(e[0] * e[4] + e[1] * e[5] + e[2] * e[6]);
  const ac = Math.abs(e[0] * e[8] + e[1] * e[9] + e[2] * e[10]);
  const bc = Math.abs(e[4] * e[8] + e[5] * e[9] + e[6] * e[10]);
  return Math.sqrt(Math.max(a + ab + ac, b + ab + bc, c + ac + bc));
}

/**
 * 仅供软件渲染路径在OrnamentInstances完成后创建。
 * 球面单元半经纬角之和形成保守球冠；凸组合的径向弦差不超过r*(1-cos(半角))。
 * 进入低档需误差上界≤0.25实际渲染像素；已处于低档允许到0.35像素再恢复，
 * 这0.10像素滞回带减少临界抖动，并非所有低档帧都满足0.25像素。
 * 误差只约束球面轮廓，不代表材质高光一致性、GPU耗时或实帧率。
 */
export class TreeSphereLod {
  private readonly ornamentLow = new THREE.SphereGeometry(1, 16, 12);
  private readonly bulbLow = new THREE.SphereGeometry(0.028, 8, 6);
  private readonly candidates: Candidate[] = [];
  private readonly localBox = new THREE.Box3();
  private readonly worldBox = new THREE.Box3();
  private readonly corner = new THREE.Vector3();
  private readonly cameraPosition = new THREE.Vector3();
  private localError = 0;
  private low = false;
  private errorPixels = Infinity;
  private disposed = false;
  readonly ornamentInstances: number;
  readonly bulbInstances: number;

  constructor(private readonly tree: Tree) {
    const ornamentHigh = new Set<THREE.BufferGeometry>();
    for (const ornament of tree.ornaments) ornament.object.traverse(object => {
      if (!(object instanceof THREE.Mesh) || !(object.geometry instanceof THREE.SphereGeometry)) return;
      const p = object.geometry.parameters;
      if (p.radius === 1 && p.widthSegments === 48 && p.heightSegments === 32)
        ornamentHigh.add(object.geometry);
    });
    const bulb = tree.bulbs.geometry;
    const bulbMatches = bulb instanceof THREE.SphereGeometry && bulb.parameters.radius === 0.028 &&
      bulb.parameters.widthSegments === 24 && bulb.parameters.heightSegments === 16;
    tree.root.updateWorldMatrix(true, true);
    const inverseRoot = new THREE.Matrix4().copy(tree.root.matrixWorld).invert();
    const relative = new THREE.Matrix4(), instance = new THREE.Matrix4(), combined = new THREE.Matrix4();
    let ornaments = 0, bulbs = 0;
    tree.root.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const isOrnament = ornamentHigh.has(object.geometry);
      if (!isOrnament && !(bulbMatches && object.geometry === bulb)) return;
      const low = isOrnament ? this.ornamentLow : this.bulbLow;
      this.candidates.push({ mesh: object, high: object.geometry, low });
      const count = object instanceof THREE.InstancedMesh ? object.count : 1;
      if (isOrnament) ornaments += count; else bulbs += count;
      relative.multiplyMatrices(inverseRoot, object.matrixWorld);
      let scale = maximumScale(relative);
      if (object instanceof THREE.InstancedMesh) {
        scale = 0;
        for (let i = 0; i < count; i++) {
          object.getMatrixAt(i, instance);
          combined.multiplyMatrices(relative, instance);
          scale = Math.max(scale, maximumScale(combined));
        }
      }
      const p = low.parameters;
      const radialError = p.radius * (1 - Math.cos(Math.PI / p.widthSegments + Math.PI / (2 * p.heightSegments)));
      this.localError = Math.max(this.localError, radialError * scale);
    });
    this.ornamentInstances = ornaments; this.bulbInstances = bulbs;
    // 初始静止树的包围盒只计算一次；动画展开时调用方必须forceHigh。
    this.localBox.setFromObject(tree.root).applyMatrix4(inverseRoot);
  }

  get isLowDetail() { return this.low; }
  get estimatedErrorPixels() { return this.errorPixels; }

  /** 捕获期间用原几何；调用方恢复原镜头后释放，含滞回带中的原状态。 */
  holdHighDetail(): () => void {
    const previous = this.low;
    if (!this.disposed) this.setLow(false);
    let released = false;
    return () => {
      if (released || this.disposed) return;
      released = true;
      this.setLow(previous);
    };
  }

  update(camera: THREE.PerspectiveCamera, renderPixelHeight: number, forceHigh = false): boolean {
    if (this.disposed) return false;
    this.errorPixels = Infinity;
    const fov = camera.getEffectiveFOV();
    if (forceHigh || !this.candidates.length || !Number.isFinite(renderPixelHeight) || renderPixelHeight <= 0 ||
        !Number.isFinite(fov) || fov <= 0 || fov >= 180 || !Number.isFinite(camera.aspect) || camera.aspect <= 0)
      return this.setLow(false);
    this.tree.root.updateWorldMatrix(true, false);
    camera.updateWorldMatrix(true, false);
    this.worldBox.copy(this.localBox).applyMatrix4(this.tree.root.matrixWorld);
    camera.getWorldPosition(this.cameraPosition);
    if (this.worldBox.isEmpty() || this.worldBox.distanceToPoint(this.cameraPosition) === 0)
      return this.setLow(false);
    let depth = Infinity, transverse = 0;
    for (let i = 0; i < 8; i++) {
      this.corner.set(i & 1 ? this.worldBox.max.x : this.worldBox.min.x,
        i & 2 ? this.worldBox.max.y : this.worldBox.min.y,
        i & 4 ? this.worldBox.max.z : this.worldBox.min.z).applyMatrix4(camera.matrixWorldInverse);
      depth = Math.min(depth, -this.corner.z);
      transverse = Math.max(transverse, Math.hypot(this.corner.x, this.corner.y));
    }
    const epsilon = this.localError * maximumScale(this.tree.root.matrixWorld);
    // 视深及横向半径给有限透视位移上界，镜头入盒/跨近面时保持高档。
    if (!Number.isFinite(epsilon) || !Number.isFinite(depth) || !Number.isFinite(transverse) ||
        depth - epsilon <= Math.max(0, camera.near)) return this.setLow(false);
    const focalPixels = renderPixelHeight / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    this.errorPixels = focalPixels * epsilon * (1 + transverse / depth) / (depth - epsilon);
    return this.setLow(Number.isFinite(this.errorPixels) && this.errorPixels <= (this.low ? 0.35 : 0.25));
  }

  private setLow(low: boolean): boolean {
    let changed = false;
    for (const candidate of this.candidates) {
      const geometry = low ? candidate.low : candidate.high;
      if (candidate.mesh.geometry === geometry) continue;
      candidate.mesh.geometry = geometry;
      changed = true;
    }
    this.low = low;
    return changed;
  }

  dispose(): void {
    if (this.disposed) return;
    this.setLow(false);
    this.disposed = true;
    this.ornamentLow.dispose(); this.bulbLow.dispose();
  }
}
