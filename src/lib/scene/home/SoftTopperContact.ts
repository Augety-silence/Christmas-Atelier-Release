import * as THREE from 'three';
import { updateCushionNormals } from '../props/Textiles';
import { createVerticalSurfaceQuery } from './VerticalSurfaceQuery';

/** 按真实皮面承托整列软垫；上下布片与滚边共用位移，保留每列填充厚度。 */
export function fitSoftTopperContact(root: THREE.Group, cushion: THREE.Group, support: THREE.Object3D, maximumDrop = .09) {
  if (!Number.isFinite(maximumDrop) || maximumDrop <= 0 || maximumDrop > .15)
    throw new Error('软垫承托下垂范围无效');
  root.updateWorldMatrix(true, true);
  const body = cushion.getObjectByName('cushion-soft-body');
  if (!(body instanceof THREE.Mesh)) throw new Error('脚凳软垫需要闭合的真实布体');
  const cushionBounds = new THREE.Box3().setFromObject(cushion, true);
  const supportBounds = new THREE.Box3().setFromObject(support, true);
  const ray = new THREE.Raycaster(), point = new THREE.Vector3();
  const down = new THREE.Vector3(0, -1, 0), up = down.clone().negate();
  const centre = cushionBounds.getCenter(new THREE.Vector3());
  const shifts = new Map<string, number>();
  const edits: { mesh: THREE.Mesh; offsets: Float32Array }[] = [];
  const clearance = .0015;
  let minimumShift = 0, maximumShift = 0;
  const supportQuery = createVerticalSurfaceQuery(support, true, supportBounds);
  const bottomQuery = createVerticalSurfaceQuery(body, false, cushionBounds);
  // 所有射线先读取原布体，避免一边修改一边把已经下垂的曲面当成原参考。
  try { cushion.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const positions = object.geometry.getAttribute('position');
    const offsets = new Float32Array(positions.count);
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i); object.localToWorld(point);
      const key = `${point.x.toFixed(6)}:${point.z.toFixed(6)}`;
      let shift = shifts.get(key);
      if (shift === undefined) {
        ray.set(new THREE.Vector3(point.x, supportBounds.max.y + .1, point.z), down);
        const surface = supportQuery.first(ray);
        if (!surface) throw new Error('脚凳软垫超出真实承托面');
        let bottom: THREE.Intersection | undefined;
        // 缝管可能比布体外缘宽不到1mm；只向内部找同一闭合底面，不退回Box3顶面。
        for (const inward of [1, .999, .995, .99, .98]) {
          ray.set(new THREE.Vector3(
            THREE.MathUtils.lerp(centre.x, point.x, inward), cushionBounds.min.y - .1,
            THREE.MathUtils.lerp(centre.z, point.z, inward)), up);
          bottom = bottomQuery.first(ray);
          if (bottom) break;
        }
        if (!bottom) throw new Error('脚凳软垫底面没有闭合承托');
        shift = surface.point.y + clearance - bottom.point.y;
        if (shift < -maximumDrop || shift > .01) throw new Error('脚凳软垫与承托面尺寸不匹配');
        minimumShift = Math.min(minimumShift, shift); maximumShift = Math.max(maximumShift, shift);
        shifts.set(key, shift);
      }
      offsets[i] = shift;
    }
    edits.push({ mesh: object, offsets });
  }); } finally { supportQuery.dispose(); bottomQuery.dispose(); }
  for (const { mesh, offsets } of edits) {
    const positions = mesh.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i); mesh.localToWorld(point);
      point.y += offsets[i]; mesh.worldToLocal(point);
      // 此装配在家具定位前保持直立，只更新高度，横向原始浮点数据逐字节保留。
      positions.setY(i, point.y);
    }
    positions.needsUpdate = true;
    updateCushionNormals(mesh.geometry);
    mesh.geometry.computeBoundingBox(); mesh.geometry.computeBoundingSphere();
  }
  cushion.userData.softTopperContact = { clearance, sampledColumns: shifts.size,
    minimumShift, maximumShift, perFrameBufferUploads: 0,
    supportTriangleTests: supportQuery.stats.selectedTriangles,
    bottomTriangleTests: bottomQuery.stats.selectedTriangles };
}
