import * as THREE from 'three';

const activeRoots = new WeakSet<THREE.Object3D>();

/** 小范围木屋表面：保留原色/纹理/编译hook，仅调整木蜡起伏和黄铜高光宽度。 */
export function installScopedMaterialFinish(root: THREE.Object3D) {
  if (activeRoots.has(root)) throw new Error('同一木屋已经安装近景材质修饰。');
  activeRoots.add(root);
  const entries: Array<{ mesh: THREE.Mesh; original: THREE.MeshStandardMaterial; material: THREE.MeshStandardMaterial }> = [];
  const materials = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
  const disposed = new Set<THREE.MeshStandardMaterial>();
  const changes: Array<{ name: string; finish: string; roughnessBefore: number; roughnessAfter: number;
    bumpScaleBefore: number; bumpScaleAfter: number }> = [];
  let finished = false;
  type Report = { restored: boolean; pending: boolean; releasedMaterials: number; conflicts: string[] };
  let report: Report;
  const restore = (options: { throwOnConflict?: boolean } = {}): Report => {
    if (finished) return report;
    const conflicts: string[] = [];
    for (const entry of entries) {
      try {
        if (entry.mesh.material === entry.material) entry.mesh.material = entry.original;
        else if (entry.mesh.material !== entry.original) conflicts.push('第三方已替换木屋材质: ' + entry.mesh.name);
      } catch (cause) { conflicts.push('归还木屋材质失败: ' + String(cause)); }
    }
    const attached = new Set<THREE.Material>();
    root.traverse(object => {
      const material = (object as THREE.Mesh).material;
      for (const value of material ? Array.isArray(material) ? material : [material] : []) attached.add(value);
    });
    for (const material of materials.values()) if (!attached.has(material) && !disposed.has(material)) {
      disposed.add(material);
      try { material.dispose(); } catch (cause) { conflicts.push('释放自有木屋材质异常: ' + String(cause)); }
    }
    const pending = [...materials.values()].some(material => attached.has(material));
    finished = !pending && disposed.size === materials.size;
    if (finished) activeRoots.delete(root);
    report = { restored: finished && entries.every(entry => entry.mesh.material === entry.original),
      pending, releasedMaterials: disposed.size, conflicts };
    if ((pending || conflicts.length) && options.throwOnConflict !== false) {
      const error = new Error(conflicts.join('；') || '木屋材质尚未归还。');
      Object.assign(error, { report, restore }); throw error;
    }
    return report;
  };
  try {
    root.traverse(object => {
      const mesh = object as THREE.Mesh, original = mesh.material;
      if (!mesh.isMesh || Array.isArray(original) || !(original instanceof THREE.MeshStandardMaterial)) return;
      const wood = ['chalet-weathered-timber', 'chalet-dark-timber'].includes(original.name);
      const brass = original.color.getHex(THREE.SRGBColorSpace) === 0xbda16a
        && original.metalness === .75 && original.roughness === .25;
      if (!wood && !brass) return;
      let material = materials.get(original);
      if (!material) {
        material = original.clone(); materials.set(original, material);
        material.name = original.name + (wood ? '-near-wood-finish' : '-near-satin-brass');
        material.onBeforeCompile = original.onBeforeCompile;
        material.customProgramCacheKey = original.customProgramCacheKey;
        material.roughness = wood ? original.name === 'chalet-dark-timber' ? .88 : .86 : .34;
        if (wood) material.bumpScale = Math.min(.0011, original.bumpScale * 1.12);
        changes.push({ name: original.name, finish: wood ? 'wood' : 'brass', roughnessBefore: original.roughness,
          roughnessAfter: material.roughness, bumpScaleBefore: original.bumpScale, bumpScaleAfter: material.bumpScale });
      }
      entries.push({ mesh, original, material }); mesh.material = material;
      if (mesh.material !== material) throw new Error('木屋材质安装未生效。');
    });
    if (!entries.length) throw new Error('目标没有原木屋木材或黄铜。');
  } catch (cause) {
    const rollback = restore({ throwOnConflict: false });
    if (cause instanceof Error) Object.assign(cause, { scopedFinishRollback: rollback, restore });
    throw cause;
  }
  return { restore, materials, changes,
    stats: () => ({ meshes: entries.length, clonedMaterials: materials.size, releasedMaterials: disposed.size,
      woodMaterials: changes.filter(change => change.finish === 'wood').length,
      brassMaterials: changes.filter(change => change.finish === 'brass').length,
      addedTextures: 0, addedDraws: 0, addedTriangles: 0, addedLights: 0 }) };
}
