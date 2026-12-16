import * as THREE from 'three';
import { HeartCurve } from 'three/examples/jsm/curves/CurveExtras.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { generateRibbonGeometryClass } from '../../assets/models/gifts/RibbonGeometry';
import { disposeObject, isObjectDisposed, surfaceTexture } from './materials';

/** 外部模型和组件的完整出处见 assets/models/gifts/NOTICE.md。 */
const RibbonGeometry = generateRibbonGeometryClass({ THREE });
const satin = (color: string) =>
  new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.36,
    metalness: 0.12,
    sheen: 0.65,
    sheenColor: new THREE.Color(color),
    sheenRoughness: 0.45,
    side: THREE.DoubleSide,
  });
function add(
  root: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  root.add(mesh);
  return mesh;
}

/** yomotsu 的 RibbonGeometry：有实际宽度的扭转缎带，并非圆管。 */
export function createSatinBow(size: number, color: string) {
  const root = new THREE.Group();
  root.name = 'satin-ribbon-bow';
  const material = satin(color);
  for (const sign of [-1, 1]) {
    const loop = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.015, 0),
      new THREE.Vector3(sign * 0.17, 0.2, -0.045),
      new THREE.Vector3(sign * 0.31, 0.15, 0.015),
      new THREE.Vector3(sign * 0.23, 0.035, 0.08),
      new THREE.Vector3(0, 0.015, 0),
    ]);
    const path = new THREE.CurvePath<THREE.Vector3>();
    path.add(loop);
    add(root, new RibbonGeometry(path, 64, 0.09, sign * 0.28), material);
    const tailPath = new THREE.CurvePath<THREE.Vector3>();
    tailPath.add(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(sign * 0.035, 0.01, 0.01),
        new THREE.Vector3(sign * 0.11, 0.03, 0.15),
        new THREE.Vector3(sign * 0.17, 0.007, 0.32),
        new THREE.Vector3(sign * 0.2, -0.035, 0.44),
      ]),
    );
    add(root, new RibbonGeometry(tailPath, 40, 0.105, sign * 0.08), material);
  }
  add(
    root,
    new RoundedBoxGeometry(0.13, 0.085, 0.105, 4, 0.024),
    material,
    0,
    0.035,
  );
  root.scale.setScalar(size);
  return root;
}

/** hectopod 的静态坐姿毛绒熊；骨骼已经在上游烘焙，无逐帧蒙皮成本。 */
export async function loadTeddyBear(target: THREE.Group) {
  if (isObjectDisposed(target)) { target.userData.assetCancelled = true; return; }
  const { GLTFLoader } = await import(
    'three/examples/jsm/loaders/GLTFLoader.js'
  );
  const asset = await import('../../assets/models/gifts/teddy-bear.json');
  if (isObjectDisposed(target)) { target.userData.assetCancelled = true; return; }
  const model = (await new GLTFLoader().loadAsync(asset.dataURI)).scene;
  if (isObjectDisposed(target)) {
    disposeObject(model, [], { closeImageBitmaps: true });
    target.userData.assetCancelled = true;
    return;
  }
  model.name = 'hectopod-teddy-bear';
  const fabric = surfaceTexture('fabric', 811);
  fabric.repeat.set(9, 9);
  fabric.colorSpace = THREE.NoColorSpace;
  model.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    object.castShadow = object.receiveShadow = true;
    for (const material of Array.isArray(object.material)
      ? object.material
      : [object.material]) {
      if (!(material instanceof THREE.MeshStandardMaterial)) continue;
      material.side = THREE.FrontSide;
      if (material.name === 'fur') {
        material.color.set('#dfcaa3');
        material.roughness = 0.91;
        material.bumpMap = fabric;
        material.bumpScale = 0.0008;
        if (material instanceof THREE.MeshPhysicalMaterial) {
          material.sheen = 0.22;
          material.sheenColor.set('#fff0d8');
        }
      } else if (material.name === 'ribbon') {
        material.color.set('#963d49');
        material.roughness = 0.38;
      } else if (material.name === 'nose' || material.name === 'thread') {
        material.color.set('#523a30');
      }
    }
  });
  // 上游的 Blender -Y 正面在 glTF 中已是 +Z，保持面朝礼盒前方。
  model.rotation.y = 0;
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  const scale = 0.7 / Math.max(size.x, size.y, size.z);
  model.scale.setScalar(scale);
  model.position.set(
    -(bounds.min.x + bounds.max.x) * 0.5 * scale,
    -bounds.min.y * scale,
    -(bounds.min.z + bounds.max.z) * 0.5 * scale,
  );
  target.clear();
  target.add(model);
  target.userData.assetSource = 'hectopod / Teddy bears / CC BY 4.0';
  target.userData.assetReady = true;
}

