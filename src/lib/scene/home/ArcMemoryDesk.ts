import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fitSurfaceUV, woodSurface } from '../materials';
import { createFerrymanBook, type FerrymanVolume } from '../props/FerrymanBooks';
import { createMacLaptop } from '../props/MacLaptop';
import { addDeskTabletopDetails } from './WarmTabletopDetails';
import {
  COMPUTER_EGG_ID,
  addExamPapers,
  createExamTextures,
  createStudyMonitor,
} from './DeskExam';

export interface ArcMemoryDesk extends THREE.Group {
  lightPosition: THREE.Vector3;
  lightTarget: THREE.Vector3;
  /** 目标属于书桌本地坐标；调整真实灯头并更新光位，不产生额外灯光。 */
  setAim(localTarget: THREE.Vector3): void;
}

const DESK_TOP = 0.78;
const CURVE_SEGMENTS = 64;

/** 世界 X/Z 平面的连续开口轮廓，内外转角都是真圆弧。 */
function deskOutline() {
  const shape = new THREE.Shape();
  shape.moveTo(-1.45, -0.85);
  shape.lineTo(1.45, -0.85);
  shape.absarc(1.45, -0.1, 0.75, -Math.PI / 2, 0, false);
  shape.lineTo(2.2, 0.2);
  shape.absarc(1.55, 0.2, 0.65, 0, Math.PI / 2, false);
  // 半圆端头回到内沿，最窄开口仍有 2.50 米。
  shape.absarc(1.55, 0.55, 0.3, Math.PI / 2, Math.PI * 1.5, false);
  shape.absarc(1.55, 0.2, 0.05, Math.PI / 2, 0, true);
  shape.lineTo(1.6, -0.1);
  shape.absarc(1.45, -0.1, 0.15, 0, -Math.PI / 2, true);
  shape.lineTo(-1.45, -0.25);
  shape.absarc(-1.45, -0.1, 0.15, -Math.PI / 2, -Math.PI, true);
  shape.lineTo(-1.6, 0.2);
  shape.absarc(-1.55, 0.2, 0.05, Math.PI, Math.PI / 2, true);
  shape.absarc(-1.55, 0.55, 0.3, -Math.PI / 2, Math.PI / 2, false);
  shape.absarc(-1.55, 0.2, 0.65, Math.PI / 2, Math.PI, false);
  shape.lineTo(-2.2, -0.1);
  shape.absarc(-1.45, -0.1, 0.75, Math.PI, Math.PI * 1.5, false);
  shape.closePath();
  return shape;
}

