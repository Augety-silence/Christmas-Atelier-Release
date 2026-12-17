import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { randomSource } from '../materials';
import { addDistantVillageSurfaces } from './DistantVillageSurfaces';
import { distantVillageWindowAtlas, addDistantWindowAtlasUV } from './DistantVillageWindows';
import { distantWindowJoinery, VILLAGE_WINDOW_PANES } from './DistantWindowJoinery';
import { distantDoorCanopy } from './DistantDoorCanopy';
import { installVillageSpatialBatches } from './VillageSpatialBatches';

type GroundHeight = (x: number, z: number) => number;
type Site = { x: number; z: number; width: number; depth: number; rotation: number };
// 小屋、长进深木屋、陡顶山屋：改变实体轮廓，屋体/基础/窗光仍保持三批次。
export const VILLAGE_PROFILES = [
  { name: 'low-timber-chalet', rise: .78, depth: .94 },
  { name: 'winter-cottage', rise: 1, depth: .72 },
  { name: 'steep-alpine-house', rise: 1.22, depth: .62 },
];
function overlaps(a: Site, b: Site) {
  const axes = [a, b].flatMap(site => [
    [Math.cos(site.rotation), -Math.sin(site.rotation)],
    [Math.sin(site.rotation), Math.cos(site.rotation)],
  ]);
  return axes.every(([x, z]) => {
    const extent = (site: Site) => 0.57 * (
      site.width * Math.abs(x * Math.cos(site.rotation) - z * Math.sin(site.rotation)) +
      site.depth * Math.abs(x * Math.sin(site.rotation) + z * Math.cos(site.rotation)));
    return Math.abs((a.x - b.x) * x + (a.z - b.z) * z) < extent(a) + extent(b) + 0.12;
  });
}
let bodyGeometry: THREE.BufferGeometry | undefined;
let footingGeometry: THREE.BufferGeometry | undefined;
let windowGeometry: THREE.PlaneGeometry | undefined;
let bodyMaterial: THREE.MeshBasicMaterial | undefined;
let windowMaterial: THREE.MeshBasicMaterial | undefined;

/** 远村薄雾同时作用于墙、雪顶、基础和窗芯，保留同一空气中的暖冷层次。 */
function matchVillageAtmosphere(material: THREE.MeshBasicMaterial, wallTint = false, tiledWindow = false, glassMap?: THREE.Texture) {
  const previousCompile = material.onBeforeCompile;
  const previousCacheKey = material.customProgramCacheKey.bind(material);
  material.fog = true;
  material.toneMapped = true;
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile.call(material, shader, renderer);
    if (tiledWindow) addDistantWindowAtlasUV(shader);
    if (wallTint) {
      addDistantVillageSurfaces(shader, glassMap);
      shader.vertexShader = 'attribute vec3 villageWallTint;\nattribute float villageRoofRise;\nattribute float villageDoorPart;\nattribute vec2 villageDoorScale;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>',
        '#include <color_vertex>\n#ifdef USE_COLOR\nif (villageSurface > 0.5 && villageSurface < 1.5) vColor.rgb *= villageWallTint;\n#endif');
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nif (villageDoorPart > 0.5) transformed.xy *= villageDoorScale;\nif (transformed.y > 0.6 && villageDoorPart < 0.5) transformed.y = 0.66 + (transformed.y - 0.66) * villageRoofRise;');
    }
    // 窗户不能绕过雾，屋体也不能消失后只剩灯片；共同使用0.7倍远景密度。
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_fragment>',
      THREE.ShaderChunk.fog_fragment.replace(
        'fogDensity * fogDensity', 'fogDensity * fogDensity * 0.49',
      ),
    );
  };
  material.customProgramCacheKey = () => `${previousCacheKey()}:village-matched-fog-0.7-v8:${wallTint}:${tiledWindow}`;
}

