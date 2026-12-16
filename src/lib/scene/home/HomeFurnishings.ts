import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { disposeObject, isObjectDisposed, fitSurfaceUV, mineralSurface, surfaceTexture, woodSurface } from '../materials';
import { createBook } from '../props/Book';
import { createBrickPolaroid } from '../props/BrickPolaroid';
import { createCasioCalculator } from '../props/CasioCalculator';
import { createCoffeeCup } from '../props/CoffeeCup';
import { createFujiXT50, createSonyA7CII } from '../props/CoupleCameras';
import { createDjiGiftDrone } from '../props/DjiGiftDrone';
import { createLamp } from '../props/Lamp';
import { createLucreceNecklaceDisplay } from '../props/LucreceNecklace';
import { createPigIceCream } from '../props/PigIceCream';
import { createPoohCrystalGlobe } from '../props/PoohCrystalGlobe';
import { createTeapot } from '../props/Teapot';

export interface DisplayShelfSlot {
  id: string;
  /** 柜体本地坐标，供新摆件直接落在玻璃层板顶面。 */
  position: THREE.Vector3;
  maxWidth: number;
  maxDepth: number;
  maxHeight: number;
  occupied: boolean;
}

export type HomeFurnishing = THREE.Group & {
  ready: Promise<void>;
  lightPosition?: THREE.Vector3;
  shelfSlots?: DisplayShelfSlot[];
};

const palette = {
  oak: '#caa978',
  walnut: '#826346',
  sage: '#b0a68f',
  wine: '#b39782',
  paper: '#f4e8cc',
  brass: '#b59a76',
};

/** 静态木构件按材质合并，避免每根框条各占一次 draw call。 */
function builder(root: THREE.Group, roundedSegments = 3) {
  const buckets = new Map<
    THREE.Material,
    { name: string; geometries: THREE.BufferGeometry[] }
  >();
  const add = (
    name: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x = 0,
    y = 0,
    z = 0,
  ) => {
    if (['home-stone-surface', 'home-metal-surface', 'home-paint-surface'].includes(material.name))
      fitSurfaceUV(geometry, 0.5, 0.5);
    if (material.name === 'home-waxed-wood') {
      fitSurfaceUV(geometry);
      geometry.computeBoundingBox();
      const size = geometry.boundingBox!.getSize(new THREE.Vector3());
      const positions = geometry.getAttribute('position');
      const normals = geometry.getAttribute('normal');
      const uvs = geometry.getAttribute('uv');
      // 长框条顺着实际长度走纹，端面沿其自身投影保留短纹。
      for (let i = 0; i < positions.count; i++) {
        if (size.x > size.y && size.x > size.z && Math.abs(normals.getX(i)) < 0.8)
          uvs.setXY(i, (Math.abs(normals.getY(i)) > Math.abs(normals.getZ(i)) ?
            positions.getZ(i) : positions.getY(i)) / 0.6, positions.getX(i) / 1.8);
        else if (size.z > size.x && size.z > size.y && Math.abs(normals.getZ(i)) < 0.8)
          uvs.setXY(i, (Math.abs(normals.getY(i)) > Math.abs(normals.getX(i)) ?
            positions.getX(i) : positions.getY(i)) / 0.6, positions.getZ(i) / 1.8);
      }
    }
    geometry.translate(x, y, z);
    const normalized = geometry.index ? geometry.toNonIndexed() : geometry;
    if (normalized !== geometry) geometry.dispose();
    const bucket = buckets.get(material) ?? { name, geometries: [] };
    bucket.geometries.push(normalized);
    buckets.set(material, bucket);
  };
  return {
    box(
      name: string,
      w: number,
      h: number,
      d: number,
      material: THREE.Material,
      x: number,
      y: number,
      z: number,
      radius = 0.004,
    ) {
      add(
        name,
        new RoundedBoxGeometry(
          w,
          h,
          d,
          roundedSegments,
          Math.min(radius, w / 3, h / 3, d / 3),
        ),
        material,
        x,
        y,
        z,
      );
    },
    add,
    finish() {
      for (const [material, bucket] of buckets) {
        const geometry = mergeGeometries(bucket.geometries, false);
        for (const part of bucket.geometries) part.dispose();
        if (!geometry) throw new Error('家庭家具静态构件合并失败');
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = bucket.name;
        mesh.castShadow = mesh.receiveShadow = true;
        root.add(mesh);
      }
    },
  };
}

function materials() {
  return {
    oak: woodSurface(palette.oak, 947),
    walnut: woodSurface(palette.walnut, 948),
    brass: new THREE.MeshStandardMaterial({
      color: palette.brass,
      metalness: 0.34,
      roughness: 0.60,
    }),
    paper: new THREE.MeshStandardMaterial({
      color: palette.paper,
      roughness: 0.95,
    }),
    wine: new THREE.MeshStandardMaterial({
      color: palette.wine,
      roughness: 0.86,
    }),
  };
}

function markSupported(object: THREE.Object3D, y: number, support: string) {
  object.userData.supportSurface = { y, name: support };
}

/** 用真实包围盒贴合支撑，书封圆角及金线不会被近似尺寸压入桌面。 */
function restOn(object: THREE.Object3D, x: number, y: number, z: number) {
  object.position.set(0, 0, 0);
  object.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(object, true);
  object.position.set(
    x - (bounds.min.x + bounds.max.x) / 2,
    y - bounds.min.y,
    z - (bounds.min.z + bounds.max.z) / 2,
  );
  object.updateMatrixWorld(true);
  return bounds.max.y - bounds.min.y;
}

