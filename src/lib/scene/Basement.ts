import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { addBasementDoor } from './BasementDoor';
import type { WalkObstacle } from './WalkControls';
import { createBedroomProjection } from './basement/BedroomProjection';
import {
  addBedTextiles,
  addCup,
  addFlatBook,
  batchStaticParts,
  createLowLibrary,
  restOn,
} from './basement/CozyDetails';
import { createUpstairsPortal } from './basement/UpstairsPortal';
import { addBedroomAcousticBacking, addDailyComfort, createWovenRug } from './basement/DailyComfort';
import {
  createFloorNest,
} from './home/SoftSeating';
import { createModernSofa, createModernLounge } from './home/ImportedFurniture';
import { fitSurfaceUV, mineralSurface, surfaceTexture, textileSurface, woodSurface } from './materials';
import { createBookshelfBook } from './props/BookshelfBook';
import { createSchopenhauerBook } from './props/SchopenhauerBook';
import { createLamp } from './props/Lamp';
import { createMacLaptop } from './props/MacLaptop';
import { createCushion, updateCushionNormals } from './props/Textiles';
import { placeAgainstSurface, restOnFloor } from './home/FurniturePlacement';
import { type SceneSettings, THEMES } from './types';
import { addHotDrinkSteam } from './home/HotDrinkSteam';

export const BASEMENT_BOUNDS = {
  minX: -6.65,
  maxX: 4.75,
  minZ: -4.45,
  maxZ: 5.6,
};
export const BASEMENT_ACCESS_POSITION = new THREE.Vector3(5.83, 0, 3);
export const BASEMENT_HEIGHT = 4.45;