/** Three.js 官方 HeartCurve 加圆润倒角、逐节链环与丝绒内托。 */
export function createPendantGift() {
  const root = new THREE.Group();
  root.name = 'heart-pendant-gift';
  const velvet = new THREE.MeshStandardMaterial({
    color: '#4d3845',
    roughness: 0.94,
    bumpMap: surfaceTexture('fabric', 810),
    bumpScale: 0.002,
  });
  add(
    root,
    new RoundedBoxGeometry(0.54, 0.095, 0.48, 5, 0.04),
    velvet,
    0,
    0.07,
  );
  const gold = new THREE.MeshPhysicalMaterial({
    color: '#e7c782',
    metalness: 0.88,
    roughness: 0.22,
    clearcoat: 0.3,
  });
  const shape = new THREE.Shape();
  const curve = new HeartCurve(0.006);
  curve.getPoints(160).forEach((point, index) => {
    if (index === 0) shape.moveTo(point.x, point.y);
    else shape.lineTo(point.x, point.y);
  });
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelSize: 0.009,
    bevelThickness: 0.008,
    bevelSegments: 8,
    curveSegments: 64,
    steps: 1,
  });
  const pendant = add(root, geometry, gold, 0, 0.141, 0.12);
  pendant.rotation.x = -Math.PI / 2;
  const rim = add(
    root,
    new THREE.TubeGeometry(curve, 160, 0.003, 8, true),
    gold,
    0,
    0.157,
    0.12,
  );
  rim.rotation.x = -Math.PI / 2;
  const linkGeometry = new THREE.TorusGeometry(0.013, 0.0022, 10, 24);
  const links: THREE.BufferGeometry[] = [];
  const transform = new THREE.Object3D();
  for (let i = 0; i < 42; i++) {
    const angle = (i / 42) * Math.PI * 2;
    transform.position.set(
      Math.sin(angle) * 0.178,
      0.134 + (i % 2) * 0.0015,
      Math.cos(angle) * 0.14 - 0.04,
    );
    transform.rotation.set(Math.PI / 2, i % 2 ? 0.65 : -0.45, -angle);
    transform.updateMatrix();
    links.push(linkGeometry.clone().applyMatrix4(transform.matrix));
  }
  // 固定链环烘焙成一份几何，42 个环只需一次绘制，保持逐顶点净距可审计。
  const chain = mergeGeometries(links, false);
  if (chain) add(root, chain, gold).name = 'merged-necklace-chain';
  for (const link of links) link.dispose();
  linkGeometry.dispose();
  const bail = add(
    root,
    new THREE.TorusGeometry(0.014, 0.003, 12, 32),
    gold,
    0,
    0.147,
    0.032,
  );
  bail.rotation.x = -Math.PI / 2;
  root.userData.assetSource = 'Three.js / HeartCurve / MIT';
  return root;
}

/**
 * Ansaafanas/birthday-surprise (MIT) 的纸芯 + 双面纸张 + 封口铰链结构。
 * 独立的实体封口和蜡印提供近景细节，表面与体积均参与场景光照。
 */