function batchBuilder(root: THREE.Group, names = new Map<THREE.Material, string>()) {
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    if (material.name === 'home-waxed-wood') {
      const originalUV = geometry.getAttribute('uv');
      fitSurfaceUV(geometry);
      geometry.computeBoundingBox();
      const size = geometry.boundingBox!.getSize(new THREE.Vector3());
      const positions = geometry.getAttribute('position');
      const normals = geometry.getAttribute('normal');
      const uvs = geometry.getAttribute('uv');
      const tubeLength = geometry instanceof THREE.TubeGeometry ? geometry.parameters.path.getLength() : 0;
      const centerX = (geometry.boundingBox!.min.x + geometry.boundingBox!.max.x) / 2;
      const centerZ = (geometry.boundingBox!.min.z + geometry.boundingBox!.max.z) / 2;
      for (let i = 0; i < positions.count; i++) {
        // 圆腿和细木线保留其周向/沿曲线展开方式，以实物长度铺木纤维。
        if (geometry instanceof THREE.TubeGeometry) {
          uvs.setXY(i, originalUV.getY(i) * Math.PI * 2 * geometry.parameters.radius / 0.6,
            originalUV.getX(i) * tubeLength / 1.8);
        } else if (geometry instanceof THREE.CylinderGeometry && Math.abs(normals.getY(i)) < 0.8) {
          const radius = Math.hypot(positions.getX(i) - centerX, positions.getZ(i) - centerZ);
          uvs.setXY(i, originalUV.getX(i) * Math.PI * 2 * radius / 0.6, positions.getY(i) / 1.8);
        } else if (size.x > size.y && size.x > size.z && Math.abs(normals.getX(i)) < 0.8)
          uvs.setXY(i, (Math.abs(normals.getY(i)) > Math.abs(normals.getZ(i)) ?
            positions.getZ(i) : positions.getY(i)) / 0.6, positions.getX(i) / 1.8);
        else if (size.z > size.x && size.z > size.y && Math.abs(normals.getZ(i)) < 0.8)
          uvs.setXY(i, (Math.abs(normals.getY(i)) > Math.abs(normals.getX(i)) ?
            positions.getX(i) : positions.getY(i)) / 0.6, positions.getZ(i) / 1.8);
      }
    }
    const clean = geometry.index ? geometry.toNonIndexed() : geometry;
    if (clean !== geometry) geometry.dispose();
    const pieces = buckets.get(material) ?? [];
    pieces.push(clean);
    buckets.set(material, pieces);
  };
  return {
    add,
    box(
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      material: THREE.Material,
    ) {
      add(
        new RoundedBoxGeometry(
          w,
          h,
          d,
          3,
          Math.min(0.008, w / 6, h / 6, d / 6),
        ).translate(x, y, z),
        material,
      );
    },
    finish() {
      for (const [material, pieces] of buckets) {
        const geometry = mergeGeometries(pieces, false);
        for (const piece of pieces) piece.dispose();
        if (!geometry) throw new Error('环形桌静态构件无法合并');
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = names.get(material) ?? `arc-desk-${material.name}`;
        mesh.castShadow = mesh.receiveShadow = true;
        root.add(mesh);
      }
    },
  };
}

function supported(
  root: THREE.Group,
  object: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  name: string,
) {
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object);
  object.position.set(
    x - (box.min.x + box.max.x) / 2,
    y - box.min.y,
    z - (box.min.z + box.max.z) / 2,
  );
  object.userData.supportSurface = { y, name };
  root.add(object);
  return box.max.y - box.min.y;
}

