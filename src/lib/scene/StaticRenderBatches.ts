import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface StaticModelBatchStats {
  models: number;
  meshesBefore: number;
  meshesAfter: number;
  trianglesBefore: number;
  trianglesAfter: number;
  matrixUpdates: number;
  matrixSkips: number;
}

const triangleCount = (geometry: THREE.BufferGeometry) =>
  (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;

function signature(geometry: THREE.BufferGeometry) {
  return Object.keys(geometry.attributes).sort().map(name => {
    const attribute = geometry.getAttribute(name);
    return `${name}:${attribute.itemSize}:${attribute.normalized}:${attribute.array.constructor.name}`;
  }).join(';');
}

/** 导入家具的模型层不可动；可行走、聚焦及检视的外层父组保持原身份。 */
export function installStaticModelBatches(rooms: THREE.Object3D[]) {
  const stats: StaticModelBatchStats = { models: 0, meshesBefore: 0, meshesAfter: 0,
    trianglesBefore: 0, trianglesAfter: 0, matrixUpdates: 0, matrixSkips: 0 };
  const retired = new Set<THREE.BufferGeometry>();
  const releases: (() => void)[] = [];
  let restored = false;
  const models: THREE.Object3D[] = [];
  for (const room of rooms) room.traverse(object => {
    if (object.name === 'imported-furniture-model' && object.parent?.userData.importedFurniture)
      models.push(object);
  });
  for (const model of models) {
    const nodes: THREE.Object3D[] = [];
    model.traverse(object => nodes.push(object));
    const originalChildren = new Map(nodes.map(object => [object, [...object.children]]));
    // 本安装器只接管已完成构造的刚性家具，不接管骨骼、LOD或自定义动画节点。
    if (nodes.some(object => object instanceof THREE.LOD || object instanceof THREE.SkinnedMesh ||
      object.userData.dynamic || object.userData.inspectable ||
      object.updateMatrixWorld !== THREE.Object3D.prototype.updateMatrixWorld)) continue;
    model.updateWorldMatrix(true, true);
    const inverse = model.matrixWorld.clone().invert();
    const groups = new Map<string, THREE.Mesh[]>();
    const sourceBounds = new THREE.Box3(), worldBounds = new THREE.Box3();
    const center = new THREE.Vector3(), size = new THREE.Vector3();
    const meshes = nodes.filter((object): object is THREE.Mesh => object instanceof THREE.Mesh);
    stats.models++;
    stats.meshesBefore += meshes.length;
    stats.trianglesBefore += meshes.reduce((sum, mesh) => sum + triangleCount(mesh.geometry), 0);
    for (const mesh of meshes) {
      const geometry = mesh.geometry, material = mesh.material;
      if (mesh.type !== 'Mesh' || mesh.children.length || !mesh.visible || Array.isArray(material) ||
        !material.visible || material.transparent || material instanceof THREE.ShaderMaterial ||
        Object.keys(geometry.morphAttributes).length || geometry.drawRange.start !== 0 ||
        geometry.drawRange.count !== Infinity || mesh.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender ||
        mesh.matrixWorld.determinant() <= 0) continue;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      sourceBounds.copy(geometry.boundingBox!);
      worldBounds.copy(sourceBounds).applyMatrix4(mesh.matrixWorld);
      worldBounds.getCenter(center); worldBounds.getSize(size);
      // 每个批次依然只覆盖局部家具，防止合并后的巨大包围体损失视锥剔除。
      if (Math.max(size.x, size.y, size.z) > 3) continue;
      const cell = [center.x, center.y, center.z].map(value => Math.floor(value / 3)).join(',');
      const key = `${cell}:${material.uuid}:${mesh.layers.mask}:${mesh.castShadow}:${mesh.receiveShadow}:` +
        `${mesh.renderOrder}:${mesh.frustumCulled}:${signature(geometry)}`;
      const group = groups.get(key) ?? [];
      group.push(mesh); groups.set(key, group);
    }
    let removed = 0, added = 0;
    const replacements: { batch: THREE.Mesh; sources: { mesh: THREE.Mesh; parent: THREE.Object3D; index: number }[] }[] = [];
    for (const sources of groups.values()) {
      if (sources.length < 2) continue;
      const indexed = sources.some(mesh => mesh.geometry.index !== null);
      const pieces = sources.map(mesh => {
        const geometry = mesh.geometry.clone();
        geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld));
        if (indexed && !geometry.index) geometry.setIndex(Array.from(
          { length: geometry.getAttribute('position').count }, (_, index) => index));
        geometry.clearGroups();
        return geometry;
      });
      const geometry = mergeGeometries(pieces, false);
      pieces.forEach(piece => piece.dispose());
      if (!geometry) continue;
      geometry.computeBoundingBox(); geometry.computeBoundingSphere();
      const first = sources[0], batch = new THREE.Mesh(geometry, first.material);
      batch.name = 'imported-furniture-static-batch';
      batch.layers.mask = first.layers.mask;
      batch.castShadow = first.castShadow; batch.receiveShadow = first.receiveShadow;
      batch.renderOrder = first.renderOrder; batch.frustumCulled = first.frustumCulled;
      batch.userData.importedModel = first.userData.importedModel;
      batch.userData.rigidParts = sources.map(mesh => ({ name: mesh.name, triangles: triangleCount(mesh.geometry) }));
      const records = sources.map(mesh => ({ mesh, parent: mesh.parent!, index: mesh.parent!.children.indexOf(mesh) }));
      records.forEach(({ mesh, parent }) => { parent.remove(mesh); retired.add(mesh.geometry); });
      model.add(batch); replacements.push({ batch, sources: records });
      removed += sources.length; added++;
    }
    stats.meshesAfter += meshes.length - removed + added;
    stats.trianglesAfter += meshes.reduce((sum, mesh) => sum + triangleCount(mesh.geometry), 0);

    // 静态子模型的世界矩阵只在外层移动时更新。模型根仍读取姿态，检视/摄影移动立即生效。
    const activeNodes: THREE.Object3D[] = [];
    model.traverse(object => activeNodes.push(object));
    const modes = activeNodes.map(object => ({ object, auto: object.matrixAutoUpdate }));
    for (const { object } of modes) { if (object.matrixAutoUpdate) object.updateMatrix(); object.matrixAutoUpdate = false; }
    const localPoses = modes.map(({ object }) => [...object.position.toArray(),
      ...object.quaternion.toArray(), ...object.scale.toArray()]);
    const originalUpdate = model.updateMatrixWorld;
    const nextWorld = new THREE.Matrix4(), previousWorld = new THREE.Matrix4();
    let initialized = false, structureChanged = false;
    const onStructureChanged = () => { structureChanged = true; };
    for (const { object } of modes) {
      object.addEventListener('childadded', onStructureChanged);
      object.addEventListener('childremoved', onStructureChanged);
    }
    const update = function (this: THREE.Object3D, _force?: boolean) {
      if (structureChanged) {
        // 后续编辑插入新内容时退出静态缓存，原公开更新继续覆盖新节点。
        for (const { object, auto } of modes) object.matrixAutoUpdate = auto;
        originalUpdate.call(this, true); stats.matrixUpdates++;
        return;
      }
      if (modes[0].auto) this.updateMatrix();
      let childChanged = false;
      for (let index = 1; index < modes.length; index++) {
        const { object, auto } = modes[index], pose = localPoses[index];
        const p = object.position, q = object.quaternion, s = object.scale;
        if (auto && (p.x !== pose[0] || p.y !== pose[1] || p.z !== pose[2] ||
          q.x !== pose[3] || q.y !== pose[4] || q.z !== pose[5] || q.w !== pose[6] ||
          s.x !== pose[7] || s.y !== pose[8] || s.z !== pose[9])) {
          object.updateMatrix();
          pose.splice(0, pose.length, p.x, p.y, p.z, q.x, q.y, q.z, q.w, s.x, s.y, s.z);
          childChanged = true;
        } else if (object.matrixWorldNeedsUpdate) childChanged = true;
      }
      if (this.parent) nextWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
      else nextWorld.copy(this.matrix);
      if (initialized && !childChanged && nextWorld.equals(previousWorld)) {
        this.matrixWorldNeedsUpdate = false;
        stats.matrixSkips++;
        return;
      }
      originalUpdate.call(this, true);
      previousWorld.copy(this.matrixWorld); initialized = true; stats.matrixUpdates++;
    };
    model.updateMatrixWorld = update;
    releases.push(() => {
      if (model.updateMatrixWorld === update) model.updateMatrixWorld = originalUpdate;
      for (const { object, auto } of modes) {
        object.removeEventListener('childadded', onStructureChanged);
        object.removeEventListener('childremoved', onStructureChanged);
        object.matrixAutoUpdate = auto; object.matrixWorldNeedsUpdate = true;
      }
      for (const { batch, sources } of replacements) {
        // 若后续代码已经重挂节点，不覆盖新的所有者。
        if (batch.parent !== model) continue;
        model.remove(batch); retired.add(batch.geometry);
        for (const { mesh, parent, index } of sources) {
          if (mesh.parent) continue;
          parent.add(mesh);
          const current = parent.children.indexOf(mesh);
          parent.children.splice(current, 1);
          parent.children.splice(Math.min(index, parent.children.length), 0, mesh);
        }
      }
      for (const [parent, children] of originalChildren) {
        const activeOriginal = children.filter(child => child.parent === parent);
        const additions = parent.children.filter(child => !children.includes(child));
        parent.children.splice(0, parent.children.length, ...activeOriginal, ...additions);
      }
    });
  }
  return { stats, retired, restore() {
    if (restored) return;
    restored = true;
    for (const release of releases.reverse()) release();
  } };
}
