import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const RADIAL_SEGMENTS = 96;

/** 连续拉坯截面；本地 Z 是表壳厚度，+Z 指向房间。 */
function turned(points: [number, number][]) {
  const geometry = new THREE.LatheGeometry(
    points.map(([radius, depth]) => new THREE.Vector2(radius, depth)),
    RADIAL_SEGMENTS,
  );
  geometry.rotateX(Math.PI / 2);
  return geometry;
}

function pointer(length: number, width: number) {
  const shape = new THREE.Shape();
  shape.moveTo(-width * 0.5, -0.029);
  shape.bezierCurveTo(
    -width,
    -0.018,
    -width * 0.53,
    0.018,
    -width * 0.45,
    0.045,
  );
  shape.lineTo(-width * 0.28, length - 0.015);
  shape.quadraticCurveTo(-width * 0.22, length, 0, length);
  shape.quadraticCurveTo(width * 0.22, length, width * 0.28, length - 0.015);
  shape.lineTo(width * 0.45, 0.045);
  shape.bezierCurveTo(width * 0.53, 0.018, width, -0.018, width * 0.5, -0.029);
  shape.quadraticCurveTo(0, -0.035, -width * 0.5, -0.029);
  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.0022,
    bevelEnabled: true,
    bevelSize: 0.0008,
    bevelThickness: 0.0006,
    bevelSegments: 2,
    steps: 1,
    curveSegments: 6,
  });
}

