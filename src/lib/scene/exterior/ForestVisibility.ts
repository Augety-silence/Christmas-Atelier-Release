import * as THREE from 'three';

export interface ForestVisibilityOptions {
  /** 世界单位；另加浮点变换误差界，避免边缘树闪现。 */
  margin?: number;
}

export interface ForestVisibilityStats {
  sourceCount: number;
  selectedCount: number;
  selectedIndices: number[];
  sourceTriangles: number;
  submittedTriangles: number;
  planeMargins: number[];
  fallbackReason: string | null;
  active: boolean;
}

type Snapshot = {
  mesh: THREE.InstancedMesh;
  matrices: Float32Array;
  count: number;
  box: THREE.Box3 | null;
  sphere: THREE.Sphere | null;
  frustumCulled: boolean;
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
  positionVersion: number;
  localBox: THREE.Box3;
  instanceBoxes: THREE.Box3[];
  magnitude: number[];
  triangles: number;
};

const u = 2 ** -24;
const gamma8 = 8 * u / (1 - 8 * u);
const scratchMatrix = new THREE.Matrix4();

/** 只接受空函数正文；函数引用不依赖调用方和本模块是否共用 Three 副本。 */
function emptyHook(hook: unknown): boolean {
  if (typeof hook !== 'function') return false;
  const code = Function.prototype.toString.call(hook)
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n\r]*/g, '').replace(/\s/g, '');
  return /^[^{]*\{\}$/.test(code);
}

function absoluteTransform(matrix: THREE.Matrix4, vector: number[]): number[] {
  const m = matrix.elements;
  return [0, 1, 2, 3].map(row => [0, 1, 2, 3]
    .reduce((sum, column) => sum + Math.abs(m[column * 4 + row]) * vector[column], 0));
}

function floatingStep(matrix: THREE.Matrix4, magnitude: number[], error: number[], uniform: boolean) {
  const nextMagnitude = absoluteTransform(matrix, magnitude);
  const propagated = absoluteTransform(matrix, error);
  const coefficient = uniform ? u : 0;
  return {
    magnitude: nextMagnitude,
    error: nextMagnitude.map((value, i) =>
      ((1 + coefficient) * (1 + gamma8) - 1) * value
      + (1 + coefficient) * (1 + gamma8) * propagated[i]),
  };
}

function snapshot(mesh: THREE.InstancedMesh): Snapshot {
  if (!mesh.isInstancedMesh || !(mesh.instanceMatrix.array instanceof Float32Array)) {
    throw new Error('森林筛选需要 Float32 InstancedMesh');
  }
  const position = mesh.geometry.getAttribute('position');
  if (!position || position.itemSize !== 3) throw new Error('森林缺少三维顶点');
  const localBox = new THREE.Box3();
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) localBox.expandByPoint(point.fromBufferAttribute(position, i));
  if (localBox.isEmpty() || ![...localBox.min.toArray(), ...localBox.max.toArray()].every(Number.isFinite)) {
    throw new Error('森林顶点边界无效');
  }
  const matrices = new Float32Array(mesh.instanceMatrix.array);
  const magnitude = [0, 1, 2].map(i => Math.max(Math.abs(localBox.min.getComponent(i)),
    Math.abs(localBox.max.getComponent(i)))).concat(1);
  const instanceBoxes: THREE.Box3[] = [];
  const maxMagnitude = [0, 0, 0, 0];
  for (let i = 0; i < mesh.count; i++) {
    scratchMatrix.fromArray(matrices, i * 16);
    if (!scratchMatrix.elements.every(Number.isFinite)
      || scratchMatrix.elements[3] !== 0 || scratchMatrix.elements[7] !== 0
      || scratchMatrix.elements[11] !== 0 || scratchMatrix.elements[15] !== 1) {
      throw new Error('森林实例必须使用有限仿射矩阵');
    }
    instanceBoxes.push(localBox.clone().applyMatrix4(scratchMatrix));
    absoluteTransform(scratchMatrix, magnitude).forEach((value, axis) =>
      maxMagnitude[axis] = Math.max(maxMagnitude[axis], value));
  }
  return { mesh, matrices, count: mesh.count, box: mesh.boundingBox, sphere: mesh.boundingSphere,
    frustumCulled: mesh.frustumCulled, geometry: mesh.geometry, material: mesh.material,
    position, positionVersion: 'version' in position ? position.version : position.data.version,
    localBox, instanceBoxes, magnitude: maxMagnitude,
    triangles: (mesh.geometry.index?.count ?? position.count) / 3 };
}

