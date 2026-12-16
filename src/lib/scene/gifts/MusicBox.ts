import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { surfaceTexture } from '../materials';

const RADIAL_SEGMENTS = 80;
const turn = (profile: [number, number][]) =>
  new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    RADIAL_SEGMENTS,
  );
const placed = (geometry: THREE.BufferGeometry, x = 0, y = 0, z = 0) =>
  geometry.translate(x, y, z);
function merged(parts: THREE.BufferGeometry[]) {
  const copies = parts.map(part =>
    part.index ? part.toNonIndexed() : part.clone(),
  );
  const geometry = mergeGeometries(copies, false)!;
  for (const part of [...copies, ...parts]) part.dispose();
  return geometry;
}

function musicalNote() {
  // 同一封闭轮廓连接椭圆音头、细音杆与舒展的旗尾，而不是球与柱拼接。
  const shape = new THREE.Shape();
  shape.moveTo(0.008, 0.025);
  shape.bezierCurveTo(-0.004, 0.042, -0.041, 0.029, -0.045, 0.008);
  shape.bezierCurveTo(-0.05, -0.011, -0.02, -0.016, 0.004, 0.001);
  shape.bezierCurveTo(0.014, 0.008, 0.018, 0.018, 0.018, 0.031);
  shape.lineTo(0.018, 0.094);
  shape.bezierCurveTo(0.036, 0.083, 0.061, 0.078, 0.053, 0.05);
  shape.bezierCurveTo(0.077, 0.072, 0.046, 0.093, 0.018, 0.121);
  shape.quadraticCurveTo(0.014, 0.127, 0.008, 0.124);
  shape.lineTo(0.008, 0.025);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.006,
    steps: 1,
    bevelEnabled: true,
    bevelSize: 0.0012,
    bevelThickness: 0.001,
    bevelSegments: 3,
    curveSegments: 20,
  });
  geometry.rotateZ(-0.12);
  geometry.translate(0, 0.325, 0.035);
  return geometry;
}

