import * as THREE from 'three';

export const STATIC_NEEDLE_BATCH_MAX_BYTES = 24 * 1024 * 1024;
const ownerKey = Symbol.for('christmas-atelier.static-needle-batch-candidate.owner');
const now = () => globalThis.performance?.now() ?? Date.now();
type NeedleSource = THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
export interface StaticNeedleBatchTree { root: THREE.Group; needles: NeedleSource; frosted: NeedleSource }

function layout(source: NeedleSource) {
  if (THREE.REVISION !== '170' || !THREE.ShaderChunk.defaultnormal_vertex.includes('transformedNormal = im * transformedNormal;'))
    throw new Error('静态针叶候选仅支持核对过的r170实例法线公式。');
  const geometry = source.geometry, position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv'), color = geometry.getAttribute('color'), index = geometry.getIndex();
  if (!source.isInstancedMesh || !source.material?.isMeshStandardMaterial || (source.material as THREE.MeshStandardMaterial & { isMeshPhysicalMaterial?: boolean }).isMeshPhysicalMaterial ||
      !index || index.count !== 12 || !position || position.itemSize !== 3 || !normal || normal.itemSize !== 3 || normal.count !== position.count ||
      !Number.isInteger(source.count) || source.count < 1 || source.count > source.instanceMatrix.count || source.instanceMatrix.itemSize !== 16 ||
      source.morphTexture || Object.keys(geometry.morphAttributes).length || source.material.displacementMap ||
      Object.keys(geometry.attributes).some(name => !['position', 'normal', 'uv', 'color'].includes(name)) ||
      (uv && (uv.itemSize !== 2 || uv.count !== position.count)) || (color && (color.itemSize !== 3 || color.count !== position.count)) ||
      (source.instanceColor && (source.instanceColor.itemSize !== 3 || source.instanceColor.count < source.count)) ||
      geometry.drawRange.start !== 0 || geometry.drawRange.count < 12)
    throw new Error('静态针叶候选需要原cap4索引、完整位置/法线、静态实例和单一Standard材质。');
  const referenced: number[] = [], remap = new Map<number, number>();
  for (let i = 0; i < 12; i++) {
    const vertex = index.getX(i);
    if (!Number.isInteger(vertex) || vertex < 0 || vertex >= position.count) throw new Error('原针叶索引越界。');
    if (!remap.has(vertex)) { remap.set(vertex, referenced.length); referenced.push(vertex); }
  }
  const colors = Boolean(source.instanceColor || (source.material.vertexColors && color));
  const vertices = source.count * referenced.length, indexBytes = vertices > 65536 ? 4 : 2;
  const bytes = vertices * (24 + (uv ? 8 : 0) + (colors ? 12 : 0)) + source.count * 12 * indexBytes;
  if (!Number.isSafeInteger(vertices) || !Number.isSafeInteger(bytes) || bytes > STATIC_NEEDLE_BATCH_MAX_BYTES)
    throw new Error('单批静态针叶超出24MiB额外缓冲预算。');
  return { position, normal, uv, color, index, referenced, remap, colors, vertices, indexBytes, bytes };
}

/** 独立计算原InstancedMesh的保守球，避免修改仍保留的源geometry/实例边界。 */
function instanceSphere(source: NeedleSource) {
  if (source.boundingSphere) return source.boundingSphere.clone();
  let base = source.geometry.boundingSphere?.clone();
  if (!base) {
    const position = source.geometry.getAttribute('position'), box = new THREE.Box3(), point = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) box.expandByPoint(point.fromBufferAttribute(position, i));
    const center = box.getCenter(new THREE.Vector3()); let radiusSquared = 0;
    for (let i = 0; i < position.count; i++) radiusSquared = Math.max(radiusSquared, point.fromBufferAttribute(position, i).distanceToSquared(center));
    base = new THREE.Sphere(center, Math.sqrt(radiusSquared));
  }
  const result = new THREE.Sphere().makeEmpty(), sphere = new THREE.Sphere(), matrix = new THREE.Matrix4();
  for (let i = 0; i < source.count; i++) { source.getMatrixAt(i, matrix); result.union(sphere.copy(base).applyMatrix4(matrix)); }
  return result;
}

