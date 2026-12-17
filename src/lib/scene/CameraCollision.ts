import * as THREE from 'three';

/** 在真实几何合批之前采集体积；大型雪地/山幕和透明光池不充当实体墙。 */
export function cameraObstacleBoxes(root: THREE.Object3D) {
  root.updateWorldMatrix(true, true);
  const boxes: THREE.Box3[] = [];
  const gifts = new Set<THREE.Object3D>();
  const matrix = new THREE.Matrix4();
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh) || !object.visible) return;
    for (let parent: THREE.Object3D | null = object; parent; parent = parent.parent) {
      if (parent.userData.cameraObstacle === false) return;
      if (parent.userData.giftId !== undefined) {
        if (!gifts.has(parent)) { gifts.add(parent); boxes.push(new THREE.Box3().setFromObject(parent)); }
        return;
      }
    }
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    if (materials.every(material => material.transparent && material.opacity < .65)) return;
    const localBoxes = object.userData.cameraObstacleLocalBoxes;
    if (localBoxes !== undefined) {
      if (!Array.isArray(localBoxes) || !localBoxes.length || object instanceof THREE.InstancedMesh)
        throw new Error('显式局部相机盒需要非实例网格和非空列表');
      for (const local of localBoxes) {
        if (!local || !Array.isArray(local.min) || !Array.isArray(local.max) ||
          local.min.length !== 3 || local.max.length !== 3 ||
          ![...local.min, ...local.max].every(Number.isFinite) ||
          local.min.some((value: number, axis: number) => value >= local.max[axis]))
          throw new Error('显式局部相机盒需要有限且为正的三维范围');
        boxes.push(new THREE.Box3(new THREE.Vector3().fromArray(local.min), new THREE.Vector3().fromArray(local.max))
          .applyMatrix4(object.matrixWorld));
      }
      return;
    }
    const geometry = object.geometry;
    if (geometry instanceof THREE.PlaneGeometry && geometry.parameters.width > 60) return;
    geometry.computeBoundingBox();
    if (!geometry.boundingBox || geometry.boundingBox.isEmpty()) return;
    if (object instanceof THREE.InstancedMesh) {
      for (let i = 0; i < object.count; i++) {
        object.getMatrixAt(i, matrix);
        boxes.push(geometry.boundingBox.clone().applyMatrix4(matrix.clone().premultiply(object.matrixWorld)));
      }
    } else boxes.push(geometry.boundingBox.clone().applyMatrix4(object.matrixWorld));
  });
  // 小于相机净空的针叶、莓果由门扇/树的主体保护，不为装饰逐片建立碰撞。
  return boxes.filter(box => box.max.distanceTo(box.min) > .18);
}
interface Hit { time: number; normal: THREE.Vector3 }
function sweep(from: THREE.Vector3, delta: THREE.Vector3, box: THREE.Box3, radius: number): Hit | null {
  let near = -Infinity, far = 1;
  let normalAxis: 'x' | 'y' | 'z' = 'x', normalSign = 0;
  // 起点穿入由 constrainCameraMove 先最小平移到实体外部。
  if (from.x > box.min.x-radius && from.x < box.max.x+radius && from.y > box.min.y-radius && from.y < box.max.y+radius && from.z > box.min.z-radius && from.z < box.max.z+radius) return null;
  for (const axis of ['x', 'y', 'z'] as const) {
    const min = box.min[axis] - radius, max = box.max[axis] + radius;
    if (Math.abs(delta[axis]) < 1e-10) { if (from[axis] < min || from[axis] > max) return null; continue; }
    let first = (min - from[axis]) / delta[axis], last = (max - from[axis]) / delta[axis];
    const sign = delta[axis] > 0 ? -1 : 1;
    if (first > last) [first, last] = [last, first];
    if (first > near) { near = first; normalAxis = axis; normalSign = sign; }
    far = Math.min(far, last); if (near > far) return null;
  }
  if (near < 0 || near > 1 || far < 0 || !normalSign) return null;
  const normal = new THREE.Vector3(); normal[normalAxis] = normalSign;
  return { time: near, normal };
}
/** 连续扫掠拦截快速缩放/平移，投影剩余位移沿表面滑动，避免只检查终点穿过薄墙。 */
export function constrainCameraMove(from: THREE.Vector3, desired: THREE.Vector3, boxes: THREE.Box3[], radius = .23) {
  const position = from.clone();
  let remaining = desired.clone().sub(from);
  for (let pass = 0; pass < 4; pass++) {
    let shifted = false;
    for (const box of boxes) {
      if (!(position.x > box.min.x-radius && position.x < box.max.x+radius && position.y > box.min.y-radius && position.y < box.max.y+radius && position.z > box.min.z-radius && position.z < box.max.z+radius)) continue;
      let distance = Infinity, escapeAxis: 'x' | 'y' | 'z' = 'x', sign = -1;
      for (const axis of ['x', 'y', 'z'] as const) {
        const low = position[axis] - box.min[axis] + radius, high = box.max[axis] + radius - position[axis];
        if (low < distance) { distance = low; escapeAxis = axis; sign = -1; }
        if (high < distance) { distance = high; escapeAxis = axis; sign = 1; }
      }
      position[escapeAxis] += sign * (distance + .002);
      if (remaining[escapeAxis] * sign < 0) remaining[escapeAxis] = 0;
      shifted = true;
    }
    if (!shifted) break;
  }
  const contains = (point: THREE.Vector3, box: THREE.Box3) =>
    point.x > box.min.x-radius && point.x < box.max.x+radius &&
    point.y > box.min.y-radius && point.y < box.max.y+radius &&
    point.z > box.min.z-radius && point.z < box.max.z+radius;
  // 抬起的礼盒可能与树的整体体积重叠；逐盒推出若来回抵消，沿六个方向退出连通体积。
  if (boxes.some(box => contains(position, box))) {
    let closest: { point: THREE.Vector3; axis: 'x'|'y'|'z'; sign: number } | null = null;
    for (const axis of ['x','y','z'] as const) for (const sign of [-1,1]) {
      const candidate = position.clone();
      for (let pass = 0; pass <= boxes.length; pass++) {
        let shifted = false;
        for (const box of boxes) if (contains(candidate, box)) {
          candidate[axis] = sign < 0 ? box.min[axis]-radius-.002 : box.max[axis]+radius+.002;
          shifted = true;
        }
        if (!shifted) break;
      }
      if (!closest || candidate.distanceToSquared(position) < closest.point.distanceToSquared(position))
        closest = { point: candidate, axis, sign };
    }
    if (closest) {
      position.copy(closest.point);
      if (remaining[closest.axis] * closest.sign < 0) remaining[closest.axis] = 0;
    }
  }
  for (let iteration = 0; iteration < 3 && remaining.lengthSq() > 1e-12; iteration++) {
    let nearest: Hit | null = null;
    const minX = Math.min(position.x, position.x+remaining.x)-radius, maxX = Math.max(position.x, position.x+remaining.x)+radius;
    const minY = Math.min(position.y, position.y+remaining.y)-radius, maxY = Math.max(position.y, position.y+remaining.y)+radius;
    const minZ = Math.min(position.z, position.z+remaining.z)-radius, maxZ = Math.max(position.z, position.z+remaining.z)+radius;
    for (const box of boxes) {
      if (box.min.x>maxX || box.max.x<minX || box.min.y>maxY || box.max.y<minY || box.min.z>maxZ || box.max.z<minZ) continue;
      const hit = sweep(position, remaining, box, radius);
      if (hit && (!nearest || hit.time < nearest.time)) nearest = hit;
    }
    if (!nearest) { position.add(remaining); break; }
    const time = Math.max(0, nearest.time - .002 / Math.max(remaining.length(), .002));
    position.addScaledVector(remaining, time);
    remaining.multiplyScalar(1 - time);
    remaining.addScaledVector(nearest.normal, -remaining.dot(nearest.normal));
  }
  return position;
}
