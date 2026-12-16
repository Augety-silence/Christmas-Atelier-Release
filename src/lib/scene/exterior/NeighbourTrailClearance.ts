import * as THREE from 'three';

type GroundHeight = (x: number, z: number) => number;
export interface NeighbourTrailMove {
  index: number;
  dx: number;
  dz: number;
  distance: number;
  attempts: number;
  crown: THREE.Matrix4;
  trunk: THREE.Matrix4;
}

function corridor(mesh: THREE.Mesh<THREE.BufferGeometry>, columns: number, firstRow: number, rows: number) {
  const p = mesh.geometry.attributes.position, boxes: THREE.Box3[] = [];
  for (let row = firstRow; row < firstRow + rows - 1; row++) {
    const box = new THREE.Box3();
    for (const index of [row * columns, row * columns + columns - 1,
      (row + 1) * columns, (row + 1) * columns + columns - 1])
      box.expandByPoint(new THREE.Vector3().fromBufferAttribute(p, index).applyMatrix4(mesh.matrixWorld));
    box.min.x -= .235; box.max.x += .235; box.min.z -= .235; box.max.z += .235;
    box.min.y = -Infinity; box.max.y = Infinity; boxes.push(box);
  }
  return boxes;
}

/** 按真实近邻路的双列边缘保护全路宽与相机净空，只规划侵入的树冠/同号树干。 */
export function planNeighbourTrailClearance(forest: THREE.InstancedMesh, trunks: THREE.InstancedMesh,
  root: THREE.Group, groundHeight: GroundHeight): NeighbourTrailMove[] {
  root.updateWorldMatrix(true, true);
  const trail = root.getObjectByName('neighbour-snow-footpath') as THREE.Mesh<THREE.BufferGeometry>;
  if (trail?.geometry.attributes.position.count !== 130) throw new Error('近邻净空需要原65行双列雪路');
  const route = corridor(trail, 2, 0, 65);
  const protectedBoxes: THREE.Box3[] = [];
  for (const name of ['neighbour-house-1', 'neighbour-house-2', 'neighbour-house-3']) {
    const home = root.getObjectByName(name); if (!home) throw new Error('近邻净空缺少原住宅');
    protectedBoxes.push(new THREE.Box3().setFromObject(home));
  }
  // 主木屋由near-neighbour之外的原实体网格识别，避免新增侵入门廊/屋顶。
  const mainDoor = root.getObjectByName('chalet-chimney-smoke');
  if (!mainDoor?.parent) throw new Error('近邻净空需要原主木屋');
  protectedBoxes.push(new THREE.Box3().setFromObject(mainDoor.parent));
  // 主圣诞树在world之外后建；固定中心保护范围包住其原整体碰撞体积。
  protectedBoxes.push(new THREE.Box3(new THREE.Vector3(-3.2, -Infinity, -3.2), new THREE.Vector3(3.2, Infinity, 3.2)));
  const village = root.getObjectByName('distant-village-solid-houses') as THREE.InstancedMesh;
  if (!village?.isInstancedMesh || village.count !== 42) throw new Error('近邻净空需要42户原远村');
  village.geometry.computeBoundingBox();
  const villageBounds = village.geometry.boundingBox;
  if (!villageBounds) throw new Error('近邻净空需要远村实际几何边界');
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < village.count; i++) {
    village.getMatrixAt(i, matrix);
    protectedBoxes.push(villageBounds.clone().applyMatrix4(matrix.clone().premultiply(village.matrixWorld)));
  }
  const exploration = root.getObjectByName('exploration-two-bank-walking-trails') as THREE.Mesh<THREE.BufferGeometry>;
  if (!exploration) throw new Error('近邻净空需要保留原桥路');
  for (let first = 0; first < exploration.geometry.attributes.position.count / 5; first += 65)
    protectedBoxes.push(...corridor(exploration, 5, first, 65));
  const bridge = root.getObjectByName('exploration-low-arch-stone-bridge-deck');
  if (!bridge) throw new Error('近邻净空需要原溪桥');
  protectedBoxes.push(new THREE.Box3().setFromObject(bridge).expandByScalar(.235));
  forest.geometry.computeBoundingBox();
  const local = forest.geometry.boundingBox;
  if (!local) throw new Error('近邻净空需要真实原树冠几何');
  const offsets: Array<{ dx: number; dz: number; squared: number }> = [];
  for (let x = -48; x <= 48; x++) for (let z = -48; z <= 48; z++)
    if (x || z) offsets.push({ dx: x * .25, dz: z * .25, squared: x * x + z * z });
  offsets.sort((a, b) => a.squared - b.squared || b.dx - a.dx || Math.abs(a.dz) - Math.abs(b.dz) || b.dz - a.dz);
  const moves: NeighbourTrailMove[] = [], bounds = new THREE.Box3();
  for (let i = 0; i < forest.count; i++) {
    const crown = new THREE.Matrix4(), trunk = new THREE.Matrix4();
    forest.getMatrixAt(i, crown); bounds.copy(local).applyMatrix4(crown.clone().premultiply(forest.matrixWorld));
    if (!route.some(box => box.intersectsBox(bounds))) continue;
    trunks.getMatrixAt(i, trunk);
    const originalX = crown.elements[12], originalZ = crown.elements[14], trunkOffset = trunk.elements[13] - crown.elements[13];
    let attempts = 0, selected: NeighbourTrailMove | undefined;
    for (const offset of offsets) {
      attempts++;
      crown.elements[12] = Math.fround(originalX + offset.dx);
      crown.elements[14] = Math.fround(originalZ + offset.dz);
      crown.elements[13] = Math.fround(groundHeight(crown.elements[12], crown.elements[14]));
      bounds.copy(local).applyMatrix4(crown.clone().premultiply(forest.matrixWorld));
      if (route.some(box => box.intersectsBox(bounds)) || protectedBoxes.some(box => box.intersectsBox(bounds))) continue;
      trunk.elements[12] = crown.elements[12]; trunk.elements[14] = crown.elements[14];
      trunk.elements[13] = Math.fround(crown.elements[13] + trunkOffset);
      selected = { index: i, ...offset, distance: Math.hypot(offset.dx, offset.dz), attempts, crown, trunk }; break;
    }
    if (!selected) throw new Error(`近邻林木${i}无法保持原雪路与住宅净空`);
    moves.push(selected);
  }
  return moves;
}

export function clearNeighbourTrail(forest: THREE.InstancedMesh, trunks: THREE.InstancedMesh,
  root: THREE.Group, groundHeight: GroundHeight) {
  const moves = planNeighbourTrailClearance(forest, trunks, root, groundHeight);
  for (const move of moves) { forest.setMatrixAt(move.index, move.crown); trunks.setMatrixAt(move.index, move.trunk); }
  if (moves.length) {
    forest.instanceMatrix.needsUpdate = true; trunks.instanceMatrix.needsUpdate = true;
    forest.boundingBox = forest.boundingSphere = null; trunks.boundingBox = trunks.boundingSphere = null;
  }
  return moves;
}
