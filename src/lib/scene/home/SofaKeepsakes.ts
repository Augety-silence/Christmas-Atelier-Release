import * as THREE from 'three';
import {
  createSofaDogPlush,
  createSofaPigPlush,
} from '../props/SofaPlushKeepsakes';

/** 软玩偶落在实际座垫曲面上，中央毯子和后靠枕仍保留空间。 */
export function addSofaKeepsakes(sofa: THREE.Group) {
  sofa.updateWorldMatrix(true, true);
  const seats = sofa.userData.importedFurniture ? [sofa.getObjectByName('imported-furniture-model')!] : sofa.children.filter(
    object =>
      object.userData.textile === 'cushion' &&
      Math.abs((object.userData.dimensions?.[1] ?? 0) - 0.21) < 0.001,
  );
  const pieces: [THREE.Group, number, number, number][] = [
    [createSofaPigPlush(), -0.68, 0.23, -0.18],
    [createSofaDogPlush(), 0.68, 0.23, 0.15],
  ];
  for (const [plush, x, z, yaw] of pieces) {
    plush.rotation.y = yaw;
    plush.updateMatrixWorld(true);
    const original = new THREE.Box3().setFromObject(plush, true);
    const origin = sofa.localToWorld(new THREE.Vector3(x, 1.2, z));
    const hit = new THREE.Raycaster(
      origin,
      new THREE.Vector3(0, -1, 0),
    ).intersectObjects(seats, true)[0];
    const supportY = hit
      ? sofa.worldToLocal(hit.point.clone()).y
      : sofa.userData.seatHeight;
    if (sofa.userData.importedFurniture && !hit) throw new Error('纪念玩偶缺少真实沙发座面支撑');
    plush.position.set(x, supportY - original.min.y, z);
    plush.userData.supportSurface = { y: supportY, name: 'sofa-soft-seat' };
    plush.userData.inspectable = true;
    plush.userData.dynamic = true;
    sofa.add(plush);
    sofa.updateWorldMatrix(true, true);
    const target = new THREE.Box3()
      .setFromObject(plush, true)
      .getCenter(new THREE.Vector3());
    plush.userData.roomFocus = {
      id: plush.name,
      // 茶几与沙发之间留出人物净空，站位不进入茶几的安全边界。
      position: new THREE.Vector3(-2.6, 1.35, -0.16),
      target,
    };
  }
}
