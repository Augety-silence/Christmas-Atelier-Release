import * as THREE from 'three';

type Level = 'high' | 'medium' | 'low';
const MODEL_URLS = [
  { high: new URL('../../../assets/models/neighbours/neighbour-1-high.glb', import.meta.url).href,
    medium: new URL('../../../assets/models/neighbours/neighbour-1-medium.glb', import.meta.url).href,
    low: new URL('../../../assets/models/neighbours/neighbour-1-low.glb', import.meta.url).href },
  { high: new URL('../../../assets/models/neighbours/neighbour-2-high.glb', import.meta.url).href,
    medium: new URL('../../../assets/models/neighbours/neighbour-2-medium.glb', import.meta.url).href,
    low: new URL('../../../assets/models/neighbours/neighbour-2-low.glb', import.meta.url).href },
  { high: new URL('../../../assets/models/neighbours/neighbour-3-high.glb', import.meta.url).href,
    medium: new URL('../../../assets/models/neighbours/neighbour-3-medium.glb', import.meta.url).href,
    low: new URL('../../../assets/models/neighbours/neighbour-3-low.glb', import.meta.url).href },
];

/** 按屏幕占比迟滞切档：近景保留高档，微小远景使用低档。 */
export function cloudNeighbourLevel(pixels: number, previous: Level | null, forceDetail = false): Level {
  if (forceDetail || !Number.isFinite(pixels)) return 'high';
  if (previous === 'high' && pixels >= 198) return 'high';
  if (previous === 'low' && pixels <= 99) return 'low';
  if (previous === 'medium' && pixels >= 81 && pixels <= 242) return 'medium';
  return pixels > 220 ? 'high' : pixels < 90 ? 'low' : 'medium';
}

interface Home {
  root: THREE.Group;
  source: THREE.Mesh[];
  materials: THREE.MeshStandardMaterial[];
  models: Partial<Record<Level, THREE.Group>>;
  selected: Level | null;
  bounds: THREE.Box3;
  sphere: THREE.Sphere;
  ao?: THREE.Texture;
  desired: Level | null;
}

