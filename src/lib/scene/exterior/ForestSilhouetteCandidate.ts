import * as THREE from 'three';
import { randomSource } from '../materials';

const installed = new WeakSet<THREE.InstancedMesh>();
const profile = [
  [0, .14, 0, 0], [1.25, .092, .004, -.003], [2.9, .057, .025, .018],
  [4.4, .025, -.018, .037], [5.55, .006, .018, .042],
] as const;
const stemAt = (height: number) => {
  const index = Math.min(profile.length - 2, Math.max(0, profile.findIndex(point => point[0] >= height) - 1));
  const a = profile[index], b = profile[index + 1], t = THREE.MathUtils.clamp((height - a[0]) / (b[0] - a[0]), 0, 1);
  return { radius: THREE.MathUtils.lerp(a[1], b[1], t), center: new THREE.Vector3(THREE.MathUtils.lerp(a[2], b[2], t), height,
    THREE.MathUtils.lerp(a[3], b[3], t)) };
};

/** 原底圈32段，上部8段四节曲干；维持原128tri/高度/包围盒，避免提高58实例干身成本。 */
function createStemGeometry() {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [], rings: number[][] = [];
  const vertex = (point: THREE.Vector3, u: number, v: number) => { const id = positions.length / 3; positions.push(...point.toArray()); uvs.push(u, v); return id; };
  for (const [ring, [height, radius, x, z]] of profile.entries()) {
    const count = ring === 0 ? 32 : 8;
    rings.push(Array.from({ length: count + 1 }, (_, i) => vertex(new THREE.Vector3(x + Math.sin(i / count * Math.PI * 2) * radius,
      height - 2.775, z + Math.cos(i / count * Math.PI * 2) * radius), i / count, height / 5.55)));
  }
  const triangle = (a: number, b: number, c: number, expected: THREE.Vector3) => {
    const read = (id: number) => new THREE.Vector3(...positions.slice(id * 3, id * 3 + 3));
    if (new THREE.Triangle(read(a), read(b), read(c)).getNormal(new THREE.Vector3()).dot(expected) < 0) indices.push(a, c, b);
    else indices.push(a, b, c);
  };
  for (let sector = 0; sector < 8; sector++) {
    const expected = new THREE.Vector3(Math.sin((sector + .5) / 8 * Math.PI * 2), 0, Math.cos((sector + .5) / 8 * Math.PI * 2));
    for (let j = 0; j < 4; j++) triangle(rings[0][sector * 4 + j], rings[0][sector * 4 + j + 1], rings[1][sector], expected);
    triangle(rings[0][sector * 4 + 4], rings[1][sector + 1], rings[1][sector], expected);
    for (let ring = 1; ring + 1 < rings.length; ring++) {
      triangle(rings[ring][sector], rings[ring][sector + 1], rings[ring + 1][sector], expected);
      triangle(rings[ring][sector + 1], rings[ring + 1][sector + 1], rings[ring + 1][sector], expected);
    }
  }
  for (const ring of [0, profile.length - 1]) {
    const [height, radius, x, z] = profile[ring], count = ring === 0 ? 32 : 8;
    const center = vertex(new THREE.Vector3(x, height - 2.775, z), .5, .5);
    const cap = Array.from({ length: count + 1 }, (_, i) => vertex(new THREE.Vector3(x + Math.sin(i / count * Math.PI * 2) * radius,
      height - 2.775, z + Math.cos(i / count * Math.PI * 2) * radius), .5 + Math.sin(i / count * Math.PI * 2) * .5,
      .5 + Math.cos(i / count * Math.PI * 2) * .5));
    for (let i = 0; i < count; i++) triangle(center, cap[i], cap[i + 1], new THREE.Vector3(0, ring === 0 ? -1 : 1, 0));
  }
  const geometry = new THREE.BufferGeometry();
  try {
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); geometry.setIndex(indices); geometry.computeVertexNormals();
  geometry.computeBoundingBox(); geometry.computeBoundingSphere(); geometry.name = 'forest-silhouette-curved-tapered-stem';
  return geometry;
  } catch (cause) {
    geometry.dispose();
    throw cause;
  }
}

