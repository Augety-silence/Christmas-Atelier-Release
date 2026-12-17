import * as THREE from 'three';
import loungeData from '../../../assets/models/home/modern-lounge.json';
import sofaData from '../../../assets/models/home/modern-sofa.json';
import armchairData from '../../../assets/models/home/modern-armchair.json';
import tableData from '../../../assets/models/home/modern-coffee-table.json';
import sideboardData from '../../../assets/models/home/modern-sideboard.json';
import ottomanData from '../../../assets/models/home/modern-ottoman.json';
import floorLampData from '../../../assets/models/home/modern-floor-lamp.json';
import { furnitureTextureUrls } from './FurnitureTextureUrls';
import { createCushion } from '../props/Textiles';
import { fitSoftTopperContact } from './SoftTopperContact';

interface TextureInfo { index: number; texCoord?: number; scale?: number; strength?: number;
  extensions?: { KHR_texture_transform?: { offset?: number[]; scale?: number[]; rotation?: number; texCoord?: number } } }
interface AssetMaterial { name?: string; doubleSided?: boolean;
  pbrMetallicRoughness?: { baseColorFactor?: number[]; metallicFactor?: number; roughnessFactor?: number;
    baseColorTexture?: TextureInfo; metallicRoughnessTexture?: TextureInfo };
  normalTexture?: TextureInfo; occlusionTexture?: TextureInfo; emissiveTexture?: TextureInfo; emissiveFactor?: number[];
  extensions?: { KHR_materials_sheen?: { sheenColorFactor?: number[]; sheenRoughnessFactor?: number } } }
interface Asset { source: string; roots: number[]; images: string[];
  textures: { source: number; sampler: { wrapS?: number; wrapT?: number } }[];
  materials: AssetMaterial[];
  nodes: { name?: string; mesh?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  meshes: { name: string; primitives: { attributes: Record<string, { size: number; data: string }>;
    indices: string | null; material: number; triangles: number }[] }[] }

/** 在浏览器与离线几何审计中使用同一份原始二进制顶点。 */
function decode(value: string) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const length = value.length * 3 / 4 - (value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0);
  const bytes = new Uint8Array(length);
  let at = 0;
  for (let i = 0; i < value.length; i += 4) {
    const n = (alphabet.indexOf(value[i]) << 18) | (alphabet.indexOf(value[i + 1]) << 12) |
      ((alphabet.indexOf(value[i + 2]) & 63) << 6) | (alphabet.indexOf(value[i + 3]) & 63);
    if (at < length) bytes[at++] = n >> 16;
    if (at < length) bytes[at++] = n >> 8;
    if (at < length) bytes[at++] = n;
  }
  return bytes.buffer;
}

export type ImportedFurniture = THREE.Group & { ready: Promise<void> };
interface FurnitureTemplate { model: THREE.Group; bounds: THREE.Box3; ready: Promise<void>; disposed: boolean }
const templates = new WeakMap<Asset, Map<boolean, FurnitureTemplate>>();

function reportLoadFailure(root: ImportedFurniture, error: unknown): never {
  if (!root.userData.assetDisposed) {
    root.userData.importedFurniture.status = 'error';
    root.userData.importedFurniture.error = error instanceof Error ? error.message : String(error);
  }
  throw error;
}

function fitFurniture(root: ImportedFurniture, model: THREE.Group, width: number, original: THREE.Box3) {
  root.add(model);
  const size = original.getSize(new THREE.Vector3());
  const scale = width / size.x;
  model.scale.multiplyScalar(scale);
  const center = original.getCenter(new THREE.Vector3());
  model.position.set(-center.x * scale, -original.min.y * scale, -center.z * scale);
  root.userData.seatingStyle = 'imported-modern-furniture';
  root.userData.supportSurface = { y: 0, name: 'finished-floor' };
  root.updateMatrixWorld(true);
  // 外层只有正等比缩放与平移，精确原始边界可直接缩放；碰撞和贴地仍由实际模型量测。
  root.userData.furnitureDimensions = size.multiplyScalar(scale).toArray();
}

