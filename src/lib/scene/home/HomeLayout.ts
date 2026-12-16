import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { createArcMemoryDesk } from './ArcMemoryDesk';
import { createExamTextures } from './DeskExam';
import {
  createGlassDisplayCabinet,
  createKitchenBlock,
} from './HomeFurnishings';
import {
  addFloorCushions,
} from './SoftSeating';
import { createModernLounge, createModernArmchair, createModernOttoman } from './ImportedFurniture';
import { placeAgainstSurface } from './FurniturePlacement';

interface HomeMaterials {
  wood: THREE.Material;
  paleWood: THREE.Material;
  trim: THREE.Material;
  brass: THREE.Material;
  cream: THREE.Material;
  fabric: THREE.Material;
}

export function addHomeLayout(
  root: THREE.Group,
  m: HomeMaterials,
  options: {
    loadAssets?: boolean;
    examImageUrl?: string;
    desktopImageUrl?: string;
    onStage?: (name: string) => void;
  } = {},
) {
  const examTextures = createExamTextures();
  const examReady = options.examImageUrl
    ? examTextures.load(options.examImageUrl)
    : Promise.resolve();
  const desktopReady = options.desktopImageUrl
    ? examTextures.loadDesktop(options.desktopImageUrl)
    : Promise.resolve();
  const desk = createArcMemoryDesk(examTextures);
  desk.position.set(2.1, 0.033, -2.6);
  root.add(desk);
  // 站在环桌开口前俯看桌面，人物与桌面、软座保持净空。
  // 照片墙继续使用原本的独立正面落点。
  desk.userData.roomFocus = {
    id: 'upper-desk',
    position: new THREE.Vector3(2.2, 1.7, -2.56),
    target: new THREE.Vector3(2.1, 0.82, -3.15),
  };
  const laptop = desk.getObjectByName('arc-desk-mac-laptop')!;
  laptop.userData.roomFocus = {
    id: 'upper-mac',
    position: new THREE.Vector3(1.25, 1.58, -2.35),
    target: new THREE.Vector3(0.33, 1.03, -2.98),
  };
  root.updateMatrixWorld(true);
  const deskBulb = desk.localToWorld(desk.lightPosition.clone());
  const target = desk.localToWorld(desk.lightTarget.clone());
  const photoWash = new THREE.SpotLight(
    '#ffcf88',
    14,
    4.8,
    Math.PI * 0.265,
    0.8,
    2,
  );
  photoWash.name = 'memory-photo-wall-wash';
  photoWash.position.copy(deskBulb);
  photoWash.target.position.copy(target);
  photoWash.castShadow = true;
  photoWash.shadow.mapSize.set(1024, 1024);
  photoWash.shadow.bias = -0.0003;
  photoWash.shadow.normalBias = 0.01;
  root.add(photoWash, photoWash.target);
  // 仅模拟同一灯头向近处桌面溢出的少量光，主光束与灯头严格同向。
  const spill = new THREE.PointLight('#ffd59a', 0.28, 2.1, 2);
  spill.name = 'memory-desk-light';
  spill.position.copy(deskBulb);
  root.add(spill);
  options.onStage?.('home-desk-ready');

  const cabinet = createGlassDisplayCabinet({
    loadExternalAssets: options.loadAssets,
  });
  cabinet.position.set(5.55, 0.033, -1.4);
  cabinet.rotation.y = -Math.PI / 2;
  root.add(cabinet);
  options.onStage?.('home-cabinet-ready');

  const kitchen = createKitchenBlock();
  kitchen.position.set(-4.22, 0.033, 5.02);
  kitchen.rotation.y = Math.PI;
  // 只开备菜区左段柜下灯，右段与窗玻璃继续保持低亮度。
  kitchen.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    if (o.name === 'kitchen-warm-cabinet-task-strip-left') return;
    for (const material of Array.isArray(o.material)
      ? o.material
      : [o.material]) {
      if (material instanceof THREE.MeshStandardMaterial)
        material.emissiveIntensity = 0;
    }
  });
  root.add(kitchen);
  // 地脚后沿已有25mm净空；柜身不后移穿入厚踢脚，高处用木石收口闭合墙缝。
  const kitchenStone = kitchen.children.find(child => child instanceof THREE.Mesh &&
    (child.material as THREE.Material).name === 'home-stone-surface') as THREE.Mesh;
  const kitchenScribe = new THREE.Mesh(new RoundedBoxGeometry(2.9, 0.035, 0.10, 3, 0.004),
    kitchenStone.material);
  kitchenScribe.name = 'kitchen-counter-wall-scribe';
  kitchenScribe.position.set(0, 0.8925, -0.35);
  kitchenScribe.castShadow = kitchenScribe.receiveShadow = true;
  kitchen.add(kitchenScribe);
  kitchen.userData.wallPlacement = { axis: 'z', edge: 5.44, side: 'max', gap: 0.02,
    surface: 'upper-front-wall', footClearance: 0.025 };
  const taskStrip = kitchen.getObjectByName(
    'kitchen-warm-cabinet-task-strip-left',
  ) as THREE.Mesh;
  taskStrip.geometry.computeBoundingBox();
  const taskStripBounds = taskStrip.geometry.boundingBox!;
  const kitchenTask = new THREE.SpotLight(
    '#ffd69b',
    0.45,
    2.1,
    1.15,
    0.85,
    2,
  );
  kitchenTask.name = 'kitchen-prep-task-light';
  taskStripBounds.getCenter(kitchenTask.position);
  kitchenTask.position.y = taskStripBounds.min.y;
  // 朝向真实砧板与近侧水槽之间，保留原灯条、强度、角度和范围。
  kitchenTask.target.position.set(-1.0, 0.918, 0.03);
  kitchenTask.castShadow = false;
  kitchenTask.userData.fixtureName = taskStrip.name;
  kitchen.add(kitchenTask, kitchenTask.target);

  options.onStage?.('home-kitchen-ready');
  const windowSeat = createModernLounge('window-reading-chair', .94, options.loadAssets !== false);
  windowSeat.position.set(-4.95, 0.033, -1.32);
  windowSeat.rotation.y = Math.PI / 2;
  root.add(windowSeat);
  placeAgainstSurface(root, windowSeat, 'x', -5.805, 'min', 0.025, 'upper-left-baseboard');
  const memoryNest = createModernArmchair('memory-floor-nest', .86, options.loadAssets !== false);
  memoryNest.position.set(2.1, 0.033, -1.75);
  memoryNest.rotation.y = Math.PI;
  root.add(memoryNest);
  const chaise = createModernLounge('lazy-chaise', 1.08, options.loadAssets !== false);
  chaise.position.set(3.0, 0.033, 1.25);
  chaise.rotation.y = Math.PI;
  root.add(chaise);
  const ottoman = createModernOttoman(options.loadAssets !== false, 'footrest');
  ottoman.position.set(3.0, .036, .35);
  const chaiseBounds = new THREE.Box3().setFromObject(chaise, true);
  const ottomanSize = new THREE.Box3().setFromObject(ottoman, true).getSize(new THREE.Vector3());
  ottoman.position.z = chaiseBounds.min.z - ottomanSize.z / 2 - .12;
  root.add(ottoman);
  ottoman.userData.supportSurface = { y: .036, name: 'upper-floor-boards' };
  chaise.userData.companionFurniture = ottoman.name;
  addFloorCushions(root);
  options.onStage?.('home-soft-seats-ready');
  // 软座自身含有局部底面偏移。量取实体底面后贴住 .033 米木地板，
  // 避免直接摆放根节点让无腿座椅和坐垫悬空 2.5–4.5 厘米。
  root.updateWorldMatrix(true, true);
  const inverseRoot = root.matrixWorld.clone().invert();
  for (const seat of [
    windowSeat,
    memoryNest,
    chaise,
    root.getObjectByName('floor-cushion-pair')!,
    root.getObjectByName('floor-pouf')!,
  ]) {
    const bottom = new THREE.Box3()
      .setFromObject(seat, true)
      .applyMatrix4(inverseRoot).min.y;
    seat.position.y += 0.036 - bottom;
    seat.userData.supportSurface = { y: 0.036, name: 'upper-floor-boards' };
  }

  // 左侧保留低玄关储物，右侧直到地下门的走道完全开放。
  const entry = new THREE.Group();
  entry.name = 'entry-left-storage';
  entry.userData.walkObstacle = true;
  entry.position.z = -0.3;
  const box = (
    name: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
  ) => {
    const mesh = new THREE.Mesh(
      new RoundedBoxGeometry(w, h, d, 3, Math.min(0.01, h / 4)),
      material,
    );
    mesh.name = name;
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    entry.add(mesh);
  };
  const front = new THREE.MeshStandardMaterial({
    color: '#91816c',
    roughness: 0.95,
  });
  box('entry-low-storage', 3.9, 0.75, 0.2, -3.35, 0.408, 3.5, front);
  box('entry-oak-cap', 3.95, 0.055, 0.28, -3.35, 0.81, 3.5, m.trim);
  box('entry-cabinet', 1.8, 0.68, 0.32, -3.6, 0.385, 3.73, m.paleWood);
  root.add(entry);
  root.userData.basementClearArea = {
    minX: 4.55,
    maxX: 5.85,
    minZ: 1.7,
    maxZ: 4.4,
  };
  root.userData.homeZones = {
    living: { center: [-2.6, -1], facing: 'hearth' },
    memoryDesk: {
      center: [2.1, -2.6],
      photoWall: [2.2, 2.17, -4.42],
      wallGap: 0.97,
    },
    display: { center: [5.55, -1.4], facing: '-X' },
    resting: { center: [3.0, 1.25] },
    entry: { centralPassageWidth: 2.7, z: 3.2 },
  };
  return {
    readyPromise: Promise.all([cabinet.ready, examReady, desktopReady, windowSeat.ready, chaise.ready, memoryNest.ready, ottoman.ready]),
  };
}