function openJournal() {
  const root = new THREE.Group();
  root.name = 'open-memory-journal';
  const batch = builder(root);
  const m = materials();
  // 左右封皮支撑页块；书背与轻微起伏的纸页形成连续开本。
  batch.box('journal-cloth-covers', 0.355, 0.006, 0.247, m.wine, 0, 0.003, 0);
  for (const side of [-1, 1]) {
    batch.box(
      'journal-paper-blocks',
      0.168,
      0.01,
      0.23,
      m.paper,
      side * 0.087,
      0.011,
      0,
    );
    const page = new THREE.PlaneGeometry(0.168, 0.23, 18, 12);
    page.rotateX(-Math.PI / 2);
    const p = page.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / 0.168 + 0.5;
      p.setY(i, 0.017 + Math.sin(u * Math.PI) * 0.004);
    }
    page.computeVertexNormals();
    batch.add('journal-curved-pages', page, m.paper, side * 0.087);
  }
  const ink = new THREE.MeshStandardMaterial({
    color: '#968573',
    roughness: 1,
  });
  for (const side of [-1, 1])
    for (let line = 0; line < 7; line++)
      batch.box(
        'journal-handwritten-lines',
        0.09 + (line % 3) * 0.008,
        0.00035,
        0.001,
        ink,
        side * 0.089,
        0.0215,
        -0.071 + line * 0.019,
        0,
      );
  batch.box(
    'journal-bookmark-ribbon',
    0.006,
    0.001,
    0.152,
    m.wine,
    0,
    0.021,
    0.062,
    0,
  );
  batch.finish();
  return root;
}

/** 底 y=0，正面 +Z；2.20×0.68 米，桌面顶高 0.76 米。 */
export function createMemoryDesk(): HomeFurnishing {
  const root = new THREE.Group() as HomeFurnishing;
  root.name = 'memory-desk';
  root.userData.walkObstacle = true;
  root.ready = Promise.resolve();
  const m = materials();
  const batch = builder(root);
  const tabletop = 0.76;
  batch.box(
    'desk-oak-joinery',
    2.2,
    0.055,
    0.68,
    m.oak,
    0,
    tabletop - 0.0275,
    0,
    0.015,
  );
  // 左右落地柜与细长抽屉形成紧凑书写位，膝部留出 0.94 米。
  for (const side of [-1, 1]) {
    batch.box(
      'desk-oak-joinery',
      0.48,
      0.67,
      0.56,
      m.oak,
      side * 0.8,
      0.39,
      -0.018,
    );
    for (const level of [0.265, 0.47, 0.655]) {
      batch.box(
        'desk-walnut-drawer-insets',
        0.424,
        0.151,
        0.018,
        m.walnut,
        side * 0.8,
        level,
        0.274,
      );
      batch.box(
        'desk-brass-drawer-pulls',
        0.088,
        0.012,
        0.025,
        m.brass,
        side * 0.8,
        level + 0.013,
        0.298,
      );
    }
    for (const x of [side * 0.8 - 0.177, side * 0.8 + 0.177])
      for (const z of [-0.21, 0.19])
        batch.box(
          'desk-walnut-drawer-insets',
          0.035,
          0.11,
          0.035,
          m.walnut,
          x,
          0.055,
          z,
        );
  }
  batch.box('desk-oak-joinery', 0.97, 0.05, 0.16, m.oak, 0, 0.683, -0.22);
  batch.box(
    'desk-writing-mat',
    0.61,
    0.004,
    0.345,
    new THREE.MeshStandardMaterial({ color: '#778879', roughness: 0.96 }),
    0.05,
    tabletop + 0.002,
    0.07,
    0.018,
  );
  batch.finish();

  const lamp = createLamp({
    kind: 'table',
    height: 0.61,
    radius: 0.205,
    color: '#ebd7ad',
  });
  lamp.name = 'memory-desk-warm-lamp';
  lamp.position.set(-0.84, tabletop, -0.093);
  markSupported(lamp, tabletop, 'desk-top');
  root.add(lamp);
  root.lightPosition = (lamp.userData.bulbPosition as THREE.Vector3)
    .clone()
    .add(lamp.position);
  root.userData.lightPosition = root.lightPosition;
  root.userData.lightColor = '#ffd18b';
  root.userData.photoWallTarget = new THREE.Vector3(-0.05, 1.6, -0.48);

  // 两摞彼此偏移的旧书、便条和胶卷，与中间清晰的书写区域构成生活痕迹。
  for (const [stackX, stackZ, colors] of [
    [0.75, -0.14, ['#785951', '#6d7d70', '#c19a67']],
    [-0.45, -0.16, ['#bda58a', '#786270']],
  ] as const) {
    let support = tabletop;
    colors.forEach((color, index) => {
      const book = createBook({
        width: 0.039 + index * 0.004,
        height: 0.255 - index * 0.015,
        depth: 0.185,
        color,
      });
      book.rotation.z = -Math.PI / 2;
      book.rotation.y = (index - 1) * 0.11 + (stackX > 0 ? -0.09 : 0.14);
      const h = restOn(
        book,
        stackX + index * 0.007,
        support,
        stackZ + index * 0.005,
      );
      book.name = `desk-book-${stackX > 0 ? 'right' : 'left'}-${index}`;
      markSupported(book, support, index ? 'book-stack' : 'desk-top');
      root.add(book);
      support += h;
    });
  }

  const journal = openJournal();
  journal.rotation.y = -0.12;
  restOn(journal, 0.055, tabletop + 0.004, 0.08);
  markSupported(journal, tabletop + 0.004, 'writing-mat');
  root.add(journal);
  const cup = createCoffeeCup();
  cup.name = 'desk-coffee-cup';
  cup.rotation.y = -0.9;
  restOn(cup, 0.52, tabletop, 0.165);
  markSupported(cup, tabletop, 'desk-top');
  root.add(cup);

  const clutter = new THREE.Group();
  clutter.name = 'desk-letters-and-film';
  const details = builder(clutter);
  const dark = new THREE.MeshStandardMaterial({
    color: '#383735',
    roughness: 0.5,
  });
  for (let i = 0; i < 3; i++) {
    const envelope = new RoundedBoxGeometry(0.2, 0.0015, 0.115, 3, 0.0004);
    envelope.rotateY(-0.13 + i * 0.12);
    details.add(
      'desk-correspondence',
      envelope,
      m.paper,
      -0.5 + i * 0.011,
      tabletop + 0.001 + i * 0.0015,
      0.15,
    );
  }
  // 钢笔圆滑笔杆、金属笔夹和笔尖，均平放于纸张旁。
  const pen = new THREE.CylinderGeometry(0.0045, 0.0045, 0.143, 48);
  pen.rotateZ(Math.PI / 2);
  pen.rotateY(-0.18);
  details.add('desk-fountain-pen', pen, dark, 0.088, tabletop + 0.011, 0.265);
  const nib = new THREE.ConeGeometry(0.0045, 0.024, 48);
  nib.rotateZ(-Math.PI / 2);
  nib.rotateY(-0.18);
  details.add(
    'desk-pen-brass-and-film-caps',
    nib,
    m.brass,
    0.17,
    tabletop + 0.011,
    0.28,
  );
  for (const x of [0.83, 0.9]) {
    details.add(
      'desk-film-canisters',
      new THREE.CylinderGeometry(0.022, 0.022, 0.055, 48),
      dark,
      x,
      tabletop + 0.0275,
      0.13,
    );
    details.add(
      'desk-pen-brass-and-film-caps',
      new THREE.CylinderGeometry(0.024, 0.024, 0.006, 48),
      m.brass,
      x,
      tabletop + 0.058,
      0.13,
    );
  }
  details.finish();
  root.add(clutter);
  root.userData.dimensions = { width: 2.2, depth: 0.68, tableHeight: tabletop };
  root.userData.frontAxis = '+Z';
  return root;
}

