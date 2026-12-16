import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { FERRYMAN_BOOK_ASSETS, FERRYMAN_PAGE_EDGE } from './FerrymanBookAssets';
import passages from './FerrymanPassages.json';
import { createBookBindingLiner, createBookSpineGeometry, withBookBoardLining } from './BookBinding';

export type FerrymanVolume = 1 | 2 | 3;
export { FERRYMAN_BOOK_ASSETS } from './FerrymanBookAssets';
export const FERRYMAN_PASSAGES = passages;

const WIDTH = 0.172, BOARD = 0.0014;
// 附件原生比例：不裁封面，也不把第三册拉宽。
const DEPTH = {1: WIDTH*870/600, 2: WIDTH*583/400, 3: WIDTH*599/400} as const;
const THICKNESS = {1: 0.032, 2: 0.036, 3: 0.038} as const;
const COVER_COLOR = {1: '#43375c', 2: '#b8794e', 3: '#c49939'} as const;
const textures = new Map<string, THREE.Texture>();
const printMaterials = new Map<string, THREE.MeshStandardMaterial | THREE.MeshBasicMaterial>();
const geometries = new Map<string, THREE.BufferGeometry>();
const papers = new THREE.MeshStandardMaterial({name: 'ferryman-cream-paper', color: '#f5efdf', roughness: 0.98});

function texture(url: string) {
  const cached = textures.get(url);
  if (cached) return cached;
  const map = new THREE.Texture();
  map.name = `ferryman-${url.split('/').pop()}`;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  if (typeof Image !== 'undefined') {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => { map.image = image; map.needsUpdate = true; };
    image.src = url;
  }
  textures.set(url, map);
  return map;
}
function printed(url: string) {
  const cached = printMaterials.get(url);
  if (cached) return cached;
  const isReadingPage = Object.values(FERRYMAN_BOOK_ASSETS)
    .some(assets => assets.pages.some(page => page === url));
  const parameters = {name: `ferryman-print-${url.split('/').pop()}`,
    map: texture(url), color: '#ffffff'};
  // 阅读印刷面保留源图纸色和墨色对比，避免详情灯光与色调映射洗白细字。
  const material = isReadingPage
    ? new THREE.MeshBasicMaterial({...parameters, toneMapped: false})
    : new THREE.MeshStandardMaterial({...parameters, roughness: 0.91, metalness: 0});
  printMaterials.set(url, material);
  return material;
}
function geometry(key: string, create: () => THREE.BufferGeometry) {
  if (!geometries.has(key)) geometries.set(key, create());
  return geometries.get(key)!;
}
function face(width: number, depth: number, upper = true) {
  return geometry(`face-${width}-${depth}-${upper}`, () => {
    const geo = new THREE.PlaneGeometry(width, depth);
    geo.rotateX(-Math.PI / 2);
    if (!upper) geo.rotateZ(Math.PI);
    return geo;
  });
}
function add(parent: THREE.Object3D, geo: THREE.BufferGeometry,
  mat: THREE.Material | THREE.Material[], name: string, x: number, y: number, z = 0) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/** 水平书底为y=0，书脊在-x，标题头朝-z；保留原桌面三本书堆。 */
