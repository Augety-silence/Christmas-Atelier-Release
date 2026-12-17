import * as THREE from 'three';
import { surfaceTexture } from '../materials';
import { createDistantVillage } from './DistantVillage';
import { applyNeighbourSnowSurface } from './NeighbourSnowSurface';
import { refineNeighbourApproachGeometry } from './NeighbourApproach';
import { createExteriorWindowSurface } from './WindowSurfaces';
import { timberTexture, timberMicroSurface } from '../chalet';
import { addNeighbourCraft } from './NeighbourCraft';
import { neighbourSnowRoof } from './NeighbourSnowRoof';
import { addNeighbourWindowDepth } from './NeighbourWindowDepth';
import { addNeighbourEntryCanopy } from './NeighbourEntryCanopy';
import { addNeighbourMasonry } from './NeighbourMasonry';
import { addNeighbourChimneyMouth } from './NeighbourChimney';
import { addNeighbourSmoke } from './NeighbourSmoke';
import { addNeighbourDoorEvergreen } from './NeighbourDoorEvergreen';
import { neighbourDoorGeometry } from './NeighbourDoorJoinery';
import { addNeighbourStringLights } from './NeighbourStringLights';
import { addNeighbourDormer } from './NeighbourDormer';
import { installCloudNeighbourModels } from './CloudNeighbourModels';
import { roofCollisionBounds } from './RoofCollisionBounds';

type GroundHeight = (x: number, z: number) => number;

export const NEIGHBOUR_HOMES = [
  { x: -21, z: -24, rotation: 0.14, scale: 0.96, lit: [-1.18, 1.18] },
  { x: 22.5, z: -26, rotation: -0.34, scale: 1.06, lit: [-1.18] },
  { x: 31.5, z: -12.5, rotation: -0.58, scale: 0.84, lit: [1.18] },
];

