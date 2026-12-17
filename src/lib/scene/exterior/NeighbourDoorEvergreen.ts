import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** 三户共用一件闭合针叶枝束和原常青材质，保留门面固定接触。 */
export function addNeighbourDoorEvergreen(root: THREE.Group, material: THREE.MeshStandardMaterial) {
  const parts: THREE.BufferGeometry[] = [];
  const branchEnds = [
    [-.155, -.24, .02], [-.092, -.31, .035], [0, -.36, .014],
    [.088, -.315, .032], [.15, -.25, .022],
  ];
  const start = new THREE.Vector3(0, .035, .006);
  const spear = (from: THREE.Vector3, to: THREE.Vector3, width: number, depth: number) => {
    const geometry = new THREE.OctahedronGeometry(1);
    const direction = to.clone().sub(from);
    geometry.scale(width, direction.length() / 2, depth);
    geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()),
    ));
    const center = from.clone().add(to).multiplyScalar(.5);
    geometry.translate(center.x, center.y, center.z);
    parts.push(geometry);
  };
  for (const [index, coordinates] of branchEnds.entries()) {
    const end = new THREE.Vector3(...coordinates);
    spear(start, end, .003, .0025);
    const direction = end.clone().sub(start).normalize();
    const side = new THREE.Vector3(-direction.y, direction.x, 0).normalize();
    for (let row = 0; row < 4; row++) for (const sign of [-1, 1]) {
      const from = start.clone().lerp(end, .24 + row * .18);
      const length = .047 - row * .006 + Math.sin(index * 2.3 + row) * .004;
      const tip = from.clone().addScaledVector(direction, .029)
        .addScaledVector(side, sign * length);
      tip.z += .006 + (index % 2) * .003;
      spear(from, tip, .01, .0038);
    }
  }
  const box = (size: [number, number, number], at: [number, number, number]) => {
    const geometry = new THREE.BoxGeometry(...size);
    geometry.translate(...at); parts.push(geometry.toNonIndexed()); geometry.dispose();
  };
  // 背片后表面贴在门上；挑片与向下钩头相接，绑带抱住枝干。
  box([.032, .04, .006], [0, .05, -.0445]);
  box([.012, .006, .055], [0, .067, -.02]);
  box([.012, .025, .006], [0, .0575, .0045]);
  box([.045, .018, .018], [0, .032, .006]);
  const geometry = mergeGeometries(parts, false)!;
  parts.forEach(part => part.dispose());
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  geometry.name = 'neighbour-shared-closed-evergreen-spray';
  const homes = root.children.filter(home => home.name.startsWith('neighbour-house-'));
  const mesh = new THREE.InstancedMesh(geometry, material, homes.length);
  mesh.name = 'neighbour-door-evergreen';
  mesh.userData.cameraObstacle = false;
  const local = new THREE.Object3D();
  for (const [index, home] of homes.entries()) {
    // 只绕门面法向转动，固定片始终贴门；枝束避开把手和踏步。
    local.position.set(0, 1.91 + (index - 1) * .018, 2.2);
    local.rotation.set(0, 0, (index - 1) * .055);
    local.updateMatrix(); home.updateMatrix();
    mesh.setMatrixAt(index, home.matrix.clone().multiply(local.matrix));
    // 原常青材质共享，实例颜色体现新采枝簇的深浅，保持非发光表面。
    const color = new THREE.Color(['#526d55', '#5a7358', '#536950'][index]);
    color.setRGB(color.r / material.color.r, color.g / material.color.g, color.b / material.color.b);
    mesh.setColorAt(index, color);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.receiveShadow = true; mesh.computeBoundingSphere();
  Object.assign(mesh.userData, { branches: 5, needles: 40, fixedContacts: homes.length,
    trianglesPerHome: (geometry.index?.count || geometry.attributes.position.count) / 3,
    realtimeLights: 0 });
  root.add(mesh);
  return mesh;
}