/**
 * 静态森林的临时提交筛选。必须在 createLandscape 完成全部移树操作后构造。
 * 不处理遮挡；材质无顶点位移时按实体枝卡保守筛选，透明 texel 仍计入边界。
 * 渲染外恢复全部实例，使射线、碰撞重算和其它镜头继续读取原始森林。
 */
export class ForestVisibility {
  readonly metadata = {
    version: 1,
    policy: 'paired-static-instance-frustum' as const,
    vertexDisplacementBound: 0,
    floatUnitRoundoff: u,
    floatDotProductGamma: gamma8,
    numericalScope: 'finite affine Float32 instances, static vertices, WebGL float32 dot products',
    visibilityScope: 'frustum only; no wall occlusion or zone visibility benefit counted',
    renderScope: 'synchronous withVisibility; no shadow-casting or custom vertex hooks',
  };
  private readonly sources: Snapshot[];
  private readonly margin: number;
  private readonly frustum = new THREE.Frustum();
  private readonly viewProjection = new THREE.Matrix4();
  private readonly modelView = new THREE.Matrix4();
  private readonly worldBox = new THREE.Box3();
  private readonly pairBox = new THREE.Box3();
  private active = false;
  private rendering = false;
  private disposed = false;
  private current: ForestVisibilityStats;

  constructor(forest: THREE.InstancedMesh, trunks: THREE.InstancedMesh, options: ForestVisibilityOptions = {}) {
    if (forest === trunks || forest.count !== trunks.count || forest.count < 1) {
      throw new Error('树冠与树干需要一一对应的非空实例');
    }
    this.margin = options.margin ?? .025;
    if (!Number.isFinite(this.margin) || this.margin < .025) throw new Error('森林边界余量至少为 0.025 米');
    this.sources = [snapshot(forest), snapshot(trunks)];
    this.current = this.makeStats(Array.from({ length: forest.count }, (_, i) => i), null, []);
  }

  get stats(): ForestVisibilityStats {
    return { ...this.current, selectedIndices: [...this.current.selectedIndices],
      planeMargins: [...this.current.planeMargins], active: this.active };
  }

  /** 副本供真实画面探针及独立源几何 oracle 使用，调用方不能改动内部快照。 */
  sourceMatrices(): { forest: Float32Array; trunks: Float32Array; count: number } {
    return { forest: new Float32Array(this.sources[0].matrices),
      trunks: new Float32Array(this.sources[1].matrices), count: this.sources[0].count };
  }

  private makeStats(indices: number[], reason: string | null, margins: number[]): ForestVisibilityStats {
    const perPair = this.sources.reduce((sum, source) => sum + source.triangles, 0);
    return { sourceCount: this.sources[0].count, selectedCount: indices.length, selectedIndices: indices,
      sourceTriangles: this.sources[0].count * perPair, submittedTriangles: indices.length * perPair,
      planeMargins: margins, fallbackReason: reason, active: this.active };
  }

  private unsupported(): string | null {
    for (const source of this.sources) {
      const { mesh, geometry } = source;
      if (mesh.castShadow) return 'shadow-casting';
      if (mesh.geometry !== geometry || mesh.material !== source.material) return 'replaced-geometry-or-material';
      const position = geometry.getAttribute('position');
      if (position !== source.position || ('version' in position ? position.version : position.data.version)
        !== source.positionVersion) return 'changed-vertex-buffer';
      if (mesh.instanceColor || mesh.morphTexture || Object.values(geometry.morphAttributes).some(a => a.length)
        || Object.values(geometry.attributes).some(a => (a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute)) {
        return 'additional-instance-or-morph-data';
      }
      if (!emptyHook(mesh.onBeforeRender)) return 'custom-object-render-hook';
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        const standard = material as THREE.MeshStandardMaterial;
        if (!standard.isMeshStandardMaterial) return 'unsupported-material';
        if (standard.displacementMap) return 'vertex-displacement';
        if (!emptyHook(material.onBeforeCompile) || !emptyHook(material.onBeforeRender)) return 'custom-material-hook';
      }
    }
    return null;
  }