/** 远景烘焙明暗：实体木墙、积雪屋顶和烟囱共用一个批次。 */
function painted(geometry: THREE.BufferGeometry, hex: string, doorPart: boolean | number = false) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  const colors = new Float32Array(flat.attributes.position.count * 3);
  const base = new THREE.Color(hex), normal = flat.attributes.normal;
  const position = flat.attributes.position;
  const surfaces = new Float32Array(flat.attributes.position.count);
  for (let i = 0; i < normal.count; i++) {
    const shade = 0.75 + Math.max(0, normal.getY(i)) * 0.18 +
      Math.max(0, normal.getZ(i)) * 0.07;
    const triangle = i - i % 3;
    const centerY = (position.getY(triangle) + position.getY(triangle + 1) + position.getY(triangle + 2)) / 3;
    const board = Math.floor(centerY / .055);
    const timberShade = hex === '#655447' ? .88 + (Math.sin(board * 2.13) + 1) * .06 : 1;
    base.clone().multiplyScalar(shade * timberShade).toArray(colors, i * 3);
    surfaces[i] = hex === '#655447' ? 1 : hex === '#625e56' ? 2 : 0;
    if (hex === '#c4d1d1' && position.getY(i) < 1.1)
      surfaces[i] = normal.getY(i) > .1 ? 4 : 3;
  }
  flat.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  flat.setAttribute('villageSurface', new THREE.Float32BufferAttribute(surfaces, 1));
  flat.setAttribute('villageDoorPart', new THREE.Float32BufferAttribute(
    new Float32Array(normal.count).fill(Number(doorPart)), 1));
  flat.setAttribute('villageWindowJoinery', new THREE.Float32BufferAttribute(new Float32Array(normal.count), 1));
  return flat;
}

function geometry() {
  if (bodyGeometry) return bodyGeometry;
  const gable = new THREE.Shape();
  gable.moveTo(-0.5, 0); gable.lineTo(0.5, 0); gable.lineTo(0, 0.32); gable.closePath();
  const roof = new THREE.Shape();
  roof.moveTo(-0.57, 0.6152); roof.lineTo(0, 0.98); roof.lineTo(0.57, 0.6152);
  roof.lineTo(0.57, 0.6752); roof.lineTo(0, 1.04); roof.lineTo(-0.57, 0.6752); roof.closePath();
  const parts = [
    painted(new THREE.BoxGeometry(1, 0.66, 1, 1, 8, 1).translate(0, 0.33, 0), '#655447'),
    painted(new THREE.ExtrudeGeometry(gable, { depth: 1, bevelEnabled: false })
      .translate(0, 0.66, -0.5), '#655447'),
    painted(new THREE.ExtrudeGeometry(roof, { depth: 1.14, bevelEnabled: false })
      .translate(0, 0, -0.57), '#c4d1d1'),
    painted(new THREE.BoxGeometry(0.1, 0.42, 0.11).translate(-0.29, 1.04, 0.13), '#625e56'),
    painted(new THREE.BoxGeometry(0.15, 0.05, 0.16).translate(-0.29, 1.27, 0.13), '#c4d1d1'),
    painted(new THREE.BoxGeometry(0.15, 0.42, 0.012).translate(0, 0.21, 0.507), '#34372f', true),
  ];
  for (const x of [-.084, .084])
    parts.push(painted(new THREE.BoxGeometry(.018, .44, .026).translate(x, .22, .512), '#3b3d33', true));
  parts.push(painted(new THREE.BoxGeometry(.186, .022, .026).translate(0, .445, .512), '#3b3d33', true));
  for (const x of [-.4825, .4825]) for (const z of [-.4825, .4825])
    parts.push(painted(new THREE.BoxGeometry(.035, .65, .035).translate(x, .325, z), '#3b3d33'));
  for (const { geometry, tag } of distantWindowJoinery()) {
    const part = painted(geometry, tag > 10 ? '#26343e' : '#827460');
    part.getAttribute('villageWindowJoinery').array.fill(tag);
    if (tag > 10) part.getAttribute('villageSurface').array.fill(5 + (tag - 11) * .01);
    parts.push(part);
  }
  for (const { geometry, hex, tag } of distantDoorCanopy())
    parts.push(painted(geometry, hex, tag));
  bodyGeometry = mergeGeometries(parts)!;
  parts.forEach(part => part.dispose());
  bodyGeometry.computeBoundingBox();
  bodyGeometry.name = 'distant-village-solid-cabin';
  footingGeometry = painted(new THREE.BoxGeometry(1, 1, 1), '#686e67');
  const tints = new Float32Array(42 * 3), neutral = new Float32Array(42 * 3).fill(1);
  const palette = [[1, .88, .78], [.68, .85, .74], [1, .72, .64], [.86, .89, .88]];
  for (let i = 0; i < 42; i++) tints.set(palette[i % palette.length], i * 3);
  bodyGeometry.setAttribute('villageWallTint', new THREE.InstancedBufferAttribute(tints, 3));
  footingGeometry.setAttribute('villageWallTint', new THREE.InstancedBufferAttribute(neutral, 3));
  bodyGeometry.setAttribute('villageRoofRise', new THREE.InstancedBufferAttribute(
    Float32Array.from({ length: 42 }, (_, i) => VILLAGE_PROFILES[i % 3].rise), 1));
  footingGeometry.setAttribute('villageRoofRise', new THREE.InstancedBufferAttribute(new Float32Array(42).fill(1), 1));
  bodyGeometry.setAttribute('villageDoorScale', new THREE.InstancedBufferAttribute(new Float32Array(42 * 2), 2));
  footingGeometry.setAttribute('villageDoorScale', new THREE.InstancedBufferAttribute(new Float32Array(42 * 2).fill(1), 2));
  // GPU抬高的屋脊和烟囱也计入剔除范围；不会让陡屋顶在画面边缘消失。
  bodyGeometry.boundingBox!.max.y = .66 + (bodyGeometry.boundingBox!.max.y - .66) * 1.22;
  bodyGeometry.boundingSphere = new THREE.Sphere();
  bodyGeometry.boundingBox!.getBoundingSphere(bodyGeometry.boundingSphere);
  windowGeometry = new THREE.PlaneGeometry(1, 1);
  windowGeometry.setAttribute('villageWindowTile', new THREE.InstancedBufferAttribute(
    Float32Array.from({ length: 210 }, (_, i) => i % 4), 1));
  return bodyGeometry;
}

