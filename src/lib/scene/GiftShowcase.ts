import * as THREE from 'three';
import { setPigHatOpen } from './props/PigIceCream';
import { setSchopenhauerBookOpen, setSchopenhauerBookSpread } from './props/SchopenhauerBook';
import { setFerrymanBookOpen, setFerrymanBookSpread } from './props/FerrymanBooks';
import { InspectScarfMotion } from './InspectScarfMotion';

/** 用真实透视投影拟合正面，宽屏按高度、窄屏按宽度保留约73%的观察区。 */
export function fitGiftToCamera(
  bounds: THREE.Box3,
  rotation: THREE.Euler,
  camera: THREE.PerspectiveCamera,
  distance = 2.35,
) {
  const corners: THREE.Vector3[] = [];
  for (const x of [bounds.min.x, bounds.max.x])
    for (const y of [bounds.min.y, bounds.max.y])
      for (const z of [bounds.min.z, bounds.max.z])
        corners.push(new THREE.Vector3(x, y, z).applyEuler(rotation));
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2);
  const aspect = Math.max(0.1, camera.aspect);
  const box = new THREE.Box3().setFromPoints(corners);
  const size = box.getSize(new THREE.Vector3());
  const fill = 0.73;
  const nearLimit = Math.max(camera.near * 2, 0.2);
  const maxScale =
    box.max.z > 0 ? (distance - nearLimit) / box.max.z : Infinity;
  // 每个角点都约束可用的平移区间；二分最大可行比例，避免深模型前端被裁掉。
  const intervals = (scale: number) => {
    let minX = -Infinity, maxX = Infinity;
    let minY = -Infinity, maxY = Infinity;
    for (const point of corners) {
      const depth = distance - point.z * scale;
      const horizontal = fill * depth * tan * aspect;
      const vertical = fill * depth * tan;
      minX = Math.max(minX, -horizontal - point.x * scale);
      maxX = Math.min(maxX, horizontal - point.x * scale);
      minY = Math.max(minY, -vertical - point.y * scale);
      maxY = Math.min(maxY, vertical - point.y * scale);
    }
    return { minX, maxX, minY, maxY };
  };
  let low = 0;
  let high = Number.isFinite(maxScale)
    ? maxScale
    : (2 * distance * tan * fill) / Math.max(size.x / aspect, size.y, 0.001) * 4;
  for (let i = 0; i < 40; i++) {
    const candidate = (low + high) / 2;
    const interval = intervals(candidate);
    if (interval.minX <= interval.maxX && interval.minY <= interval.maxY)
      low = candidate;
    else high = candidate;
  }
  const scale = low;
  const interval = intervals(scale);
  const centered = (axis: 'x' | 'y', lower: number, upper: number) => {
    for (let i = 0; i < 32; i++) {
      const shift = (lower + upper) / 2;
      let min = Infinity, max = -Infinity;
      for (const point of corners) {
        const projected = (point[axis] * scale + shift) / (distance - point.z * scale);
        min = Math.min(min, projected);
        max = Math.max(max, projected);
      }
      if (min + max > 0) upper = shift;
      else lower = shift;
    }
    return (lower + upper) / 2;
  };
  const center = new THREE.Vector2(
    centered('x', interval.minX, interval.maxX),
    centered('y', interval.minY, interval.maxY),
  );
  return { scale, center };
}

