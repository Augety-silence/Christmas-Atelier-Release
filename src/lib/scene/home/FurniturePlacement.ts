import * as THREE from 'three';

/** 量取已旋转的完整家具；收口以实体木条为准，避免把柜背推入踢脚线。 */
export function placeAgainstSurface(
  parent: THREE.Group,
  object: THREE.Object3D,
  axis: 'x' | 'z',
  edge: number,
  side: 'min' | 'max',
  gap: number,
  surface: string,
) {
  parent.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(object, true)
    .applyMatrix4(parent.matrixWorld.clone().invert());
  const target = edge + (side === 'min' ? gap : -gap);
  const shift = target - bounds[side][axis];
  object.position[axis] += shift;
  object.userData.wallPlacement = { axis, edge, side, gap, surface };
  object.updateWorldMatrix(true, true);
  return shift;
}

/** 只改整件物体高度，桌上书杯与内部缝边随同支撑一起移动。 */
export function restOnFloor(parent: THREE.Group, object: THREE.Object3D, floorY: number) {
  parent.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(object, true)
    .applyMatrix4(parent.matrixWorld.clone().invert());
  object.position.y += floorY - bounds.min.y;
  if (object.userData.supportSurfaceY !== undefined) object.userData.supportSurfaceY = floorY;
  object.userData.supportSurface = { y: floorY, name: 'finished-floor' };
  object.updateWorldMatrix(true, true);
}