function adjustableLamp(
  root: ArcMemoryDesk,
  brass: THREE.MeshStandardMaterial,
) {
  const lamp = new THREE.Group();
  lamp.name = 'arc-desk-adjustable-lamp';
  lamp.position.set(-1.02, DESK_TOP, -0.56);
  lamp.userData.supportSurface = { y: DESK_TOP, name: 'arc-desktop' };
  const base = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.115, 0),
        new THREE.Vector2(0.12, 0.007),
        new THREE.Vector2(0.12, 0.022),
        new THREE.Vector2(0.117, 0.028),
        new THREE.Vector2(0.11, 0.033),
        new THREE.Vector2(0.025, 0.036),
        new THREE.Vector2(0, 0.036),
      ],
      64,
    ),
    brass,
  );
  base.name = 'arc-lamp-weighted-base';
  const neck = new THREE.CubicBezierCurve3(
    new THREE.Vector3(0, 0.03, 0),
    new THREE.Vector3(0.1, 0.3, 0),
    new THREE.Vector3(0.11, 0.52, 0),
    new THREE.Vector3(-0.025, 0.62, -0.018),
  );
  const stem = new THREE.Mesh(
    new THREE.TubeGeometry(neck, 72, 0.013, 16, false),
    brass,
  );
  stem.name = 'arc-lamp-flexible-gooseneck';
  const head = new THREE.Group();
  head.name = 'arc-lamp-swivel-head';
  head.userData.dynamic = true;
  head.userData.aimAxis = '+Z';
  head.position.copy(neck.getPoint(1));
  // 光顺的双层金属罩，灯口沿 +Z，内部确有灯泡和反光面。
  const points: THREE.Vector2[] = [new THREE.Vector2(0, -0.1)];
  const curve = (
    a: THREE.Vector2,
    b: THREE.Vector2,
    end: THREE.Vector2,
    steps: number,
  ) => {
    const path = new THREE.CubicBezierCurve(
      points[points.length - 1],
      a,
      b,
      end,
    );
    points.push(...path.getPoints(steps).slice(1));
  };
  curve(
    new THREE.Vector2(0.025, -0.1),
    new THREE.Vector2(0.045, -0.08),
    new THREE.Vector2(0.055, -0.058),
    8,
  );
  curve(
    new THREE.Vector2(0.075, -0.02),
    new THREE.Vector2(0.11, 0.075),
    new THREE.Vector2(0.12, 0.115),
    16,
  );
  curve(
    new THREE.Vector2(0.122, 0.12),
    new THREE.Vector2(0.108, 0.12),
    new THREE.Vector2(0.108, 0.112),
    6,
  );
  curve(
    new THREE.Vector2(0.1, 0.074),
    new THREE.Vector2(0.064, -0.014),
    new THREE.Vector2(0.045, -0.05),
    16,
  );
  curve(
    new THREE.Vector2(0.031, -0.082),
    new THREE.Vector2(0.015, -0.087),
    new THREE.Vector2(0, -0.087),
    8,
  );
  const shadeGeometry = new THREE.LatheGeometry(points, 64);
  shadeGeometry.rotateX(Math.PI / 2);
  const shade = new THREE.Mesh(
    shadeGeometry,
    new THREE.MeshStandardMaterial({
      color: '#7e886d',
      roughness: 0.48,
      metalness: 0.24,
    }),
  );
  shade.name = 'arc-lamp-hollow-shade';
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.033, 32, 20),
    new THREE.MeshStandardMaterial({
      color: '#ffe4af',
      emissive: '#ffcd7d',
      emissiveIntensity: 0.34,
      roughness: 0.5,
    }),
  );
  bulb.name = 'arc-lamp-real-bulb';
  bulb.position.set(0, 0, 0.035);
  const lip = new THREE.Mesh(
    new THREE.TorusGeometry(0.114, 0.0025, 8, 64),
    brass,
  );
  lip.name = 'arc-lamp-brass-lip';
  lip.position.z = 0.116;
  head.add(shade, bulb, lip);
  lamp.add(base, stem, head);
  root.add(lamp);
  lamp.traverse(object => {
    if (object instanceof THREE.Mesh)
      object.castShadow = object.receiveShadow = true;
  });
  bulb.castShadow = false;
  root.lightPosition = new THREE.Vector3();
  root.lightTarget = new THREE.Vector3();
  root.setAim = localTarget => {
    const pivot = lamp.position.clone().add(head.position);
    const direction = localTarget.clone().sub(pivot);
    if (!Number.isFinite(direction.lengthSq()) || direction.lengthSq() < 1e-8)
      throw new RangeError('台灯目标必须为有效且不与灯头重合的位置');
    head.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 0, 1),
      direction.normalize(),
    );
    root.lightPosition
      .copy(bulb.position)
      .applyQuaternion(head.quaternion)
      .add(pivot);
    root.lightTarget.copy(localTarget);
    root.userData.lightPosition = root.lightPosition;
    root.userData.lightTarget = root.lightTarget;
    head.updateMatrix();
  };
  root.setAim(new THREE.Vector3(0.1, 2.167, -1.82));
}

