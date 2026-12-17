import * as THREE from 'three';
import { addNeighbourTimberDetails, LOG_LAYER_STEP } from './NeighbourSplitFirewood';
import { addNeighbourWindowSillParts } from './NeighbourWindowSill';
import { addNeighbourRoofDrainParts } from './NeighbourRoofDrain';
import { addNeighbourChimneyFlashing } from './NeighbourChimneyFlashing';
import { addNeighbourPostboxParts } from './NeighbourPostbox';
import { addNeighbourDoorJoineryParts } from './NeighbourDoorJoinery';
import { neighbourPlanterSprig, addNeighbourPlanterSoilParts } from './NeighbourPlanter';
import { addNeighbourEaveRaftersParts } from './NeighbourEaveRafters';
import { addNeighbourShutterParts } from './NeighbourShutters';
import { addNeighbourLanternParts } from './NeighbourLantern';
import { addNeighbourStringLightParts } from './NeighbourStringLights';

type Size = [number, number, number];
type Part = { size: Size; position: Size; angle?: number; pitch?: number };

/** 近邻的木构与生活细节。每种材质只提交一批，远村仍保持原来的三批。 */
export function addNeighbourCraft(
  cabin: THREE.Group, index: number, geometry: THREE.BoxGeometry,
  materials: { timber: THREE.Material; trim: THREE.Material; seam: THREE.Material;
    metal: THREE.Material; pine: THREE.Material; snow: THREE.Material; window: THREE.Material; lantern: THREE.Material },
) {
  const root = new THREE.Group(); root.name = 'neighbour-crafted-details'; cabin.add(root);
  // 墙、屋顶与石基已有实体碰撞；贴在它们表面的细件不逐段加入相机扫掠。
  root.userData.cameraObstacle = false;
  const parts: Record<'seam' | 'trim' | 'timber' | 'metal' | 'pine' | 'snow' | 'window', Part[]> = {
    seam: [], trim: [], timber: [], metal: [], pine: [], snow: [], window: [],
  };
  const add = (kind: keyof typeof parts, size: Size, position: Size, angle = 0) =>
    parts[kind].push({ size, position, angle });

  // 浅接缝贴在墙外；门窗覆盖范围留空，不能用整条黑线横穿玻璃。
  for (let y = .46; y < 2.58; y += .23) {
    const openings: [number, number][] = [];
    if (y < 2.18) openings.push([-.39, .39]);
    if (y > 1.02 && y < 2.21)
      openings.push([-1.76, -.60], [.60, 1.76]);
    openings.sort((a, b) => a[0] - b[0]);
    let left = -2.04;
    for (const [from, to] of [...openings, [2.04, 2.04]] as [number, number][]) {
      if (from > left + .02) add('seam', [from - left, .013, .012], [(left + from) / 2, y, 2.106]);
      left = Math.max(left, to);
    }
    add('seam', [4.08, .013, .012], [0, y, -2.106]);
    for (const sign of [-1, 1]) {
      const opening = sign < 0 ? [.24, 1.26] : [-1.02, .02];
      if (y > 1.04 && y < 2.17) {
        for (const [start, end] of [[-2.04, opening[0]], [opening[1], 2.04]])
          add('seam', [.012, .013, end - start], [sign * 2.086, y, (start + end) / 2]);
      } else add('seam', [.012, .013, 4.08], [sign * 2.086, y, 0]);
    }
  }
  const boardSegments = parts.seam.length;
  for (const x of [-2.075, 2.075]) for (const z of [-2.105, 2.105])
    add('trim', [.12, 2.47, .12], [x, 1.475, z]);
  for (const z of [-2.492, 2.492]) for (const sign of [-1, 1]) {
    const start = new THREE.Vector3(0, 3.86, z), end = new THREE.Vector3(sign * 2.38, 2.46, z);
    add('trim', [start.distanceTo(end), .087, .095],
      start.clone().add(end).multiplyScalar(.5).toArray() as Size,
      Math.atan2(end.y - start.y, end.x - start.x));
  }
  for (const x of [-2.12, 2.12]) add('trim', [.105, .095, 4.76], [x, 2.51, 0]);

  for (const x of [-1.18, 1.18]) {
    for (const sign of [-1, 1]) add('trim', [.082, 1.18, .115], [x + sign * .505, 1.61, 2.222]);
    for (const y of [1.035, 2.185]) add('trim', [1.11, .079, .115], [x, y, 2.222]);
  }
  const shutters = addNeighbourShutterParts(parts.timber, parts.trim, parts.metal, index);
  // 右侧暖窗位于木墙外面；窗套、十字窗棂与前窗使用同样的厚度。
  const pane = new THREE.Mesh(geometry, materials.window);
  pane.name = 'neighbour-right-lit-window'; pane.scale.set(.025, .91, .87);
  pane.position.set(2.148, 1.61, -.5); root.add(pane);
  for (const z of [-1.01, .01]) add('trim', [.12, 1.13, .075], [2.115, 1.61, z]);
  for (const y of [1.075, 2.145]) add('trim', [.12, .075, 1.09], [2.115, y, -.5]);
  add('trim', [.035, .91, .045], [2.175, 1.61, -.5]);
  add('trim', [.035, .045, .87], [2.175, 1.61, -.5]);
  add('snow', [.25, .055, 1.15], [2.19, 1.108, -.5]);

  for (const x of [-.399, .399]) add('trim', [.087, 1.94, .09], [x, 1.2, 2.167]);
  add('trim', [.89, .085, .11], [0, 2.2, 2.165]);
  add('metal', [.025, .095, .023], [.238, 1.19, 2.17]);
  add('metal', [.086, .019, .035], [.204, 1.21, 2.184]);
  add('metal', [.024, .039, .014], [.238, 1.105, 2.177]);
  for (const y of [.61, 1.93]) add('metal', [.047, .075, .018], [-.331, y, 2.166]);
  // 门楣薄雨棚与小花箱由实体木构承托，常青枝保留冬季的生活感。
  if (index !== 1) {
    add('timber', [1.05, .075, .47], [0, 2.295, 2.32]);
    add('snow', [1.06, .06, .48], [0, 2.3625, 2.32]);
    for (const x of [-.35, .35]) add('trim', [.07, .21, .24], [x, 2.163, 2.242]);
  }
  const planterX = index === 1 ? -1.18 : 1.18;
  add('timber', [.94, .035, .235], [planterX, .885, 2.325]);
  add('timber', [.94, .17, .035], [planterX, .975, 2.425]);
  for (const sign of [-1, 1]) {
    add('timber', [.035, .17, .235], [planterX + sign * .4525, .975, 2.325]);
    add('trim', [.04, .22, .14], [planterX + sign * .31, .82, 2.192]);
  }
  for (let i = 0; i < 9; i++) {
    const x = planterX - .39 + i * .097 + Math.sin(i * 2.73 + index) * .007;
    const height = .18 + Math.sin(i * 1.93 + index) * .025;
    add('pine', [.17, height, .24], [x, 1.041 + .5 * height, 2.39], Math.sin(i * 1.7 + index) * .14);
  }
  add('snow', [.9, .025, .04], [planterX, 1.0725, 2.422]);
  const planter = addNeighbourPlanterSoilParts(parts.seam, planterX);

  // 劈柴托盘落在石基顶面，层间接触；每户和花箱相对布置，门前保留净空。
  const rackX = -planterX;
  for (const side of [-1, 1]) {
    add('trim', [.055, .43, .27], [rackX + side * .44, .465, 2.255]);
    add('trim', [.1, .08, .28], [rackX + side * .36, .29, 2.255]);
  }
  add('timber', [.91, .032, .26], [rackX, .346, 2.255]);
  add('snow', [.5, .022, .25], [rackX, .399 + 2 * LOG_LAYER_STEP + .037 + .011, 2.267]);
  add('timber', [.48, .014, .38], [0, .257, 2.41]);

  // 门灯有背板与挑架支承；灯芯是实体暖玻璃，保持零新增实时灯。
  const lampX = index === 1 ? -.54 : .54;
  add('window', [.087, .135, .088], [lampX, 1.744, 2.30]);
  const lanternHousing = addNeighbourLanternParts(parts.metal, index);

  const windowSillSupport = addNeighbourWindowSillParts(parts.trim, index);
  const roofDrain = addNeighbourRoofDrainParts(parts.metal);
  const chimneyFlashing = addNeighbourChimneyFlashing(root, materials.metal);
  const postbox = addNeighbourPostboxParts(parts.metal, parts.seam);
  const doorJoinery = addNeighbourDoorJoineryParts(parts.trim);
  const eaveRafters = addNeighbourEaveRaftersParts(parts.trim);
  const stringLights = addNeighbourStringLightParts(parts.trim, parts.metal, index);
  const dummy = new THREE.Object3D();
  addNeighbourTimberDetails(root, geometry, materials.timber, parts.timber, rackX);
  for (const kind of Object.keys(parts) as (keyof typeof parts)[]) {
    if (kind === 'timber') continue;
    const entries = parts[kind];
    const batch = new THREE.InstancedMesh(kind === 'pine' ? neighbourPlanterSprig() : geometry,
      kind === 'window' ? materials.lantern : materials[kind], entries.length);
    batch.name = `neighbour-${kind}-details`;
    entries.forEach((part, i) => {
      dummy.position.set(...part.position); dummy.scale.set(...part.size);
      dummy.rotation.set(part.pitch || 0, 0, part.angle || 0); dummy.updateMatrix(); batch.setMatrixAt(i, dummy.matrix);
      if (kind === 'pine') {
        const tint = new THREE.Color(['#58755a', '#637c59', '#526e55'][index]);
        const base = (materials.pine as THREE.MeshStandardMaterial).color;
        tint.setRGB(tint.r / base.r, tint.g / base.g, tint.b / base.b);
        batch.setColorAt(i, tint.multiplyScalar(.96 + Math.sin(i * 2.43) * .04));
      }
    });
    batch.receiveShadow = true;
    root.add(batch);
  }
  Object.assign(root.userData, { boardSegments, cornerPosts: 4, fasciaBeams: 4, doorHardware: 5,
    splitFirewood: 9, firewoodRackX: rackX, supportedEntryLantern: true, lanternHousing, windowSillSupport, roofDrain, chimneyFlashing, postbox, doorJoinery, planter, eaveRafters, shutters, stringLights, realtimeLights: 0 });
  return root;
}