function createAsset(data: Asset, name: string, width: number, loadAssets: boolean): ImportedFurniture {
  const root = new THREE.Group() as ImportedFurniture;
  root.name = name;
  root.userData.walkObstacle = true;
  // 保留原模型网格，便于材质加载、支撑射线与释放资源。
  root.userData.dynamic = true;
  root.userData.importedFurniture = { source: data.source, status: loadAssets ? 'loading' : 'geometry-only',
    triangles: data.meshes.reduce((sum, mesh) => sum + mesh.primitives.reduce((n, p) => n + p.triangles, 0), 0) };
  const existing = templates.get(data)?.get(loadAssets);
  if (existing && !existing.disposed) {
    // 节点各自定位，原顶点、材质与贴图共享；两层相同座椅只加载一次素材。
    const model = existing.model.clone(true);
    fitFurniture(root, model, width, existing.bounds);
    model.traverse(object => {
      if (object instanceof THREE.Mesh)
        for (const material of Array.isArray(object.material) ? object.material : [object.material])
          material.addEventListener('dispose', () => { root.userData.assetDisposed = true; });
    });
    root.ready = existing.ready.then(() => {
      if (!root.userData.assetDisposed) root.userData.importedFurniture.status = loadAssets ? 'loaded' : 'geometry-only';
    }, error => reportLoadFailure(root, error));
    return root;
  }
  const ready: Promise<unknown>[] = [];
  const textureCache = new Map<string, THREE.Texture>();
  const texture = (info?: TextureInfo, color = false) => {
    if (!info || !loadAssets) return null;
    const key = JSON.stringify([info.index, info.texCoord, info.extensions, color]);
    if (textureCache.has(key)) return textureCache.get(key)!;
    const source = data.textures[info.index];
    const map = new THREE.Texture();
    map.flipY = false;
    map.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    map.wrapS = source.sampler.wrapS === 33071 ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    map.wrapT = source.sampler.wrapT === 33071 ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    map.anisotropy = 4;
    const transform = info.extensions?.KHR_texture_transform;
    if (transform?.offset) map.offset.fromArray(transform.offset);
    if (transform?.scale) map.repeat.fromArray(transform.scale);
    map.rotation = transform?.rotation ?? 0;
    map.channel = transform?.texCoord ?? info.texCoord ?? 0;
    textureCache.set(key, map);
    // 所有贴图都随项目打包。先赋 Texture，再等图片，首帧与碰撞体保持完整。
    const imageSource = data.images[source.source];
    ready.push(new THREE.ImageLoader().loadAsync(furnitureTextureUrls[imageSource] ?? imageSource).then(image => {
      if (root.userData.assetDisposed) return;
      map.image = image;
      map.needsUpdate = true;
    }));
    return map;
  };
  const materials = data.materials.map(source => {
    const pbr = source.pbrMetallicRoughness ?? {};
    const sheen = source.extensions?.KHR_materials_sheen;
    const material = new THREE.MeshPhysicalMaterial({
      name: `imported-${source.name || name}`,
      color: pbr.baseColorFactor ? new THREE.Color().fromArray(pbr.baseColorFactor) : '#ffffff',
      roughness: pbr.roughnessFactor ?? 1, metalness: pbr.metallicFactor ?? 1,
      map: texture(pbr.baseColorTexture, true),
      normalMap: texture(source.normalTexture),
      roughnessMap: data === tableData || data === floorLampData ? null : texture(pbr.metallicRoughnessTexture),
      metalnessMap: data === tableData ? null : texture(pbr.metallicRoughnessTexture),
      aoMap: texture(source.occlusionTexture), aoMapIntensity: source.occlusionTexture?.strength ?? 1,
      side: source.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      sheen: sheen ? 1 : 0,
      sheenColor: sheen?.sheenColorFactor ? new THREE.Color().fromArray(sheen.sheenColorFactor) : '#ffffff',
      sheenRoughness: sheen?.sheenRoughnessFactor ?? 1,
      envMapIntensity: .45,
    });
    if (source.normalTexture?.scale !== undefined) material.normalScale.setScalar(source.normalTexture.scale);
    // 尊重离线附件中的织物与藤框材质，只降低环境反射强度。
    if (data === sofaData || data === loungeData || data === armchairData) {
      material.envMapIntensity = .2;
    }
    if (data === floorLampData) {
      material.metalness = .12;
      material.roughness = .8;
      // 灯罩与暖香槟涂装共用原 atlas；粗糙度不再被旧金属图乘低。
      material.roughnessMap = null;
      material.envMapIntensity = .2;
    }
    if (data === tableData) {
      // 原石纹与交错底架保留，暖色涂装按非金属表面响应。
      material.metalness = 0;
      material.metalnessMap = null;
      material.roughnessMap = null;
      material.roughness = .84;
      material.envMapIntensity = .2;
    }
    if (data === ottomanData) {
      material.metalness = 0; material.metalnessMap = null;
      material.roughness = .88; material.roughnessMap = null;
      material.envMapIntensity = .2;
    }
    return material;
  });
  const attributeNames: Record<string, string> = { POSITION: 'position', NORMAL: 'normal', TEXCOORD_0: 'uv',
    TEXCOORD_1: 'uv1', TANGENT: 'tangent', COLOR_0: 'color' };
  const build = (index: number): THREE.Object3D => {
    const node = data.nodes[index];
    const group = new THREE.Group();
    group.name = node.name ?? 'imported-furniture-node';
    if (node.matrix) group.applyMatrix4(new THREE.Matrix4().fromArray(node.matrix));
    else {
      if (node.translation) group.position.fromArray(node.translation);
      if (node.rotation) group.quaternion.fromArray(node.rotation);
      if (node.scale) group.scale.fromArray(node.scale);
    }
    if (node.mesh !== undefined) for (const [i, part] of data.meshes[node.mesh].primitives.entries()) {
      const geometry = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(part.attributes)) {
        if (attributeNames[name]) geometry.setAttribute(attributeNames[name], new THREE.BufferAttribute(new Float32Array(decode(a.data)), a.size));
      }
      if (part.indices) geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(decode(part.indices)), 1));
      geometry.computeBoundingBox(); geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, materials[part.material]);
      mesh.name = `imported-${data.meshes[node.mesh].name || node.name || name}-${i}`;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.importedModel = data.source;
      group.add(mesh);
    }
    for (const child of node.children ?? []) group.add(build(child));
    return group;
  };
  const model = new THREE.Group();
  model.name = 'imported-furniture-model';
  for (const index of data.roots) model.add(build(index));
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model, true);
  const template: FurnitureTemplate = { model: model.clone(true), bounds, ready: Promise.resolve(), disposed: false };
  fitFurniture(root, model, width, bounds);
  root.ready = Promise.all(ready).then(() => {
    if (root.userData.assetDisposed) return;
    root.userData.importedFurniture.status = loadAssets ? 'loaded' : 'geometry-only';
  }, error => {
    template.disposed = true;
    // 只剔除这次失败的模板，晚到的旧失败不影响已重建的同款家具。
    const activeVariants = templates.get(data);
    if (activeVariants?.get(loadAssets) === template) activeVariants.delete(loadAssets);
    return reportLoadFailure(root, error);
  });
  template.ready = root.ready;
  const variants = templates.get(data) ?? new Map<boolean, FurnitureTemplate>();
  variants.set(loadAssets, template);
  templates.set(data, variants);
  // 图片尚未加载时销毁场景，也不重新上传已释放的贴图。
  for (const material of materials) material.addEventListener('dispose', () => {
    root.userData.assetDisposed = true;
    template.disposed = true;
  });
  root.updateMatrixWorld(true);
  return root;
}