function materials() {
  if (bodyMaterial) return;
  const texture = distantVillageWindowAtlas();
  bodyMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true });
  matchVillageAtmosphere(bodyMaterial, true, false, texture);
  windowMaterial = new THREE.MeshBasicMaterial({ map: texture });
  matchVillageAtmosphere(windowMaterial, false, true);
}

/** 42户、12方位；屋体、石基和暖窗分别实例化，不使用透明屋影。 */
export function createDistantVillage(groundHeight: GroundHeight) {
  geometry(); materials();
  const random = randomSource(74093);
  const counts = [3, 4, 2, 5, 3, 4, 2, 4, 3, 5, 3, 4];
  const count = counts.reduce((sum, value) => sum + value, 0);
  const root = new THREE.Group();
  root.name = 'distant-village';
  root.userData.cameraObstacle = false;
  root.userData.sectorCount = counts.length;
  root.userData.houseCount = count;
  const bodies = new THREE.InstancedMesh(bodyGeometry!, bodyMaterial!, count);
  bodies.name = 'distant-village-solid-houses';
  const footings = new THREE.InstancedMesh(footingGeometry!, bodyMaterial!, count);
  footings.name = 'distant-village-stone-footings';
  const windows = new THREE.InstancedMesh(windowGeometry!, windowMaterial!, count * 5);
  windows.name = 'distant-village-warm-windows';
  root.add(bodies, footings, windows);
  const house = new THREE.Object3D(), part = new THREE.Object3D();
  const sites: Site[] = [];
  const houseSectors: number[] = [], windowOwners: number[] = [];
  let next = 0, nextWindow = 0;
  counts.forEach((sectorCount, sector) => {
    const center = -Math.PI / 2 + sector * Math.PI / 6;
    for (let i = 0; i < sectorCount; i++) {
      houseSectors.push(sector);
      const profile = VILLAGE_PROFILES[next % VILLAGE_PROFILES.length];
      const slot = center + (i / (sectorCount - 1) - 0.5) * 0.36;
      let angle = slot + (random() - 0.5) * 0.025;
      let radius = 46 + random() * 26;
      // 北侧留在原山脉前缘，避免山体挡住窗光。
      if (Math.sin(angle) < -0.45)
        radius = Math.min(radius, (31.2 + random()) / -Math.sin(angle));
      let width = (radius < 40 ? 2.35 : 3.1) + random() * (radius < 40 ? 0.55 : 1.4);
      const height = 2.95 + random() * 1.5;
      let site: Site = { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius,
        width, depth: width * profile.depth, rotation: -angle - Math.PI / 2 };
      // 实体屋顶有真实占地，不能沿用平面图标互相重叠的摆位。
      for (let attempt = 0; sites.some(other => overlaps(site, other)) && attempt < 96; attempt++) {
        angle = slot + (random() - 0.5) * 0.07;
        radius = 46 + random() * 26;
        if (Math.sin(angle) < -0.45)
          radius = Math.min(radius, (31.2 + random()) / -Math.sin(angle));
        if (radius < 40) width = Math.min(width, 2.9);
        if (attempt > 31 && attempt % 16 === 0) width *= 0.95;
        site = { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius,
          width, depth: width * profile.depth, rotation: -angle - Math.PI / 2 };
      }
      sites.push(site);
      const { x, z, depth } = site;
      house.rotation.set(0, -angle - Math.PI / 2, 0);
      house.scale.set(width, height, depth);
      house.position.set(x, 0, z); house.updateMatrix();
      const ground: number[] = [];
      for (let row = 0; row <= 8; row++) for (let column = 0; column <= 8; column++) {
        const u = -0.5 + column / 8, v = -0.5 + row / 8;
        const point = new THREE.Vector3(u, 0, v).applyMatrix4(house.matrix);
        ground.push(groundHeight(point.x, point.z));
      }
      const low = Math.min(...ground), high = Math.max(...ground);
      house.position.y = high + 0.06; house.updateMatrix();
      bodies.setMatrixAt(next, house.matrix);
      // 门与门框使用真实米制尺寸，不再随整栋小屋缩成一米高的模型门。
      const doorWidth = THREE.MathUtils.clamp(width * .24, .64, .90);
      const doorHeight = Math.min(1.9, (height * .66 - .03) * .42 / .456);
      bodyGeometry!.getAttribute('villageDoorScale').setXY(next,
        doorWidth / (.15 * width), doorHeight / (.42 * height));
      const tone = 0.82 + random() * 0.18;
      bodies.setColorAt(next, new THREE.Color().setRGB(tone, tone * 0.97, tone * 0.93));
      const baseHeight = high + 0.06 - (low - 0.08);
      part.position.set(x, low - 0.08 + baseHeight / 2, z);
      part.rotation.copy(house.rotation); part.scale.set(width, baseHeight, depth); part.updateMatrix();
      footings.setMatrixAt(next, part.matrix);
      // 各户窗数和明暗变化；光有真实外墙承托，侧面观察仍有厚度。
      const panes = VILLAGE_WINDOW_PANES;
      panes.forEach((pane, index) => {
        if ((next % 4 === 1 && index === 1) || (next % 3 === 0 && index === 4)) return;
        const y = pane.y > .66 ? .66 + (pane.y - .66) * profile.rise : pane.y;
        part.position.set(pane.x, y, pane.z);
        part.rotation.set(0, pane.turn, 0); part.scale.set(pane.w, pane.h * (pane.y > .66 ? profile.rise : 1), 1); part.updateMatrix();
        windows.setMatrixAt(nextWindow, new THREE.Matrix4().multiplyMatrices(house.matrix, part.matrix));
        const warmth = 0.62 + random() * 0.28;
        windowOwners.push(next);
        windows.setColorAt(nextWindow++, new THREE.Color().setRGB(warmth, warmth * 0.93, warmth * 0.81));
      });
      next++;
    }
  });
  windows.count = nextWindow;
  bodyGeometry!.getAttribute('villageDoorScale').needsUpdate = true;
  root.userData.profiles = VILLAGE_PROFILES.map(profile => profile.name);
  for (const mesh of [bodies, footings, windows]) {
    mesh.userData.cameraObstacle = false;
    mesh.castShadow = false; mesh.receiveShadow = false;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
  installVillageSpatialBatches(root, [bodies, footings, windows], houseSectors, windowOwners);
  return root;
}
