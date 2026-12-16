import { createNeedleGeometry, type NeedleTopology } from '../../src/lib/scene/NeedleGeometry';

export { createNeedleGeometry };

/** 同一个真实树只交换geometry，材质、实例、镜头和运行状态由调用方保持。 */
export function createNeedleCapComparison(tree: { needles: any; frosted: any }) {
  const meshes = [tree.needles, tree.frosted];
  if (meshes.some(mesh => !mesh?.isInstancedMesh)) throw new Error('需要真实普通针和霜针实例');
  const originals = meshes.map(mesh => mesh.geometry);
  const candidates = { cap4: [.009, .01].map(radius => createNeedleGeometry(radius, 'cap4')),
    cap6: [.009, .01].map(radius => createNeedleGeometry(radius, 'cap6')) };
  let disposed = false;
  const stats = () => ({ counts: meshes.map(mesh => mesh.count), triangles: meshes.reduce((sum, mesh) =>
    sum + mesh.count * mesh.geometry.index.count / 3, 0),
    trianglesPerNeedle: meshes.map(mesh => mesh.geometry.index.count / 3) });
  const restore = () => { if (!disposed) meshes.forEach((mesh, index) => { mesh.geometry = originals[index]; }); };
  return { stats, setTopology(topology: NeedleTopology) {
    if (disposed) throw new Error('针叶A/B已释放');
    if (topology !== 'cap4' && topology !== 'cap6') throw new Error('未知针叶拓扑');
    meshes.forEach((mesh, index) => { mesh.geometry = candidates[topology][index]; });
    return stats();
  }, restore, dispose() { if (disposed) return; restore(); disposed = true;
    Object.values(candidates).flat().forEach(geometry => geometry.dispose()); } };
}