export function createLetterGift() {
  const root = new THREE.Group();
  root.name = 'winter-letter-gift';
  const envelope = new THREE.Group();
  envelope.name = 'layered-envelope';
  envelope.rotation.set(-Math.PI / 2, 0, -0.12);
  envelope.position.y = 0.085;
  root.add(envelope);
  const paper = new THREE.MeshStandardMaterial({
    color: '#eddfc5',
    roughness: 0.92,
    bumpMap: surfaceTexture('fabric', 812),
    bumpScale: 0.0007,
  });
  const width = 0.58;
  const height = 0.37;
  const depth = 0.014;
  // 沿用上游的实体纸芯，正反面保持各自的几何深度，避免面重叠。
  add(envelope, new RoundedBoxGeometry(width, height, depth, 4, 0.005), paper);
  const front = add(
    envelope,
    new THREE.PlaneGeometry(width - 0.012, height - 0.012),
    paper,
    0,
    0,
    depth / 2 + 0.0015,
  );
  const back = add(
    envelope,
    new THREE.PlaneGeometry(width - 0.012, height - 0.012),
    paper,
    0,
    0,
    -(depth / 2 + 0.0015),
  );
  back.rotation.y = Math.PI;
  front.name = 'envelope-front';
  back.name = 'envelope-back';
  const foldPaper = paper.clone();
  foldPaper.color.set('#f3e7d1');
  foldPaper.side = THREE.DoubleSide;
  const fold = new THREE.Shape();
  fold.moveTo(-width / 2 + 0.004, 0);
  fold.lineTo(width / 2 - 0.004, 0);
  fold.quadraticCurveTo(0.14, -0.105, 0.018, -0.212);
  fold.quadraticCurveTo(0, -0.224, -0.018, -0.212);
  fold.lineTo(-width / 2 + 0.004, 0);
  const flapPivot = new THREE.Group();
  flapPivot.name = 'envelope-flap-hinge';
  flapPivot.position.set(0, height / 2, depth / 2 + 0.003);
  envelope.add(flapPivot);
  add(
    flapPivot,
    new THREE.ExtrudeGeometry(fold, {
      depth: 0.002,
      bevelEnabled: false,
      curveSegments: 48,
    }),
    foldPaper,
  );
  const trim = new THREE.MeshStandardMaterial({
    color: '#cba764',
    metalness: 0.52,
    roughness: 0.38,
  });
  const border = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.268, 0.177, 0.013),
    new THREE.Vector3(-0.014, -0.023, 0.013),
    new THREE.Vector3(0, -0.027, 0.013),
    new THREE.Vector3(0.014, -0.023, 0.013),
    new THREE.Vector3(0.268, 0.177, 0.013),
  ]);
  add(envelope, new THREE.TubeGeometry(border, 64, 0.0016, 6, false), trim);
  const wax = new THREE.MeshPhysicalMaterial({
    color: '#9a3747',
    roughness: 0.45,
    clearcoat: 0.25,
  });
  const seal = add(
    envelope,
    new THREE.CylinderGeometry(0.045, 0.047, 0.01, 64),
    wax,
    0,
    -0.026,
    0.022,
  );
  seal.rotation.x = Math.PI / 2;
  const ring = add(
    envelope,
    new THREE.TorusGeometry(0.033, 0.0017, 8, 64),
    trim,
    0,
    -0.026,
    0.029,
  );
  ring.name = 'wax-seal-gold-impression';
  const impression = new THREE.Shape();
  new HeartCurve(0.0009).getPoints(96).forEach((p, i) => {
    if (i === 0) impression.moveTo(p.x, p.y);
    else impression.lineTo(p.x, p.y);
  });
  impression.closePath();
  add(
    envelope,
    new THREE.ExtrudeGeometry(impression, {
      depth: 0.0007,
      bevelEnabled: false,
    }),
    trim,
    0,
    -0.026,
    0.03,
  );
  // 半露信纸为实体，翻转时也有背面与纸厚。
  const letter = add(
    envelope,
    new RoundedBoxGeometry(0.43, 0.31, 0.003, 3, 0.001),
    paper,
    -0.021,
    0.08,
    -0.012,
  );
  letter.rotation.z = 0.075;
  const ribbon = satin('#9c4852');
  add(
    root,
    new RoundedBoxGeometry(0.06, 0.006, 0.395, 3, 0.002),
    ribbon,
    -0.19,
    0.064,
    0,
  );
  root.userData.assetSource = 'Ansaafanas / birthday-surprise / MIT';
  return root;
}