function addBox(
  parent: THREE.Group,
  material: THREE.Material,
  dimensions: [number, number, number],
  position: [number, number, number],
  rounded: boolean | number = false,
) {
  const [w, h, d] = dimensions;
  const geometry = rounded
    ? new RoundedBoxGeometry(w, h, d, typeof rounded === 'number' ? 3 : 5,
      typeof rounded === 'number' ? Math.min(rounded, w / 8, h / 4, d / 8) : Math.min(0.055, w / 8, h / 4, d / 8))
    : new THREE.BoxGeometry(w, h, d);
  if (material.name === 'home-waxed-wood' || material.name === 'home-stone-surface') fitSurfaceUV(geometry);
  else if (material.name.startsWith('home-') && material.name.endsWith('-textile'))
    fitSurfaceUV(geometry, 0.08, 0.08);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function addMesh(
  parent: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  position: [number, number, number],
) {
  if (material.name === 'home-waxed-wood' || material.name === 'home-stone-surface') fitSurfaceUV(geometry);
  else if (material.name.startsWith('home-') && material.name.endsWith('-textile'))
    fitSurfaceUV(geometry, 0.08, 0.08);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function furniture(
  root: THREE.Group,
  name: string,
  position: [number, number, number],
) {
  const group = new THREE.Group();
  group.name = name;
  group.userData.walkObstacle = true;
  group.position.set(...position);
  root.add(group);
  return group;
}
function standard(color: string, roughness = 0.85) {
  return new THREE.MeshStandardMaterial({ color, roughness });
}

/** 静态坐压沿闭合软座与滚边一起变化，底部保持原支撑。 */
function settleSoftSeat(root: THREE.Group) {
  root.traverse(object => {
    if (!(object instanceof THREE.Group) || object.userData.seamOrientation !== 'horizontal') return;
    const [, height] = object.userData.dimensions as number[];
    for (const child of object.children) {
      if (!(child instanceof THREE.Mesh)) continue;
      const p = child.geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const top = THREE.MathUtils.smoothstep(y / height, 0, 0.5);
        const press = 0.011 * Math.exp(-((x + 0.08) ** 2 / 0.15 + (z + 0.16) ** 2 / 0.36));
        p.setY(i, y - top * press);
      }
      p.needsUpdate = true;
      child.geometry.computeVertexNormals();
      child.geometry.computeBoundingBox();
      child.geometry.computeBoundingSphere();
    }
  });
}
function lamp(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  height = 0.55,
) {
  const group = createLamp({
    kind: height > 1 ? 'floor' : 'table',
    height: height + 0.11,
    radius: 0.22,
  });
  group.position.set(x, y, z);
  parent.add(group);
  const light = new THREE.PointLight('#ffca87', 0.72, 3.25, 2);
  light.name = 'basement-local-light';
  light.position.copy(group.userData.bulbPosition);
  group.add(light);
  return light;
}

/** 上层右墙的楼梯门；入口由场景控制器拾取，不使用文字批注。 */
export function createBasementAccess() {
  const root = new THREE.Group();
  root.name = 'basement-access';
  root.userData.basementEnter = true;
  root.userData.dynamic = true;
  root.position.copy(BASEMENT_ACCESS_POSITION);
  root.rotation.y = -Math.PI / 2;
  const wood = standard('#edddc4', 0.78);
  wood.name = 'interior-light-wood-door';
  wood.map = surfaceTexture('wood', 37);
  const trim = standard('#d8c3a0');
  trim.name = 'interior-oak-door-trim';
  trim.map = surfaceTexture('wood', 37);
  const brass = new THREE.MeshStandardMaterial({
    color: '#bca277',
    metalness: 0.36,
    roughness: 0.58,
  });
  addBasementDoor(root, wood, trim, brass);
  return root;
}

/** 西侧卧床与东侧阅读办公相邻，缩短跨室距离，入口沿中央动线连接。 */
export function createBasement(onStage?: (name: string) => void, loadAssets = false) {
  const root = new THREE.Group();
  root.name = 'basement';
  root.visible = false;
  const woodMap = surfaceTexture('wood', 37);
  woodMap.repeat.set(2, 1.8);
  const wood = new THREE.MeshStandardMaterial({
    name: 'interior-light-wood',
    color: '#e3d0b4',
    map: woodMap,
    roughness: 0.87,
  });
  const darkWood = new THREE.MeshStandardMaterial({
    name: 'interior-oak-trim',
    color: '#cbb38e',
    map: woodMap,
    roughness: 0.9,
  });
  const wallMaterial = new THREE.MeshStandardMaterial({
    name: 'basement-continuous-wood-wall',
    color: '#cbbba2',
    map: woodMap,
    roughness: 0.94,
  });
  // 上墙暖米白石灰哑光与木墙裙分层，南侧电影墙继续使用原木。
  const upperWall = mineralSurface('#e2d8c6').clone();
  // 微孔肌理只影响细微散射，不把石灰墙面画成重复波纹。
  upperWall.bumpScale = 0.00012;
  upperWall.map = null;
  upperWall.roughness = 0.95;
  const linen = textileSurface('#f5ecdc');
  // 可变主题只改变本场景材质，静态纹理继续共享。
  const accent = textileSurface('#9b8577', 'wool').clone();
  const bedroomFabric = textileSurface('#aa9280', 'wool');
  const furnitureOak = woodSurface('#c3a074', 37);
  const furnitureWalnut = woodSurface('#806247', 948);
  const brass = new THREE.MeshStandardMaterial({
    color: '#ba9e6f',
    metalness: 0.36,
    roughness: 0.58,
  });
  const iron = standard('#574e45', 0.65);
  onStage?.('materials-ready');
  const floor = addBox(root, darkWood, [12.34, 0.18, 11.04], [-0.95, -0.09, 0.6]);
  floor.name = 'basement-floor';
  const boards = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.3414, 0.02, 10.70),
    wood,
    35,
  );
  const transform = new THREE.Object3D();
  for (let i = 0; i < 35; i++) {
    transform.position.set(-6.7863 + i * 0.3434, 0.012, 0.6);
    transform.updateMatrix();
    boards.setMatrixAt(i, transform.matrix);
  }
  boards.receiveShadow = true;
  root.add(boards);
  for (const x of [-7.06, 5.16])
    addBox(
      root,
      upperWall,
      [0.2, BASEMENT_HEIGHT, 11.04],
      [x, BASEMENT_HEIGHT / 2, 0.6],
    );
  addBox(
    root,
    upperWall,
    [12.22, BASEMENT_HEIGHT, 0.2],
    [-0.95, BASEMENT_HEIGHT / 2, -4.86],
  );
  // 正面留真实楼梯门洞，避免墙面挡住上行出口。
  for (const [width, x] of [[6.45, -3.835], [4.55, 2.885]])
    addBox(
      root,
      wallMaterial,
      [width, BASEMENT_HEIGHT, 0.2],
      [x, BASEMENT_HEIGHT / 2, 6.06],
    );
  const exitLintel = addBox(
    root,
    wallMaterial,
    [1.2, BASEMENT_HEIGHT - 3.14, 0.2],
    [0, (BASEMENT_HEIGHT + 3.14) / 2, 6.06],
  );
  exitLintel.name = 'basement-exit-lintel';
  const ceiling = addBox(
    root,
    wallMaterial,
    [12.22, 0.15, 10.92],
    [-0.95, BASEMENT_HEIGHT + 0.075, 0.6],
  );
  ceiling.name = 'basement-ceiling';
  for (const x of [-6.92, 5.02])
    addBox(root, darkWood, [0.045, 0.14, 10.77], [x, 0.08, 0.6]);
  for (const z of [-4.72, 5.92])
    addBox(root, darkWood, [12, 0.14, 0.045], [-0.95, 0.08, z]);
  for (const x of [-4.75, 0, 3.8])
    addBox(root, darkWood, [0.19, 0.22, 10.85], [x, BASEMENT_HEIGHT - 0.11, 0.6]);
  for (const z of [-3.8, 3.8])
    addBox(
      root,
      darkWood,
      [12.15, 0.19, 0.18],
      [-0.95, BASEMENT_HEIGHT - 0.095, z],
    );
  // 连续木墙裙与浅哑光上墙形成材料层次，保留原木结构和踢脚。
  for (const x of [-6.91, 5.01])
    addBox(root, wood, [0.035, 0.98, 10.7], [x, 0.59, 0.6]);
  addBox(root, wood, [11.93, 0.98, 0.035], [-0.95, 0.59, -4.71]);
  for (const x of [-6.12, 2.8]) {
    const sconce = new THREE.Group();
    sconce.position.set(x, 3.25, -4.63);
    root.add(sconce);
    addBox(sconce, brass, [0.16, 0.31, 0.055], [0, 0, 0]);
    addMesh(
      sconce,
      new THREE.CylinderGeometry(0.1, 0.14, 0.24, 64, 1, true),
      linen,
      [0, 0.035, 0.17],
    );
    const light = new THREE.PointLight('#ffd29b', 0, 3, 2);
    light.name = 'basement-off-wall-light';
    light.visible = false;
    light.position.set(0, 0.07, 0.22);
    sconce.add(light);
  }
  // 床尾朝楼梯门旁的南墙，床头两侧保留近身置物。
  // 一张薄织毯联系床与卧榻，去掉两块硬垫式地毯的共面交叠。
  onStage?.('structure-ready');
  const bedroomRug = createWovenRug(4.55, 7.15, bedroomFabric);
  bedroomRug.position.set(-3.75, 0.022, -1.15);
  root.add(bedroomRug);
  bedroomRug.name = 'bedroom-rug';
  const bed = furniture(root, 'basement-bed', [-3.75, 0.024, -2.8]);
  bed.rotation.y = 0;
  addBox(bed, furnitureWalnut, [2.64, 0.24, 3.45], [0, 0.22, 0], true);
  for (const x of [-1.07, 1.07])
    for (const z of [-1.35, 1.35])
      addBox(bed, furnitureWalnut, [0.14, 0.13, 0.14], [x, 0.065, z]);
  const mattress = addBox(bed, linen, [2.46, 0.3, 3.2], [0, 0.49, 0], true);
  mattress.name = 'basement-bed-mattress';
  addBedTextiles(bed);
  onStage?.('bedding-ready');
  const headboard = addBox(bed, furnitureOak, [2.77, 0.78, 0.14], [0, 0.7, -1.68], true);
  headboard.name = 'basement-bed-oak-headboard';
  // 使用床品已有的软面，不叠加第二块垫；背面贴住真实木板，
  // 低处收薄让开床垫，保持原中心与枕头位置。
  const headrest = bed.getObjectByName('basement-upholstered-headrest') as THREE.Group;
  const originalTint = new THREE.Color('#a8ae98');
  const warmTint = new THREE.Color('#d6c5aa');
  headrest.position.z = -1.612;
  headrest.userData.materialStyle = 'linen';
  headrest.userData.dimensions[2] = .085;
  headrest.userData.backingSurface = { name: headboard.name, z: -1.61, embeddedMetres: .002 };
  headrest.userData.footTaper = { startY: .635, endY: .735, minimumDepth: .003, maximumDepth: .085 };
  headrest.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const p = object.geometry.getAttribute('position');
    const colors = object.geometry.getAttribute('color');
    for (let i = 0; i < p.count; i++) {
      const thickness = THREE.MathUtils.lerp(.003, .085,
        THREE.MathUtils.smoothstep(p.getY(i) + headrest.position.y, .635, .735));
      const z = p.getZ(i);
      p.setZ(i, (object.name === 'cushion-soft-body' ? Math.max(0, z) : z) / .07 * thickness);
      if (colors) colors.setXYZ(i, colors.getX(i) / originalTint.r * warmTint.r,
        colors.getY(i) / originalTint.g * warmTint.g, colors.getZ(i) / originalTint.b * warmTint.b);
    }
    p.needsUpdate = true;
    if (colors) colors.needsUpdate = true;
    object.material = textileSurface('#ffffff', 'linen', true);
    updateCushionNormals(object.geometry);
    object.geometry.computeBoundingBox();
    object.geometry.computeBoundingSphere();
  });
  bed.userData.roomFocus = {
    id: 'basement-bed',
    position: new THREE.Vector3(-1.65, 1.58, -3.45),
    target: new THREE.Vector3(-3.75, 0.85, -3.0),
  };
  let projectorSupportY: number | undefined;
  for (const x of [-1.85, 1.85]) {
    const nightstand = furniture(root, 'basement-nightstand', [
      -3.75 + x,
      0.043,
      -4.1,
    ]);
    addBox(nightstand, furnitureOak, [0.66, 0.545, 0.7], [0, 0.2925, 0], 0.012);
    const nightstandTop = addBox(nightstand, furnitureWalnut, [0.66, 0.035, 0.7], [0, 0.5825, 0], 0.007);
    addBox(nightstand, furnitureWalnut, [0.556, 0.218, 0.018], [0, 0.35, 0.359], 0.004);
    for (const edgeX of [-0.294, 0.294])
      addBox(nightstand, furnitureOak, [0.026, 0.246, 0.022], [edgeX, 0.35, 0.355], 0.003);
    addMesh(
      nightstand,
      new THREE.SphereGeometry(0.022, 24, 16),
      brass,
      [0, 0.35, 0.383],
    );
    for (const s of [-1, 1])
      addBox(nightstand, furnitureWalnut, [0.08, 0.06, 0.42], [s * 0.25, 0.03, 0]);
    if (x < 0) {
      const bedsideLight = lamp(nightstand, -0.12, 0.6, -0.1, 0.43);
      bedsideLight.intensity = 1.08;
      bedsideLight.distance = 4.0;
      const philosophyBook = createSchopenhauerBook();
      philosophyBook.position.set(0.13, 0.6, 0.13);
      philosophyBook.rotation.y = 0.17;
      philosophyBook.userData.roomFocus = {
        id: 'bedside-philosophy-book',
        position: new THREE.Vector3(-5.6, 1.45, -2.9),
        target: new THREE.Vector3(-5.47, 0.659, -3.97),
      };
      nightstand.add(philosophyBook);
    }
    // 柜脚贴住薄织毯；整柜移动，台灯与书继续归属原桌面。
    const originalHeight = nightstand.position.y;
    restOnFloor(root, nightstand, 0.026);
    const bookTarget = nightstand.getObjectByName('bedside-philosophy-book')?.userData.roomFocus?.target;
    if (bookTarget) bookTarget.y += nightstand.position.y - originalHeight;
    if (x > 0) projectorSupportY = new THREE.Box3().setFromObject(nightstandTop, true)
      .applyMatrix4(root.matrixWorld.clone().invert()).max.y;
  }
  const projection = createBedroomProjection(projectorSupportY);
  root.add(projection.projector, projection.screenGroup, projection.beam);
  const wardrobe = furniture(root, 'basement-wardrobe', [-6.25, 0.04, 1.55]);
  wardrobe.rotation.y = Math.PI / 2;
  addBox(wardrobe, furnitureWalnut, [2.5, 2.4, 0.64], [0, 1.23, 0]);
  addBox(wardrobe, furnitureWalnut, [2.48, 0.09, 0.62], [0, 0.045, 0]);
  for (const side of [-1, 1]) {
    // 实体框式门，嵌板比四边框后退18毫米；窄门缝保留原外轮廓。
    addBox(wardrobe, furnitureOak, [1.09, 2.15, 0.021], [side * 0.625, 1.23, 0.344], 0.004);
    for (const edgeX of [-0.5725, 0.5725])
      addBox(wardrobe, furnitureOak, [0.055, 2.3, 0.045], [side * 0.625 + edgeX, 1.23, 0.35], 0.004);
    for (const railY of [0.1175, 2.3425])
      addBox(wardrobe, furnitureOak, [1.09, 0.075, 0.045], [side * 0.625, railY, 0.35], 0.004);
    addBox(wardrobe, furnitureOak, [1.09, 0.055, 0.045], [side * 0.625, 1.1, 0.35], 0.004);
    addBox(wardrobe, brass, [0.015, 0.27, 0.025], [side * 0.09, 1.2, 0.391]);
  }
  placeAgainstSurface(root, wardrobe, 'x', -6.8925, 'min', 0.035, 'basement-west-wainscot');
  restOnFloor(root, wardrobe, 0.024);
  // 阅读区：书柜开口朝房间，家具均沿右侧，不堵中央动线。
  const shelf = furniture(root, 'basement-reading-shelf', [4.58, 0.03, -2.6]);
  shelf.rotation.y = -Math.PI / 2;
  // 1.84米紧凑阅读柜：保持世界中心与贴墙深度，书群不再被宽架体拉散。
  addBox(shelf, furnitureWalnut, [1.75, 2.44, 0.05], [0, 1.26, -0.23]);
  for (const side of [-1, 1])
    addBox(shelf, furnitureOak, [0.09, 2.46, 0.54], [side * 0.875, 1.26, 0], 0.005);
  for (const y of [0.12, 0.67, 1.22, 1.77, 2.45])
    addBox(shelf, y === 0.12 ? furnitureWalnut : furnitureOak, [1.84, 0.065, 0.54], [0, y, 0], 0.005);
  for (let row = 0; row < 4; row++) {
    let cursor = -0.54 + row % 2 * 0.04;
    let stackSupport = 0.1525 + row * 0.55;
    for (let i = 0; i < 10; i++) {
      const book = createBookshelfBook(row * 10 + i, {
        height: 0.30 + (i % 4) * 0.015,
        depth: 0.22 + (i % 3) * 0.006,
      });
      book.name = 'basement-shelf-book';
      book.userData.supportY = 0.1525 + row * 0.55;
      if (i < 7) {
        const width = book.userData.dimensions.width;
        book.rotation.z = i === 3 ? -0.021 : 0;
        restOn(shelf, book, cursor + width / 2, book.userData.supportY, 0.024 + ((i + row) % 3) * 0.004);
        cursor += width + 0.010 + (i === 3 ? 0.09 : 0);
      } else {
        // 右侧三本横放露出书衣，封面朝上；数量不变，层间由真实书厚承托。
        book.rotation.z = Math.PI / 2;
        book.rotation.y = (i - 8) * 0.035;
        book.userData.supportY = stackSupport;
        book.updateMatrixWorld(true);
        const centerX = new THREE.Box3().setFromObject(book, true).getCenter(new THREE.Vector3()).x;
        restOn(shelf, book, 0.28 - row % 2 * 0.025 + (i - 8) * 0.008 - centerX, stackSupport, 0.033);
        const bounds = new THREE.Box3().setFromObject(book, true);
        stackSupport += bounds.max.y - bounds.min.y;
      }
    }
  }
  for (const side of [-1, 1])
    addBox(shelf, furnitureWalnut, [0.09, 0.03, 0.44], [side * 0.875, 0.015, -0.015], 0.003);
  placeAgainstSurface(root, shelf, 'x', 4.9975, 'max', 0.035, 'basement-east-baseboard');
  restOnFloor(root, shelf, 0.024);
  onStage?.('projection-and-books-ready');
  const lounge = createModernSofa('basement-reading-sofa', loadAssets);
  restOn(root, lounge, 1.85, 0.025, -1.55);
  lounge.userData.roomFocus = {
    id: 'basement-sofa',
    position: new THREE.Vector3(0.45, 1.48, 0.15),
    target: new THREE.Vector3(1.85, 0.72, -1.55),
  };
  root.add(lounge);
  const readingRug = createWovenRug(4.1, 3.2, textileSurface('#bcb49e', 'wool'));
  readingRug.name = 'basement-reading-rug';
  readingRug.position.set(1.95, 0.022, -1.05);
  root.add(readingRug);
  const readingTable = furniture(
    root,
    'basement-reading-table',
    [2.65, 0.044, 0.38],
  );
  addMesh(
    readingTable,
    new THREE.LatheGeometry([
      new THREE.Vector2(0, -0.0325), new THREE.Vector2(0.466, -0.0325),
      new THREE.Vector2(0.478, -0.0205), new THREE.Vector2(0.48, -0.0125),
      new THREE.Vector2(0.48, 0.0125), new THREE.Vector2(0.478, 0.0205),
      new THREE.Vector2(0.466, 0.0325), new THREE.Vector2(0, 0.0325),
    ], 64),
    furnitureOak,
    [0, 0.47, 0],
  );
  addMesh(
    readingTable,
    new THREE.CylinderGeometry(0.07, 0.13, 0.45, 32),
    furnitureWalnut,
    [0, 0.23, 0],
  );
  addMesh(
    readingTable,
    new THREE.CylinderGeometry(0.31, 0.31, 0.045, 64),
    furnitureWalnut,
    [0, 0.023, 0],
  );
  const journal = addFlatBook(readingTable, -0.15, 0.5025, 0.01);
  journal.name = 'basement-journal';
  addCup(readingTable, 0.19, 0.5025, 0.035);
  const floorLamp = furniture(
    root,
    'basement-floor-lamp',
    [3.85, 0.035, -2.78],
  );
  const readingLight = lamp(floorLamp, 0, 0, 0, 1.55);
  readingLight.intensity = 1.06;
  const readingShade = readingLight.parent!.getObjectByName('lamp-shade') as THREE.Mesh;
  const readingShadeMaterial = (readingShade.material as THREE.MeshStandardMaterial).clone();
  readingShadeMaterial.emissive.set('#ffe3aa');
  readingShadeMaterial.emissiveIntensity = 0.075;
  readingShade.material = readingShadeMaterial;
  const chaise = createModernLounge('basement-lazy-chaise', .98, loadAssets);
  chaise.rotation.y = 0;
  restOn(root, chaise, -3.45, 0.025, 0.85);
  chaise.userData.roomFocus = {
    id: 'basement-chaise',
    position: new THREE.Vector3(-2.02, 1.45, 1.2),
    target: new THREE.Vector3(-3.45, 0.58, 0.85),
  };
  root.add(chaise);

  const library = createLowLibrary(furnitureOak, furnitureWalnut);
  library.position.set(-6.4, 0.03, -2.8);
  library.rotation.y = Math.PI / 2;
  root.add(library);
  placeAgainstSurface(root, library, 'x', -6.8925, 'min', 0.035, 'basement-west-wainscot');
  restOnFloor(root, library, 0.024);
  const nest = createModernLounge('basement-floor-nest', .92, loadAssets);
  nest.rotation.y = -0.35;
  restOn(root, nest, 1.45, 0.025, 4.1);
  root.add(nest);
  onStage?.('soft-seats-ready');
  // 临近入口的办公角与低座分散就坐机会，中央保持完整通路。
  const desk = furniture(root, 'basement-writing-desk', [4.02, 0.03, 2.52]);
  desk.rotation.y = -Math.PI / 2;
  addBox(desk, furnitureOak, [2.3, 0.095, 0.86], [0, 0.76, 0], 0.012);
  for (const x of [-0.95, 0.95])
    for (const z of [-0.31, 0.31])
      addBox(desk, furnitureWalnut, [0.09, 0.72, 0.09], [x, 0.36, z]);
  desk.userData.laptopSlot = {
    position: new THREE.Vector3(0.05, 0.8075, 0.02),
    rotationY: 0,
    supportY: 0.8075,
  };
  desk.userData.roomFocus = {
    id: 'basement-office',
    position: new THREE.Vector3(2.22, 1.5, 2.52),
    target: new THREE.Vector3(3.9, 1.1, 2.52),
  };
  const laptop = createMacLaptop({
    screenDiagonalInches: 16,
    openAngle: 112,
    screenGlow: 0.42,
    logoGlow: 0.7,
  });
  laptop.userData.roomFocus = desk.userData.roomFocus;
  const screenLight = new THREE.PointLight('#ffe6c6', 0.025, 0.7, 2);
  screenLight.name = 'basement-mac-screen-light';
  screenLight.position.copy(laptop.userData.screenLightPosition);
  laptop.add(screenLight);
  restOn(desk, laptop, 0.05, 0.8075, 0.02);
  const writingPaper = addBox(desk, linen, [0.21, 0.002, 0.148], [0.55, 0.8085, 0.02]);
  writingPaper.name = 'basement-desk-writing-paper';
  addMesh(
    desk,
    new THREE.CylinderGeometry(0.004, 0.004, 0.145, 24),
    brass,
    [0.55, 0.8135, 0.02],
  ).rotation.z = Math.PI / 2;
  lamp(desk, -0.78, 0.8075, -0.12, 0.47);
  addCup(desk, 0.78, 0.8075, -0.19);
  addFlatBook(desk, -0.32, 0.8075, -0.17, '#6c7d6f');
  const chair = furniture(root, 'basement-writing-chair', [3.03, 0.03, 2.52]);
  chair.userData.roomFocus = desk.userData.roomFocus;
  chair.rotation.y = Math.PI / 2;
  const seatDeck = addBox(chair, furnitureWalnut, [0.52, 0.024, 0.54], [0, 0.368, 0], 0.006);
  seatDeck.name = 'basement-writing-chair-seat-deck';
  const chairSeat = createCushion({width: 0.56, height: 0.1, depth: 0.58,
    color: '#c8b69c', materialStyle: 'velvet', orientation: 'horizontal', softness: 0.18});
  chairSeat.name = 'basement-writing-chair-soft-seat';
  settleSoftSeat(chairSeat);
  restOn(chair, chairSeat, 0, 0.38, 0);
  const bentBack = addBox(chair, furnitureOak, [0.59, 0.59, 0.07], [0, 0.76, -0.26], 0.02);
  bentBack.name = 'basement-writing-chair-oak-back';
  const backVertices = bentBack.geometry.getAttribute('position');
  for (let i = 0; i < backVertices.count; i++) {
    const x = backVertices.getX(i), y = backVertices.getY(i);
    const curve = 0.018 * Math.max(0, 1 - (2 * x / 0.59) ** 2) * Math.max(0, 1 - (2 * y / 0.59) ** 2);
    backVertices.setZ(i, backVertices.getZ(i) + curve);
  }
  backVertices.needsUpdate = true;
  bentBack.geometry.computeVertexNormals();
  bentBack.geometry.computeBoundingBox();
  bentBack.geometry.computeBoundingSphere();
  const softBack = createCushion({ width: .47, height: .42, depth: .065,
    color: '#d2c1a8', orientation: 'vertical', materialStyle: 'linen',
    softness: .18, indentationMeters: .004, creasePhase: .25 });
  softBack.name = 'basement-writing-chair-soft-back';
  softBack.position.set(0, .76, -.18);
  chair.add(softBack);
  for (const x of [-0.21, 0.21])
    for (const z of [-0.21, 0.21])
      addBox(chair, furnitureWalnut, [0.06, 0.38, 0.06], [x, 0.19, z]);
  const deskShift = placeAgainstSurface(root, desk, 'x', 5.0275, 'max', 0.005,
    'basement-east-wainscot');
  chair.position.x += deskShift;
  desk.userData.roomFocus.position.x += deskShift;
  desk.userData.roomFocus.target.x += deskShift;
  // 笔记本使用独立近身观察点，保持桌椅共享的办公观察位置。
  laptop.userData.roomFocus = {
    ...desk.userData.roomFocus,
    position: desk.userData.roomFocus.position.clone().add(new THREE.Vector3(0.08, 0, 0)),
    target: desk.userData.roomFocus.target.clone(),
  };
  restOnFloor(root, desk, 0.024);
  restOnFloor(root, chair, 0.024);
  // 顶灯保留安装构件并关闭，主要照明来自近身台灯和阅读灯。
  for (const x of [-2.6, 2.6]) {
    const pendant = createLamp({ kind: 'pendant', height: 1.05, radius: 0.34 });
    pendant.name = 'basement-pendant';
    pendant.position.set(x, BASEMENT_HEIGHT, 0);
    const bulb = pendant.getObjectByName('lamp-bulb') as THREE.Mesh;
    const bulbMaterial = (bulb.material as THREE.MeshStandardMaterial).clone();
    bulbMaterial.emissiveIntensity = 0;
    bulb.material = bulbMaterial;
    root.add(pendant);
    const light = new THREE.PointLight('#ffe0b1', 0, 10, 2);
    light.name = 'basement-off-ceiling-light';
    light.visible = false;
    light.position.copy(pendant.userData.bulbPosition).add(pendant.position);
    root.add(light);
  }
  addDailyComfort(root);
  addBedroomAcousticBacking(root, furnitureWalnut);
  const entrance = createUpstairsPortal(wood, darkWood, brass, BASEMENT_HEIGHT);
  root.add(entrance);
  onStage?.('office-and-comfort-ready');
  for (const object of root.children)
    if (object instanceof THREE.Group && object.userData.walkObstacle)
      batchStaticParts(object);
  batchStaticParts(root);
  root.updateWorldMatrix(true, true);
  const obstacles: WalkObstacle[] = [];
  root.traverse(object => {
    if (!object.userData.walkObstacle) return;
    const bounds = new THREE.Box3().setFromObject(object);
    obstacles.push({
      minX: bounds.min.x,
      maxX: bounds.max.x,
      minZ: bounds.min.z,
      maxZ: bounds.max.z,
    });
  });
  const spawnPosition = new THREE.Vector3(0, 1.68, 3.35);
  const spawnTarget = new THREE.Vector3(-2.8, 0.95, 1.4);
  const steam = addHotDrinkSteam(root);
  return {
    root,
    readyPromise: Promise.all([lounge.ready, chaise.ready, nest.ready]),
    entrance,
    spawnPosition,
    spawnTarget,
    obstacles,
    bounds: BASEMENT_BOUNDS,
    ceilingHeight: BASEMENT_HEIGHT,
    setStyle(settings: SceneSettings) {
      accent.color.set('#baa18b');
    },
    update(time: number, reducedMotion = false) {
      projection.update(time, reducedMotion);
      steam.update(time, reducedMotion);
    },
  };
}
