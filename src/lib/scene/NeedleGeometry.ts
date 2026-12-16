import * as THREE from 'three';

export type NeedleTopology = 'cap4' | 'cap6';

/** 三棱锥侧面与全部属性保持；仅把三块共面底盖合并为一个朝外三角。 */
export function createNeedleGeometry(radius: number, topology: NeedleTopology = 'cap4'): THREE.BufferGeometry {
  const original = new THREE.ConeGeometry(radius, 1, 3);
  if (topology === 'cap6') return original;
  const geometry = new THREE.BufferGeometry().copy(original);
  geometry.setIndex([...Array.from(original.index!.array).slice(0, 9), 12, 11, 13]);
  geometry.clearGroups();
  geometry.addGroup(0, 9, 0);
  geometry.addGroup(9, 3, 2);
  original.dispose();
  return geometry;
}