/** 少量真实锥枝与单三角针叶，无卡片、贴图或实心叶筒；原冠几何和58矩阵完全保留。 */
export function createForestSilhouetteCandidate(forest: THREE.InstancedMesh, trunks: THREE.InstancedMesh) {
  const p = (trunks.geometry as THREE.CylinderGeometry).parameters;
  if (!forest.isInstancedMesh || !trunks.isInstancedMesh || forest.count !== 58 || trunks.count !== 58 || forest.parent !== trunks.parent
      || forest.instanceColor || trunks.instanceColor || !forest.matrix.equals(trunks.matrix)
      || !p || p.height !== 5.55 || p.radiusTop !== .055 || p.radiusBottom !== .14 || p.radialSegments !== 32
      || forest.children.some(child => child.userData.forestSilhouetteCandidate))
    throw new Error('树形候选要求同父级58棵原松冠/干和原128tri树干。');
  const sourceMaterial = trunks.material as THREE.MeshStandardMaterial, crownMaterial = forest.material as THREE.MeshStandardMaterial;
  const crownBounds = new THREE.Box3().setFromBufferAttribute(forest.geometry.attributes.position as THREE.BufferAttribute);
  if (!sourceMaterial.isMeshStandardMaterial || !crownMaterial.isMeshStandardMaterial
      || (forest.geometry.index?.count ?? forest.geometry.attributes.position.count) / 3 !== 376
      || !crownBounds.containsBox(new THREE.Box3(new THREE.Vector3(-.65, 2.7, -.65), new THREE.Vector3(.65, 5.62, .65))))
    throw new Error('需要原376tri松冠范围和标准树皮/松冠材质。');
  const validatedCrown = new THREE.Matrix4(), validatedTrunk = new THREE.Matrix4();
  for (let instance = 0; instance < 58; instance++) {
    forest.getMatrixAt(instance, validatedCrown); trunks.getMatrixAt(instance, validatedTrunk);
    if (![...validatedCrown.elements, ...validatedTrunk.elements].every(Number.isFinite)) throw new Error('原冠/干矩阵含无效值。');
    const relative = validatedCrown.clone().invert().multiply(validatedTrunk), root = new THREE.Vector3().setFromMatrixPosition(relative);
    if (Math.hypot(root.x, root.z) > .00002 || Math.abs(root.y - 2.775) > .00002
        || new THREE.Vector3().setFromMatrixScale(relative).distanceTo(new THREE.Vector3(1, 1, 1)) > .00002)
      throw new Error('原冠/干需要保持同根同尺度，不能以旧种子重建实例。');
  }
  const sourceBounds = new THREE.Box3().setFromBufferAttribute(trunks.geometry.attributes.position as THREE.BufferAttribute);
  const allocated: Array<THREE.BufferGeometry | THREE.Material> = [];
  const allocationDisposed = new Set<THREE.BufferGeometry | THREE.Material>();
  const rememberAllocation = (resource: THREE.BufferGeometry | THREE.Material) => {
    allocated.push(resource);
    resource.addEventListener('dispose', () => { allocationDisposed.add(resource); });
  };
  try {
  const stemGeometry = createStemGeometry();
  rememberAllocation(stemGeometry);
  if (!stemGeometry.boundingBox?.equals(sourceBounds) || stemGeometry.index!.count / 3 !== 128) {
    stemGeometry.dispose(); throw new Error('树形候选必须保持原干包围盒与128tri。');
  }
  const stemMaterial = sourceMaterial.clone();
  rememberAllocation(stemMaterial);
  stemMaterial.color.set('#a99880');
  stemMaterial.onBeforeCompile = sourceMaterial.onBeforeCompile; stemMaterial.customProgramCacheKey = sourceMaterial.customProgramCacheKey;
  stemMaterial.name = 'forest-silhouette-muted-bark-candidate';
  const branchMaterial = crownMaterial.clone();
  rememberAllocation(branchMaterial);
  branchMaterial.map = null; branchMaterial.alphaTest = 0;
  branchMaterial.vertexColors = true; branchMaterial.color.set('#ffffff');
  branchMaterial.onBeforeCompile = crownMaterial.onBeforeCompile; branchMaterial.customProgramCacheKey = crownMaterial.customProgramCacheKey;
  branchMaterial.name = 'forest-silhouette-solid-sparse-twigs';
  const positions: number[] = [], colors: number[] = [], branchAudit: Array<{ instance: number; height: number; length: number; needleLength: number }> = [];
  const matrix = new THREE.Matrix4(), trunkMatrix = new THREE.Matrix4();
  let maximumLocalRadius = 0;
  for (let instance = 0; instance < 58; instance++) {
    forest.getMatrixAt(instance, matrix); trunks.getMatrixAt(instance, trunkMatrix);
    const relative = matrix.clone().invert().multiply(trunkMatrix), root = new THREE.Vector3().setFromMatrixPosition(relative);
    if (Math.hypot(root.x, root.z) > .00002 || Math.abs(root.y - 2.775) > .00002)
      throw new Error('原冠/干需要保持同根，不能以旧种子重建实例。');
    const rand = randomSource(86071 + instance * 137), phase = instance * 2.3999 + (rand() - .5) * .28;
    const triangle = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: THREE.Color) => {
      for (const point of [a, b, c]) {
        if (!crownBounds.containsPoint(point)) throw new Error('真实短枝必须处于原冠包围范围。');
        maximumLocalRadius = Math.max(maximumLocalRadius, Math.hypot(point.x, point.z));
        positions.push(...point.clone().applyMatrix4(matrix).toArray()); colors.push(...color.toArray());
      }
    };
    for (const [level, [height, length]] of [[2.8, .42], [3.3, .34], [3.78, .27], [4.2, .21], [4.58, .15], [4.94, .105], [5.2, .068], [5.43, .038]].entries()) {
      const angle = phase + level * 2.3999 + (rand() - .5) * .3, radius = length * (.84 + rand() * .3);
      const stem = stemAt(height), direction = new THREE.Vector3(Math.sin(angle), .12 + rand() * .13, Math.cos(angle)).normalize();
      const start = stem.center.clone().addScaledVector(direction, stem.radius * .45), end = start.clone().addScaledVector(direction, radius);
      const side = new THREE.Vector3(-Math.cos(angle), 0, Math.sin(angle)), other = direction.clone().cross(side).normalize();
      const bark = new THREE.Color('#685a48'), coneRadius = .008 * (.45 + length / .42 * .55);
      const base = Array.from({ length: 4 }, (_, i) => start.clone().addScaledVector(side, Math.cos(i * Math.PI / 2) * coneRadius)
        .addScaledVector(other, Math.sin(i * Math.PI / 2) * coneRadius));
      for (let i = 0; i < 4; i++) { triangle(base[i], base[(i + 1) % 4], end, bark); triangle(start, base[(i + 1) % 4], base[i], bark); }
      const needleLength = .016 + .033 * (length / .42);
      for (const t of [.56, .88]) for (let needle = 0; needle < 4; needle++) {
        const center = start.clone().lerp(end, t), rotation = needle * Math.PI / 2 + rand() * .4;
        const fan = side.clone().multiplyScalar(Math.cos(rotation)).addScaledVector(other, Math.sin(rotation));
        const tip = center.clone().addScaledVector(fan, needleLength * (.8 + rand() * .3)).addScaledVector(direction, needleLength * .35);
        const width = .0025 * (.5 + length / .42 * .5), green = new THREE.Color(needle === 2 && level % 3 === 0 ? '#738977' : '#395b45');
        triangle(center.clone().addScaledVector(direction, -width), tip, center.clone().addScaledVector(direction, width), green);
      }
      branchAudit.push({ instance, height, length: radius, needleLength });
    }
  }
  const branchGeometry = new THREE.BufferGeometry();
  rememberAllocation(branchGeometry);
  branchGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  branchGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)); branchGeometry.computeVertexNormals();
  branchGeometry.computeBoundingBox(); branchGeometry.computeBoundingSphere();
  const branches = new THREE.Mesh(branchGeometry, branchMaterial); branches.name = 'forest-silhouette-sparse-real-twigs';
  branches.castShadow = false; branches.receiveShadow = forest.receiveShadow; branches.userData.forestSilhouetteCandidate = true;
  branches.userData.cameraObstacle = false; branches.raycast = () => {};
  const stats = { candidateVersion: 1, instances: 58, sourceStemTrianglesPerInstance: 128, candidateStemTrianglesPerInstance: 128,
    stemSubmittedTriangles: 7424, branchTrianglesPerInstance: 128, branchTriangles: positions.length / 9,
    netAddedTriangles: positions.length / 9, addedTriangleBudget: 8000, newDraws: 1, newMaterials: 2, newTextures: 0, newLights: 0,
    perFrameUploads: 0, stemProfile: profile, sourceBarkColor: sourceMaterial.color.getHexString(), candidateBarkColor: stemMaterial.color.getHexString(),
    maximumLocalRadius, branchLevels: 8, sourceMatricesUsed: true, originalCrownUnmodified: true,
    scope: '原128tri干身等成本替换为分节收尖曲干，底圈/高度/包围盒保持；8层递减真锥枝与单三角针叶合批7424tri，无卡片或叶筒；树皮仅克隆材质调色。预算是场景净增三角，替换干身不增加提交三角。' };
  if (stats.branchTriangles !== 7424 || stats.netAddedTriangles > 8000) throw new Error('树形候选要求7424tri真实枝针增量。');
  let disposed = false;
  return { stemGeometry, stemMaterial, branches, stats, branchAudit, dispose() {
    if (disposed) return;
    if (branches.parent || trunks.geometry === stemGeometry || trunks.material === stemMaterial)
      throw new Error('先归还候选干身/材质和附加短枝再释放资源。');
    stemGeometry.dispose(); stemMaterial.dispose(); branchGeometry.dispose(); branchMaterial.dispose(); disposed = true;
  } };
  } catch (cause) {
    const cleanupErrors: unknown[] = [];
    for (const resource of allocated.slice().reverse()) {
      if (allocationDisposed.has(resource)) continue;
      try { resource.dispose(); } catch (error) { cleanupErrors.push(error); }
    }
    if (cleanupErrors.length) throw new AggregateError([cause, ...cleanupErrors], '树形候选分配失败，资源清理存在异常。', { cause });
    throw cause;
  }
}

