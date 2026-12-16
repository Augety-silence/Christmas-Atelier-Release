import * as THREE from 'three';
import { createCabinDoor } from './CabinDoor';
import { addChaletJoinery } from './chaletJoinery';
import { sampleSmokeWindTrajectory } from './exterior/SmokeWindTrajectory';
import { createSmokeWispTexture, sampleSmokeWispShape } from './exterior/SmokeWispsCandidate';
import { mineralSurface, randomSource } from './materials';
import { addPorchDetails } from './exterior/PorchDetails';
import { createExteriorWindowSurface, softenExteriorDoorWindow } from './exterior/WindowSurfaces';

let timberAlbedo: THREE.CanvasTexture | undefined;
let timberRelief: THREE.DataTexture | undefined;

export function timberTexture() {
  if (timberAlbedo) return timberAlbedo;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('木屋纹理生成失败');
  const rand = randomSource(1787);
  ctx.fillStyle = '#b29b7e';
  ctx.fillRect(0, 0, 1024, 1024);
  for (let line = 0; line < 1200; line++) {
    const y = rand() * 1024;
    ctx.strokeStyle = `rgba(52,35,21,${rand() * 0.18})`;
    ctx.lineWidth = 0.5 + rand() * 1.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(260, y + rand() * 22, 760, y - rand() * 18, 1024, y);
    ctx.stroke();
  }
  for (let y = 0; y < 1024; y += 128) {
    ctx.fillStyle = '#584538';
    ctx.fillRect(0, y, 1024, 3);
    ctx.fillStyle = '#d0bda3';
    ctx.fillRect(0, y + 4, 1024, 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'chalet-timber-albedo';
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  texture.anisotropy = 4;
  timberAlbedo = texture;
  return texture;
}

/** 外墙细纤维与板缝颜色独立，微起伏不会把深色板缝变成凿槽。 */
export function timberMicroSurface() {
  if (timberRelief) return timberRelief;
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  const rand = randomSource(1787);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * Math.PI * 2, v = y / size * Math.PI * 2;
    const fiber = Math.sin(v * 43 + Math.sin(u * 3) * .7);
    const pores = Math.sin(v * 91 + Math.sin(u * 5) * .4);
    const noise = rand() - .5;
    const index = (y * size + x) * 4;
    pixels[index] = Math.round(128 + fiber * 12 + pores * 5 + noise * 4);
    pixels[index + 1] = Math.round(235 + fiber * 4 + noise * 3);
    pixels[index + 2] = 128;
    pixels[index + 3] = 255;
  }
  timberRelief = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  timberRelief.name = 'chalet-timber-linear-micro-surface';
  timberRelief.colorSpace = THREE.NoColorSpace;
  timberRelief.wrapS = timberRelief.wrapT = THREE.RepeatWrapping;
  timberRelief.repeat.set(2, 2);
  timberRelief.magFilter = THREE.LinearFilter;
  timberRelief.minFilter = THREE.LinearMipmapLinearFilter;
  timberRelief.generateMipmaps = true;
  timberRelief.anisotropy = 4;
  timberRelief.needsUpdate = true;
  return timberRelief;
}

function stoneMaterial() {
  return mineralSurface('#787b76', 'stone');
}

/** 外墙与山墙按同一木屋坐标排板；门窗之间的小墙片不会重新铺满整张纹理。 */
function fitWallTexture(geometry: THREE.BufferGeometry, offset: THREE.Vector3) {
  const p = geometry.attributes.position, n = geometry.attributes.normal, uv = geometry.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + offset.x, y = p.getY(i) + offset.y, z = p.getZ(i) + offset.z;
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
    // 纹理重复2次，纵向2.56米包含16道板缝，板高约16厘米。
    uv.setXY(i, (nx > ny && nx > nz ? z : x) / 3.2, (ny > nx && ny > nz ? z : y) / 2.56);
  }
  uv.needsUpdate = true;
}

