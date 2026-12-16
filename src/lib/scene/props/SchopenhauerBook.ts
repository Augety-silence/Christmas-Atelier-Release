import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { textileSurface } from '../materials';
import passage from './SchopenhauerPassage.json';
import { createBookBindingLiner, createBookSpineGeometry, withBookBoardLining } from './BookBinding';

/** 同一本2016精装版书影；资源与限制见 docs/schopenhauer-book-sources.md。 */
export const SCHOPENHAUER_BOOK_ASSETS = {
  front: new URL('../../../assets/books/schopenhauer/front-cover.webp', import.meta.url).href,
  pages: [
    new URL('../../../assets/books/schopenhauer/reading-page-1.webp', import.meta.url).href,
    new URL('../../../assets/books/schopenhauer/reading-page-2.webp', import.meta.url).href,
    new URL('../../../assets/books/schopenhauer/reading-page-3.webp', import.meta.url).href,
    new URL('../../../assets/books/schopenhauer/reading-page-4.webp', import.meta.url).href,
  ],
  edge: new URL('../../../assets/books/schopenhauer/page-edge.webp', import.meta.url).href,
};
export const SCHOPENHAUER_PASSAGE = passage;
const textures = new Map<string, THREE.Texture>();
const materials = new Map<string, THREE.MeshStandardMaterial | THREE.MeshBasicMaterial>();
const WIDTH = 0.158, DEPTH = 0.222, THICKNESS = 0.031, BOARD = 0.0018;