  update(camera: THREE.Camera): ForestVisibilityStats {
    if (this.disposed) throw new Error('森林筛选已释放');
    let reason = this.unsupported();
    const indices: number[] = [];
    let margins: number[] = [];
    if (!camera.isCamera || camera.coordinateSystem !== THREE.WebGLCoordinateSystem) reason = 'unsupported-camera';
    if (!reason) {
      camera.updateWorldMatrix(true, false);
      for (const source of this.sources) source.mesh.updateWorldMatrix(true, false);
      this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      if (![...this.viewProjection.elements, ...this.sources.flatMap(s => s.mesh.matrixWorld.elements)]
        .every(Number.isFinite)) reason = 'nonfinite-camera-or-world-transform';
      else if (this.sources.some(({ mesh }) => mesh.matrixWorld.elements[3] !== 0
        || mesh.matrixWorld.elements[7] !== 0 || mesh.matrixWorld.elements[11] !== 0
        || mesh.matrixWorld.elements[15] !== 1)) reason = 'nonaffine-world-transform';
      else {
        this.frustum.setFromProjectionMatrix(this.viewProjection, THREE.WebGLCoordinateSystem);
        // Clip 平面顺序与 Three.Frustum 一致：w-x,w+x,w+y,w-y,w-z,w+z。
        const axes = [0, 0, 1, 1, 2, 2];
        const signs = [-1, 1, 1, -1, -1, 1];
        const e = this.viewProjection.elements;
        const norms = axes.map((axis, i) => Math.hypot(...[0, 1, 2].map(column =>
          e[column * 4 + 3] + signs[i] * e[column * 4 + axis])));
        margins = Array(6).fill(this.margin);
        for (const source of this.sources) {
          this.modelView.multiplyMatrices(camera.matrixWorldInverse, source.mesh.matrixWorld);
          {
            // instanceMatrix/position 已是 Float32，第一阶段只计运算舍入；两个 uniform 阶段另计系数上传舍入。
            const firstError = source.magnitude.map(v => gamma8 * v);
            const view = floatingStep(this.modelView, source.magnitude, firstError, true);
            const clip = floatingStep(camera.projectionMatrix, view.magnitude, view.error, true);
            for (let plane = 0; plane < 6; plane++) margins[plane] = Math.max(margins[plane],
              this.margin + 2 * (clip.error[3] + clip.error[axes[plane]]) / norms[plane]);
          }
        }
        if (!margins.every(Number.isFinite)) reason = 'nonfinite-numerical-margin';
        else for (let i = 0; i < this.sources[0].count; i++) {
          this.pairBox.makeEmpty();
          for (const source of this.sources) this.pairBox.union(this.worldBox.copy(source.instanceBoxes[i])
            .applyMatrix4(source.mesh.matrixWorld));
          if (this.frustum.planes.every((plane, j) => {
            const n = plane.normal, b = this.pairBox;
            const distance = n.x * (n.x >= 0 ? b.max.x : b.min.x)
              + n.y * (n.y >= 0 ? b.max.y : b.min.y) + n.z * (n.z >= 0 ? b.max.z : b.min.z)
              + plane.constant;
            return distance >= -margins[j];
          })) indices.push(i);
        }
      }
    }
    if (reason) {
      this.restore();
      this.current = this.makeStats(Array.from({ length: this.sources[0].count }, (_, i) => i), reason, margins);
      return this.stats;
    }
    const changed = !this.active || indices.length !== this.current.selectedIndices.length
      || indices.some((index, i) => index !== this.current.selectedIndices[i]);
    if (changed) for (const source of this.sources) {
      const target = source.mesh.instanceMatrix.array;
      indices.forEach((index, slot) => target.set(source.matrices.subarray(index * 16, index * 16 + 16), slot * 16));
      source.mesh.instanceMatrix.needsUpdate = true;
      source.mesh.count = indices.length;
      source.mesh.boundingBox = null;
      source.mesh.boundingSphere = null;
      source.mesh.frustumCulled = false;
    }
    this.active = true;
    this.current = this.makeStats(indices, null, margins);
    return this.stats;
  }

  /** 同步渲染闭包；异常也恢复完整数据。禁止异步或嵌套渲染以免恢复时序不明。 */
  withVisibility<T>(camera: THREE.Camera, render: () => T): T {
    if (this.active || this.rendering) throw new Error('森林筛选不允许嵌套渲染');
    this.rendering = true;
    try {
      this.update(camera);
      const result = render();
      if (result && typeof (result as { then?: unknown }).then === 'function') {
        throw new Error('森林筛选只支持同步渲染');
      }
      return result;
    } finally { this.restore(); this.rendering = false; }
  }

  restore(): void {
    if (!this.active) return;
    for (const source of this.sources) {
      source.mesh.instanceMatrix.array.set(source.matrices);
      source.mesh.instanceMatrix.needsUpdate = true;
      source.mesh.count = source.count;
      source.mesh.boundingBox = source.box;
      source.mesh.boundingSphere = source.sphere;
      source.mesh.frustumCulled = source.frustumCulled;
    }
    this.active = false;
  }

  dispose(): void {
    if (this.disposed) return;
    this.restore();
    this.disposed = true;
  }
}

export function createForestVisibility(forest: THREE.InstancedMesh, trunks: THREE.InstancedMesh,
  options?: ForestVisibilityOptions): ForestVisibility {
  return new ForestVisibility(forest, trunks, options);
}