/** 烘入每根针全部可见顶点，保持原四面拓扑；法线按r170 im*(n/columnLength²)，不先归一化。 */
export function bakeStaticNeedleGeometry(source: NeedleSource) {
  const started = now(), info = layout(source), matrix = source.instanceMatrix.array;
  const positions = new Float32Array(info.vertices * 3), normals = new Float32Array(info.vertices * 3);
  const uvs = info.uv ? new Float32Array(info.vertices * 2) : undefined;
  const colors = info.colors ? new Float32Array(info.vertices * 3) : undefined;
  const indices = info.indexBytes === 4 ? new Uint32Array(source.count * 12) : new Uint16Array(source.count * 12);
  for (let instance = 0; instance < source.count; instance++) {
    const k = instance * 16;
    for (let i = 0; i < 16; i++) if (!Number.isFinite(matrix[k + i])) throw new Error('原针叶实例含无效矩阵。');
    if (matrix[k + 3] !== 0 || matrix[k + 7] !== 0 || matrix[k + 11] !== 0 || matrix[k + 15] !== 1)
      throw new Error('原针叶实例必须是仿射矩阵。');
    const a = matrix[k], b = matrix[k + 1], c = matrix[k + 2], d = matrix[k + 4], e = matrix[k + 5], f = matrix[k + 6];
    const g = matrix[k + 8], h = matrix[k + 9], j = matrix[k + 10];
    const xx = a * a + b * b + c * c, yy = d * d + e * e + f * f, zz = g * g + h * h + j * j;
    if (xx <= 1e-24 || yy <= 1e-24 || zz <= 1e-24) throw new Error('原针叶实例含退化轴。');
    const r = source.instanceColor?.getX(instance) ?? 1, green = source.instanceColor?.getY(instance) ?? 1, blue = source.instanceColor?.getZ(instance) ?? 1;
    for (let vertex = 0; vertex < info.referenced.length; vertex++) {
      const original = info.referenced[vertex], out = (instance * info.referenced.length + vertex) * 3;
      const x = info.position.getX(original), y = info.position.getY(original), z = info.position.getZ(original);
      const nx = info.normal.getX(original) / xx, ny = info.normal.getY(original) / yy, nz = info.normal.getZ(original) / zz;
      positions[out] = a * x + d * y + g * z + matrix[k + 12];
      positions[out + 1] = b * x + e * y + h * z + matrix[k + 13];
      positions[out + 2] = c * x + f * y + j * z + matrix[k + 14];
      normals[out] = a * nx + d * ny + g * nz;
      normals[out + 1] = b * nx + e * ny + h * nz;
      normals[out + 2] = c * nx + f * ny + j * nz;
      if (colors) {
        colors[out] = r * (source.material.vertexColors && info.color ? info.color.getX(original) : 1);
        colors[out + 1] = green * (source.material.vertexColors && info.color ? info.color.getY(original) : 1);
        colors[out + 2] = blue * (source.material.vertexColors && info.color ? info.color.getZ(original) : 1);
      }
      if (uvs && info.uv) { const q = (instance * info.referenced.length + vertex) * 2;
        uvs[q] = info.uv.getX(original); uvs[q + 1] = info.uv.getY(original); }
      if (![positions[out], positions[out + 1], positions[out + 2], normals[out], normals[out + 1], normals[out + 2],
        ...(colors ? [colors[out], colors[out + 1], colors[out + 2]] : []), ...(uvs ? [uvs[out / 3 * 2], uvs[out / 3 * 2 + 1]] : [])].every(Number.isFinite))
        throw new Error('烘入针叶属性含无效数值。');
    }
    for (let i = 0; i < 12; i++) indices[instance * 12 + i] = instance * info.referenced.length + info.remap.get(info.index.getX(i))!;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.StaticDrawUsage));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3).setUsage(THREE.StaticDrawUsage));
  if (uvs) geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2).setUsage(THREE.StaticDrawUsage));
  if (colors) geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3).setUsage(THREE.StaticDrawUsage));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1).setUsage(THREE.StaticDrawUsage));
  try { geometry.computeBoundingBox(); geometry.boundingSphere = instanceSphere(source); }
  catch (error) { geometry.dispose(); throw error; }
  const stats = { instances: source.count, triangles: source.count * 4, sourceVerticesPerInstance: info.position.count,
    referencedVerticesPerInstance: info.referenced.length, vertices: info.vertices, indices: indices.length, indexBytes: info.indexBytes,
    bufferBytes: info.bytes, constructionMs: now() - started, constructionClock: globalThis.performance ? 'performance.now' : 'Date.now', colorBaked: info.colors,
    normalFormula: 'r170 im*(objectNormal/columnLengthSquared)，保留未归一化值；Float32属性存储',
    sourceMatrixVersion: source.instanceMatrix.version, sourceColorVersion: source.instanceColor?.version ?? null };
  geometry.userData.staticNeedleBatchCandidate = stats;
  return { geometry, stats };
}