let cabinetGlass: THREE.MeshStandardMaterial | undefined;
let cabinetGlassEdge: THREE.MeshStandardMaterial | undefined;
function cabinetGlassMaterial() {
  if (cabinetGlass) return cabinetGlass;
  const material = new THREE.MeshPhysicalMaterial({
    name: 'cabinet-shared-grazing-glass', color: '#d6e8df',
    transparent: true, opacity: 0.16, roughness: 0.10, metalness: 0,
    ior: 1.46, clearcoat: 1, clearcoatRoughness: 0.07,
    transmission: 0, specularIntensity: 1,
    depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
  });
  // 保留标准光照，正面清透、掠角略可读；只编译一次，无每帧材质变动。
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>',
      `float cabinetRim = pow(clamp(1.0 - abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 3.0);
       diffuseColor.a *= mix(0.70, 1.85, cabinetRim);
       #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'cabinet-grazing-clear-glass-v2';
  cabinetGlass = material;
  return material;
}

/** 单层透明面共享材质；保持单次透明绘制，没有昂贵的 transmission。 */
function glassPanel(name: string, w: number, h: number) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), cabinetGlassMaterial());
  mesh.name = name;
  mesh.renderOrder = 2;
  return mesh;
}

/** 仅合并刚性、同材质且无独立交互的陈列细件，保留原零件元数据。 */
function mergeTrim(root: THREE.Object3D, name: string, partNames: string[]) {
  const parts = partNames.map(partName => root.children.find(part => part.name === partName));
  if (!parts.every(part => part instanceof THREE.Mesh)) return;
  const meshes = parts as THREE.Mesh[];
  const first = meshes[0];
  if (Array.isArray(first.material) || first.material.transparent) return;
  const attributeSignature = (geometry: THREE.BufferGeometry) =>
    Object.keys(geometry.attributes).sort().map(key => {
      const attribute = geometry.getAttribute(key);
      return [key, attribute.itemSize, attribute.normalized, attribute.array.constructor.name].join(':');
    }).join(';');
  if (!meshes.every(mesh => mesh.type === 'Mesh' && !mesh.children.length &&
    mesh.visible && mesh.material === first.material && (mesh.material as THREE.Material).visible &&
    mesh.layers.mask === first.layers.mask && mesh.renderOrder === first.renderOrder &&
    mesh.frustumCulled === first.frustumCulled && mesh.castShadow === first.castShadow &&
    mesh.receiveShadow === first.receiveShadow && !mesh.userData.inspectAction &&
    !mesh.userData.inspectHidden && !mesh.userData.dynamic && !mesh.userData.inspectable &&
    !mesh.userData.lightFixture && !mesh.geometry.morphAttributes.position &&
    !Object.keys(mesh.geometry.morphAttributes).length && mesh.geometry.drawRange.start === 0 &&
    mesh.geometry.drawRange.count === Infinity &&
    attributeSignature(mesh.geometry) === attributeSignature(first.geometry))) return;
  for (const mesh of meshes) {
    mesh.updateMatrix();
    if (mesh.matrix.determinant() <= 0) return;
  }
  const indexed = meshes.some(mesh => mesh.geometry.index !== null);
  const geometries = meshes.map(mesh => {
    const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrix);
    if (indexed && !geometry.index)
      geometry.setIndex(Array.from({ length: geometry.getAttribute('position').count }, (_, index) => index));
    geometry.clearGroups();
    return geometry;
  });
  const geometry = mergeGeometries(geometries, false);
  const rigidParts = meshes.map((mesh, index) => ({ name: mesh.name, data: { ...mesh.userData },
    triangleCount: (geometries[index].index?.count ?? geometries[index].getAttribute('position').count) / 3 }));
  geometries.forEach(part => part.dispose());
  if (!geometry) return;
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  const merged = new THREE.Mesh(geometry, first.material);
  merged.name = name;
  merged.layers.mask = first.layers.mask;
  merged.renderOrder = first.renderOrder;
  merged.frustumCulled = first.frustumCulled;
  merged.castShadow = first.castShadow;
  merged.receiveShadow = first.receiveShadow;
  merged.userData.rigidParts = rigidParts;
  root.remove(...meshes);
  root.add(merged);
}

function mergeDisplayedProp(root: THREE.Object3D) {
  if (root.name === 'dji-gift-drone')
    mergeTrim(root, 'drone-rigid-shell-and-four-guards', [
      ...Array.from({ length: 4 }, (_, index) => `drone-propeller-guard-${index}`),
      'drone-continuous-grey-airframe',
    ]);
  else if (root.name === 'pig-ice-cream-keepsake') {
    mergeTrim(root, 'pig-fixed-cream-trim', [
      'pig-cream-broad-hat-brim', 'pig-hat-cream-ring-box-rim', 'pig-hat-flexible-fabric-hinge',
    ]);
    mergeTrim(root, 'pig-rosy-embroidery', ['pig-rosy-ear-lining', 'pig-embroidered-oval-snout']);
    mergeTrim(root, 'pig-dark-embroidery', ['pig-dark-embroidered-eyes', 'pig-paired-embroidered-nostrils']);
    mergeTrim(root, 'pig-white-embroidery-and-velvet', ['pig-white-embroidered-eye-glints', 'pig-white-velvet-ring-cushion']);
  } else if (root.name === 'fuji-xt50-keepsake') {
    const lens = root.getObjectByName('fuji-xf16-50-standard-zoom');
    if (lens) mergeTrim(lens, 'fuji-fixed-lens-barrel-and-baffle', [
      'camera-continuous-stepped-lens-barrel', 'camera-front-element-annular-light-baffle',
    ]);
    mergeTrim(root, 'fuji-fixed-grip-and-eyecup', ['fuji-left-round-evf-eyecup', 'camera-pebbled-black-leather']);
  }
}

/** 2.10×0.52×2.25 米，正面 +Z；上部双玻璃门、下部实木抽屉。 */
export function createGlassDisplayCabinet(
  options: { loadExternalAssets?: boolean } = {},
): HomeFurnishing {
  const root = new THREE.Group() as HomeFurnishing;
  root.name = 'glass-memory-display-cabinet';
  root.userData.walkObstacle = true;
  const m = materials();
  const frame = builder(root, 1);
  const metal = new THREE.MeshStandardMaterial({ name: 'cabinet-modern-graphite-frame',
    color: '#363b38', metalness: .65, roughness: .4 });
  const paleOak = m.oak.clone();
  paleOak.name = 'cabinet-modern-natural-oak';
  paleOak.color.set('#b9a487');
  root.userData.furnitureStyle = 'slim-metal-and-oak-display';
  // 现代展示柜使用平整浅木基座、细金属框与玻璃，无冠沿和抽屉嵌线。
  frame.box('cabinet-modern-oak-base', 2.1, .32, .52, paleOak, 0, .21, 0);
  frame.box('cabinet-modern-top', 2.1, .036, .52, metal, 0, 2.232, 0);
  frame.box('cabinet-modern-oak-back', 1.992, 1.8, .017, paleOak, 0, 1.305, -.241);
  for (const x of [-1.032, 1.032]) for (const z of [-.242, .242])
    frame.box('cabinet-modern-metal-uprights', .036, 1.844, .036, metal, x, 1.292, z);
  for (const x of [-.986, -.026, .026, .986])
    frame.box('cabinet-modern-door-rails', .018, 1.68, .022, metal, x, 1.345, .24);
  for (const x of [-.508, .508]) {
    for (const y of [.521, 2.169])
      frame.box('cabinet-modern-door-rails', .956, .018, .022, metal, x, y, .24);
    frame.box('cabinet-modern-flat-drawer', .99, .26, .018, paleOak, x, .218, .268);
    frame.box('cabinet-modern-recessed-pull', .28, .009, .006, metal, x, .35, .275);
  }
  for (const x of [-.081, .081])
    frame.box('cabinet-modern-handle', .01, .1, .018, metal, x, 1.17, .265);
  for (const x of [-.93, .93]) for (const z of [-.2, .2])
    frame.box('cabinet-modern-feet', .035, .05, .035, metal, x, .025, z);
  cabinetGlassEdge ??= new THREE.MeshStandardMaterial({
    name: 'cabinet-polished-glass-edges', color: '#83a89b', roughness: 0.19, metalness: 0.03,
  });
  const shelfY = [0.64, 1.04, 1.44, 1.84];
  root.shelfSlots = [];
  for (const [level, y] of shelfY.entries()) {
    const shelf = glassPanel(`cabinet-glass-shelf-${level}`, 1.954, 0.405);
    shelf.rotation.x = -Math.PI / 2;
    shelf.position.set(0, y, -0.0125);
    shelf.userData.supportPlane = y;
    shelf.userData.nominalThickness = 0.008;
    root.add(shelf);
    for (const side of [-1, 1])
      frame.box('cabinet-polished-glass-shelf-edges', 0.003, 0.008, 0.405,
        cabinetGlassEdge, side * 0.9755, y - 0.004, -0.0125, 0.001);
    frame.box('cabinet-polished-glass-shelf-edges', 1.954, 0.008, 0.003,
      cabinetGlassEdge, 0, y - 0.004, -0.2135, 0.001);
    frame.box(
      'cabinet-shelf-edge-trims',
      1.954,
      0.008,
      0.011,
      m.brass,
      0,
      y - 0.004,
      0.1955,
      0.001,
    );
    for (const x of [-0.95, 0.95])
      frame.box(
        'cabinet-shelf-support-cleats',
        0.02,
        0.016,
        0.39,
        m.oak,
        x,
        y - 0.016,
        -0.015,
      );
    // 保留三列展位的旧索引；左右两列对应玻璃门的真实视觉中心。
    for (const [index, x] of [-0.508, 0, 0.508].entries())
      root.shelfSlots.push({
        id: `shelf-${level}-slot-${index}`,
        position: new THREE.Vector3(x, y + 0.001, -0.018),
        maxWidth: 0.48,
        maxDepth: 0.32,
        maxHeight: 0.32,
        occupied: false,
      });
  }
  for (const x of [-0.508, 0.508]) {
    const door = glassPanel(
      `cabinet-glass-door-${x < 0 ? 'left' : 'right'}`,
      0.924,
      1.616,
    );
    door.position.set(x, 1.345, 0.241);
    root.add(door);
  }
  for (const side of [-1, 1]) {
    const pane = glassPanel(`cabinet-glass-side-${side}`, 0.39, 1.64);
    pane.rotation.y = Math.PI / 2;
    pane.position.set(side * 1.018, 1.345, 0);
    root.add(pane);
  }
  frame.finish();
  addCabinetLighting(root);

  const book = createBook({
    width: 0.05,
    height: 0.245,
    depth: 0.165,
    color: '#6c7d70',
  });
  book.rotation.y = 0.09;
  const bookSlot = root.shelfSlots[10];
  // 收藏书竖放在右格内侧，避开中缝门框，给相机镜头和遮光罩留出净空。
  restOn(book, 0.19, bookSlot.position.y, -0.07);
  markSupported(book, bookSlot.position.y, bookSlot.id);
  root.add(book);
  bookSlot.occupied = true;

  // 纪念礼物各占独立层板位置，正面朝柜门，避免中央门框遮挡。
  const keepsakes: [THREE.Group, number, number, number][] = [
    [createPigIceCream({ coneHeightScale: 2 }), 6, 0.08, 0.75],
    [createPoohCrystalGlobe(), 8, -0.08, 1],
    [createDjiGiftDrone(), 5, -0.16, 2],
    [createCasioCalculator(), 0, 0.06, 1],
    [createBrickPolaroid(), 2, -0.08, 1],
    [createSonyA7CII(), 9, THREE.MathUtils.degToRad(45), 1.25],
    [createFujiXT50(), 11, THREE.MathUtils.degToRad(-45), 1.25],
  ];
  for (const [keepsake, index, yaw, displayScale] of keepsakes) {
    mergeDisplayedProp(keepsake);
    const slot = root.shelfSlots[index];
    keepsake.rotation.y = yaw;
    keepsake.scale.setScalar(displayScale);
    keepsake.userData.displayScale = displayScale;
    keepsake.userData.inspectable = true;
    keepsake.userData.dynamic = true;
    if (keepsake.name === 'dji-gift-drone')
      keepsake.userData.inspectPitch = 0.4;
    if (index === 9 || index === 11) keepsake.userData.inspectYaw = yaw;
    // 用旋转和缩放后的真实外包中心对齐各格；长镜头也按整机居中。
    restOn(keepsake, slot.position.x, slot.position.y, slot.position.z);
    markSupported(keepsake, slot.position.y, slot.id);
    root.add(keepsake);
    slot.occupied = true;
  }

  // 500 天礼物占用原第二层左空格；绒面台座和项链共享陈列原点。
  const necklaceSlot = root.shelfSlots[3];
  const necklaceDisplay = createLucreceNecklaceDisplay();
  restOn(necklaceDisplay, necklaceSlot.position.x, necklaceSlot.position.y, necklaceSlot.position.z);
  const necklaceStand = necklaceDisplay.getObjectByName('lucrece-velvet-bust')!;
  const necklace = necklaceDisplay.getObjectByName('lucrece-necklace')!;
  for (const item of [necklaceStand, necklace]) {
    item.position.add(necklaceDisplay.position);
    item.userData.displaySlotId = necklaceSlot.id;
    root.add(item);
  }
  necklaceStand.userData.supportPlane = necklaceSlot.position.y;
  necklaceStand.userData.collectibleTarget = necklace.name;
  // 台座不加入 supportSurface 拾取集合；拿起时只展示完整项链。
  markSupported(necklace, new THREE.Box3().setFromObject(necklace, true).min.y, necklaceStand.name);
  necklace.userData.dynamic = true;
  necklaceSlot.occupied = true;

  root.userData.shelfSlots = root.shelfSlots;
  root.userData.dimensions = { width: 2.1, depth: 0.52, height: 2.25 };
  root.userData.frontAxis = '+Z';
  root.userData.externalModel = {
    source: 'KhronosGroup/glTF-Sample-Assets/Models/AntiqueCamera',
    author: 'Maximillan Kamps (UX3D, 2018)',
    license: 'CC0-1.0',
    status: options.loadExternalAssets === false ? 'skipped' : 'loading',
  };
  root.ready =
    options.loadExternalAssets === false ? Promise.resolve() : loadCamera(root);
  return root;
}

/** 每层玻璃板下方各有两个真实灯槽，短距离暖光覆盖独立陈列区。 */
function addCabinetLighting(root: THREE.Group) {
  const fixture = new THREE.Group();
  fixture.name = 'cabinet-integrated-lighting';
  const housing = builder(fixture, 1);
  const metal = new THREE.MeshStandardMaterial({
    color: '#b1996f',
    metalness: 0.55,
    roughness: 0.46,
  });
  const diffuserMaterial = new THREE.MeshStandardMaterial({
    color: '#fff0c9',
    emissive: '#ffd692',
    emissiveIntensity: 1.0,
    roughness: 0.90,
    metalness: 0,
  });
  for (const [level, upperY] of [1.04, 1.44, 1.84, 2.15].entries()) {
    const offsetY = upperY - 2.15;
    const diffuserParts: THREE.BufferGeometry[] = [];
    const mergedDiffuserName = `cabinet-led-shelf-${level}-diffusers`;
    for (const [index, x] of [-0.508, 0.508].entries()) {
      // U 形槽底部向下敞开；前沿不挡住站在柜前看到的柔光罩。
      housing.box(
        'cabinet-led-channel-housings',
        0.91,
        0.007,
        0.037,
        metal,
        x,
        2.1435 + offsetY,
        0.167,
      );
      for (const z of [0.152, 0.182])
        housing.box(
          'cabinet-led-channel-housings',
          0.91,
          0.023,
          0.007,
          metal,
          x,
          2.132 + offsetY,
          z,
        );
      for (const end of [-1, 1])
        housing.box(
          'cabinet-led-channel-housings',
          0.007,
          0.023,
          0.037,
          metal,
          x + end * 0.4515,
          2.132 + offsetY,
          0.167,
        );
      const diffuserName =
        level === 3 ? `cabinet-led-diffuser-${index}` : mergedDiffuserName;
      const diffuserGeometry = new RoundedBoxGeometry(
        0.892,
        0.008,
        0.024,
        2,
        0.0025,
      );
      if (level === 3) {
        const diffuser = new THREE.Mesh(diffuserGeometry, diffuserMaterial);
        diffuser.name = diffuserName;
        diffuser.position.set(x, 2.12 + offsetY, 0.167);
        diffuser.userData.lightFixture = true;
        fixture.add(diffuser);
      } else {
        // 同层两段罩没有单独交互、透明排序或独立动画，合并时保留中间实体间隙。
        diffuserParts.push(
          diffuserGeometry.translate(x, 2.12 + offsetY, 0.167),
        );
      }
      // 柔光罩底面发光，光锥朝下、朝内；不在玻璃门中央放点光源。
      const light = new THREE.SpotLight(
        '#ffe0ae',
        level === 3 ? 0.8 : 0.78,
        0.68,
        1.25,
        0.62,
        2,
      );
      light.name =
        level === 3
          ? index === 0
            ? 'display-cabinet-light'
            : 'display-cabinet-light-right'
          : `display-cabinet-shelf-${level}-light-${index}`;
      light.position.set(x, 2.116 + offsetY, 0.167);
      light.target.position.set(x, 0.72 + level * 0.4, -0.012);
      light.castShadow = false;
      light.userData.fixtureName = diffuserName;
      fixture.add(light, light.target);
    }
    if (diffuserParts.length) {
      const geometry = mergeGeometries(diffuserParts, false);
      for (const part of diffuserParts) part.dispose();
      if (!geometry) throw new Error('展柜同层柔光罩合并失败');
      const diffuser = new THREE.Mesh(geometry, diffuserMaterial);
      diffuser.name = mergedDiffuserName;
      diffuser.userData.lightFixture = true;
      diffuser.userData.fixtureSegments = 2;
      fixture.add(diffuser);
    }
  }
  fixture.userData.litCompartments = 8;
  housing.finish();
  root.add(fixture);
}

async function loadCamera(root: HomeFurnishing) {
  try {
    if (isObjectDisposed(root)) { root.userData.externalModel.status = 'cancelled'; return; }
    const { default: antiqueCameraAsset } = await import('../../../assets/models/home/antique-camera.json');
    if (isObjectDisposed(root)) { root.userData.externalModel.status = 'cancelled'; return; }
    const gltf = await new GLTFLoader().loadAsync(antiqueCameraAsset.dataURI);
    const miniature = gltf.scene;
    if (isObjectDisposed(root)) {
      disposeObject(miniature, [], { closeImageBitmaps: true });
      root.userData.externalModel.status = 'cancelled';
      return;
    }
    miniature.name = 'cc0-antique-camera-collectible';
    miniature.rotation.y = -0.2;
    miniature.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(miniature);
    const size = bounds.getSize(new THREE.Vector3());
    miniature.scale.multiplyScalar(
      Math.min(0.3 / size.y, 0.38 / size.x, 0.285 / size.z),
    );
    const slot = root.shelfSlots![1];
    restOn(miniature, slot.position.x, slot.position.y, slot.position.z);
    markSupported(miniature, slot.position.y, slot.id);
    miniature.traverse(object => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = object.receiveShadow = true;
        object.userData.importedModel = 'Khronos AntiqueCamera, CC0-1.0';
      }
    });
    root.add(miniature);
    slot.occupied = true;
    root.userData.externalModel.status = 'loaded';
  } catch (error) {
    if (isObjectDisposed(root)) { root.userData.externalModel.status = 'cancelled'; return; }
    root.userData.externalModel.status = 'failed';
    root.userData.externalModel.error =
      error instanceof Error ? error.message : String(error);
  }
}

function diningChair() {
  const root = new THREE.Group();
  root.name = 'bentwood-dining-chair';
  const m = materials();
  const wood = builder(root);
  wood.box(
    'chair-walnut-seat',
    0.46,
    0.042,
    0.46,
    m.walnut,
    0,
    0.439,
    0,
    0.019,
  );
  const upholstery = new THREE.MeshStandardMaterial({
    color: '#8d645a',
    map: surfaceTexture('fabric', 958),
    roughness: 0.96,
  });
  wood.box(
    'chair-warm-upholstery',
    0.4,
    0.028,
    0.4,
    upholstery,
    0,
    0.474,
    0.01,
    0.012,
  );
  for (const x of [-0.168, 0.168])
    for (const z of [-0.165, 0.165]) {
      const leg = new THREE.CylinderGeometry(0.016, 0.022, 0.419, 48);
      wood.add('chair-continuous-bentwood-frame', leg, m.walnut, x, 0.2095, z);
    }
  const bow = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.18, 0.43, -0.19),
    new THREE.Vector3(-0.21, 0.67, -0.2),
    new THREE.Vector3(-0.17, 0.835, -0.25),
    new THREE.Vector3(0, 0.87, -0.28),
    new THREE.Vector3(0.17, 0.835, -0.25),
    new THREE.Vector3(0.21, 0.67, -0.2),
    new THREE.Vector3(0.18, 0.43, -0.19),
  ]);
  wood.add(
    'chair-continuous-bentwood-frame',
    new THREE.TubeGeometry(bow, 72, 0.021, 12, false),
    m.walnut,
  );
  for (const x of [-0.085, 0.085]) {
    const spindle = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, 0.457, -0.19),
      new THREE.Vector3(x, 0.65, -0.255),
      new THREE.Vector3(x, 0.855, -0.268),
    ]);
    wood.add(
      'chair-continuous-bentwood-frame',
      new THREE.TubeGeometry(spindle, 36, 0.011, 12, false),
      m.walnut,
    );
  }
  wood.finish();
  return root;
}

/** 四人餐桌，桌面 1.55×0.90 米/高 0.76 米，含椅整体约 2.15×1.90 米。 */
export function createDiningSet(): HomeFurnishing {
  const root = new THREE.Group() as HomeFurnishing;
  root.name = 'four-seat-family-dining-set';
  root.ready = Promise.resolve();
  root.userData.walkObstacle = true;
  const m = materials();
  const table = builder(root);
  table.box('dining-oak-table', 1.55, 0.05, 0.9, m.oak, 0, 0.735, 0, 0.022);
  for (const x of [-0.61, 0.61])
    for (const z of [-0.3, 0.3])
      table.add(
        'dining-tapered-walnut-legs',
        new THREE.CylinderGeometry(0.035, 0.022, 0.71, 48),
        m.walnut,
        x,
        0.355,
        z,
      );
  table.box('dining-oak-table', 1.27, 0.065, 0.045, m.oak, 0, 0.674, -0.3);
  table.box('dining-oak-table', 1.27, 0.065, 0.045, m.oak, 0, 0.674, 0.3);
  const runner = new THREE.MeshStandardMaterial({
    color: '#73867a',
    map: surfaceTexture('fabric', 966),
    roughness: 1,
  });
  table.box(
    'dining-sage-runner',
    1.22,
    0.004,
    0.32,
    runner,
    0,
    0.762,
    0,
    0.001,
  );
  table.finish();
  for (const [index, x, z, angle] of [
    [0, -0.42, 0.7, Math.PI],
    [1, 0.42, 0.7, Math.PI],
    [2, -0.42, -0.7, 0],
    [3, 0.42, -0.7, 0],
  ]) {
    const chair = diningChair();
    chair.name = `dining-chair-${index}`;
    chair.rotation.y = angle;
    chair.position.set(x, 0, z);
    root.add(chair);
  }
  const teapot = createTeapot();
  teapot.scale.setScalar(0.72);
  teapot.rotation.y = 0.4;
  restOn(teapot, -0.19, 0.764, 0);
  markSupported(teapot, 0.764, 'dining-runner');
  root.add(teapot);
  for (const x of [-0.43, 0.44]) {
    const cup = createCoffeeCup();
    cup.scale.setScalar(0.8);
    cup.rotation.y = x < 0 ? Math.PI : 0;
    restOn(cup, x, 0.76, 0.235);
    markSupported(cup, 0.76, 'dining-table');
    root.add(cup);
  }
  root.userData.tableTop = 0.76;
  root.userData.dimensions = { width: 1.55, depth: 0.9, height: 0.76 };
  root.userData.layoutClearance = { width: 1.8, depth: 2.04 };
  return root;
}

/** 2.90×0.60 米的紧凑厨房；暖奶油漆门、真实凹入水槽及曲面龙头。 */
export function createKitchenBlock(): HomeFurnishing {
  const root = new THREE.Group() as HomeFurnishing;
  root.name = 'sage-oak-family-kitchen';
  root.ready = Promise.resolve();
  root.userData.walkObstacle = true;
  root.userData.frontAxis = '+Z';
  const m = materials();
  const stone = mineralSurface('#e4dac7', 'stone');
  const sage = mineralSurface('#d8c4a5', 'paint').clone();
  // 柜漆只呈现均匀缎面高光，不复用石材的云纹、凹凸与粗糙度起伏。
  // 局部克隆保留台面、水槽、陶器及其他房间原有的共享矿物贴图。
  sage.name = 'kitchen-warm-satin-cabinet-paint';
  sage.map = sage.bumpMap = sage.roughnessMap = null;
  sage.bumpScale = 0;
  sage.roughness = .84;
  sage.envMapIntensity = .28;
  const pulls = m.walnut.clone(); // 木质拉手保留独立构件名称与原绘制预算。
  // 保留 home-waxed-wood 标识以沿实际长度铺木纹；独立材质引用仍单独合并拉手。
  root.userData.furnitureStyle = 'modern-flat-front-kitchen';
  const frame = builder(root);
  frame.box('kitchen-oak-joinery', 2.9, 0.024, 0.56, m.oak, 0, 0.122, -0.02);
  frame.box('kitchen-oak-joinery', 2.9, 0.752, 0.022, m.oak, 0, 0.504, -0.285);
  for (const x of [-1.438, -0.71, 0.71, 1.438])
    frame.box(
      'kitchen-oak-joinery',
      0.024,
      0.752,
      0.53,
      m.oak,
      x,
      0.504,
      -0.018,
    );
  frame.box('kitchen-oak-joinery', 2.73, 0.1, 0.44, m.walnut, 0, 0.05, -0.065);
  for (const x of [-1.075, -0.365, 0.365, 1.075]) {
    frame.box(
      'kitchen-sage-cabinet-doors',
      0.684,
      0.714,
      0.024,
      sage,
      x,
      0.49,
      0.269,
    );
    frame.box(
      'kitchen-graphite-edge-pulls',
      0.26,
      0.007,
      0.016,
      pulls,
      x,
      0.829,
      0.284,
    );
  }
  // 中央台面挤出真实椭圆孔；水槽内壁从孔口下降，不与实心台面重叠。
  for (const x of [-0.915, 0.915])
    frame.box(
      'kitchen-stone-countertops',
      1.07,
      0.04,
      0.6,
      stone,
      x,
      0.89,
      0,
      0.006,
    );
  const counter = new THREE.Shape();
  counter.moveTo(-0.38, -0.3);
  counter.lineTo(0.38, -0.3);
  counter.lineTo(0.38, 0.3);
  counter.lineTo(-0.38, 0.3);
  counter.closePath();
  const hole = new THREE.Path();
  hole.absellipse(0, 0, 0.26, 0.18, 0, Math.PI * 2, true, 0);
  counter.holes.push(hole);
  const slab = new THREE.ExtrudeGeometry(counter, {
    depth: 0.04,
    bevelEnabled: false,
    curveSegments: 64,
  });
  slab.rotateX(-Math.PI / 2);
  frame.add('kitchen-cutout-countertop', slab, stone, 0, 0.87, 0);
  const sinkFinish = mineralSurface('#d7c5a7', 'stone');
  const faucetFinish = new THREE.MeshStandardMaterial({
    color: '#ae8d60', metalness: .28, roughness: .65, envMapIntensity: .3,
  });
  const basinProfile = [
    new THREE.Vector2(0, -0.13),
    new THREE.Vector2(0.145, -0.13),
    new THREE.Vector2(0.177, -0.12),
    new THREE.Vector2(0.216, -0.032),
    new THREE.Vector2(0.255, 0.001),
    new THREE.Vector2(0.257, 0.005),
    new THREE.Vector2(0.245, 0.008),
    new THREE.Vector2(0.22, 0.008),
    new THREE.Vector2(0.213, 0.002),
    new THREE.Vector2(0.2, -0.027),
    new THREE.Vector2(0.165, -0.106),
    new THREE.Vector2(0.142, -0.11),
    new THREE.Vector2(0, -0.11),
  ];
  const basin = new THREE.LatheGeometry(basinProfile, 80);
  basin.scale(1.15, 1, 0.8);
  frame.add('kitchen-real-hollow-sink', basin, sinkFinish, 0, 0.91, 0);
  const faucet = new THREE.CubicBezierCurve3(
    new THREE.Vector3(0, 0.916, -0.256),
    new THREE.Vector3(0, 1.31, -0.27),
    new THREE.Vector3(0, 1.23, 0.026),
    new THREE.Vector3(0, 1.118, 0.013),
  );
  frame.add(
    'kitchen-smooth-brass-faucet',
    new THREE.TubeGeometry(faucet, 72, 0.013, 16, false),
    faucetFinish,
  );
  frame.add(
    'kitchen-brass-handles',
    new THREE.CylinderGeometry(0.025, 0.025, 0.015, 48),
    m.brass,
    0,
    0.918,
    -0.256,
  );
  const outlet = new THREE.TorusGeometry(0.0118, 0.00125, 8, 40);
  outlet.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 0, 1), faucet.getTangent(1).normalize()));
  const outletPoint = faucet.getPoint(1);
  frame.add('kitchen-faucet-eased-outlet', outlet, faucetFinish,
    outletPoint.x, outletPoint.y, outletPoint.z);
  frame.box('kitchen-countertop-support-apron', 2.86, 0.018, 0.024,
    m.walnut, 0, 0.861, 0.272, 0.003);
  frame.box(
    'kitchen-warm-backsplash',
    2.9,
    1.17,
    0.026,
    stone,
    0,
    1.515,
    -0.284,
  );
  for (const x of [-1.065, 1.065]) {
    frame.box(
      'kitchen-oak-upper-cabinets',
      0.67,
      0.83,
      0.32,
      m.oak,
      x,
      1.685,
      -0.11,
    );
    frame.box(
      'kitchen-sage-upper-doors',
      0.622,
      0.778,
      0.022,
      sage,
      x,
      1.685,
      0.066,
    );
    frame.box(
      'kitchen-graphite-edge-pulls',
      0.22,
      0.007,
      0.016,
      pulls,
      x,
      1.305,
      0.079,
    );
  }
  const window = new THREE.MeshStandardMaterial({
    color: '#cddbd4',
    roughness: 0.65,
    emissive: '#acbdaf',
    emissiveIntensity: 0.18,
  });
  frame.box(
    'kitchen-soft-window-glass',
    1.25,
    0.75,
    0.012,
    window,
    0,
    1.638,
    -0.263,
    0,
  );
  for (const x of [-0.652, 0, 0.652])
    frame.box(
      'kitchen-oak-window-mullions',
      0.031,
      0.81,
      0.047,
      m.oak,
      x,
      1.638,
      -0.235,
    );
  for (const y of [1.233, 1.638, 2.043])
    frame.box(
      'kitchen-oak-window-mullions',
      1.335,
      0.032,
      0.047,
      m.oak,
      0,
      y,
      -0.235,
    );
  const black = new THREE.MeshStandardMaterial({
    color: '#343c37',
    roughness: 0.34,
  });
  frame.box(
    'kitchen-induction-hob',
    0.47,
    0.007,
    0.4,
    black,
    0.94,
    0.9135,
    -0.016,
    0.006,
  );
  for (const [x, z] of [
    [0.827, -0.105],
    [1.055, 0.075],
  ]) {
    const ring = new THREE.TorusGeometry(0.07, 0.0012, 8, 64);
    ring.rotateX(Math.PI / 2);
    frame.add('kitchen-hob-burner-outlines', ring, faucetFinish, x, 0.9181, z);
  }
  const strip = new THREE.MeshStandardMaterial({
    color: '#ffe1a5',
    emissive: '#ffc77b',
    emissiveIntensity: 0.22,
  });
  const unlitStrip = strip.clone();
  unlitStrip.emissiveIntensity = 0;
  for (const x of [-1.065, 1.065])
    frame.box(
      x < 0
        ? 'kitchen-warm-cabinet-task-strip-left'
        : 'kitchen-warm-cabinet-task-strip-right',
      0.58,
      0.007,
      0.012,
      x < 0 ? strip : unlitStrip,
      x,
      1.266,
      0.017,
      0,
    );
  frame.finish();

  const kettle = createTeapot();
  kettle.scale.setScalar(0.79);
  kettle.rotation.y = -0.3;
  restOn(kettle, 0.94, 0.918, -0.035);
  markSupported(kettle, 0.918, 'induction-hob');
  root.add(kettle);
  const chopping = new THREE.Group();
  chopping.name = 'kitchen-oak-chopping-board';
  const board = builder(chopping);
  board.box(
    'kitchen-chopping-board',
    0.38,
    0.015,
    0.28,
    m.walnut,
    -0.88,
    0.9175,
    0.015,
    0.009,
  );
  board.finish();
  root.add(chopping);
  root.userData.dimensions = { width: 2.9, depth: 0.6, height: 2.1 };
  root.userData.sink = {
    hole: [0.52, 0.36],
    basinDepth: 0.11,
    rimHeight: 0.918,
  };
  return root;
}