export function createModernSofa(name = 'sofa', loadAssets = true) {
  const sofa = createAsset(sofaData as Asset, name, 2.55, loadAssets);
  sofa.userData.seatHeight = .51;
  return sofa;
}

export function createModernLounge(name = 'lazy-chaise', width = .94, loadAssets = true) {
  const lounge = createAsset(loungeData as Asset, name, width * 1.5, loadAssets);
  lounge.userData.requestedSizeMultiplier = 1.5;
  return lounge;
}

export function createModernArmchair(name: string, width = .86, loadAssets = true) {
  return createAsset(armchairData as Asset, name, width, loadAssets);
}

export function createModernCoffeeTable(loadAssets = true) {
  const table = createAsset(tableData as Asset, 'coffee-table', 1.4, loadAssets);
  const model = table.getObjectByName('imported-furniture-model')!;
  const bounds = new THREE.Box3().setFromObject(model, true);
  table.userData.tableTop = bounds.max.y;
  table.userData.tableRadius = .7;
  return table;
}

export function createModernSideboard(loadAssets = true) {
  return createAsset(sideboardData as Asset, 'memory-sideboard', 2.4, loadAssets);
}

export function createModernOttoman(loadAssets = true, profile: 'original' | 'footrest' = 'original') {
  const footrest = profile === 'footrest';
  const ottoman = createAsset(ottomanData as Asset, 'reading-leather-ottoman', footrest ? .58 : .64, loadAssets);
  const model = ottoman.getObjectByName('imported-furniture-model')!;
  if (footrest) {
    // 搁脚凳低于藤椅坐面；只调整本件节点，模板中的原皮面和纹理继续共享。
    model.scale.y *= .60;
    model.position.y *= .60;
    ottoman.userData.furnitureDimensions[1] *= .60;
    ottoman.userData.furnitureRole = 'low-papasan-footrest';
  }
  ottoman.updateWorldMatrix(true, true);
  const top = new THREE.Box3().setFromObject(model, true).max.y;
  const cushion = createCushion({ width: footrest ? .48 : .53, height: footrest ? .06 : .10, depth: footrest ? .31 : .35,
    orientation: 'horizontal', color: '#d6c5aa', materialStyle: 'wool', softness: .85,
    indentationMeters: .008, creasePhase: .37 });
  cushion.name = 'ottoman-cream-soft-topper';
  const bottom = new THREE.Box3().setFromObject(cushion, true).min.y;
  cushion.position.y = top - bottom;
  cushion.userData.supportSurface = { name: 'ottoman-leather-top', y: top };
  ottoman.add(cushion);
  fitSoftTopperContact(ottoman, cushion, model);
  // 曲面承托不再以全区最高点表示整个软垫底面。
  delete cushion.userData.supportSurface;
  return ottoman;
}

export function createModernFloorLamp(loadAssets = true) {
  return createAsset(floorLampData as Asset, 'sofa-modern-floor-lamp', .52, loadAssets);
}
