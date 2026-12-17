import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface BatchResult {
  before: number;
  after: number;
  retired: Set<THREE.BufferGeometry>;
}

function interactive(object: THREE.Object3D) {
  return (
    object.userData.basementEnter ||
    object.userData.basementExit ||
    object.userData.door ||
    object.userData.memoryId ||
    object.userData.fireplace ||
    object.userData.giftId ||
    object.userData.exhibitId ||
    object.userData.roomFocus ||
    object.userData.easterEgg ||
    object.userData.inspectable ||
    object.userData.dynamic ||
    object.name === 'memory-wall'
  );
}

// 仅合并同一父组下、同一材质的静态不透明网格。动态组与透明排序保持独立。
export function batchStaticGeometry(root: THREE.Object3D): BatchResult {
  const result: BatchResult = { before: 0, after: 0, retired: new Set() };
  const visit = (parent: THREE.Object3D) => {
    if (interactive(parent)) return;
    const groups = new Map<string, THREE.Mesh[]>();
    for (const child of [...parent.children]) {
      if (interactive(child)) continue;
      if (
        !(child instanceof THREE.Mesh) ||
        child instanceof THREE.InstancedMesh ||
        Array.isArray(child.material)
      ) {
        visit(child);
        continue;
      }
      const material = child.material;
      if (
        !child.visible ||
        !material.visible ||
        material.transparent ||
        material instanceof THREE.ShaderMaterial ||
        child.children.length ||
        child.customDepthMaterial || child.customDistanceMaterial ||
        child.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender ||
        Object.keys(child.geometry.morphAttributes).length ||
        child.geometry.drawRange.start !== 0 || child.geometry.drawRange.count !== Infinity
      )
        continue;
      if (child.matrixAutoUpdate) child.updateMatrix();
      if (child.matrix.determinant() <= 0) continue;
      const attributes = Object.keys(child.geometry.attributes)
        .sort()
        .map(name => { const attribute = child.geometry.getAttribute(name);
          return `${name}:${attribute.itemSize}:${attribute.normalized}:${attribute.array.constructor.name}`; })
        .join(',');
      const key = `${material.uuid}:${child.castShadow}:${child.receiveShadow}:${child.renderOrder}:` +
        `${child.layers.mask}:${child.frustumCulled}:${attributes}`;
      const group = groups.get(key) || [];
      group.push(child);
      groups.set(key, group);
    }
    for (const meshes of groups.values()) {
      result.before += meshes.length;
      if (meshes.length < 2) {
        result.after += meshes.length;
        continue;
      }
      const indexed = meshes.some(mesh => mesh.geometry.index !== null);
      const pieces = meshes.map(mesh => {
        if (mesh.matrixAutoUpdate) mesh.updateMatrix();
        const geometry = mesh.geometry.clone();
        if (indexed && !geometry.index) geometry.setIndex(Array.from(
          { length: geometry.getAttribute('position').count }, (_, index) => index));
        geometry.applyMatrix4(mesh.matrix);
        geometry.clearGroups();
        return geometry;
      });
      const geometry = mergeGeometries(pieces, false);
      for (const piece of pieces) piece.dispose();
      if (!geometry) {
        result.after += meshes.length;
        continue;
      }
      const first = meshes[0];
      const batch = new THREE.Mesh(geometry, first.material);
      batch.name = 'static-detail-batch';
      batch.castShadow = first.castShadow;
      batch.receiveShadow = first.receiveShadow;
      batch.renderOrder = first.renderOrder;
      batch.layers.mask = first.layers.mask;
      batch.frustumCulled = first.frustumCulled;
      for (const mesh of meshes) {
        parent.remove(mesh);
        result.retired.add(mesh.geometry);
      }
      geometry.computeBoundingSphere();
      geometry.computeBoundingBox();
      parent.add(batch);
      result.after++;
    }
  };
  visit(root);
  return result;
}

export function pixelBudget(
  width: number,
  height: number,
  deviceRatio: number,
  quality: number,
  software = false,
) {
  const ceiling = width < 700 ? 1.25 : 1.5;
  const areaRatio = Math.sqrt(
    (software ? 240_000 : 2_400_000) / Math.max(width * height, 1),
  );
  return Math.max(
    software ? 0.05 : 0.35,
    Math.min(deviceRatio, ceiling, areaRatio) * quality,
  );
}

/** 保存时独立绘制，最多240万像素与2560px长边，保持当前画面比例。 */
export function stillFrameSize(width: number, height: number) {
  const w = Number.isFinite(width) ? Math.max(1, width) : 1;
  const h = Number.isFinite(height) ? Math.max(1, height) : 1;
  const ratio = Math.min(2, Math.sqrt(2_400_000 / (w * h)), 2560 / Math.max(w, h));
  return { width: Math.max(1, Math.floor(w * ratio)), height: Math.max(1, Math.floor(h * ratio)) };
}

/** 云端和禁用硬件加速的浏览器使用软件光栅化，限制其填充率开销。 */
export function isSoftwareRenderer(
  gl: WebGLRenderingContext | WebGL2RenderingContext,
) {
  try {
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    if (!debug) return false;
    const renderer = String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL));
    return /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render/i.test(
      renderer,
    );
  } catch {
    return false;
  }
}

export class RenderBudget {
  quality = 1;
  private total = 0;
  private count = 0;
  private since = 0;
  private slowWindows = 0;
  private stableWindows = 0;
  private lastChange = -Infinity;
  /** 暂停后只重建采样窗口，保留已有画质及调整冷却时间。 */
  resetWindow(now: number) {
    this.total = this.count = 0;
    this.since = now;
    this.slowWindows = this.stableWindows = 0;
  }
  sample(frameMs: number, now: number) {
    this.total += frameMs;
    this.count++;
    if (now - this.since < 2000) return null;
    const average = this.total / this.count;
    this.total = this.count = 0;
    this.since = now;
    this.slowWindows = average > 26 ? this.slowWindows + 1 : 0;
    this.stableWindows = average < 19 ? this.stableWindows + 1 : 0;
    const changed =
      this.slowWindows >= 2 &&
      now - this.lastChange > 12_000 &&
      this.quality > 0.72;
    if (changed) {
      this.quality = Math.max(0.72, this.quality - 0.14);
      this.lastChange = now;
      this.slowWindows = 0;
      this.stableWindows = 0;
    }
    if (!changed && this.stableWindows >= 6 && now - this.lastChange > 12_000 && this.quality < 1) {
      this.quality = Math.min(1, Math.round((this.quality + 0.07) * 100) / 100);
      this.lastChange = now;
      this.stableWindows = 0;
      return { average, changed: true };
    }
    return { average, changed };
  }
}
