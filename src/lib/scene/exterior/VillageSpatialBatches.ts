import * as THREE from 'three';

type VillageMesh = THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
type InstanceAttribute = { name: string; itemSize: number; values: Float32Array };
type SourceBatch = {
  mesh: VillageMesh;
  count: number;
  matrices: Float32Array;
  colors: Float32Array | null;
  attributes: InstanceAttribute[];
  geometry: THREE.BufferGeometry;
};

export interface VillageVisibilityStats {
  totalHouses: number;
  visibleHouses: number;
  visibleWindows: number;
  visibleBuckets: number;
  mainPassDraws: number;
  submittedTriangles: number;
}

/** 按方位先筛空间桶，再逐户筛选；压紧原三批实例，保持每帧最多三次提交。 */
export function installVillageSpatialBatches(
  root: THREE.Group,
  meshes: [VillageMesh, VillageMesh, VillageMesh],
  houseSectors: number[],
  windowOwners: number[],
) {
  const sources: SourceBatch[] = meshes.map(mesh => {
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor?.setUsage(THREE.DynamicDrawUsage);
    mesh.geometry.computeBoundingBox();
    const attributes = Object.entries(mesh.geometry.attributes)
      .filter(([, attribute]) => attribute instanceof THREE.InstancedBufferAttribute)
      .map(([name, attribute]) => ({ name, itemSize: attribute.itemSize,
        values: new Float32Array(attribute.array) }));
    mesh.userData.sourceBoundingSphere = mesh.boundingSphere!.clone();
    return { mesh, count: mesh.count, matrices: new Float32Array(mesh.instanceMatrix.array),
      colors: mesh.instanceColor ? new Float32Array(mesh.instanceColor.array) : null,
      geometry: mesh.geometry, attributes };
  });
  const count = sources[0].count;
  const matrix = new THREE.Matrix4(), combined = new THREE.Matrix4();
  const localBoxes = Array.from({ length: count }, () => new THREE.Box3());
  const worldBoxes = localBoxes.map(() => new THREE.Box3());
  const windowsByHouse = Array.from({ length: count }, () => [] as number[]);
  windowOwners.forEach((owner, window) => windowsByHouse[owner].push(window));
  for (let house = 0; house < count; house++) {
    for (const source of sources.slice(0, 2)) {
      matrix.fromArray(source.matrices, house * 16);
      localBoxes[house].union(source.geometry.boundingBox!.clone().applyMatrix4(matrix));
    }
    // 同一包围盒包含灯片，画面边缘不出现单独的窗光或无灯的房体。
    for (const window of windowsByHouse[house]) {
      matrix.fromArray(sources[2].matrices, window * 16);
      localBoxes[house].union(sources[2].geometry.boundingBox!.clone().applyMatrix4(matrix));
    }
  }
  const bucketCount = Math.max(...houseSectors) + 1;
  const buckets = Array.from({ length: bucketCount }, () => ({ houses: [] as number[], box: new THREE.Box3() }));
  houseSectors.forEach((sector, house) => buckets[sector].houses.push(house));
  const frustum = new THREE.Frustum();
  const previousView = new Float64Array(48).fill(NaN);
  const previousRoot = new Float64Array(16).fill(NaN);
  let privateGeometry = false;
  let previousIds: number[] | null = null;

  function isolateInstanceAttributes() {
    if (privateGeometry) return;
    // 静态源几何仍可缓存；可重排的shader实例属性由本场景独占。
    for (const source of sources) {
      source.mesh.geometry = source.geometry.clone();
      for (const attribute of source.attributes) {
        const target = source.mesh.geometry.getAttribute(attribute.name) as THREE.InstancedBufferAttribute;
        target.setUsage(THREE.DynamicDrawUsage);
      }
    }
    privateGeometry = true;
  }

  function compact(source: SourceBatch, ids: number[]) {
    const destination = source.mesh;
    const matrices = destination.instanceMatrix.array as Float32Array;
    const colors = destination.instanceColor?.array as Float32Array | undefined;
    for (let offset = 0; offset < ids.length; offset++) {
      const id = ids[offset];
      matrices.set(source.matrices.subarray(id * 16, id * 16 + 16), offset * 16);
      if (source.colors && colors) colors.set(source.colors.subarray(id * 3, id * 3 + 3), offset * 3);
      for (const attribute of source.attributes) {
        const array = destination.geometry.getAttribute(attribute.name).array as Float32Array;
        array.set(attribute.values.subarray(id * attribute.itemSize, (id + 1) * attribute.itemSize), offset * attribute.itemSize);
      }
    }
    destination.count = ids.length;
    destination.instanceMatrix.needsUpdate = true;
    if (destination.instanceColor) destination.instanceColor.needsUpdate = true;
    for (const attribute of source.attributes) destination.geometry.getAttribute(attribute.name).needsUpdate = true;
    destination.userData.sourceInstanceIds = ids;
    // 原完整实例包围球保守包含所有压紧后的实例，避免每次变更重新扫描矩阵。
    destination.boundingSphere = destination.userData.sourceBoundingSphere;
  }

  function updateSpatialVisibility(camera: THREE.Camera, _forceDetail = false) {
    root.updateWorldMatrix(true, false);
    camera.updateWorldMatrix(true, false);
    const view = [camera.projectionMatrix.elements, camera.matrixWorldInverse.elements, root.matrixWorld.elements];
    let changed = false;
    for (let block = 0; block < 3; block++) for (let i = 0; i < 16; i++) {
      const value = view[block][i], offset = block * 16 + i;
      if (previousView[offset] !== value) changed = true;
      previousView[offset] = value;
    }
    if (!changed) return root.userData.spatialVisibility as VillageVisibilityStats;
    let rootChanged = false;
    for (let i = 0; i < 16; i++) {
      if (previousRoot[i] !== root.matrixWorld.elements[i]) rootChanged = true;
      previousRoot[i] = root.matrixWorld.elements[i];
    }
    if (rootChanged) {
      localBoxes.forEach((box, house) => worldBoxes[house].copy(box).applyMatrix4(root.matrixWorld));
      for (const bucket of buckets) {
        bucket.box.makeEmpty();
        for (const house of bucket.houses) bucket.box.union(worldBoxes[house]);
      }
    }
    combined.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(combined, camera.coordinateSystem);
    const selected: number[] = [];
    let visibleBuckets = 0;
    for (const bucket of buckets) {
      if (!frustum.intersectsBox(bucket.box)) continue;
      visibleBuckets++;
      for (const house of bucket.houses) if (frustum.intersectsBox(worldBoxes[house])) selected.push(house);
    }
    selected.sort((a, b) => a - b);
    const sameIds = previousIds && selected.length === previousIds.length && selected.every((id, index) => id === previousIds![index]);
    if (!sameIds) {
      isolateInstanceAttributes();
      const selectedWindows = selected.flatMap(house => windowsByHouse[house]);
      compact(sources[0], selected); compact(sources[1], selected); compact(sources[2], selectedWindows);
      previousIds = selected;
    }
    const stats: VillageVisibilityStats = {
      totalHouses: count, visibleHouses: selected.length, visibleWindows: sources[2].mesh.count,
      visibleBuckets, mainPassDraws: meshes.filter(mesh => mesh.count > 0).length,
      submittedTriangles: meshes.reduce((total, mesh) => total +
        (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3 * mesh.count, 0),
    };
    root.userData.spatialVisibility = stats;
    return stats;
  }

  function restoreSpatialVisibility() {
    isolateInstanceAttributes();
    sources.forEach(source => compact(source, Array.from({ length: source.count }, (_, id) => id)));
    previousIds = null; previousView.fill(NaN);
    root.userData.spatialVisibility = {
      totalHouses: count, visibleHouses: count, visibleWindows: sources[2].count,
      visibleBuckets: bucketCount, mainPassDraws: 3,
      submittedTriangles: sources.reduce((sum, source) => sum +
        (source.geometry.index?.count ?? source.geometry.getAttribute('position').count) / 3 * source.count, 0),
    } satisfies VillageVisibilityStats;
  }
  meshes[2].userData.sourceHouseIds = windowOwners.slice();
  root.userData.spatialBucketCount = bucketCount;
  root.userData.updateSpatialVisibility = updateSpatialVisibility;
  root.userData.restoreSpatialVisibility = restoreSpatialVisibility;
  root.userData.spatialVisibility = {
    totalHouses: count, visibleHouses: count, visibleWindows: sources[2].count, visibleBuckets: bucketCount,
    mainPassDraws: 3, submittedTriangles: sources.reduce((sum, source) => sum +
      (source.geometry.index?.count ?? source.geometry.getAttribute('position').count) / 3 * source.count, 0),
  } satisfies VillageVisibilityStats;
}
