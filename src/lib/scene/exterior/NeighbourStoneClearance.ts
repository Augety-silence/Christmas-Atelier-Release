import * as THREE from 'three';

type GroundHeight = (x: number, z: number) => number;

/** 将实际侵入雪路的散石平移到路边，保留原形状、朝向、尺度及埋雪深度。 */
export function clearNeighbourTrailStones(stones: THREE.InstancedMesh, root: THREE.Group, groundHeight: GroundHeight) {
  const existing = stones.userData.neighbourTrailClearance;
  if (existing) return existing;
  root.updateWorldMatrix(true, true);
  const trail = root.getObjectByName('neighbour-snow-footpath') as THREE.Mesh<THREE.BufferGeometry>;
  if (!trail || trail.geometry.attributes.position.count !== 130) throw new Error('散石净空需要原65行近邻雪路');
  const corridor = (mesh: THREE.Mesh<THREE.BufferGeometry>, columns: number, first: number, rows: number) => {
    const p = mesh.geometry.attributes.position, boxes: THREE.Box3[] = [];
    for (let row = first; row < first + rows - 1; row++) {
      const box = new THREE.Box3();
      for (const i of [row * columns, row * columns + columns - 1, (row + 1) * columns, (row + 1) * columns + columns - 1])
        box.expandByPoint(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld));
      box.min.x -= .265; box.max.x += .265; box.min.z -= .265; box.max.z += .265;
      box.min.y = -Infinity; box.max.y = Infinity; boxes.push(box);
    }
    return boxes;
  };
  const route = corridor(trail, 2, 0, 65), protectedBoxes: THREE.Box3[] = [];
  const main = root.getObjectByName('chalet-chimney-smoke')?.parent;
  if (!main) throw new Error('散石净空需要原主木屋');
  protectedBoxes.push(new THREE.Box3().setFromObject(main));
  for (const name of ['neighbour-house-1', 'neighbour-house-2', 'neighbour-house-3']) {
    const home = root.getObjectByName(name);
    if (!home) throw new Error('散石净空需要保留原近邻住宅');
    protectedBoxes.push(new THREE.Box3().setFromObject(home));
  }
  protectedBoxes.push(new THREE.Box3(new THREE.Vector3(-3.2, -Infinity, -3.2), new THREE.Vector3(3.2, Infinity, 3.2)));
  const bridge = root.getObjectByName('exploration-low-arch-stone-bridge-deck');
  const paths = root.getObjectByName('exploration-two-bank-walking-trails') as THREE.Mesh<THREE.BufferGeometry>;
  if (!bridge || !paths) throw new Error('散石净空需要保留原桥路');
  protectedBoxes.push(new THREE.Box3().setFromObject(bridge).expandByScalar(.265));
  for (let first = 0; first < paths.geometry.attributes.position.count / 5; first += 65)
    protectedBoxes.push(...corridor(paths, 5, first, 65));
  stones.geometry.computeBoundingBox();
  const local = stones.geometry.boundingBox;
  if (!local) throw new Error('散石净空需要原真实几何');
  const matrices: THREE.Matrix4[] = [], stoneBoxes: THREE.Box3[] = [];
  for (let i = 0; i < stones.count; i++) {
    const matrix = new THREE.Matrix4(); stones.getMatrixAt(i, matrix); matrices.push(matrix);
    stoneBoxes.push(local.clone().applyMatrix4(matrix.clone().premultiply(stones.matrixWorld)));
  }
  const offsets: { dx: number; dz: number; squared: number }[] = [];
  for (let x = -48; x <= 48; x++) for (let z = -48; z <= 48; z++) if (x || z)
    offsets.push({ dx: x * .25, dz: z * .25, squared: x * x + z * z });
  offsets.sort((a, b) => a.squared - b.squared || b.dx - a.dx || b.dz - a.dz);
  const moves: { index: number; dx: number; dz: number; oldMatrix: number[]; matrix: number[]; embeddedOffset: number }[] = [];
  for (let i = 0; i < stones.count; i++) {
    if (!route.some(box => box.intersectsBox(stoneBoxes[i]))) continue;
    const original = matrices[i], candidate = original.clone(), x = original.elements[12], z = original.elements[14];
    const embeddedOffset = original.elements[13] - groundHeight(x, z);
    let found = false;
    for (const offset of offsets) {
      candidate.elements[12] = Math.fround(x + offset.dx); candidate.elements[14] = Math.fround(z + offset.dz);
      candidate.elements[13] = Math.fround(groundHeight(candidate.elements[12], candidate.elements[14]) + embeddedOffset);
      const box = local.clone().applyMatrix4(candidate.clone().premultiply(stones.matrixWorld));
      if (route.some(b => b.intersectsBox(box)) || protectedBoxes.some(b => b.intersectsBox(box))
        || stoneBoxes.some((b, j) => j !== i && b.intersectsBox(box))) continue;
      stones.setMatrixAt(i, candidate); stoneBoxes[i] = box;
      moves.push({ index: i, ...offset, oldMatrix: original.toArray(), matrix: candidate.toArray(), embeddedOffset });
      found = true; break;
    }
    if (!found) throw new Error(`散石${i}无法在保留雪路与住宅的范围内移开`);
  }
  if (moves.length) {
    stones.instanceMatrix.needsUpdate = true; stones.boundingBox = stones.boundingSphere = null;
  }
  const state = { moves, margin: .035, cameraRadius: .23, addedGeometry: 0, addedMaterials: 0,
    note: '仅平移侵入道路的原散石，不改变相机碰撞算法' };
  stones.userData.neighbourTrailClearance = state;
  return state;
}