/** 前侧开口的长条环桌；根底 y=0、桌面 .78 米，约 4.4×1.7 米。 */
export function createArcMemoryDesk(
  textures = createExamTextures(),
): ArcMemoryDesk {
  const root = new THREE.Group() as ArcMemoryDesk;
  root.name = 'arc-memory-desk';
  root.userData.frontAxis = '+Z';
  root.userData.dimensions = {
    width: 4.4,
    depth: 1.7,
    tableHeight: DESK_TOP,
    opening: 2.5,
  };
  // 根包围盒会错误封住 U 形开口，碰撞由下方五段不可见实体承担。
  root.userData.walkObstacle = false;
  const oak = woodSurface('#bba17c', 1031);
  const walnut = woodSurface('#71573f', 1032);
  const brass = new THREE.MeshStandardMaterial({
    name: 'brass-fittings',
    color: '#b29865',
    metalness: 0.67,
    roughness: 0.38,
  });
  const geometry = new THREE.ExtrudeGeometry(deskOutline(), {
    depth: 0.052,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 3,
    steps: 1,
    curveSegments: CURVE_SEGMENTS,
  });
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, DESK_TOP - 0.004, 0);
  fitSurfaceUV(geometry);
  const tabletopVertices = geometry.getAttribute('position');
  const tabletopNormals = geometry.getAttribute('normal');
  const tabletopUV = geometry.getAttribute('uv');
  for (let i = 0; i < tabletopVertices.count; i++) {
    if (Math.abs(tabletopNormals.getY(i)) > 0.7)
      tabletopUV.setXY(i, tabletopVertices.getZ(i) / 0.6, tabletopVertices.getX(i) / 1.8);
    else if (Math.abs(tabletopNormals.getZ(i)) > Math.abs(tabletopNormals.getX(i)))
      // 长立边与桌面同向走纹；X端面继续保留截面投影。
      tabletopUV.setXY(i, tabletopVertices.getY(i) / 0.6, tabletopVertices.getX(i) / 1.8);
  }
  const desktop = new THREE.Mesh(geometry, oak);
  desktop.name = 'arc-continuous-desktop';
  desktop.castShadow = desktop.receiveShadow = true;
  desktop.userData.continuousSurface = true;
  desktop.userData.curveSegments = CURVE_SEGMENTS;
  desktop.userData.arcRadii = [0.75, 0.65, 0.3, 0.15, 0.05];
  root.add(desktop);
  // 共享材质名描述表面类型；构件名继续标识真实承托与柜体，避免同名查询混淆。
  const batch = batchBuilder(root, new Map([
    [oak, 'arc-desk-warm-oak-frame'],
    [walnut, 'arc-desk-walnut-joinery'],
  ]));
  const rimPath = deskOutline().getPoints(24).map(point =>
    new THREE.Vector3(point.x, DESK_TOP - 0.053, point.y));
  if (rimPath[0].distanceTo(rimPath[rimPath.length - 1]) < 1e-6) rimPath.pop();
  // 沿实木厚度下沿嵌一圈柔和深木线，圆弧与桌面使用同一轮廓。
  batch.add(new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(rimPath, true, 'centripetal'), 480, 0.002, 6, true), walnut);
  for (const [x, z] of [
    [-1.38, -0.54],
    [1.38, -0.54],
    [-1.9, 0.47],
    [1.9, 0.47],
  ]) {
    batch.add(
      new THREE.CylinderGeometry(0.036, 0.027, 0.72, 64).translate(x, 0.36, z),
      walnut,
    );
    batch.add(
      new THREE.CylinderGeometry(0.029, 0.029, 0.026, 64).translate(
        x,
        0.013,
        z,
      ),
      brass,
    );
  }
  batch.box(2.72, 0.052, 0.056, 0, 0.694, -0.58, walnut);
  // 左翼收纳柜避开中央膝部空间，抽屉面朝工作位 +X。
  batch.box(0.39, 0.024, 0.4, -1.88, 0.108, 0.025, walnut);
  for (const x of [-2.063, -1.697])
    batch.box(0.024, 0.585, 0.4, x, 0.4085, 0.025, oak);
  batch.box(0.39, 0.585, 0.02, -1.88, 0.4085, -0.165, oak);
  batch.box(0.39, 0.02, 0.4, -1.88, DESK_TOP - 0.07, 0.025, oak);
  for (const y of [0.206, 0.398, 0.59]) {
    batch.box(0.016, 0.172, 0.351, -1.688, y, 0.025, oak);
    // 平整抽屉面与细边拉手，保留原膝部净空和内部柜体。
    batch.box(0.011, 0.007, 0.14, -1.675, y + 0.075, 0.025, walnut);
  }
  for (const x of [-2.02, -1.74])
    for (const z of [-0.1, 0.15])
      batch.box(0.026, 0.096, 0.026, x, 0.048, z, walnut);

  const ink = new THREE.MeshStandardMaterial({
    name: 'pen-and-film',
    color: '#464038',
    roughness: 0.42,
  });
  const pen = new THREE.CylinderGeometry(0.0042, 0.0042, 0.15, 48);
  pen.rotateZ(Math.PI / 2);
  pen.rotateY(0.18);
  batch.add(pen.translate(0.66, DESK_TOP + 0.012, -0.4), ink);
  batch.finish();
  {
    // 沿左翼错落平铺，三册封面分别露出；每册都由真实桌面承托。
    const placements = [
      [-2.02, 0.16, -0.12],
      [-1.76, 0.35, 0.09],
      [-1.55, 0.655, -0.14],
    ] as const;
    for (const [index, [x, z, yaw]] of placements.entries()) {
      const book = createFerrymanBook((index+1) as FerrymanVolume);
      book.name = `arc-desk-book-0.73-${index}`;
      book.rotation.y = yaw;
      supported(
        root,
        book,
        x,
        DESK_TOP,
        z,
        'arc-desktop',
      );
      book.userData.roomFocus = {
        id: `ferryman-${index+1}`,
        position: new THREE.Vector3(1.25, 1.58, -2.35),
        // 书桌接入房间后再取世界坐标，靠近时分别看向实际书本。
        get target() {
          return book.localToWorld(new THREE.Vector3(0, book.userData.dimensions.height / 2, 0));
        },
      };
    }
  }
  addExamPapers(root, textures.paper, DESK_TOP);
  root.add(createStudyMonitor(textures.screen));
  const laptop = createMacLaptop({
    screenDiagonalInches: 16,
    openAngle: 112,
    screenGlow: 0.42,
    logoGlow: 0.9,
    screenTexture: textures.laptopScreen,
  });
  laptop.name = 'arc-desk-mac-laptop';
  laptop.rotation.y = 0.12;
  laptop.position.set(-1.77, DESK_TOP, -0.38);
  laptop.userData.supportSurface = { y: DESK_TOP, name: 'arc-desktop' };
  laptop.userData.presentationScale = 16 / 13;
  laptop.userData.easterEgg = COMPUTER_EGG_ID;
  const screen = laptop.getObjectByName('mac-screen') as THREE.Mesh<
    THREE.BufferGeometry,
    THREE.MeshStandardMaterial
  >;
  screen.material.map = screen.material.emissiveMap = textures.laptopScreen;
  screen.geometry.computeBoundingBox();
  const screenBounds = screen.geometry.boundingBox!;
  const vertices = screen.geometry.getAttribute('position');
  const uvs = screen.geometry.getAttribute('uv');
  for (let i = 0; i < vertices.count; i++)
    uvs.setXY(
      i,
      (vertices.getX(i) - screenBounds.min.x) /
        (screenBounds.max.x - screenBounds.min.x),
      (vertices.getY(i) - screenBounds.min.y) /
        (screenBounds.max.y - screenBounds.min.y),
    );
  uvs.needsUpdate = true;
  screen.material.color.set('#b9babc');
  root.add(laptop);
  adjustableLamp(root, brass);
  addDeskTabletopDetails(root);

  const colliderMaterial = new THREE.MeshBasicMaterial();
  for (const [index, x, z, w, d] of [
    [0, 0, -0.55, 3.8, 0.6],
    [1, -1.9, 0.04, 0.6, 0.96],
    [2, 1.9, 0.04, 0.6, 0.96],
    [3, -1.55, 0.55, 0.6, 0.6],
    [4, 1.55, 0.55, 0.6, 0.6],
  ]) {
    const collider = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.78, d),
      colliderMaterial,
    );
    collider.name = `arc-desk-collision-${index}`;
    collider.position.set(x, 0.39, z);
    collider.visible = false;
    collider.userData.walkObstacle = true;
    collider.userData.collisionOnly = true;
    root.add(collider);
  }
  return root;
}