/** 远景只用实体窗光和静态几何，避免给整个雪原增加实时灯。 */
export function createNeighbourhood(groundHeight: GroundHeight, snow: THREE.MeshStandardMaterial) {
  const root = new THREE.Group() as THREE.Group & { update: (time: number) => void };
  root.name = 'winter-neighbourhood';
  // 复用主屋板材；补偿纹理的底色，使原暗木色仍保持同一明度范围。
  const timberColor = new THREE.Color('#58483c'), timberBase = new THREE.Color('#b29b7e');
  timberColor.setRGB(timberColor.r / timberBase.r, timberColor.g / timberBase.g, timberColor.b / timberBase.b);
  const timber = new THREE.MeshStandardMaterial({ color: timberColor, roughness: 0.95,
    map: timberTexture(), bumpMap: timberMicroSurface(), roughnessMap: timberMicroSurface(), bumpScale: .0007 });
  const trim = new THREE.MeshStandardMaterial({ color: '#383b32', roughness: 0.9 });
  const palettes = [
    { name: 'warm-walnut', wood: '#58483c', trim: '#383b32' },
    { name: 'weathered-sage', wood: '#596155', trim: '#3c463c' },
    { name: 'red-pine', wood: '#755447', trim: '#42362f' },
  ];
  const woodMaterials = palettes.map((palette, i) => {
    if (!i) return timber;
    const material = timber.clone(), color = new THREE.Color(palette.wood);
    material.color.setRGB(color.r / timberBase.r, color.g / timberBase.g, color.b / timberBase.b);
    return material;
  });
  const trimMaterials = palettes.map((palette, i) => i ? new THREE.MeshStandardMaterial({
    color: palette.trim, roughness: .9,
  }) : trim);
  const metal = new THREE.MeshStandardMaterial({ color: '#8b7750', metalness: .7, roughness: .46 });
  const pine = new THREE.MeshStandardMaterial({ color: '#344a35', roughness: 1 });
  const brick = new THREE.MeshStandardMaterial({ color: '#68655a', roughness: 1 });
  addNeighbourMasonry(brick);
  const windowMap = createExteriorWindowSurface().map;
  const warmWindow = new THREE.MeshStandardMaterial({
    map: windowMap, emissiveMap: windowMap,
    color: '#ffe3a7', emissive: '#ffc66e', emissiveIntensity: 1.9, roughness: 0.78,
  });
  const softWindow = new THREE.MeshStandardMaterial({
    map: windowMap, emissiveMap: windowMap,
    color: '#f3d1a3', emissive: '#ffbd75', emissiveIntensity: 1.05, roughness: 0.8,
  });
  // 灯芯只有暖玻璃；帘幕贴图继续留给窗户，三户共享一件无贴图材质。
  const lanternGlass = new THREE.MeshStandardMaterial({
    name: 'neighbour-lantern-amber-glass', color: '#f6d4a2', emissive: '#ffbb72',
    emissiveIntensity: .72, roughness: .56,
  });
  // 未点灯的窗也保留玻璃与帘后暗部，不能沿用外墙木板。
  const darkWindow = new THREE.MeshStandardMaterial({
    map: windowMap, color: '#495768', roughness: .66, envMapIntensity: .2,
    emissiveIntensity: 0,
  });
  darkWindow.name = 'neighbour-dark-window';
  addNeighbourWindowDepth(warmWindow);
  addNeighbourWindowDepth(softWindow);
  addNeighbourWindowDepth(darkWindow);
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const doorBox = neighbourDoorGeometry(unitBox);
  const wallBox = unitBox.clone();
  const fitBoards = (geometry: THREE.BufferGeometry, width: number, height: number, depth: number, lift: number) => {
    const p = geometry.attributes.position, n = geometry.attributes.normal, uv = geometry.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i,
      (Math.abs(n.getX(i)) > .5 ? p.getZ(i) * depth : p.getX(i) * width) / 3.2,
      (p.getY(i) * height + lift - .46) / 3.68);
  };
  fitBoards(wallBox, 4.16, 2.42, 4.2, 1.46);
  const roofProfile = new THREE.Shape();
  roofProfile.moveTo(-2.38, 2.45);
  roofProfile.lineTo(0, 3.85);
  roofProfile.lineTo(2.38, 2.45);
  roofProfile.lineTo(2.38, 2.6);
  roofProfile.lineTo(0, 4);
  roofProfile.lineTo(-2.38, 2.6);
  roofProfile.closePath();
  const roofGeometry = new THREE.ExtrudeGeometry(roofProfile, { depth: 4.95, bevelEnabled: false });
  roofGeometry.translate(0, 0, -2.475);
  const gable = new THREE.Shape();
  gable.moveTo(-2.08, 0); gable.lineTo(2.08, 0); gable.lineTo(0, 1.22); gable.closePath();
  const gableGeometry = new THREE.ExtrudeGeometry(gable, { depth: 0.08, bevelEnabled: false });
  fitBoards(gableGeometry, 1, 1, 1, 2.67);

  function box(parent: THREE.Group, name: string, material: THREE.Material,
    size: [number, number, number], position: [number, number, number]) {
    const mesh = new THREE.Mesh(name === 'timber-house' ? wallBox : name === 'front-door' ? doorBox : unitBox, material);
    mesh.name = name;
    mesh.scale.set(...size);
    mesh.position.set(...position);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  const homes = NEIGHBOUR_HOMES;
  homes.forEach((home, index) => {
    const houseTimber = woodMaterials[index], houseTrim = trimMaterials[index];
    const cabin = new THREE.Group();
    cabin.name = `neighbour-house-${index + 1}`;
    cabin.userData.craftPalette = palettes[index].name;
    cabin.rotation.y = home.rotation;
    cabin.scale.setScalar(home.scale);
    const cosine = Math.cos(home.rotation), sine = Math.sin(home.rotation);
    const sampleHeight = (x: number, z: number) => groundHeight(
      home.x + home.scale * (x * cosine + z * sine),
      home.z + home.scale * (-x * sine + z * cosine),
    );
    const siteHeights: number[] = [];
    for (let row = 0; row <= 8; row++)
      for (let column = 0; column <= 8; column++)
        siteHeights.push(sampleHeight(-2.11 + column * 4.22 / 8, -2.125 + row * 4.875 / 8));
    const low = Math.min(...siteHeights), high = Math.max(...siteHeights);
    // 木墙基底固定在地形最高点以上，石基础向下伸至全覆盖区域最低点以下。
    cabin.position.set(home.x, high + 0.065 - 0.25 * home.scale, home.z);
    const foundationBottom = (low - 0.08 - cabin.position.y) / home.scale;
    const foundationHeight = 0.25 - foundationBottom;
    box(cabin, 'stone-footing', brick, [4.22, foundationHeight, 4.25],
      [0, foundationBottom + foundationHeight / 2, 0]);
    cabin.userData.foundationGroundRange = [low, high];
    box(cabin, 'timber-house', houseTimber, [4.16, 2.42, 4.2], [0, 1.46, 0]);
    for (const z of [-2.14, 2.1]) {
      const face = new THREE.Mesh(gableGeometry, houseTimber);
      face.position.set(0, 2.67, z);
      cabin.add(face);
    }
    const roof = new THREE.Mesh(roofGeometry, houseTrim);
    roof.name = 'neighbour-roof';
    roof.userData.cameraCollisionBoxes = roofCollisionBounds(roofGeometry);
    cabin.add(roof);
    const roofSnow = new THREE.Mesh(neighbourSnowRoof(), snow);
    roofSnow.name = 'neighbour-roof-snow';
    roofSnow.userData.cameraCollisionBoxes = roofCollisionBounds(roofSnow.geometry);
    cabin.add(roofSnow);
    box(cabin, 'chimney', brick, [0.45, 1.49, 0.48], [-1.2, 3.48, -0.5]);
    addNeighbourChimneyMouth(cabin, brick, houseTrim, snow);
    box(cabin, 'front-door', houseTimber, [0.69, 1.9, 0.045], [0, 1.2, 2.13]);
    const stepHeights = [-0.61, 0, 0.61].flatMap(x =>
      [2.03, 2.39, 2.75].map(z => sampleHeight(x, z)));
    const stepBottom = (Math.min(...stepHeights) - 0.08 - cabin.position.y) / home.scale;
    const stepHeight = 0.25 - stepBottom;
    box(cabin, 'doorstep', brick, [1.22, stepHeight, 0.72], [0, stepBottom + stepHeight / 2, 2.39]);
    for (const x of [-1.18, 1.18]) {
      const lit = home.lit.includes(x);
      box(cabin, 'window-frame', houseTrim, [1.06, 1.14, 0.07], [x, 1.61, 2.15]);
      box(cabin, lit ? 'lit-window' : 'unlit-window', lit ? warmWindow : darkWindow,
        [0.88, 0.95, 0.025], [x, 1.62, 2.197]);
      box(cabin, 'window-mullion', trim, [0.047, 0.96, 0.025], [x, 1.62, 2.218]);
      box(cabin, 'window-crossbar', trim, [0.88, 0.047, 0.026], [x, 1.61, 2.219]);
      box(cabin, 'snowy-window-sill', snow, [1.15, 0.073, 0.25], [x, 1.09, 2.23]);
    }
    box(cabin, 'attic-window-frame', trim, [0.5, 0.54, 0.04], [0, 3.12, 2.205]);
    box(cabin, 'attic-window', softWindow, [0.36, 0.39, 0.018], [0, 3.12, 2.237]);
    // 侧窗使不同观察角度仍能读到有人居住的暖光。
    box(cabin, 'side-window-frame', trim, [0.055, 1.05, 0.97], [-2.1, 1.6, 0.75]);
    box(cabin, 'side-lit-window', softWindow, [0.022, 0.88, 0.8], [-2.139, 1.61, 0.75]);
    addNeighbourCraft(cabin, index, unitBox, { timber: houseTimber, trim: houseTrim,
      seam: trim, metal, pine, snow, window: softWindow, lantern: lanternGlass });
    if (index === 1) addNeighbourEntryCanopy(cabin, unitBox, houseTrim, snow);
    if (index === 2) addNeighbourDormer(cabin, unitBox, { timber: houseTimber, trim: houseTrim, snow, window: softWindow });
    root.add(cabin);
  });

  // 被走过的窄雪路顺着地形起伏，接近主木屋时保留入口净空。
  const route = new THREE.CatmullRomCurve3([
    new THREE.Vector3(7.8, 0, -0.7), new THREE.Vector3(11.7, 0, -3.8),
    new THREE.Vector3(14.8, 0, -9.5), new THREE.Vector3(18.4, 0, -16.6),
    new THREE.Vector3(21.3, 0, -22.3),
  ]);
  const pathPositions: number[] = [], pathUv: number[] = [], pathIndices: number[] = [];
  const samples = 64;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples, point = route.getPoint(t), tangent = route.getTangent(t);
    const normal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
    const halfWidth = 0.34 + Math.sin(t * Math.PI) * 0.14;
    for (const side of [-1, 1]) {
      const x = point.x + normal.x * halfWidth * side, z = point.z + normal.z * halfWidth * side;
      pathPositions.push(x, groundHeight(x, z) + 0.027, z);
      pathUv.push(side === -1 ? 0 : 1, t * 18);
    }
    if (i < samples) {
      const a = i * 2;
      pathIndices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const pathGeometry = new THREE.BufferGeometry();
  pathGeometry.setAttribute('position', new THREE.Float32BufferAttribute(pathPositions, 3));
  pathGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(pathUv, 2));
  pathGeometry.setIndex(pathIndices);
  refineNeighbourApproachGeometry(pathGeometry, groundHeight);
  pathGeometry.computeVertexNormals();
  const pathMaterial = new THREE.MeshStandardMaterial({
    color: '#c6d4d8', map: surfaceTexture('snow'), roughness: 1, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const path = new THREE.Mesh(pathGeometry, pathMaterial);
  path.name = 'neighbour-snow-footpath'; path.receiveShadow = true;
  path.userData.cameraObstacle = false;
  applyNeighbourSnowSurface(path, snow);
  root.add(path);
  root.add(createDistantVillage(groundHeight));
  root.userData.neighbourCount = homes.length;
  root.userData.addedRealtimeLights = 0;
  addNeighbourDoorEvergreen(root, pine);
  addNeighbourStringLights(root);
  root.update = addNeighbourSmoke(root).update;
  installCloudNeighbourModels(root);
  return root;
}