export function createFerrymanBook(volume: FerrymanVolume): THREE.Group {
  const root = new THREE.Group();
  root.name = `ferryman-book-${volume}`;
  const thickness = THICKNESS[volume];
  const depth = DEPTH[volume];
  Object.assign(root.userData, {
    book: true, ferrymanVolume: volume, inspectable: true,
    inspectName: `摆渡人${volume}`, inspectAction: 'book-open',
    inspectPitch: 1.05, inspectFullRotation: true, bookOpen: 0,
    spreadIndex: 0, spreadCount: passages[volume].pages.length / 2,
    passagePages: passages[volume].pages, passage: passages[volume].passage,
    dimensions: {width: WIDTH, height: thickness, depth},
    backCoverVerified: false,
  });
  const coverMaterial = new THREE.MeshStandardMaterial({name: `ferryman-cover-${volume}`,
    color: COVER_COLOR[volume], roughness: 0.88});
  const boardGeometry = geometry(`cover-board-${volume}`, () =>
    new RoundedBoxGeometry(WIDTH, BOARD, depth, 2, 0.0004));
  const back = add(root, geometry(`back-board-${volume}`, () => withBookBoardLining(boardGeometry, 2)),
    [coverMaterial, papers],
    'ferryman-back-cover-plain', 0, BOARD / 2);
  back.userData.referenceStatus = '未提供封底书影，保留同色封板，不虚构宣传文字';
  const edges = printed(FERRYMAN_PAGE_EDGE);
  add(root, geometry(`page-block-${volume}`, () =>
    new THREE.BoxGeometry(WIDTH-0.006, thickness-2*BOARD, depth-0.006)),
    [edges, edges, papers, papers, edges, edges], 'ferryman-bound-page-block',
    0.001, thickness / 2);
  add(root, createBookSpineGeometry(WIDTH, thickness, depth, BOARD),
    [printed(FERRYMAN_BOOK_ASSETS[volume].spine), papers],
    'ferryman-reference-spine', 0, 0);
  root.add(createBookBindingLiner(WIDTH, thickness, depth, BOARD, papers, 'ferryman-inner-binding-liner'));

  const cover = new THREE.Group();
  cover.name = 'ferryman-front-hinge';
  cover.position.set(-WIDTH/2, thickness-BOARD/2, 0);
  root.add(cover);
  add(cover, geometry(`front-board-${volume}`, () => withBookBoardLining(boardGeometry, 3)),
    [coverMaterial, papers],
    'ferryman-front-board', WIDTH/2, 0);
  add(cover, face(WIDTH-0.0008, depth-0.0008),
    printed(FERRYMAN_BOOK_ASSETS[volume].front), 'ferryman-attachment-cover',
    WIDTH/2, BOARD/2+0.00008);
  const left = add(cover, face(WIDTH-0.006, depth-0.006, false),
    printed(FERRYMAN_BOOK_ASSETS[volume].pages[0]), 'ferryman-left-reading-page',
    WIDTH/2, -BOARD/2-0.0001);
  const right = add(root, face(WIDTH-0.006, depth-0.006),
    printed(FERRYMAN_BOOK_ASSETS[volume].pages[1]), 'ferryman-right-reading-page',
    0.001, thickness-BOARD+0.0001);
  left.userData.inspectAction = right.userData.inspectAction = 'book-open';
  left.userData.pageIndex = 0;
  right.userData.pageIndex = 1;

  // 使用完整展开外轮廓取景；封面和两页都在详情画面内。
  setFerrymanBookOpen(root, 1);
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root, true);
  root.userData.inspectBounds = {min: bounds.min.toArray(), max: bounds.max.toArray()};
  setFerrymanBookOpen(root, 0);
  root.updateMatrixWorld(true);
  return root;
}

/** 只作用于传入模型/详情克隆，不捕获原场景对象。 */
export function setFerrymanBookOpen(root: THREE.Object3D, progress: number) {
  const hinge = root.getObjectByName('ferryman-front-hinge');
  if (!hinge) return;
  const p = THREE.MathUtils.clamp(progress, 0, 1);
  hinge.rotation.z = p * Math.PI;
  root.userData.bookOpen = p;
}

/** 换整个双页：0/1 → 2/3，不把旧右页移到左页；静止时没有纹理上传。 */
export function setFerrymanBookSpread(root: THREE.Object3D, spreadIndex: number) {
  const volume = root.userData.ferrymanVolume as FerrymanVolume;
  const assets = FERRYMAN_BOOK_ASSETS[volume];
  if (!assets) return;
  const index = THREE.MathUtils.clamp(Math.floor(spreadIndex), 0, assets.pages.length/2-1);
  const left = root.getObjectByName('ferryman-left-reading-page') as THREE.Mesh;
  const right = root.getObjectByName('ferryman-right-reading-page') as THREE.Mesh;
  if (!left || !right) return;
  left.material = printed(assets.pages[index*2]);
  right.material = printed(assets.pages[index*2+1]);
  left.userData.pageIndex = index*2;
  right.userData.pageIndex = index*2+1;
  root.userData.spreadIndex = index;
}