/** 相机前的独立礼物层，交给主渲染器清深度后绘制。 */
export class GiftShowcase {
  readonly root = new THREE.Group();
  readonly layer = 1;
  private pivot = new THREE.Group();
  private model: THREE.Object3D | null = null;
  private source: THREE.Object3D | null = null;
  private scarfMotion: InspectScarfMotion | null = null;
  private materials = new Map<
    THREE.Material,
    { opacity: number; transparent: boolean; depthWrite: boolean }
  >();
  private detailMaterials = new Map<THREE.Material, THREE.Material>();
  private desired = false;
  private progress = 0;
  private title = '';
  private hatTarget = false;
  private hatProgress = 0;
  private hatPitch: number | null = null;
  private hasPigHat = false;
  private appliedEase = -1;
  private bookMeshes: THREE.Mesh[] = [];
  private readonly localBounds = new THREE.Box3();
  private readonly meshBounds = new THREE.Box3();
  private readonly inverseContent = new THREE.Matrix4();
  private readonly meshTransform = new THREE.Matrix4();
  private readonly contentCenter = new THREE.Vector3();
  private detailRay = new THREE.Raycaster();
  private camera = new THREE.PerspectiveCamera(65, 1.6, 0.1, 180);
  private unitBounds = new THREE.Box3();
  private fitScale = 1;
  private magnification = 1;
  private readonly distance = 2.35;

