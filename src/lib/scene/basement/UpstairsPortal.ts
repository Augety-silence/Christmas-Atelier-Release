import * as THREE from 'three';

function addBox(
  parent: THREE.Group,
  material: THREE.Material,
  dimensions: [number, number, number],
  position: [number, number, number],
) {
  return addMesh(
    parent,
    new THREE.BoxGeometry(...dimensions),
    material,
    position,
  );
}
function addMesh(
  parent: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  position: [number, number, number],
) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/** 独立的楼梯平台与导向暖光，通行控制由上层场景负责。 */
export function createUpstairsPortal(
  wood: THREE.Material,
  darkWood: THREE.Material,
  brass: THREE.Material,
  ceilingHeight: number,
) {
  const entrance = new THREE.Group();
  entrance.name = 'basement-upstairs';
  entrance.userData.basementExit = true;
  entrance.userData.dynamic = true;
  entrance.position.set(0, 0.024, 4.13);
  for (let i = 0; i < 6; i++) {
    const height = 0.14 * (i + 1);
    addBox(
      entrance,
      wood,
      [1.14, height, 0.31],
      [0, height / 2, 0.14 + i * 0.29],
    );
    addBox(
      entrance,
      brass,
      [1.14, 0.015, 0.018],
      [0, height + 0.008, i * 0.29 - 0.005],
    );
  }
  for (const x of [-0.66, 0.66]) {
    for (let i = 0; i < 4; i++)
      addBox(
        entrance,
        brass,
        [0.028, 0.87, 0.028],
        [x, 0.47 + i * 0.185, i * 0.435],
      );
    const rail = addBox(
      entrance,
      darkWood,
      [0.05, 0.05, 1.93],
      [x, 1.19, 0.83],
    );
    rail.rotation.x = -Math.atan(0.84 / 1.74);
  }
  const stairDoor = addBox(
    entrance,
    darkWood,
    [1.13, 2.18, 0.075],
    [0, 1.94, 1.72],
  );
  stairDoor.name = 'upstairs-door';
  for (const x of [-0.61, 0.61])
    addBox(entrance, wood, [0.095, 2.3, 0.15], [x, 1.99, 1.77]);
  addBox(entrance, wood, [1.3, 0.1, 0.15], [0, 3.09, 1.77]);
  addMesh(
    entrance,
    new THREE.SphereGeometry(0.037, 24, 16),
    brass,
    [0.37, 1.92, 1.654],
  );
  const portal = addBox(
    entrance,
    new THREE.MeshBasicMaterial({ color: '#ffe2ac', toneMapped: false }),
    [0.93, 0.018, 0.012],
    [0, 0.886, 1.65],
  );
  portal.castShadow = false;
  const stairLight = new THREE.PointLight('#ffd59e', 0.85, 3, 2);
  stairLight.name = 'basement-stair-guide-light';
  stairLight.position.set(0, 3.22, 1.52);
  // 门楣暖灯具有实际安装壳与发光透镜，避免只有空中光点。
  const guideHousing = addBox(
    entrance,
    brass,
    [0.4, 0.1, 0.09],
    [0, 3.22, 1.565],
  );
  guideHousing.name = 'basement-stair-guide-housing';
  const guideBulb = addBox(
    entrance,
    new THREE.MeshBasicMaterial({ color: '#ffdab0', toneMapped: false }),
    [0.31, 0.036, 0.012],
    [0, 3.22, 1.514],
  );
  guideBulb.name = 'basement-stair-guide-bulb';
  guideBulb.castShadow = false;
  addBox(
    entrance,
    wood,
    [1.3, ceilingHeight - 3.14, 0.12],
    [0, (ceilingHeight + 3.14) / 2 - 0.024, 1.77],
  );
  entrance.add(stairLight);
  // 阶梯禁止普通水平行走穿入；点击台阶或门完成上下楼。
  entrance.userData.walkObstacle = true;
  return entrance;
}