/** 保留原命名对象，用于现有碰撞快照和加载失败时的回退。 */
export function installCloudNeighbourModels(neighbourhood: THREE.Group) {
  const homes: Home[] = [];
  for (let id = 1; id <= 3; id++) {
    const root = neighbourhood.getObjectByName(`neighbour-house-${id}`) as THREE.Group;
    // LOD切换管理此子树，后续通用合批不能摘除其原网格。
    root.userData.dynamic = true;
    const source: THREE.Mesh[] = [], materials: THREE.MeshStandardMaterial[] = [];
    root.traverse(object => {
      if (!(object instanceof THREE.Mesh) || !object.visible || ['stone-footing', 'doorstep'].includes(object.name)) return;
      if (Array.isArray(object.material) || !(object.material instanceof THREE.MeshStandardMaterial)) return;
      source.push(object);
      if (!materials.includes(object.material)) materials.push(object.material);
    });
    root.updateWorldMatrix(true, true);
    const inverse = root.matrixWorld.clone().invert(), bounds = new THREE.Box3();
    const matrix = new THREE.Matrix4();
    for (const mesh of source) {
      mesh.geometry.computeBoundingBox();
      const local = inverse.clone().multiply(mesh.matrixWorld);
      if (mesh instanceof THREE.InstancedMesh) for (let instance = 0; instance < mesh.count; instance++) {
        mesh.getMatrixAt(instance, matrix);
        bounds.union(mesh.geometry.boundingBox!.clone().applyMatrix4(local.clone().multiply(matrix)));
      } else bounds.union(mesh.geometry.boundingBox!.clone().applyMatrix4(local));
    }
    homes.push({ root, source, materials, models: {}, selected: null, bounds,
      sphere: bounds.getBoundingSphere(new THREE.Sphere()), desired: null });
  }
  let disposed = false;
  const resources = { geometries: new Set<THREE.BufferGeometry>(), materials: new Set<THREE.Material>(), textures: new Set<THREE.Texture>() };
  const status = { started: false, loaded: 0, failed: 0, ready: false, levels: ['original', 'original', 'original'], requested: 0, inFlight: 0, errors: [] as string[] };
  let readyPromise: Promise<void> | null = null;
  const cameraPosition = new THREE.Vector3(), center = new THREE.Vector3();

  const bindings = new WeakMap<THREE.Group, { clone: THREE.MeshStandardMaterial; source: THREE.MeshStandardMaterial }[]>();
  const prepare = (home: Home, model: THREE.Group) => {
    const materialBindings: { clone: THREE.MeshStandardMaterial; source: THREE.MeshStandardMaterial }[] = [];
    bindings.set(model, materialBindings);
    model.name = 'cloud-neighbour-visual'; model.userData.cameraObstacle = false;
    model.userData.cloudBaked = true;
    model.updateMatrixWorld(true);
    const modelBounds = new THREE.Box3().setFromObject(model);
    const differences = [modelBounds.min.distanceTo(home.bounds.min), modelBounds.max.distanceTo(home.bounds.max)];
    if (differences.some(value => !Number.isFinite(value) || value > .16)) throw new Error('云模型边界与原木屋不一致');
    model.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const slot = Number(object.userData.materialSlot ?? object.name.match(/slot-(\d+)/)?.[1]);
      const material = object.material as THREE.MeshStandardMaterial;
      if (!home.materials[slot] || !material.aoMap || !object.geometry.getAttribute('uv1'))
        throw new Error('云模型材质槽、AO或UV1不完整');
    });
    model.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      resources.geometries.add(object.geometry);
      const slot = Number(object.userData.materialSlot ?? object.name.match(/slot-(\d+)/)?.[1]);
      const original = home.materials[slot];
      if (!original) throw new Error('云模型缺少原材质槽');
      const decoded = object.material as THREE.MeshStandardMaterial;
      const ao = decoded.aoMap;
      if (!ao || !object.geometry.getAttribute('uv1')) throw new Error('云模型缺少真实AO或UV1');
      if (!home.ao) { home.ao = ao; resources.textures.add(ao); }
      else if (ao !== home.ao) ao.dispose();
      decoded.dispose();
      const material = original.clone();
      // clone()不复制编译回调，显式保留原木纹、积雪和窗帘着色定制。
      material.onBeforeCompile = original.onBeforeCompile;
      material.customProgramCacheKey = () => `${original.customProgramCacheKey()}:cloud-neighbour-ao-v1`;
      material.aoMap = home.ao; material.aoMapIntensity = .38;
      material.vertexColors = !!object.geometry.getAttribute('color');
      material.needsUpdate = true; object.material = material;
      resources.materials.add(material); materialBindings.push({ clone: material, source: original });
      object.castShadow = false; object.receiveShadow = true; object.frustumCulled = true;
      object.geometry.computeBoundingSphere(); object.matrixAutoUpdate = false;
    });
    model.visible = false; home.root.add(model); model.updateWorldMatrix(true, true);
  };

  let loaderPromise: Promise<import('three/examples/jsm/loaders/GLTFLoader.js').GLTFLoader> | undefined;
  const requests = homes.map(() => new Map<Level, Promise<void>>());
  let previousRequests: Promise<void>[] = [];
  const refreshReady = () => { status.ready = !disposed && homes.every(home =>
    home.desired !== null && !!home.models[home.desired]); };
  // 仅加载当前实际需要的档位，避免入场时解码三套模型和创建隐藏材质。
  const request = (home: Home, index: number, level: Level): Promise<void> => {
    const existing = requests[index].get(level);
    if (existing) return existing;
    if (disposed || typeof window === 'undefined' || typeof window.fetch !== 'function') return Promise.resolve();
    status.started = true; status.requested++; status.inFlight++;
    loaderPromise ??= Promise.all([
      import('three/examples/jsm/loaders/GLTFLoader.js'),
      import('three/examples/jsm/libs/meshopt_decoder.module.js'),
    ]).then(([{ GLTFLoader }, { MeshoptDecoder }]) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder));
    const pending = (async () => {
      let decoded: THREE.Group | null = null;
      try {
        const loader = await loaderPromise!;
        if (disposed) return;
        const gltf = await loader.loadAsync(MODEL_URLS[index][level]);
        decoded = gltf.scene;
        if (disposed) {
          decoded.traverse(object => { if (object instanceof THREE.Mesh) {
            object.geometry.dispose(); const material = object.material as THREE.MeshStandardMaterial;
            material.aoMap?.dispose(); material.dispose();
          } });
          return;
        }
        prepare(home, decoded); home.models[level] = decoded; status.loaded++;
      } catch (cause) {
        decoded?.traverse(object => {
          if (!(object instanceof THREE.Mesh)) return;
          if (!resources.geometries.has(object.geometry)) object.geometry.dispose();
          const material = object.material as THREE.MeshStandardMaterial;
          if (material.aoMap && !resources.textures.has(material.aoMap)) material.aoMap.dispose();
          if (!resources.materials.has(material)) material.dispose();
        });
        status.failed++; status.errors.push(String(cause));
      } finally { status.inFlight--; refreshReady(); }
    })();
    requests[index].set(level, pending);
    return pending;
  };

  const update = (camera: THREE.Camera, forceDetail = false) => {
    if (disposed) return;
    camera.getWorldPosition(cameraPosition);
    const activeRequests: Promise<void>[] = [];
    const perspective = camera as THREE.PerspectiveCamera;
    const height = typeof window !== 'undefined' ? Math.max(1, window.innerHeight || 900) : 900;
    const tangent = Math.tan(THREE.MathUtils.degToRad(perspective.fov || 43) / 2);
    homes.forEach((home, index) => {
      center.copy(home.sphere.center).applyMatrix4(home.root.matrixWorld);
      const distance = Math.max(.1, cameraPosition.distanceTo(center));
      const radius = home.sphere.radius * home.root.scale.x;
      const level = cloudNeighbourLevel(radius * height / (distance * tangent), home.selected, forceDetail || distance < radius * 2);
      home.desired = level;
      activeRequests.push(request(home, index, level));
      const model = home.models[level];
      // 高档缺失时恢复原件近景，保持原始细节。
      if (!model) {
        if (level === 'high' && home.selected) {
          for (const source of home.source) source.visible = true;
          for (const item of Object.values(home.models)) if (item) item.visible = false;
          home.selected = null; status.levels[index] = 'original';
        }
        return;
      }
      if (level !== home.selected) {
        for (const source of home.source) source.visible = false;
        for (const item of Object.values(home.models)) if (item) item.visible = item === model;
        home.selected = level; status.levels[index] = level;
      }
      for (const binding of bindings.get(model) ?? []) {
        binding.clone.color.copy(binding.source.color); binding.clone.emissive.copy(binding.source.emissive);
        binding.clone.emissiveIntensity = binding.source.emissiveIntensity;
      }
    });
    if (activeRequests.some((pending, index) => pending !== previousRequests[index])) {
      previousRequests = activeRequests;
      readyPromise = Promise.all(activeRequests).then(refreshReady);
    }
    refreshReady();
  };
  const dispose = () => {
    if (disposed) return; disposed = true;
    for (const home of homes) {
      for (const source of home.source) source.visible = true;
      for (const model of Object.values(home.models)) if (model) home.root.remove(model);
    }
    for (const geometry of resources.geometries) geometry.dispose();
    for (const material of resources.materials) material.dispose();
    // 原材质贴图继续由原场景管理。
    for (const texture of resources.textures) texture.dispose();
  };
  const api = { update, dispose, status, get readyPromise() { return readyPromise; } };
  neighbourhood.userData.cloudModels = api;
  neighbourhood.userData.updateCloudModels = update;
  neighbourhood.userData.disposeCloudModels = dispose;
  return api;
}
