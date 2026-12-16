import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  createLetterGift,
  createPendantGift,
  createSatinBow,
  loadTeddyBear,
} from './ImportedGiftAssets';
import { createKnittedScarf } from './gifts/KnittedScarf';
import { createMusicBoxGift } from './gifts/MusicBox';
import { randomSource, surfaceTexture } from './materials';

const GIFT_DATA: Array<[number, number, string, string, string]> = [
  [-0.96, 0.73, '#8d3439', '#e6c183', '小熊'],
  [-0.58, 0.55, '#e3d6bf', '#903d43', '心形吊坠'],
  [-0.19, 0.63, '#8b9c8b', '#e5ca97', '音乐盒'],
  [0.21, 0.81, '#d3bd97', '#a33e45', '围巾'],
  [0.61, 0.43, '#9c3f46', '#ebd5ad', '冬日来信'],
];
const material = (color: string, metalness = 0) =>
  new THREE.MeshStandardMaterial({
    color,
    roughness: metalness ? 0.3 : 0.8,
    metalness,
  });
function mesh(
  geometry: THREE.BufferGeometry,
  mat: THREE.Material,
  parent: THREE.Group,
  x = 0,
  y = 0,
  z = 0,
) {
  const object = new THREE.Mesh(geometry, mat);
  object.position.set(x, y, z);
  object.castShadow = object.receiveShadow = true;
  parent.add(object);
  return object;
}
function contents(kind: number) {
  const root = new THREE.Group();
  if (kind === 0) {
    root.name = 'teddy-bear-content';
    root.userData.assetReady = false;
  } else if (kind === 1) {
    root.add(createPendantGift());
  } else if (kind === 2) {
    root.add(createMusicBoxGift());
  } else if (kind === 3) {
    root.add(createKnittedScarf());
  } else if (kind === 4) {
    root.add(createLetterGift());
  }
  return root;
}
export class GiftBoxes {
  readonly root = new THREE.Group();
  readonly readyPromise: Promise<void>;
  readonly items: Array<{
    root: THREE.Group;
    lid: THREE.Group;
    content: THREE.Group;
    open: boolean;
    progress: number;
    size: number;
    height: number;
    materialOpacity: Map<
      THREE.Material,
      { opacity: number; transparent: boolean }
    >;
  }> = [];
  constructor(options: { loadAssets?: boolean } = {}) {
    const rand = randomSource(1881);
    const texture = surfaceTexture('fabric');
    GIFT_DATA.forEach(([angle, size, color, ribbonColor, name], i) => {
      const root = new THREE.Group();
      root.name = `gift-${i}`;
      root.userData.giftId = String(i);
      root.userData.giftName = name;
      root.userData.dynamic = true;
      const paper = material(color);
      paper.map = texture;
      const lining = material('#f1e5cb');
      const ribbon = material(ribbonColor, 0.4);
      const height = size * 0.75;
      const depth = size * 0.85;
      const t = size * 0.045;
      mesh(new THREE.BoxGeometry(size, t, depth), paper, root, 0, t / 2, 0);
      for (const s of [-1, 1]) {
        mesh(
          new THREE.BoxGeometry(size, height, t),
          paper,
          root,
          0,
          height / 2,
          (s * (depth - t)) / 2,
        );
        mesh(
          new THREE.BoxGeometry(t, height, depth - 2 * t),
          paper,
          root,
          (s * (size - t)) / 2,
          height / 2,
          0,
        );
        mesh(
          new THREE.BoxGeometry(size * 0.13, height, t * 0.2),
          ribbon,
          root,
          0,
          height / 2,
          s * (depth / 2 + t * 0.11),
        );
        mesh(
          new THREE.BoxGeometry(t * 0.2, height, size * 0.13),
          ribbon,
          root,
          s * (size / 2 + t * 0.11),
          height / 2,
          0,
        );
      }
      mesh(
        new THREE.BoxGeometry(size - 2 * t, t * 0.3, depth - 2 * t),
        lining,
        root,
        0,
        t * 1.1,
        0,
      );
      const lid = new THREE.Group();
      lid.position.set(0, height, -depth / 2);
      root.add(lid);
      mesh(
        new RoundedBoxGeometry(size * 1.035, t * 1.5, depth * 1.04, 4, t * 0.3),
        paper,
        lid,
        0,
        0,
        depth / 2,
      );
      mesh(
        new THREE.BoxGeometry(size * 0.14, t * 0.2, depth * 1.04),
        ribbon,
        lid,
        0,
        t * 0.85,
        depth / 2,
      );
      mesh(
        new THREE.BoxGeometry(size * 1.035, t * 0.2, size * 0.14),
        ribbon,
        lid,
        0,
        t * 0.95,
        depth / 2,
      );
      const bow = createSatinBow(size, ribbonColor);
      bow.position.set(0, t * 1.05, depth / 2);
      lid.add(bow);
      const content = contents(i);
      content.scale.setScalar(size * 0.9);
      content.position.y = t;
      content.visible = false;
      root.add(content);
      const radius = 2.55 + size * 0.6;
      root.position.set(
        Math.sin(angle) * radius,
        0.02,
        Math.cos(angle) * radius,
      );
      root.rotation.y = angle * 0.35 + (rand() - 0.5) * 0.24;
      const materialOpacity = new Map<
        THREE.Material,
        { opacity: number; transparent: boolean }
      >();
      this.registerMaterials(content, materialOpacity);
      this.root.add(root);
      this.items.push({
        root,
        lid,
        content,
        open: false,
        progress: 0,
        size,
        height,
        materialOpacity,
      });
    });
    this.readyPromise =
      options.loadAssets === false
        ? Promise.resolve()
        : loadTeddyBear(this.items[0].content)
            .then(() => {
              this.registerMaterials(
                this.items[0].content,
                this.items[0].materialOpacity,
              );
            })
            .catch(error => {
              this.items[0].content.userData.assetError =
                error instanceof Error ? error.message : String(error);
            });
  }
  private registerMaterials(
    content: THREE.Group,
    materialOpacity: Map<
      THREE.Material,
      { opacity: number; transparent: boolean }
    >,
  ) {
    content.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      for (const m of Array.isArray(object.material)
        ? object.material
        : [object.material]) {
        m.userData.giftBaseOpacity = m.opacity;
        m.userData.giftBaseTransparent = m.transparent;
        materialOpacity.set(m, {
          opacity: m.opacity,
          transparent: m.transparent,
        });
      }
    });
  }
  toggle(id: string) {
    const item = this.items[Number(id)];
    if (!item || String(Number(id)) !== id) return null;
    item.open = !item.open;
    return { id, name: item.root.userData.giftName as string, open: item.open };
  }
  getContent(id: string) {
    const item = this.items[Number(id)];
    return item && String(Number(id)) === id ? item.content : null;
  }
  setOpen(id: string, value: boolean) {
    const item = this.items[Number(id)];
    if (!item || String(Number(id)) !== id) return;
    item.open = value;
  }
  update(dt: number, reduced = false) {
    for (const item of this.items) {
      item.progress = reduced
        ? Number(item.open)
        : THREE.MathUtils.damp(item.progress, Number(item.open), 4.2, dt);
      item.lid.rotation.x = -item.progress * 1.95;
      item.lid.position.y = item.height + item.progress * item.size * 0.1;
      item.content.position.y =
        item.size * 0.045 + item.progress * item.height * 0.96;
      const reveal = THREE.MathUtils.smoothstep(item.progress, 0.38, 0.82);
      item.content.visible = reveal > 0.001;
      item.content.scale.setScalar(item.size * 0.9 * (0.82 + reveal * 0.18));
      for (const [m, initial] of item.materialOpacity) {
        m.opacity = initial.opacity * reveal;
        if (m instanceof THREE.ShaderMaterial && m.uniforms.giftOpacity)
          m.uniforms.giftOpacity.value = m.opacity;
        const transparent = initial.transparent || reveal < 0.999;
        if (m.transparent !== transparent) {
          m.transparent = transparent;
          m.needsUpdate = true;
        }
      }
      item.root.userData.open = item.open;
    }
  }
}