/** 浏览器加载一次，场景与详情克隆共享；没有逐帧绘图或纹理上传。 */
function texture(url: string) {
  const cached = textures.get(url);
  if (cached) return cached;
  const map = new THREE.Texture();
  map.name = `schopenhauer-${url.split('/').pop()}`;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  if (typeof Image !== 'undefined') {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => { map.image = img; map.needsUpdate = true; };
    img.src = url;
  }
  textures.set(url, map);
  return map;
}
function printed(url: string) {
  const cached = materials.get(url);
  if (cached) return cached;
  const parameters = {name: `schopenhauer-printed-${url.split('/').pop()}`,
    map: texture(url), color: '#ffffff'};
  // 只有正文印刷面采用无照明材质，纸芯、封面和封板继续保留原物理质感。
  const mat = SCHOPENHAUER_BOOK_ASSETS.pages.includes(url)
    ? new THREE.MeshBasicMaterial({...parameters, toneMapped: false})
    : new THREE.MeshStandardMaterial({...parameters,
      roughness: url === SCHOPENHAUER_BOOK_ASSETS.front ? 0.91 : 0.94, metalness: 0});
  // 照片已包含纸张纹理；只叠加低幅真实布面微起伏。
  if (mat instanceof THREE.MeshStandardMaterial && url === SCHOPENHAUER_BOOK_ASSETS.front) {
    mat.bumpMap = textileSurface('#ffffff', 'linen').bumpMap;
    mat.bumpScale = 0.00008;
  }
  materials.set(url, mat);
  return mat;
}
function add(parent: THREE.Object3D, geometry: THREE.BufferGeometry,
  material: THREE.Material | THREE.Material[], name: string, x: number, y: number, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function face(width: number, depth: number, upper = true) {
  const geo = new THREE.PlaneGeometry(width, depth, 1, 1);
  geo.rotateX(-Math.PI / 2);
  if (!upper) geo.rotateZ(Math.PI);
  return geo;
}

/** 水平书，根底 y=0；北侧为封面标题顶端，书脊在-x。 */
export function createSchopenhauerBook(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'bedside-philosophy-book';
  Object.assign(root.userData, {
    book: true, inspectable: true, inspectName: '要么孤独，要么庸俗',
    inspectPitch: 1.05, inspectAction: 'book-open', bookOpen: 0,
    schopenhauerBook: true, inspectFullRotation: true,
    spreadIndex: 0, spreadCount: passage.pages.length / 2,
    passagePages: passage.pages, passage: passage.passage, passageTitle: passage.title,
    dimensions: {width: WIDTH, height: THICKNESS, depth: DEPTH},
    edition: '江苏凤凰文艺出版社 · 2016精装版 · 张宁译',
    isbn: '9787539975146', realInnerPage: 'user-provided-passage',
    backCoverVerified: false,
  });
  const cloth = textileSurface('#a3b6b7', 'linen').clone();
  cloth.bumpScale = 0.00016;
  const paper = new THREE.MeshStandardMaterial({name: 'schopenhauer-paper',
    color: '#e8e1d2', roughness: 0.96, map: texture(SCHOPENHAUER_BOOK_ASSETS.edge)});
  const endpaper = new THREE.MeshStandardMaterial({name: 'schopenhauer-endpaper',
    color: '#e9e3d7', roughness: 0.98});
  // 封底正视资料尚缺，保留同色布面，绝不填虚构宣传语或误贴封面。
  const back = add(root, withBookBoardLining(new RoundedBoxGeometry(WIDTH, BOARD, DEPTH, 3, 0.00055), 2),
    [cloth, endpaper],
    'schopenhauer-back-cover-unverified-cloth', 0, BOARD / 2);
  back.userData.referenceStatus = '同色布面建模；未取得实物封底书影';
  add(root, new RoundedBoxGeometry(WIDTH - 0.006, THICKNESS - BOARD * 2,
    DEPTH - 0.007, 3, 0.0006), paper, 'schopenhauer-bound-page-block',
    0.001, THICKNESS / 2);
  // 弧形布书脊承接两块封板，封面铰接轴沿z。
  add(root, createBookSpineGeometry(WIDTH, THICKNESS, DEPTH, BOARD, 0.0023),
    [cloth, endpaper], 'schopenhauer-rounded-cloth-spine', 0, 0);
  root.add(createBookBindingLiner(WIDTH, THICKNESS, DEPTH, BOARD, endpaper,
    'schopenhauer-inner-binding-liner'));
  const cover = new THREE.Group();
  cover.name = 'schopenhauer-front-hinge';
  cover.position.set(-WIDTH / 2, THICKNESS - BOARD / 2, 0);
  root.add(cover);
  add(cover, withBookBoardLining(new RoundedBoxGeometry(WIDTH, BOARD, DEPTH, 3, 0.00055), 3),
    [cloth, endpaper],
    'schopenhauer-front-board', WIDTH / 2, 0);
  const front = add(cover, face(WIDTH - 0.0011, DEPTH - 0.0011), printed(SCHOPENHAUER_BOOK_ASSETS.front),
    'schopenhauer-real-front-print', WIDTH / 2, BOARD / 2 + 0.00008);
  front.userData.inspectAction = 'book-open';
  // 印刷页面与封板各留80微米，消除共面频闪。
  const inner = add(root, face(WIDTH - 0.006, DEPTH - 0.007),
    printed(SCHOPENHAUER_BOOK_ASSETS.pages[1]),
    'schopenhauer-right-reading-page', 0.001, THICKNESS - BOARD + 0.00008);
  inner.userData.referenceStatus = '用户提供的完整英文摘录重新排版，非出版社扫描';
  inner.userData.inspectAction = 'book-open';
  inner.userData.pageIndex = 1;
  add(cover, face(WIDTH - 0.004, DEPTH - 0.004, false), endpaper,
    'schopenhauer-inside-front-endpaper', WIDTH / 2, -BOARD / 2 - 0.00005);
  const excerpt = add(cover, face(WIDTH - 0.006, DEPTH - 0.007, false),
    printed(SCHOPENHAUER_BOOK_ASSETS.pages[0]),
    'schopenhauer-left-reading-page', WIDTH / 2, -BOARD / 2 - 0.00013);
  excerpt.userData.referenceStatus = '用户提供的完整英文摘录重新排版，非出版社扫描';
  excerpt.userData.inspectAction = 'book-open';
  excerpt.userData.pageIndex = 0;
  // 细缎带从纸芯引出，静态曲线，不是浮在封面上的装饰。
  const ribbonMaterial = new THREE.MeshStandardMaterial({color:'#826851', roughness:0.7});
  const ribbon = new THREE.PlaneGeometry(0.004, 0.04, 1, 8);
  const positions = ribbon.getAttribute('position');
  for (let i=0;i<positions.count;i++) {
    const t=(positions.getY(i)+0.02)/0.04;
    positions.setXYZ(i, positions.getX(i), -0.002*Math.sin(t*Math.PI), t*0.04);
  }
  ribbon.computeVertexNormals();
  ribbonMaterial.side = THREE.DoubleSide;
  add(root, ribbon, ribbonMaterial, 'schopenhauer-satin-bookmark', 0.04,
    THICKNESS*0.35, DEPTH/2-0.012);
  // 详情一次按全开外轮廓取景，封面展开后仍完整留在画面里。
  setSchopenhauerBookOpen(root, 1);
  root.updateMatrixWorld(true);
  const openBounds = new THREE.Box3().setFromObject(root, true);
  root.userData.inspectBounds = {min: openBounds.min.toArray(), max: openBounds.max.toArray()};
  setSchopenhauerBookOpen(root, 0);
  root.updateMatrixWorld(true);
  return root;
}

/** 直接作用在传入实体/详情克隆，不通过闭包修改原场景。 */
export function setSchopenhauerBookOpen(root: THREE.Object3D, progress: number) {
  const cover = root.getObjectByName('schopenhauer-front-hinge');
  if (!cover) return;
  const p = THREE.MathUtils.clamp(progress, 0, 1);
  cover.rotation.z = p * Math.PI;
  root.userData.bookOpen = p;
}

/** 完整双页切换，作用于传入实体或归一化详情克隆，纹理按URL缓存。 */
export function setSchopenhauerBookSpread(root: THREE.Object3D, spreadIndex: number) {
  const index = THREE.MathUtils.clamp(Math.floor(spreadIndex), 0,
    SCHOPENHAUER_BOOK_ASSETS.pages.length / 2 - 1);
  const left = root.getObjectByName('schopenhauer-left-reading-page') as THREE.Mesh;
  const right = root.getObjectByName('schopenhauer-right-reading-page') as THREE.Mesh;
  if (!left || !right) return;
  left.material = printed(SCHOPENHAUER_BOOK_ASSETS.pages[index*2]);
  right.material = printed(SCHOPENHAUER_BOOK_ASSETS.pages[index*2+1]);
  left.userData.pageIndex = index*2;
  right.userData.pageIndex = index*2+1;
  root.userData.spreadIndex = index;
}