  constructor() {
    this.root.name = 'gift-showcase';
    this.root.position.set(0, 0, -this.distance);
    this.root.visible = false;
    this.root.userData.dynamic = true;
    this.root.add(this.pivot);
    const ambient = new THREE.AmbientLight('#fff3df', 1.65);
    const key = new THREE.PointLight('#ffe7c0', 13, 8, 2);
    key.position.set(-1.3, 1.2, 1.2);
    const rim = new THREE.PointLight('#d7e9ee', 9, 8, 2);
    rim.position.set(1.2, 0.6, -0.2);
    this.root.add(ambient, key, rim);
    this.root.traverse(object => object.layers.set(this.layer));
  }
  get active() {
    return this.desired || this.progress > 0.001;
  }
  get name() {
    return this.title;
  }
  get openness() {
    return this.progress;
  }
  get zoomLevel() {
    return this.magnification;
  }
  private get maxZoom() {
    const radius = this.unitBounds.getSize(new THREE.Vector3()).length() / 2;
    return Math.max(1, Math.min(2.2,
      (this.distance - Math.max(this.camera.near * 2, 0.2)) /
      Math.max(radius * this.fitScale, 0.001)));
  }
  /** 固定旋转轴和全角度取景尺度；只有屏幕/FOV改变才重新拟合。 */
  resize(camera: THREE.PerspectiveCamera) {
    this.camera.copy(camera, false);
    if (!this.model) return;
    const radius = this.unitBounds.getSize(new THREE.Vector3()).length() / 2;
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.getEffectiveFOV()) / 2);
    const halfAngle = Math.atan(tan * Math.min(1, Math.max(0.1, this.camera.aspect)) * 0.73);
    this.fitScale = this.distance * Math.sin(halfAngle) / Math.max(radius, 0.001);
    this.root.position.set(0, 0, -this.distance);
    this.magnification = THREE.MathUtils.clamp(this.magnification, 0.6, this.maxZoom);
    this.applyProgress();
  }
  /** 滚轮、按钮和双指距离比统一使用乘法倍数。 */
  zoom(factor: number) {
    if (!this.active || !Number.isFinite(factor) || factor <= 0) return;
    this.magnification = THREE.MathUtils.clamp(
      this.magnification * factor,
      0.6,
      this.maxZoom,
    );
    this.applyProgress();
  }

  open(content: THREE.Object3D, name: string) {
    if (this.source !== content) {
      this.clearModel();
      const model = content.clone(true);
      model.position.set(0, 0, 0);
      model.scale.setScalar(1);
      model.rotation.set(0, 0, 0);
      model.visible = true;
      const hidden: THREE.Object3D[] = [];
      model.traverse(object => { if (object.userData.inspectHidden) hidden.push(object); });
      for (const object of hidden) object.removeFromParent();
      model.updateWorldMatrix(true, true);
      const bounds = new THREE.Box3().setFromObject(model);
      const envelope = bounds.clone().translate(bounds.getCenter(new THREE.Vector3()).negate());
      if (content.userData.inspectAction === 'book-open') {
        for (const progress of [0.5, 0.5 / 0.94, 1]) {
          this.setBookOpen(model, progress);
          model.updateMatrixWorld(true);
          const pose = new THREE.Box3().setFromObject(model);
          envelope.union(pose.translate(pose.getCenter(new THREE.Vector3()).negate()));
        }
        this.setBookOpen(model, 0);
        model.updateMatrixWorld(true);
      }
      const size = envelope.getSize(new THREE.Vector3());
      const extent = Math.max(size.x, size.y, size.z);
      if (!Number.isFinite(extent) || extent < 0.001) return false;
      model.position.sub(bounds.getCenter(new THREE.Vector3()));
      const normalized = new THREE.Group();
      if (content.userData.inspectAction === 'book-open') normalized.userData = { ...content.userData };
      normalized.scale.setScalar(1 / extent);
      this.unitBounds.copy(envelope);
      this.unitBounds.min.multiplyScalar(1 / extent);
      this.unitBounds.max.multiplyScalar(1 / extent);
      this.magnification = 1;
      normalized.add(model);
      model.traverse(object => {
        object.layers.set(this.layer);
        if (
          !(object instanceof THREE.Mesh) &&
          !(object instanceof THREE.Points)
        )
          return;
        object.castShadow = object.receiveShadow = false;
        object.material = Array.isArray(object.material)
          ? object.material.map(material => this.cloneDetailMaterial(material))
          : this.cloneDetailMaterial(object.material);
      });
      normalized.layers.set(this.layer);
      this.pivot.add(normalized);
      this.model = normalized;
      this.source = content;
      this.scarfMotion = InspectScarfMotion.create(model);
      this.hasPigHat = Boolean(model.getObjectByName('pig-ice-cream-keepsake'));
      if (this.hasPigHat) setPigHatOpen(normalized, 0);
      if (content.userData.inspectAction === 'book-open') {
        model.traverse(object => {
          if (object instanceof THREE.Mesh) this.bookMeshes.push(object);
        });
      }
      this.progress = 0;
      this.hatTarget = false;
      this.hatProgress = 0;
      this.hatPitch = null;
      const flat = ['心形吊坠', '围巾', '冬日来信', '收藏手记'].includes(name);
      this.pivot.rotation.set(
        content.userData.inspectPitch ?? (flat ? 0.88 : 0.1),
        content.userData.inspectYaw ??
          (String(content.userData.frontAxis || '+Z').toUpperCase() === '-Z'
            ? Math.PI
            : String(content.userData.frontAxis || '+Z').toUpperCase() === '+X'
              ? -Math.PI / 2
              : String(content.userData.frontAxis || '+Z').toUpperCase() ===
                  '-X'
                ? Math.PI / 2
                : 0),
        0,
      );
    }
    this.title = name;
    this.resize(this.camera);
    this.desired = true;
    this.root.visible = true;
    this.applyProgress();
    return true;
  }
  close() {
    this.desired = false;
    this.scarfMotion?.reset();
  }
  rotate(dx: number, dy: number) {
    if (!this.active) return;
    this.scarfMotion?.rotate(dx * 0.008, dy * 0.006);
    this.hatPitch = null;
    this.pivot.rotation.y += dx * 0.008;
    const pitch = this.pivot.rotation.x + dy * 0.006;
    this.pivot.rotation.x = this.source?.userData.inspectFullRotation
      ? THREE.MathUtils.euclideanModulo(pitch + Math.PI, Math.PI * 2) - Math.PI
      : THREE.MathUtils.clamp(pitch, -1.1, 1.1);
    this.applyProgress();
  }
  update(dt: number, reduced = false) {
    const target = Number(this.desired);
    const previous = this.progress;
    const next = reduced
      ? target
      : THREE.MathUtils.damp(
          this.progress,
          target,
          this.desired ? 8.5 : 12,
          Math.max(0, dt),
        );
    this.progress = Math.abs(next - target) < 0.001 ? target : next;
    if (this.progress === 0 && !this.desired) {
      this.root.visible = false;
      if (this.model) this.clearModel();
    }
    if (this.progress !== previous) this.applyProgress();
    this.scarfMotion?.update(Math.max(0, dt), reduced);
    if (this.source?.userData.inspectAction === 'book-open' && this.model &&
      (Math.abs(this.hatProgress - Number(this.hatTarget)) > 0.0001)) {
      const target = Number(this.hatTarget);
      const next = reduced
        ? target
        : THREE.MathUtils.damp(this.hatProgress, target, 7, Math.max(0, dt));
      this.hatProgress = Math.abs(next - target) < 0.0001 ? target : next;
      this.setBookOpen(this.model, this.hatProgress);
      // 开合改变实体中心，在模型内部补偿；外层旋转轴保持相机中心。
      const content = this.model.children[0];
      content.position.set(0, 0, 0);
      content.updateWorldMatrix(true, true);
      this.localBounds.makeEmpty();
      this.inverseContent.copy(content.matrixWorld).invert();
      for (const object of this.bookMeshes) {
        if (!object.visible) continue;
        if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
        this.meshTransform.multiplyMatrices(this.inverseContent, object.matrixWorld);
        this.meshBounds.copy(object.geometry.boundingBox!).applyMatrix4(this.meshTransform);
        this.localBounds.union(this.meshBounds);
      }
      if (!this.localBounds.isEmpty()) content.position.copy(this.localBounds.getCenter(this.contentCenter).negate());
    }
    if (this.hasPigHat && this.model) {
      const target = Number(this.hatTarget);
      if (this.hatProgress !== target) {
        const next = reduced ? target : THREE.MathUtils.damp(
            this.hatProgress,
            target,
            6,
            Math.max(0, dt),
          );
        this.hatProgress = Math.abs(next - target) < 0.0001 ? target : next;
        setPigHatOpen(this.model, this.hatProgress);
      }
      if (this.hatPitch !== null) {
        this.pivot.rotation.x = reduced
          ? this.hatPitch
          : THREE.MathUtils.damp(
              this.pivot.rotation.x,
              this.hatPitch,
              5,
              Math.max(0, dt),
            );
        if (Math.abs(this.pivot.rotation.x - this.hatPitch) < 0.001)
          this.hatPitch = null;
      }
    }
  }
  get detailOpen() {
    return this.hatTarget;
  }
  /** 仅拾取独立礼物层的实体帽盖，拖动和场景中的物件不会误触。 */
  canActivateDetail(camera: THREE.Camera, pointer: THREE.Vector2) {
    if (!this.desired || this.progress < 0.95 || !this.model) return false;
    this.root.updateWorldMatrix(true, true);
    this.detailRay.layers.set(this.layer);
    this.detailRay.setFromCamera(pointer, camera);
    const hit = this.detailRay
      .intersectObject(this.model, true)
      .find(candidate => {
        let object: THREE.Object3D | null = candidate.object;
        while (object && object !== this.model) {
          if (!object.visible) return false;
          object = object.parent;
        }
        return true;
      });
    let object: THREE.Object3D | null = hit?.object ?? null;
    while (object && object !== this.model) {
      if (object.userData.inspectAction === 'pig-hat' || object.userData.inspectAction === 'book-open') return true;
      object = object.parent;
    }
    return false;
  }
  activateDetail(camera: THREE.Camera, pointer: THREE.Vector2) {
    if (!this.canActivateDetail(camera, pointer)) return false;
    return this.toggleDetail();
  }
  toggleDetail() {
    if (this.desired && this.progress >= 0.95 &&
      this.source?.userData.inspectAction === 'book-open') {
      this.hatTarget = !this.hatTarget;
      return true;
    }
    if (
      !this.desired ||
      this.progress < 0.95 ||
      !this.hasPigHat
    )
      return false;
    this.hatTarget = !this.hatTarget;
    this.hatPitch = this.hatTarget ? 0.55 : 0.1;
    return true;
  }
  private setBookOpen(model: THREE.Object3D, progress: number) {
    if (model.userData.ferrymanVolume) setFerrymanBookOpen(model, progress);
    else setSchopenhauerBookOpen(model, progress);
  }
  private cloneDetailMaterial(source: THREE.Material) {
    const existing = this.detailMaterials.get(source);
    if (existing) return existing;
    const material = source.clone();
    let ancestor: THREE.Object3D | null = this.root.parent;
    while (ancestor && !(ancestor instanceof THREE.Scene)) ancestor = ancestor.parent;
    if (material instanceof THREE.MeshStandardMaterial && material.metalness > 0.45 &&
        ancestor instanceof THREE.Scene && ancestor.environment) {
      material.envMap = ancestor.environment;
      // CZ沿用场景环境纹理，低强度保留石冠明暗与镶床；不增加折射渲染。
      material.envMapIntensity = material.name === 'lucrece-cubic-zirconia' ? 0.25 : 0.85;
    }
    this.detailMaterials.set(source, material);
    this.appliedEase = -1;
    this.materials.set(material, {
      opacity: source.userData.giftBaseOpacity ?? source.opacity,
      transparent: source.userData.giftBaseTransparent ?? source.transparent,
      depthWrite: source.depthWrite,
    });
    return material;
  }
  get bookReading() {
    if (!this.model || !(this.source?.userData.ferrymanVolume || this.source?.userData.schopenhauerBook)) return null;
    return { open: this.hatTarget, index: Number(this.model.userData.spreadIndex),
      count: Number(this.model.userData.spreadCount) };
  }
  turnBookSpread(direction: number) {
    const state = this.bookReading;
    if (!state?.open || !this.model || this.progress < 0.95) return false;
    const next = THREE.MathUtils.clamp(state.index + Math.sign(direction), 0, state.count - 1);
    if (next === state.index) return false;
    const ferryman = Boolean(this.source?.userData.ferrymanVolume);
    if (ferryman) setFerrymanBookSpread(this.model, next);
    else setSchopenhauerBookSpread(this.model, next);
    const prefix = ferryman ? 'ferryman' : 'schopenhauer';
    for (const name of [`${prefix}-left-reading-page`, `${prefix}-right-reading-page`]) {
      const page = this.model.getObjectByName(name) as THREE.Mesh;
      page.material = this.cloneDetailMaterial(page.material as THREE.Material);
    }
    this.applyProgress();
    return true;
  }
  private applyProgress() {
    const ease = THREE.MathUtils.smoothstep(this.progress, 0, 1);
    this.pivot.scale.setScalar(
      this.fitScale * this.magnification * (0.86 + ease * 0.14),
    );
    this.pivot.position.y = (1 - ease) * -0.09;
    if (ease === this.appliedEase) return;
    this.appliedEase = ease;
    for (const [m, initial] of this.materials) {
      m.opacity = initial.opacity * ease;
      if (m instanceof THREE.ShaderMaterial && m.uniforms.giftOpacity)
        m.uniforms.giftOpacity.value = m.opacity;
      const transparent = initial.transparent || ease < 0.999;
      if (m.transparent !== transparent) {
        m.transparent = transparent;
        m.needsUpdate = true;
      }
      m.depthWrite = ease > 0.98 && initial.depthWrite;
    }
  }
  private clearModel() {
    this.scarfMotion?.dispose();
    this.scarfMotion = null;
    if (this.model) this.pivot.remove(this.model);
    for (const material of this.materials.keys()) material.dispose();
    this.materials.clear();
    this.detailMaterials.clear();
    this.model = this.source = null;
    this.hasPigHat = false;
    this.appliedEase = -1;
    this.bookMeshes.length = 0;
    this.hatTarget = false;
    this.hatProgress = 0;
    this.hatPitch = null;
  }
  dispose() {
    this.desired = false;
    this.progress = 0;
    this.clearModel();
    this.root.removeFromParent();
  }
}