/** Three.js 的 MIT Lathe/Tube/ExtrudeGeometry：圆木盒与可辨认的发条音乐机芯。 */
export function createMusicBoxGift(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'music-box-gift';
  root.userData.assetSource =
    'Three.js / LatheGeometry, TubeGeometry, ExtrudeGeometry / MIT';
  root.userData.licenseURL =
    'https://github.com/mrdoob/three.js/blob/r170/LICENSE';
  root.userData.radialSegments = RADIAL_SEGMENTS;
  const woodTexture = surfaceTexture('wood', 847);
  woodTexture.repeat.set(2, 1);
  const walnut = new THREE.MeshStandardMaterial({
    color: '#82604a',
    map: woodTexture,
    roughness: 0.52,
  });
  const brass = new THREE.MeshStandardMaterial({
    color: '#cfb277',
    metalness: 0.78,
    roughness: 0.3,
  });
  const steel = new THREE.MeshStandardMaterial({
    color: '#aeb9b2',
    metalness: 0.84,
    roughness: 0.28,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: '#465751',
    metalness: 0.3,
    roughness: 0.53,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: '#e0ebe5',
    transparent: true,
    opacity: 0.09,
    roughness: 0.12,
    metalness: 0.1,
    depthWrite: false,
  });
  const add = (
    name: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = !material.transparent;
    root.add(mesh);
    return mesh;
  };
  // 脚环和曲面倒角连成一个闭合木壳，底端预留礼盒内衬净距。
  const outline = new THREE.SplineCurve([
    new THREE.Vector2(0.197, 0.025),
    new THREE.Vector2(0.218, 0.028),
    new THREE.Vector2(0.229, 0.044),
    new THREE.Vector2(0.227, 0.06),
    new THREE.Vector2(0.217, 0.075),
    new THREE.Vector2(0.215, 0.12),
    new THREE.Vector2(0.225, 0.139),
    new THREE.Vector2(0.225, 0.151),
    new THREE.Vector2(0.21, 0.165),
  ]).getPoints(28);
  const body = add(
    'musicbox-walnut-case',
    turn([
      [0, 0.025],
      ...outline.map(point => [point.x, point.y] as [number, number]),
      [0.194, 0.165],
      [0.194, 0.126],
      [0, 0.126],
      [0, 0.025],
    ]),
    walnut,
  );
  body.userData.interiorSeatY = 0.126;
  const metalParts: THREE.BufferGeometry[] = [];
  for (const [radius, y] of [
    [0.222, 0.058],
    [0.218, 0.151],
  ] as const) {
    const ring = new THREE.TorusGeometry(radius, 0.0028, 8, RADIAL_SEGMENTS);
    ring.rotateX(Math.PI / 2);
    metalParts.push(placed(ring, 0, y, 0));
  }
  metalParts.push(
    turn([
      [0.185, 0.157],
      [0.2, 0.157],
      [0.202, 0.16],
      [0.202, 0.166],
      [0.2, 0.17],
      [0.185, 0.17],
      [0.183, 0.167],
      [0.183, 0.16],
      [0.185, 0.157],
    ]),
  );
  // 隐藏在机芯盘下的承重环从木座连续接到金属盘底，盘不会悬浮。
  metalParts.push(
    turn([
      [0.165, 0.126],
      [0.183, 0.126],
      [0.183, 0.156],
      [0.165, 0.156],
      [0.165, 0.126],
    ]),
  );
  add('musicbox-brass-rims', merged(metalParts), brass);
  const plate = placed(
    new THREE.CylinderGeometry(0.186, 0.186, 0.012, RADIAL_SEGMENTS),
    0,
    0.162,
    0,
  );
  add('musicbox-movement-bed', plate, dark).userData.topY = 0.168;
  // 滚筒沿 X，轴端确实穿过两只支架的铜轴承。
  const drumRadius = 0.034;
  const drumCenter = [0, 0.228, -0.059] as const;
  const drum = new THREE.CylinderGeometry(drumRadius, drumRadius, 0.146, 64);
  drum.rotateZ(Math.PI / 2);
  placed(drum, ...drumCenter);
  const drumMesh = add('musicbox-pinned-cylinder', drum, steel);
  drumMesh.userData.axis = '+x';
  drumMesh.userData.center = [...drumCenter];
  drumMesh.userData.radius = drumRadius;
  const supports: THREE.BufferGeometry[] = [];
  const movingParts: THREE.BufferGeometry[] = [];
  for (const x of [-0.084, 0.084]) {
    const stand = new THREE.Shape();
    stand.moveTo(0.041, 0.168);
    stand.lineTo(0.041, 0.227);
    stand.quadraticCurveTo(0.041, 0.246, 0.059, 0.246);
    stand.quadraticCurveTo(0.077, 0.246, 0.077, 0.227);
    stand.lineTo(0.077, 0.168);
    stand.closePath();
    const axlePassage = new THREE.Path();
    axlePassage.absarc(0.059, 0.228, 0.009, 0, Math.PI * 2, true);
    stand.holes.push(axlePassage);
    const boredStand = new THREE.ExtrudeGeometry(stand, {
      depth: 0.014,
      bevelEnabled: false,
      curveSegments: 16,
    });
    boredStand.rotateY(Math.PI / 2);
    supports.push(placed(boredStand, x - 0.007));
    supports.push(
      placed(new THREE.BoxGeometry(0.036, 0.006, 0.042), x, 0.171, -0.059),
    );
    const bearing = new THREE.TorusGeometry(0.012, 0.0035, 8, 40);
    bearing.rotateY(Math.PI / 2);
    movingParts.push(placed(bearing, x, 0.228, -0.059));
  }
  const axle = new THREE.CylinderGeometry(0.0055, 0.0055, 0.197, 40);
  axle.rotateZ(Math.PI / 2);
  movingParts.push(placed(axle, 0, 0.228, -0.059));
  add(
    'musicbox-bearing-stands',
    merged(supports),
    dark,
  ).userData.supportBottom = 0.168;
  const pins: { center: number[]; direction: number[] }[] = [];
  for (let row = 0; row < 4; row++) {
    for (let column = 0; column < 12; column++) {
      const angle = (row * Math.PI) / 2 + ((column % 3) - 1) * 0.19;
      const direction = new THREE.Vector3(0, Math.sin(angle), Math.cos(angle));
      const center = new THREE.Vector3(
        -0.064 + column * 0.0116,
        0.228,
        -0.059,
      ).addScaledVector(direction, drumRadius + 0.001);
      const pin = new THREE.CylinderGeometry(0.00115, 0.00115, 0.0042, 8);
      pin.applyQuaternion(
        new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          direction,
        ),
      );
      movingParts.push(placed(pin, center.x, center.y, center.z));
      pins.push({ center: center.toArray(), direction: direction.toArray() });
    }
  }
  drumMesh.userData.pins = pins;
  // 齿梳有独立自由端、逐齿长度与一体固定梁，齿尖接近滚筒的拨针。
  const combParts: THREE.BufferGeometry[] = [];
  const teeth: {
    x: number;
    tipZ: number;
    anchoredZ: number;
    bottomY: number;
  }[] = [];
  combParts.push(
    placed(new THREE.BoxGeometry(0.162, 0.013, 0.015), 0, 0.226, 0.061),
  );
  for (let index = 0; index < 16; index++) {
    const x = -0.0705 + index * 0.0094;
    const tipZ = -0.025 + index * 0.0005;
    const length = 0.061 - tipZ;
    const tooth = new THREE.BoxGeometry(0.0058, 0.0018, length);
    combParts.push(placed(tooth, x, 0.228, 0.061 - length / 2));
    teeth.push({ x, tipZ, anchoredZ: 0.061, bottomY: 0.2271 });
  }
  for (const x of [-0.067, 0.067]) {
    combParts.push(
      placed(new THREE.BoxGeometry(0.017, 0.052, 0.016), x, 0.194, 0.061),
    );
    const screw = new THREE.CylinderGeometry(0.0032, 0.0032, 0.002, 24);
    movingParts.push(placed(screw, x, 0.2335, 0.061));
  }
  add('musicbox-metal-comb', merged(combParts), steel).userData.teeth = teeth;
  // 侧轴穿入木壁，椭圆双耳钥匙沿 YZ 展开并与芯轴连接。
  const shaft = new THREE.CylinderGeometry(0.005, 0.005, 0.075, 40);
  shaft.rotateZ(Math.PI / 2);
  movingParts.push(placed(shaft, 0.224, 0.104, 0));
  for (const sign of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(0.255, 0.104, 0),
        new THREE.Vector3(0.255, 0.119, sign * 0.019),
        new THREE.Vector3(0.255, 0.104, sign * 0.03),
        new THREE.Vector3(0.255, 0.088, sign * 0.019),
        new THREE.Vector3(0.255, 0.104, 0),
      ],
      true,
      'centripetal',
    );
    movingParts.push(new THREE.TubeGeometry(curve, 40, 0.0033, 8, true));
  }
  const gearCenter = new THREE.Vector3(0.108, 0.209, -0.059);
  movingParts.push(
    placed(new THREE.BoxGeometry(0.012, 0.04, 0.021), 0.108, 0.188, -0.059),
  );
  const worm = new THREE.CylinderGeometry(0.0058, 0.0058, 0.032, 40);
  worm.rotateZ(Math.PI / 2);
  movingParts.push(placed(worm, 0.108, 0.228, -0.059));
  const gearDisk = new THREE.CylinderGeometry(0.021, 0.021, 0.006, 48);
  gearDisk.rotateZ(Math.PI / 2);
  movingParts.push(placed(gearDisk, gearCenter.x, gearCenter.y, gearCenter.z));
  for (let index = 0; index < 16; index++) {
    const angle = (index * Math.PI) / 8;
    const gearTooth = new THREE.BoxGeometry(0.006, 0.004, 0.005);
    gearTooth.rotateX(angle);
    movingParts.push(
      placed(
        gearTooth,
        gearCenter.x,
        gearCenter.y + Math.cos(angle) * 0.0215,
        gearCenter.z + Math.sin(angle) * 0.0215,
      ),
    );
  }
  const machinery = add(
    'musicbox-pins-axles-and-winding-key',
    merged(movingParts),
    brass,
  );
  machinery.userData.windingShaft = {
    minX: 0.1865,
    maxX: 0.2615,
    center: [0.224, 0.104, 0],
  };
  machinery.userData.keyGripPlaneX = 0.255;
  // 音符底端真实接在升起的细支杆上。
  const ornamentParts: THREE.BufferGeometry[] = [musicalNote()];
  ornamentParts.push(
    placed(
      new THREE.CylinderGeometry(0.005, 0.005, 0.159, 40),
      -0.019,
      0.2475,
      0.035,
    ),
  );
  ornamentParts.push(
    placed(
      new THREE.CylinderGeometry(0.023, 0.026, 0.006, 48),
      -0.019,
      0.171,
      0.035,
    ),
  );
  add('musicbox-sculpted-musical-note', merged(ornamentParts), brass);
  // 圆弧罩只保留一层稳定透明表面，框底入座，顶端连续收束。
  const domeProfile: [number, number][] = [
    [0.187, 0.167],
    [0.187, 0.27],
  ];
  for (let index = 1; index <= 24; index++) {
    const angle = ((index / 24) * Math.PI) / 2;
    domeProfile.push([0.187 * Math.cos(angle), 0.27 + 0.226 * Math.sin(angle)]);
  }
  domeProfile[domeProfile.length - 1][0] = 0;
  const cover = add('musicbox-clear-dome', turn(domeProfile), glass);
  cover.renderOrder = 4;
  cover.userData.intentionalOpenBase = true;
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  root.userData.bounds = {
    min: bounds.min.toArray(),
    max: bounds.max.toArray(),
  };
  root.userData.meshCount = root.children.length;
  root.userData.triangleCount = root.children.reduce((total, object) => {
    const geometry = (object as THREE.Mesh).geometry;
    return (
      total + (geometry.index?.count ?? geometry.attributes.position.count) / 3
    );
  }, 0);
  return root;
}