function roofGeometry(snow: boolean) {
  const profile = new THREE.Shape();
  const lift = snow ? 0.09 : 0;
  const thickness = snow ? 0.08 : 0.12;
  const eave = 4.55 - 3.05 * (1.5 / 2.55);
  profile.moveTo(-3.05, eave + lift);
  profile.lineTo(0, 4.55 + lift);
  profile.lineTo(3.05, eave + lift);
  profile.lineTo(3.05, eave + lift + thickness);
  profile.lineTo(0, 4.55 + lift + thickness);
  profile.lineTo(-3.05, eave + lift + thickness);
  profile.closePath();
  const geometry = new THREE.ExtrudeGeometry(profile, {
    depth: 5.5,
    bevelEnabled: false,
  });
  geometry.translate(0, 0, -2.75);
  geometry.computeVertexNormals();
  return geometry;
}

export function createChalet() {
  const root = new THREE.Group();
  root.userData.chaletEntry = true;
  const texture = timberTexture();
  const microSurface = timberMicroSurface();
  const timber = new THREE.MeshStandardMaterial({
    name: 'chalet-weathered-timber',
    map: texture,
    bumpMap: microSurface,
    roughnessMap: microSurface,
    bumpScale: 0.0009,
    roughness: 0.9,
    color: '#ae9473',
  });
  const dark = new THREE.MeshStandardMaterial({
    name: 'chalet-dark-timber',
    color: '#4e3b2d',
    roughness: 0.92,
    map: texture,
    bumpMap: microSurface,
    roughnessMap: microSurface,
    bumpScale: 0.0007,
  });
  const snow = new THREE.MeshStandardMaterial({
    color: '#e5edf0',
    side: THREE.DoubleSide,
    roughness: 0.92,
  });
  const brass = new THREE.MeshStandardMaterial({
    color: '#bda16a',
    metalness: 0.75,
    roughness: 0.25,
  });
  const box = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material = timber,
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  const wall = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const mesh = box(w, h, d, x, y, z);
    fitWallTexture(mesh.geometry, mesh.position);
    return mesh;
  };
  // 厚墙分段形成真实门窗洞；墙裙、角柱和基础各自闭合。
  box(5.1, 0.42, 4.5, 0, 0.21, 0, dark);
  wall(0.18, 2.63, 4.5, -2.46, 1.735, 0);
  wall(0.18, 2.63, 4.5, 2.46, 1.735, 0);
  wall(4.92, 2.63, 0.18, 0, 1.735, -2.16);
  const apertures = [
    { x0: -2.06, x1: -0.98, y0: 1.15, y1: 2.51 },
    { x0: -0.54, x1: 0.54, y0: 0.52, y1: 2.91 },
    { x0: 0.98, x1: 2.06, y0: 1.15, y1: 2.51 },
  ];
  const xs = [-2.55, ...apertures.flatMap(o => [o.x0, o.x1]), 2.55];
  const ys = [0.42, 0.52, 1.15, 2.51, 2.91, 3.05];
  for (let col = 0; col < xs.length - 1; col++)
    for (let row = 0; row < ys.length - 1; row++) {
      const x = (xs[col] + xs[col + 1]) / 2;
      const y = (ys[row] + ys[row + 1]) / 2;
      if (apertures.some(o => x > o.x0 && x < o.x1 && y > o.y0 && y < o.y1))
        continue;
      wall(xs[col + 1] - xs[col], ys[row + 1] - ys[row], 0.18, x, y, 2.16);
    }
  for (const x of [-2.5, 2.5])
    for (const z of [-2.22, 2.22]) box(0.15, 2.72, 0.17, x, 1.74, z, dark);
  const gable = new THREE.Shape();
  gable.moveTo(-2.55, 0);
  gable.lineTo(2.55, 0);
  gable.lineTo(0, 1.5);
  gable.closePath();
  const triangle = new THREE.ExtrudeGeometry(gable, {
    depth: 0.12,
    bevelEnabled: false,
  });
  fitWallTexture(triangle, new THREE.Vector3(0, 3.05, 0));
  for (const z of [-2.25, 2.13]) {
    const face = new THREE.Mesh(triangle, timber);
    face.position.set(0, 3.05, z);
    face.castShadow = true;
    root.add(face);
  }
  const roofMaterial = dark.clone();
  roofMaterial.side = THREE.DoubleSide;
  const roof = new THREE.Mesh(roofGeometry(false), roofMaterial);
  roof.name = 'chalet-roof-timber';
  roof.castShadow = true;
  root.add(roof);
  const cover = new THREE.Mesh(roofGeometry(true), snow);
  cover.name = 'chalet-roof-snow';
  cover.receiveShadow = cover.castShadow = true;
  root.add(cover);
  for (const x of [-2.85, 2.85]) box(0.1, 0.16, 5.6, x, 2.87, 0, dark);
  const glass = createExteriorWindowSurface();
  const curtain = new THREE.MeshStandardMaterial({
    color: '#e7d0a4',
    roughness: 1,
  });
  for (const x of [-1.52, 1.52]) {
    box(1.06, 1.34, 0.04, x, 1.83, 2.292, glass);
    for (const dx of [-0.58, 0.58])
      box(0.09, 1.53, 0.13, x + dx, 1.83, 2.35, dark);
    for (const y of [1.08, 2.56]) box(1.25, 0.09, 0.13, x, y, 2.35, dark);
    box(0.045, 1.36, 0.08, x, 1.83, 2.39, dark);
    box(1.1, 0.045, 0.08, x, 1.83, 2.39, dark);
    for (const dx of [-0.45, 0.45])
      box(0.12, 1.22, 0.03, x + dx, 1.83, 2.33, curtain);
    box(1.36, 0.08, 0.4, x, 1.06, 2.45, timber);
    box(1.39, 0.045, 0.42, x, 1.13, 2.45, snow);
  }
  const door = createCabinDoor(dark, timber);
  softenExteriorDoorWindow(door.leaf, glass);
  door.root.position.set(0, 0.52, 2.25);
  root.add(door.root);
  // 洞口之后可以看见木地板和暖色内壁。
  box(4.74, 0.08, 4.12, 0, 0.47, 0, timber);
  box(4.7, 2.4, 0.06, 0, 1.72, -1.95, timber);
  const innerGlow = new THREE.PointLight('#ffc28a', 7, 4, 2);
  innerGlow.position.set(0, 1.8, 1.2);
  root.add(innerGlow);
  addChaletJoinery(root, timber, dark, snow, stoneMaterial());
  const pine = new THREE.MeshStandardMaterial({ color: '#2b4c37', roughness: 0.94 });
  addPorchDetails(root, door.leaf, { timber, dark, snow, brass, pine });
  const stone = mineralSurface('#7c7e79', 'stone');
  const chimneyX = -1.7;
  box(0.7, 2.48, 0.8, chimneyX, 4.49, -0.7, stone);
  const flashing = box(1.05, 0.04, 1.13, chimneyX, 3.66, -0.7, brass);
  flashing.rotation.z = Math.atan(1.5 / 2.55);
  box(0.9, 0.13, 1.0, chimneyX, 5.73, -0.7, dark);
  box(0.87, 0.055, 0.96, chimneyX, 5.83, -0.7, snow);
  const icicles = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.026, 1, 32),
    new THREE.MeshPhysicalMaterial({
      color: '#d9ebee',
      roughness: 0.15,
      metalness: 0.12,
      transparent: true,
      opacity: 0.72,
    }),
    35,
  );
  const dummy = new THREE.Object3D();
  const rand = randomSource(784);
  for (let i = 0; i < 35; i++) {
    const x = i % 2 ? 3.03 : -3.03;
    dummy.position.set(x, 2.76 - rand() * 0.06, (rand() - 0.5) * 5.45);
    dummy.rotation.z = Math.PI;
    dummy.scale.set(1, 0.12 + rand() * 0.21, 1);
    dummy.updateMatrix();
    icicles.setMatrixAt(i, dummy.matrix);
  }
  root.add(icicles);
  const wire = [];
  for (let i = 0; i <= 64; i++) {
    const x = (i / 64 - 0.5) * 5.1;
    wire.push(
      new THREE.Vector3(x, 2.7 - Math.sin((i / 64) * Math.PI) * 0.12, 3.43),
    );
  }
  root.add(
    new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(wire),
        64,
        0.009,
        12,
        false,
      ),
      dark,
    ),
  );
  const bulbMaterial = new THREE.MeshStandardMaterial({
    color: '#ffe6ad',
    emissive: '#ffc46b',
    emissiveIntensity: 3,
  });
  const bulbs = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.033, 24, 16),
    bulbMaterial,
    33,
  );
  for (let i = 0; i < 33; i++) {
    dummy.position.copy(wire[i * 2]);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    bulbs.setMatrixAt(i, dummy.matrix);
  }
  root.add(bulbs);
  const light = new THREE.PointLight('#ffc17b', 12, 12, 2);
  light.position.set(0, 2.0, 3.2);
  root.add(light);
  // 门廊的木柴、壁灯和覆雪花箱。
  for (const x of [-2.1, 2.1]) {
    box(0.16, 0.4, 0.18, x, 2.3, 2.48, dark);
    box(0.12, 0.27, 0.13, x, 2.3, 2.59, glass);
    box(0.24, 0.08, 0.22, x, 2.55, 2.52, brass);
    box(0.7, 0.22, 0.32, x, 0.65, 2.65, timber);
    box(0.73, 0.06, 0.35, x, 0.79, 2.65, snow);
    for (let i = 0; i < 5; i++) {
      const sprig = new THREE.Mesh(
        new THREE.ConeGeometry(0.08, 0.28, 32),
        pine,
      );
      sprig.position.set(x - 0.25 + i * 0.12, 0.89, 2.65);
      root.add(sprig);
    }
  }
  for (const x of [-2.5, 2.5]) {
    box(0.08, 0.08, 1.05, x, 1.18, 2.8, dark);
    for (let i = 0; i < 6; i++)
      box(0.045, 0.63, 0.045, x, 0.85, 2.4 + i * 0.16, dark);
  }
  const smoke = new THREE.Group();
  smoke.name = 'chalet-chimney-smoke';
  let burning = true;
  const smokeMaterial = new THREE.SpriteMaterial({
    map: createSmokeWispTexture(),
    color: '#c3ced0',
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
  });
  for (let i = 0; i < 9; i++) {
    const puff = new THREE.Sprite(smokeMaterial.clone());
    const sample = sampleSmokeWindTrajectory(0, i, chimneyX);
    const shape = sampleSmokeWispShape(0, i);
    puff.position.set(sample.x, sample.y, sample.z);
    puff.scale.set(shape.scaleX, shape.scaleY, shape.scaleZ);
    puff.material.opacity = sample.opacity;
    puff.material.rotation = shape.rotationOffset;
    smoke.add(puff);
  }
  root.add(smoke);
  return {
    root,
    door,
    light,
    bulbMaterial,
    get burning() { return burning; },
    setBurning(value: boolean) {
      if (burning === value) return;
      burning = value;
      smoke.visible = value;
    },
    update: (time: number) => {
      smoke.children.forEach((puff, i) => {
        const sample = sampleSmokeWindTrajectory(time, i, chimneyX);
        const shape = sampleSmokeWispShape(time, i);
        puff.position.set(sample.x, sample.y, sample.z);
        puff.scale.set(shape.scaleX, shape.scaleY, shape.scaleZ);
        (puff as THREE.Sprite).material.opacity = sample.opacity;
        (puff as THREE.Sprite).material.rotation = shape.rotationOffset;
      });
    },
  };
}
