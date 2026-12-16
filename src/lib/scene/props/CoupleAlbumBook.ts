import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fitSurfaceUV, textileSurface } from '../materials';

export const COUPLE_ALBUM_COVERS = {
  front: new URL('../../../assets/memories/album/front-cover.webp', import.meta.url).href,
  back: new URL('../../../assets/memories/album/back-cover.webp', import.meta.url).href,
};

const SIZE = 0.42;
const THICKNESS = 0.048;
const COVER = 0.003;
const coverMaterials = new Map<string, THREE.MeshStandardMaterial>();
const paper = new THREE.MeshStandardMaterial({
  name: 'couple-album-warm-paper', color: '#ece4d7', roughness: 0.95,
});
const pageLines = new THREE.MeshStandardMaterial({
  name: 'couple-album-paper-layer-shadows', color: '#cbbfad', roughness: 0.97,
});

function printedMaterial(side: 'front' | 'back', loadAssets: boolean) {
  const key = `${side}:${loadAssets}`;
  const cached = coverMaterials.get(key);
  if (cached) return cached;
  const material = new THREE.MeshStandardMaterial({
    name: `couple-album-${side}-original-artwork`, color: '#ffffff', roughness: 0.79,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  if (loadAssets) {
    const texture = new THREE.TextureLoader().load(COUPLE_ALBUM_COVERS[side]);
    texture.name = `couple-album-${side}-cover`;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    material.map = texture;
  }
  coverMaterials.set(key, material);
  return material;
}

function join(parts: THREE.BufferGeometry[]) {
  const geometry = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!geometry) throw new Error('相册实体几何合批失败');
  return geometry;
}

/** 原图完整铺满方形印刷面；上下封面各有自己的外法线与阅读方向。 */
function artworkGeometry(back: boolean) {
  const edge = SIZE - 0.002;
  const geometry = new THREE.PlaneGeometry(edge, edge);
  if (back) geometry.rotateZ(Math.PI).rotateX(Math.PI / 2);
  else geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, back ? -0.00008 : THICKNESS + 0.00008, 0);
  return geometry;
}

/** 根坐标的 y=0 为书底，便于在茶几支撑面上放置；封面1:1、不叠字。 */
export function createCoupleAlbumBook(options: { loadAssets?: boolean } = {}) {
  const root = new THREE.Group();
  root.name = 'couple-album-book';
  root.userData.book = true;
  root.userData.albumBook = true;
  root.userData.spineAxis = '-x';
  root.userData.coverAspect = 1;
  root.userData.coverUrls = { ...COUPLE_ALBUM_COVERS };
  root.userData.dimensions = { width: SIZE, height: THICKNESS + 0.00016, depth: SIZE };

  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, name: string) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };

  const covers: THREE.BufferGeometry[] = [];
  for (const y of [COVER / 2, THICKNESS - COVER / 2]) {
    covers.push(fitSurfaceUV(new RoundedBoxGeometry(SIZE, COVER, SIZE, 3, 0.0007), 0.08, 0.08)
      .translate(0, y, 0));
  }
  // 软布脊把两块封板真正连起来，内页从脊后退，露出约3毫米纸边。
  covers.push(fitSurfaceUV(new RoundedBoxGeometry(0.012, THICKNESS, SIZE, 4, 0.004), 0.08, 0.08)
    .translate(-SIZE / 2 + 0.004, THICKNESS / 2, 0));
  add(join(covers), textileSurface('#e1d6c4', 'linen'), 'couple-album-cloth-casing');

  const pageHeight = THICKNESS - COVER * 2;
  const pageGeometry = new RoundedBoxGeometry(SIZE - 0.013, pageHeight, SIZE - 0.012, 3, 0.0014);
  pageGeometry.translate(0.0005, THICKNESS / 2, 0);
  add(pageGeometry, paper, 'couple-album-rounded-page-block');
  const seams: THREE.BufferGeometry[] = [];
  for (let i = 1; i < 25; i++) {
    const y = COVER + pageHeight * i / 25;
    // 每组双页的一道浅层缝，三侧合批；每条仅0.1毫米，避免厚黑线。
    for (const z of [-0.204, 0.204]) {
      seams.push(new THREE.BoxGeometry(0.395, 0.0001, 0.00008).translate(0.003, y, z));
    }
    seams.push(new THREE.BoxGeometry(0.00008, 0.0001, 0.396).translate(0.204, y, 0));
  }
  add(join(seams), pageLines, 'couple-album-25-spread-paper-edges');

  add(artworkGeometry(false), printedMaterial('front', options.loadAssets !== false), 'couple-album-front-cover');
  add(artworkGeometry(true), printedMaterial('back', options.loadAssets !== false), 'couple-album-back-cover');
  // 装订铰槽位于布脊内侧，不在用户的完整封面上画线。
  const folds = [-1, 1].map(side => new THREE.BoxGeometry(0.0006, 0.00025, 0.407)
    .translate(-0.202, side < 0 ? COVER - 0.0001 : THICKNESS - COVER + 0.0001, 0));
  add(join(folds), pageLines, 'couple-album-inset-binding-folds');
  // 两张印刷面各有0.08毫米净空；下印刷面归零后整本书准确落桌。
  for (const child of root.children) child.position.y += 0.00008;
  return root;
}