function clockFace() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = '#eee5d2';
    context.fillRect(0, 0, 512, 512);
    // 粗细适度的同心细纹让盘面像纸与陶瓷，避开闪烁的高频贴图。
    for (let radius = 24; radius < 250; radius += 8) {
      context.beginPath();
      context.arc(256, 256, radius, 0, Math.PI * 2);
      context.strokeStyle = 'rgba(125,100,73,0.025)';
      context.lineWidth = 1;
      context.stroke();
    }
    context.font = '500 29px Georgia, serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#4c615b';
    for (let hour = 1; hour <= 12; hour++) {
      const angle = (hour * Math.PI) / 6;
      context.fillText(
        String(hour),
        256 + Math.sin(angle) * 178,
        257 - Math.cos(angle) * 178,
      );
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** 有封闭后壳、凹表座和真实共轴指针的木制墙钟，静静停在 10:10。 */
export function createWallClock(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'wall-clock';
  root.userData.backPlane = 0;
  root.userData.frontAxis = '+z';
  root.userData.radialSegments = RADIAL_SEGMENTS;
  root.userData.displayTime = '10:10';
  const wood = new THREE.MeshStandardMaterial({
    color: '#c4a47d',
    roughness: 0.67,
  });
  const copper = new THREE.MeshStandardMaterial({
    color: '#bba16c',
    metalness: 0.72,
    roughness: 0.3,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: '#465e57',
    roughness: 0.52,
    metalness: 0.14,
  });
  const face = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: clockFace(),
    roughness: 0.87,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: '#e3ede7',
    transparent: true,
    opacity: 0.065,
    roughness: 0.16,
    metalness: 0.13,
    depthWrite: false,
  });
  const add = (
    name: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = !material.transparent;
    mesh.receiveShadow = !material.transparent;
    root.add(mesh);
    return mesh;
  };
  // 细密圆润的截面兼顾壁厚、后盖与前凹座；半径变化连续细分。
  const shellCurve = new THREE.SplineCurve([
    new THREE.Vector2(0.305, 0.001),
    new THREE.Vector2(0.317, 0.008),
    new THREE.Vector2(0.323, 0.022),
    new THREE.Vector2(0.323, 0.048),
    new THREE.Vector2(0.316, 0.067),
    new THREE.Vector2(0.304, 0.074),
  ]).getPoints(24);
  const shellProfile: [number, number][] = [
    [0, 0],
    [0.27, 0],
    [0.305, 0],
    ...shellCurve.map(point => [point.x, point.y] as [number, number]),
    [0.285, 0.074],
    [0.281, 0.071],
    [0.279, 0.065],
    [0.279, 0.021],
    [0, 0.021],
    [0, 0],
  ];
  const shell = add('wall-clock-wood-case', turned(shellProfile), wood);
  shell.userData.wallThickness = 0.024;
  const disk = new THREE.CylinderGeometry(0.278, 0.278, 0.009, RADIAL_SEGMENTS);
  disk.rotateX(Math.PI / 2);
  disk.translate(0, 0, 0.0405);
  // 圆柱端盖的默认UV与盘面XY相差90度；正面按钟的上下左右映射数字。
  const diskPositions = disk.getAttribute('position');
  const diskNormals = disk.getAttribute('normal');
  const diskUV = disk.getAttribute('uv');
  for (let i = 0; i < diskPositions.count; i++) {
    if (diskNormals.getZ(i) > 0.5)
      diskUV.setXY(i, diskPositions.getX(i) / 0.556 + 0.5, diskPositions.getY(i) / 0.556 + 0.5);
  }
  add('wall-clock-ivory-dial', disk, face);
  const brassParts: THREE.BufferGeometry[] = [];
  const bezel = turned([
    [0.283, 0.071],
    [0.299, 0.071],
    [0.302, 0.073],
    [0.3028, 0.076],
    [0.302, 0.079],
    [0.299, 0.081],
    [0.283, 0.081],
    [0.281, 0.079],
    [0.2805, 0.075],
    [0.281, 0.072],
    [0.283, 0.071],
  ]);
  brassParts.push(bezel);
  const hub = turned([
    [0, 0.067],
    [0.012, 0.067],
    [0.014, 0.069],
    [0.014, 0.075],
    [0.011, 0.079],
    [0.005, 0.08],
    [0, 0.08],
    [0, 0.067],
  ]);
  brassParts.push(hub);
  const tickParts: THREE.BufferGeometry[] = [];
  for (let tick = 0; tick < 60; tick++) {
    const major = tick % 5 === 0;
    const length = major ? 0.018 : 0.009;
    const angle = -(tick * Math.PI) / 30;
    // 圆头凹刻度以薄胶囊形建立，沿盘面径向排布。
    const shape = new THREE.Shape();
    const width = major ? 0.0043 : 0.0022;
    shape.absarc(0, -length / 2 + width / 2, width / 2, Math.PI, 0, false);
    shape.lineTo(width / 2, length / 2 - width / 2);
    shape.absarc(0, length / 2 - width / 2, width / 2, 0, Math.PI, false);
    shape.closePath();
    const mark = new THREE.ExtrudeGeometry(shape, {
      depth: 0.0012,
      bevelEnabled: false,
      curveSegments: 4,
    });
    mark.translate(0, 0.253, 0.0452);
    mark.rotateZ(angle);
    tickParts.push(mark);
  }
  const handParts: THREE.BufferGeometry[] = [];
  const pivots: {
    kind: string;
    pivot: number[];
    angle: number;
    length: number;
  }[] = [];
  for (const [kind, length, width, angle, depth] of [
    ['hour', 0.153, 0.016, (Math.PI * 11) / 36, 0.054],
    ['minute', 0.205, 0.011, -Math.PI / 3, 0.061],
  ] as const) {
    const hand = pointer(length, width);
    hand.rotateZ(angle);
    hand.translate(0, 0, depth);
    handParts.push(hand);
    pivots.push({ kind, pivot: [0, 0, depth], angle, length });
    const inlay = new THREE.BoxGeometry(width * 0.17, length * 0.52, 0.0005);
    inlay.translate(0, length * 0.47, depth + 0.00315);
    inlay.rotateZ(angle);
    brassParts.push(inlay);
  }
  const details = add(
    'wall-clock-marks-and-hands',
    mergeGeometries([...tickParts, ...handParts])!,
    dark,
  );
  details.userData.handPivots = pivots;
  details.userData.tickCount = 60;
  const metal = add(
    'wall-clock-brass-bezel-and-axle',
    mergeGeometries(brassParts)!,
    copper,
  );
  metal.userData.axleCenter = [0, 0, 0.0735];
  // 一个封闭浅凸盖，没有多层叠透明、折射采样或透明阴影。
  const cover = add(
    'wall-clock-glass-cover',
    turned([
      [0, 0.086],
      [0.1, 0.0857],
      [0.2, 0.0846],
      [0.276, 0.082],
      [0.278, 0.081],
      [0.278, 0.083],
      [0.276, 0.084],
      [0.2, 0.0866],
      [0.1, 0.0877],
      [0, 0.088],
      [0, 0.086],
    ]),
    glass,
  );
  cover.renderOrder = 3;
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  root.userData.bounds = {
    min: bounds.min.toArray(),
    max: bounds.max.toArray(),
  };
  root.userData.meshCount = root.children.length;
  root.userData.triangleCount = root.children.reduce((sum, object) => {
    const mesh = object as THREE.Mesh;
    return (
      sum +
      (mesh.geometry.index?.count ??
        mesh.geometry.getAttribute('position').count) /
        3
    );
  }, 0);
  return root;
}