export function installForestSilhouetteCandidate(forest: THREE.InstancedMesh, trunks: THREE.InstancedMesh) {
  if (installed.has(forest)) throw new Error('同一原林不能重复安装树形候选。');
  const originalGeometry = trunks.geometry, originalMaterial = trunks.material;
  // 在分配和add事件之前持有守卫，防止安装过程重入。
  installed.add(forest);
  let candidate: ReturnType<typeof createForestSilhouetteCandidate>;
  try { candidate = createForestSilhouetteCandidate(forest, trunks); }
  catch (cause) { installed.delete(forest); throw cause; }
  type RestoreReport = { restored: boolean; pending: boolean; ownedResourcesDisposed: boolean;
    identity: { geometry: boolean; material: boolean; branchesDetached: boolean };
    conflicts: string[]; ownedResources: { geometries: number; materials: number; textures: number } };
  let restored = false, resourcesDisposed = false, report: RestoreReport | undefined;
  const identity = () => ({ geometry: trunks.geometry === originalGeometry,
    material: trunks.material === originalMaterial, branchesDetached: candidate.branches.parent === null });
  const status = (): RestoreReport => report ?? { restored: false, pending: true, ownedResourcesDisposed: false,
    identity: identity(), conflicts: [], ownedResources: { geometries: 2, materials: 2, textures: 0 } };
  const restore = (options: { throwOnConflict?: boolean } = {}): RestoreReport => {
    if (restored) return report!;
    const conflicts: string[] = [];
    const attempt = (label: string, action: () => void) => {
      try { action(); } catch (cause) { conflicts.push(`${label}: ${String(cause)}`); }
    };
    if (trunks.geometry === candidate.stemGeometry)
      attempt('归还树干几何', () => { trunks.geometry = originalGeometry; });
    else if (trunks.geometry !== originalGeometry) conflicts.push('第三方替换树干几何');
    if (trunks.material === candidate.stemMaterial)
      attempt('归还树皮材质', () => { trunks.material = originalMaterial; });
    else if (trunks.material !== originalMaterial) conflicts.push('第三方替换树皮材质');
    if (candidate.branches.parent === forest)
      attempt('归还短枝', () => { forest.remove(candidate.branches); });
    else if (candidate.branches.parent) conflicts.push('第三方重挂短枝');
    const returned = identity();
    // 第三方仍持有候选时不释放；归还后可以再次恢复同一个安装器。
    if (Object.values(returned).every(Boolean)) {
      attempt('释放候选资源', () => { candidate.dispose(); resourcesDisposed = true; });
      if (resourcesDisposed) { installed.delete(forest); restored = true; }
    }
    report = { restored, pending: !restored, ownedResourcesDisposed: resourcesDisposed, identity: returned, conflicts,
      ownedResources: { geometries: 2, materials: 2, textures: 0 } };
    if (!restored && options.throwOnConflict !== false) {
      const error = new Error((conflicts.join('；') || '候选资源尚未归还') + '，保留其更改并等待归还。');
      Object.assign(error, { report }); throw error;
    }
    return report;
  };
  try {
    trunks.geometry = candidate.stemGeometry;
    trunks.material = candidate.stemMaterial;
    forest.add(candidate.branches);
  } catch (cause) {
    const rollback = restore({ throwOnConflict: false });
    if (!rollback.restored) {
      const error = new Error('树形候选安装失败，回滚尚未完成。', { cause });
      Object.assign(error, { report: rollback, restore }); throw error;
    }
    if (cause instanceof Error) Object.assign(cause, { forestSilhouetteRollback: rollback });
    throw cause;
  }
  return { ...candidate, status, restore };
}

