import * as THREE from 'three';

/** 单户入口雪棚：踏步承托立柱、横梁/斜撑/椽条，复用原盒体和材质。 */
export function addNeighbourEntryCanopy(cabin: THREE.Group, geometry: THREE.BufferGeometry,
  timber: THREE.Material, snow: THREE.Material) {
  const root = new THREE.Group(); root.name = 'neighbour-entry-canopy';
  root.userData.cameraObstacle = false; cabin.add(root);
  const frame = new THREE.InstancedMesh(geometry, timber, 12), cap = new THREE.InstancedMesh(geometry, snow, 2);
  frame.name = 'entry-canopy-timber-frame'; cap.name = 'entry-canopy-closed-snow'; root.add(frame, cap);
  const dummy = new THREE.Object3D(); let index = 0;
  const box = (size: [number, number, number], position: [number, number, number], angle = 0) => {
    dummy.position.set(...position); dummy.rotation.set(0, 0, angle); dummy.scale.set(...size); dummy.updateMatrix(); frame.setMatrixAt(index++, dummy.matrix);
  };
  for (const x of [-.48, .48]) box([.043, 2, .043], [x, 1.25, 2.61]);
  for (const z of [2.14, 2.61]) box([1.08, .07, .085], [0, 2.28, z]);
  for (const x of [-.49, .49]) box([.05, .045, .75], [x, 2.265, 2.51]);
  const angle = Math.atan2(.2, .6), span = Math.hypot(.6, .2);
  for (const side of [-1, 1]) {
    const turn = -side * angle;
    // 椽条上表面与雪板下表面接触，沿屋面法向定位。
    const x = side * .3 + Math.sin(turn) * .0415, y = 2.425 - Math.cos(turn) * .0415;
    for (const z of [2.16, 2.86]) box([span, .048, .05], [x, y, z], turn);
    dummy.position.set(side * .3, 2.425, 2.51); dummy.rotation.set(0, 0, turn);
    dummy.scale.set(span, .035, .82); dummy.updateMatrix(); cap.setMatrixAt(side === -1 ? 0 : 1, dummy.matrix);
  }
  for (const side of [-1, 1]) {
    const a = new THREE.Vector3(side * .48, 2.12, 2.61), b = new THREE.Vector3(side * .30, 2.25, 2.61);
    const direction = b.clone().sub(a); dummy.position.copy(a).add(b).multiplyScalar(.5);
    dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize());
    dummy.scale.set(.024, direction.length(), .024); dummy.updateMatrix(); frame.setMatrixAt(index++, dummy.matrix);
  }
  for (const mesh of [frame, cap]) { mesh.instanceMatrix.needsUpdate = true; mesh.receiveShadow = true; mesh.computeBoundingSphere(); }
  root.userData.floorSupport = 'doorstep'; root.userData.addedRealtimeLights = 0;
  return root;
}
