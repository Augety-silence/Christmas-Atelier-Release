import * as THREE from 'three';
import { cylinderBetween, disposeObject, surfaceTexture } from './materials';
import type { SceneSettings } from './types';
import type { PhotoStartupContext } from './PhotoStartupTrace';

export interface MemoryRecord {
  id: string;
  name: string;
  src: string;
  example: boolean;
  aspect?: number;
  story?: string;
  takenAt?: string;
}
interface MemoryItem {
  record: MemoryRecord;
  object: THREE.Group;
  frame: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  image: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  phase: number;
  slot: number;
  woodMap: THREE.Texture;
}
type Branch = { end: THREE.Vector3; angle: number };

export function treePhotoPlacement(branch: Branch) {
  const radius = Math.hypot(branch.end.x, branch.end.z);
  // 相框最下缘比树枝低约一米，以更低处较宽的树冠为净空依据。
  const lowerEdge = branch.end.y - 1.08;
  const crownRadius = 2.28 * THREE.MathUtils.clamp((6 - lowerEdge) / 5.3, 0, 1);
  const extension = Math.max(0.12, crownRadius + 0.075 - radius);
  const outward = new THREE.Vector3(
    Math.cos(branch.angle),
    0,
    Math.sin(branch.angle),
  );
  return {
    position: branch.end.clone().addScaledVector(outward, extension),
    extension,
    crownRadius,
  };
}
/** 浏览器异步编码上传原图；旧环境没有toBlob时保留兼容路径。 */
async function photoDataURL(canvas: HTMLCanvasElement): Promise<string> {
  if (typeof canvas.toBlob !== 'function')
    return canvas.toDataURL('image/jpeg', 0.9);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(value => {
      if (value) resolve(value);
      else reject(new Error('照片编码失败'));
    }, 'image/jpeg', 0.9);
  });
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    const cleanup = () => { reader.onload = reader.onerror = reader.onabort = null; };
    reader.onload = () => {
      const result = reader.result;
      cleanup();
      if (typeof result === 'string') resolve(result);
      else reject(new Error('照片读取失败'));
    };
    reader.onerror = () => {
      const error = reader.error;
      cleanup();
      reject(error || new Error('照片读取失败'));
    };
    reader.onabort = () => { cleanup(); reject(new Error('照片读取已取消')); };
    try { reader.readAsDataURL(blob); }
    catch (cause) { cleanup(); reject(cause); }
  });
}
export class TreeMemories {
  readonly root = new THREE.Group();
  private items = new Map<string, MemoryItem>();
  private nextId = 0;
  private style: SceneSettings['frame'] = 'wood';
  private disposed = false;
  private treeSelection = new Set<string>();
  constructor(private branches: Branch[]) {}
  private anchor(slot: number) {
    // 四个悬挂位置错开高度与左右方向，面向小屋前的观察区域。
    const positions = [[2.6, 2.1], [3.3, 0.75], [4.1, 2.0], [4.8, 1.1]];
    const [targetY, angle] = positions[slot % positions.length];
    const branch = this.branches.reduce((closest, candidate) => {
      const distance = (b: Branch) =>
        Math.abs(b.end.y - targetY) * 3 +
        Math.abs(
          Math.atan2(Math.sin(b.angle - angle), Math.cos(b.angle - angle)),
        );
      return distance(candidate) < distance(closest) ? candidate : closest;
    });
    return { position: branch.end.clone(), angle: branch.angle };
  }
  private async texture(file: File, fit: 'cover' | 'contain' = 'cover', sourceURL?: string,
    context?: PhotoStartupContext) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type))
      throw new Error('选择 JPG、PNG 或 WebP 图片');
    if (file.size > 12 * 1024 * 1024)
      throw new Error('照片超过 12 MB，请换一张');
    context?.begin('decode');
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(file);
      context?.end('decode');
    } catch (cause) {
      context?.fail('decode');
      throw cause;
    }
    // 解码资源由本方法持有；绘制、编码或纹理创建失败时也必须释放。
    try {
      context?.begin('canvas');
      let canvas: HTMLCanvasElement;
      try {
        canvas = document.createElement('canvas');
        const imageScale = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height));
        canvas.width = fit === 'contain' ? Math.max(1, Math.round(bitmap.width * imageScale)) : 512;
        canvas.height = fit === 'contain' ? Math.max(1, Math.round(bitmap.height * imageScale)) : 640;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('照片读取失败');
        }
        const targetAspect = canvas.width / canvas.height;
        const sourceAspect = bitmap.width / bitmap.height;
        let w = bitmap.width;
        let h = bitmap.height;
        if (sourceAspect > targetAspect) w = h * targetAspect;
        else h = w / targetAspect;
        if (fit === 'contain') {
          // 原生宽高比，不在照片纹理内填入第二层相纸留白。
          ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        } else ctx.drawImage(
          bitmap,
          (bitmap.width - w) / 2,
          (bitmap.height - h) / 2,
          w,
          h,
          0,
          0,
          canvas.width,
          canvas.height,
        );
        context?.end('canvas');
      } catch (cause) {
        context?.fail('canvas');
        throw cause;
      }
      // 静态附件复用已发布原图；上传图片仍生成可独立保存的压缩图。
      let src = sourceURL;
      if (!src) {
        const full = document.createElement('canvas');
        const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
        full.width = Math.max(1, Math.round(bitmap.width * scale));
        full.height = Math.max(1, Math.round(bitmap.height * scale));
        const fullContext = full.getContext('2d');
        if (!fullContext) throw new Error('照片读取失败');
        fullContext.drawImage(bitmap, 0, 0, full.width, full.height);
        src = await photoDataURL(full);
      }
      const aspect = bitmap.width / bitmap.height;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      return { texture, aspect, src };
    } finally {
      bitmap.close();
    }
  }
  async add(
    file: File,
    example = false,
    placement?: { position: THREE.Vector3; angle: number },
    fit: 'cover' | 'contain' = 'cover',
    sourceURL?: string,
    context?: PhotoStartupContext,
  ): Promise<MemoryRecord> {
    if (this.items.size >= 64) throw new Error('已收录 64 张照片');
    const { texture, src, aspect } = await this.texture(file, fit, sourceURL, context);
    if (this.disposed) {
      texture.dispose();
      throw new Error('场景已关闭');
    }
    // 解码期间其他上传也可能完成；提交前重新检查实际容量。
    if (this.items.size >= 64) {
      texture.dispose();
      throw new Error('已收录 64 张照片');
    }
    const used = new Set(
      Array.from(this.items.values()).map(item => item.slot),
    );
    let slot = 0;
    while (used.has(slot)) slot++;
    const id = `memory-${++this.nextId}`;
    const stories = [
      '雪落在窗边，我们把灯一盏盏点亮，等一顿热乎乎的晚餐。',
      '沿着松林的小路慢慢走，回到小屋时，围巾上还留着雪花。',
      '关掉屋里的灯，一起等冬夜的星星出现。那晚谁也舍不得先回去。',
      '山风很轻，热可可握在手心里。想把这个安静的下午留住。',
    ];
    const record = {
      id,
      name: file.name,
      src,
      example,
      aspect,
      story: example ? stories[slot % stories.length] : '',
    };
    const object = new THREE.Group();
    object.userData.memoryId = id;
    object.visible = this.treeSelection.size < 4;
    if (object.visible) this.treeSelection.add(id);
    const woodMap = surfaceTexture('bark');
    const frameMaterial = new THREE.MeshStandardMaterial({
      color: '#947451',
      roughness: 0.8,
      map: woodMap,
    });
    const imageAspect = texture.image.width / texture.image.height;
    const imageHeight = Math.min(0.71, 0.57 / imageAspect);
    const imageWidth = imageHeight * imageAspect;
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(imageWidth + 0.09, imageHeight + 0.11, 0.045),
      frameMaterial,
    );
    frame.name = 'tree-photo-frame';
    frame.position.y = -0.235 - (imageHeight + 0.11) / 2;
    frame.castShadow = true;
    const image = new THREE.Mesh(
      new THREE.PlaneGeometry(imageWidth, imageHeight),
      new THREE.MeshStandardMaterial({
        map: texture,
        roughness: 0.7,
        color: '#ffffff',
        emissive: '#fff6e7',
        emissiveMap: texture,
        emissiveIntensity: 0.7,
      }),
    );
    image.position.set(0, frame.position.y, 0.028);
    const anchor = placement || this.anchor(slot);
    const hanging = treePhotoPlacement({
      end: anchor.position,
      angle: anchor.angle,
    });
    const twig = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.014, 1, 7),
      new THREE.MeshStandardMaterial({
        color: '#78614c',
        roughness: 0.9,
        map: surfaceTexture('bark'),
      }),
    );
    twig.name = 'tree-photo-twig';
    cylinderBetween(
      new THREE.Vector3(0, 0, -hanging.extension),
      new THREE.Vector3(0, 0.02, -0.07),
      1,
      twig,
    );
    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0035, 0.0035, 1, 6),
      new THREE.MeshStandardMaterial({ color: '#c8b58b', roughness: 0.8 }),
    );
    cylinderBetween(
      new THREE.Vector3(0, 0.02, -0.07),
      new THREE.Vector3(0, -0.235, 0),
      1,
      cord,
    );
    const clip = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, 0.1, 0.055),
      new THREE.MeshStandardMaterial({
        color: '#c0a169',
        roughness: 0.3,
        metalness: 0.6,
      }),
    );
    clip.position.set(0, -0.26, 0.017);
    object.add(frame, image, twig, cord, clip);
    object.position.copy(hanging.position);
    object.userData.treeClearance = hanging.extension;
    object.rotation.y = Math.PI / 2 - anchor.angle;
    this.root.add(object);
    this.items.set(id, {
      record,
      object,
      frame,
      image,
      phase: slot * 1.73,
      slot,
      woodMap,
    });
    this.setStyle(this.style);
    return record;
  }
  randomizeTreePhotos() {
    const items = Array.from(this.items.values());
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    this.treeSelection.clear();
    for (const item of items) item.object.visible = false;
    items.slice(0, 4).forEach((item, slot) => {
      const anchor = this.anchor(slot);
      const hanging = treePhotoPlacement({ end: anchor.position, angle: anchor.angle });
      item.object.position.copy(hanging.position);
      item.object.rotation.y = Math.PI / 2 - anchor.angle;
      item.object.userData.treeClearance = hanging.extension;
      const twig = item.object.getObjectByName('tree-photo-twig') as THREE.Mesh;
      cylinderBetween(new THREE.Vector3(0, 0, -hanging.extension), new THREE.Vector3(0, 0.02, -0.07), 1, twig);
      item.object.visible = true;
      this.treeSelection.add(item.record.id);
    });
  }
  async replace(id: string, file: File): Promise<MemoryRecord> {
    const item = this.items.get(id);
    if (!item) throw new Error('照片不存在');
    const { texture, src, aspect } = await this.texture(file, 'contain');
    if (this.disposed || !this.items.has(id)) {
      texture.dispose();
      throw new Error('照片已移除');
    }
    item.image.material.map?.dispose();
    item.image.material.map = texture;
    item.image.material.emissiveMap = texture;
    item.image.material.needsUpdate = true;
    const imageAspect = texture.image.width / texture.image.height;
    const imageHeight = Math.min(0.71, 0.57 / imageAspect);
    const imageWidth = imageHeight * imageAspect;
    item.image.geometry.dispose();
    item.frame.geometry.dispose();
    item.image.geometry = new THREE.PlaneGeometry(imageWidth, imageHeight);
    item.frame.geometry = new THREE.BoxGeometry(imageWidth + 0.09, imageHeight + 0.11, 0.045);
    item.frame.position.y = -0.235 - (imageHeight + 0.11) / 2;
    item.image.position.y = item.frame.position.y + (this.style === 'polaroid' ? 0.025 : 0);
    item.record = {
      id,
      name: file.name,
      src,
      example: false,
      aspect,
      story: item.record.story,
    };
    return item.record;
  }
  updateStory(id: string, story: string) {
    const item = this.items.get(id);
    if (item) item.record = { ...item.record, story: story.slice(0, 500) };
  }
  remove(id: string) {
    const item = this.items.get(id);
    if (!item) return;
    disposeObject(item.object);
    if (item.frame.material.map !== item.woodMap) item.woodMap.dispose();
    this.root.remove(item.object);
    this.items.delete(id);
    const selected = this.treeSelection.delete(id);
    if (selected && !this.disposed) this.randomizeTreePhotos();
  }
  clear() {
    for (const id of Array.from(this.items.keys())) this.remove(id);
  }
  setStyle(style: SceneSettings['frame']) {
    this.style = style;
    for (const item of this.items.values()) {
      const material = item.frame.material;
      material.color.set(
        style === 'gold' ? '#c1a261' : style === 'wood' ? '#c0a486' : '#f0eee3',
      );
      material.metalness = style === 'gold' ? 0.8 : 0;
      material.roughness = style === 'gold' ? 0.24 : 0.8;
      const map = style === 'wood' ? item.woodMap : null;
      // 颜色与材质参数由uniform同步；贴图引用变化才标记材质更新。
      if (material.map !== map) {
        material.map = map;
        material.needsUpdate = true;
      }
      item.image.scale.setScalar(style === 'polaroid' ? 0.94 : 1);
      item.image.position.y = item.frame.position.y + (style === 'polaroid' ? 0.025 : 0);
    }
  }
  photos() {
    return Array.from(this.items.values()).map(item => ({
      record: item.record,
      texture: item.image.material.map!,
    }));
  }
  update(time: number) {
    for (const item of this.items.values()) {
      if (!item.object.visible) continue;
      item.object.rotation.z = Math.sin(time * 0.65 + item.phase) * 0.025;
    }
  }
  dispose() {
    this.disposed = true;
    this.clear();
  }
}