function copyObjectPose(mesh: THREE.Mesh, source: NeedleSource) {
  mesh.position.copy(source.position); mesh.quaternion.copy(source.quaternion); mesh.scale.copy(source.scale);
  mesh.matrix.copy(source.matrix); mesh.matrixWorld.copy(source.matrixWorld);
  mesh.matrixAutoUpdate = source.matrixAutoUpdate; mesh.matrixWorldAutoUpdate = source.matrixWorldAutoUpdate;
  mesh.matrixWorldNeedsUpdate = source.matrixWorldNeedsUpdate; mesh.layers.mask = source.layers.mask;
  mesh.castShadow = source.castShadow; mesh.receiveShadow = source.receiveShadow; mesh.renderOrder = source.renderOrder;
  mesh.frustumCulled = source.frustumCulled; mesh.visible = source.visible;
  mesh.userData = { ...source.userData, staticNeedleBatchCandidate: true };
}

/** 原tree引用保留且实例隐藏；在Scene收集透明列表以前同步独立vertexColors材质。 */
export function installStaticNeedleBatchCandidate(tree: StaticNeedleBatchTree, scene: THREE.Scene) {
  const started = now(), sources = [tree?.needles, tree?.frosted];
  if (!tree?.root || !scene?.isScene || sources.some(source => !source || !source.parent || source.parent !== tree.root))
    throw new Error('静态针叶候选需要当前原tree的两批实例及实际Scene。');
  const rootOwner = tree.root as THREE.Group & { [ownerKey]?: object }, sceneOwner = scene as THREE.Scene & { [ownerKey]?: object };
  if (rootOwner[ownerKey] || sceneOwner[ownerKey]) throw new Error('静态针叶候选已有接管，必须先撤销。');
  const plans = sources.map(source => layout(source));
  const bufferBytes = plans.reduce((sum, plan) => sum + plan.bytes, 0);
  if (bufferBytes > STATIC_NEEDLE_BATCH_MAX_BYTES) throw new Error('静态针叶两批合计超出24MiB额外GPU缓冲预算。');
  const before = sources.map(source => ({ source, visible: source.visible, parent: source.parent!, geometry: source.geometry,
    material: source.material, count: source.count, matrix: source.instanceMatrix, matrixVersion: source.instanceMatrix.version,
    color: source.instanceColor, colorVersion: source.instanceColor?.version ?? null }));
  const previous = scene.onBeforeRender, descriptor = Object.getOwnPropertyDescriptor(scene, 'onBeforeRender'), owner = {};
  const batches: Array<{ source: NeedleSource; mesh: THREE.Mesh; geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial;
    ownsMaterial: boolean; sourceMaterialVersion: number; stats: ReturnType<typeof bakeStaticNeedleGeometry>['stats'] }> = [];
  let disposed = false, syncCount = 0, hook: THREE.Scene['onBeforeRender'];
  let disposal: { restored: boolean; conflicts: string[]; disposedGeometries: number; disposedMaterials: number } | undefined;
  const sync = () => {
    if (disposed) throw new Error('静态针叶候选已撤销。');
    if (before.some(item => item.source.parent !== item.parent || item.source.geometry !== item.geometry || item.source.material !== item.material ||
      item.source.count !== item.count || item.source.instanceMatrix !== item.matrix || item.matrix.version !== item.matrixVersion ||
      item.source.instanceColor !== item.color || (item.color?.version ?? null) !== item.colorVersion || item.source.visible))
      throw new Error('原静态针叶的实例/几何/材质/隐藏所有权改变，需先撤销候选。');
    for (const batch of batches) if (batch.ownsMaterial) {
      const source = batch.source.material, material = batch.material;
      if (source.version !== batch.sourceMaterialVersion) {
        material.copy(source); material.vertexColors = true;
        material.onBeforeCompile = source.onBeforeCompile; material.customProgramCacheKey = source.customProgramCacheKey;
        material.needsUpdate = true; batch.sourceMaterialVersion = source.version;
      }
      material.opacity = source.opacity; material.transparent = source.transparent; material.visible = source.visible;
      material.depthWrite = source.depthWrite; material.depthTest = source.depthTest;
      material.color.copy(source.color); material.emissive.copy(source.emissive);
      material.emissiveIntensity = source.emissiveIntensity; material.roughness = source.roughness; material.metalness = source.metalness;
    }
    syncCount++;
  };
  const dispose = () => {
    if (disposed) return disposal!;
    disposed = true; const conflicts: string[] = []; let disposedGeometries = 0, disposedMaterials = 0;
    const restore = (name: string, action: () => void) => { try { action(); } catch (error) { conflicts.push(`${name}: ${String(error)}`); } };
    restore('scene-hook', () => {
      if (scene.onBeforeRender !== hook && scene.onBeforeRender !== previous) { conflicts.push('external-scene-hook'); return; }
      if (descriptor) Object.defineProperty(scene, 'onBeforeRender', descriptor); else delete (scene as Partial<THREE.Scene>).onBeforeRender;
    });
    for (const batch of batches) {
      restore('batch-parent', () => { if (batch.mesh.parent === tree.root) tree.root.remove(batch.mesh); else if (batch.mesh.parent) conflicts.push('external-batch-parent'); });
      restore('geometry', () => { batch.geometry.dispose(); disposedGeometries++; });
      if (batch.ownsMaterial) restore('material', () => { batch.material.dispose(); disposedMaterials++; });
    }
    before.forEach((item, i) => restore(`visibility-${i}`, () => { if (!item.source.visible) item.source.visible = item.visible; }));
    restore('root-owner', () => { if (rootOwner[ownerKey] === owner) delete rootOwner[ownerKey]; });
    restore('scene-owner', () => { if (sceneOwner[ownerKey] === owner) delete sceneOwner[ownerKey]; });
    disposal = { restored: conflicts.length === 0 && before.every(item => item.source.visible === item.visible), conflicts, disposedGeometries, disposedMaterials };
    return disposal;
  };
  try {
    sources.forEach((source, i) => {
      const baked = bakeStaticNeedleGeometry(source), ownsMaterial = plans[i].colors && !source.material.vertexColors;
      let material: THREE.MeshStandardMaterial | undefined;
      try {
        material = ownsMaterial ? source.material.clone() : source.material;
        if (ownsMaterial) { material.vertexColors = true; material.onBeforeCompile = source.material.onBeforeCompile;
          material.customProgramCacheKey = source.material.customProgramCacheKey; material.needsUpdate = true; }
        const mesh = new THREE.Mesh(baked.geometry, material); copyObjectPose(mesh, source);
        mesh.name = i === 0 ? 'candidate-static-needles' : 'candidate-static-frosted-needles';
        mesh.onBeforeRender = function (...args) { source.onBeforeRender.call(source, ...args); };
        mesh.onAfterRender = function (...args) { source.onAfterRender.call(source, ...args); };
        batches.push({ source, mesh, geometry: baked.geometry, material, ownsMaterial, sourceMaterialVersion: source.material.version, stats: baked.stats });
      } catch (error) { baked.geometry.dispose(); if (ownsMaterial) material?.dispose(); throw error; }
    });
    Object.defineProperty(rootOwner, ownerKey, { value: owner, configurable: true });
    Object.defineProperty(sceneOwner, ownerKey, { value: owner, configurable: true });
    for (const batch of batches) {
      const insertion = tree.root.children.indexOf(batch.source) + 1;
      tree.root.add(batch.mesh); tree.root.children.splice(tree.root.children.indexOf(batch.mesh), 1); tree.root.children.splice(insertion, 0, batch.mesh);
      batch.source.visible = false;
    }
    hook = function (this: THREE.Scene, ...args) { previous.apply(this, args); sync(); };
    scene.onBeforeRender = hook; sync();
  } catch (error) { dispose(); throw error; }
  const constructionMs = now() - started;
  return { batches: batches.map(batch => batch.mesh), sync, dispose,
    stats(renderer?: THREE.WebGLRenderer) { return { bufferBytes, bufferMiB: bufferBytes / 1024 / 1024,
      maximumGpuBufferBytes: STATIC_NEEDLE_BATCH_MAX_BYTES, constructionMs, syncCount, disposed,
      triangles: batches.reduce((sum, batch) => sum + batch.stats.triangles, 0), batches: batches.map(batch => ({ ...batch.stats,
        originalMaterialUuid: batch.source.material.uuid, originalMaterialVersion: batch.source.material.version,
        materialUuid: batch.material.uuid, materialVersion: batch.material.version, vertexColors: batch.material.vertexColors,
        ownsMaterial: batch.ownsMaterial, opacity: batch.material.opacity, transparent: batch.material.transparent,
        programId: (renderer?.properties.get(batch.material) as { currentProgram?: { id: number } } | undefined)?.currentProgram?.id ?? null })),
      originalInstanceCount: before.reduce((sum, item) => sum + item.count, 0), addedRenderDraws: 0,
      estimatedOriginalDraws: 2, estimatedCandidateDraws: 2, addedTextures: 0, perFrameBufferWrites: 0, shaderHooksAdded: 0,
      programLimit: '实例shader换成普通Mesh/vertexColors变体，首次可能编译新program；共享霜材质的currentProgram可切换，撤销后原实例渲染重新选择缓存。' }; },
  };
}
