import * as THREE from 'three';

/** 按实际道路包络留出实体通路；保留所有端柱与横杆的原矩阵，不新增碰撞豁免。 */
export function openNeighbourTrailFence(posts: THREE.InstancedMesh, rails: THREE.InstancedMesh,
  trail: THREE.Mesh<THREE.BufferGeometry>) {
  if (posts.parent !== rails.parent || !posts.parent) throw new Error('近邻开口需要同一原围栏组');
  const previous = posts.parent.userData.neighbourTrailOpening;
  if (previous) return previous;
  const positions = trail.geometry.attributes.position;
  if (positions.count !== 130) throw new Error('近邻开口需要原65行双列雪路');
  trail.updateWorldMatrix(true, false); posts.updateWorldMatrix(true, false); rails.updateWorldMatrix(true, false);
  const corridors: THREE.Box3[] = [];
  for (let row = 0; row < 64; row++) {
    const box = new THREE.Box3();
    for (const i of [row * 2, row * 2 + 1, row * 2 + 2, row * 2 + 3])
      box.expandByPoint(new THREE.Vector3().fromBufferAttribute(positions, i).applyMatrix4(trail.matrixWorld));
    box.min.x -= .265; box.max.x += .265; box.min.z -= .265; box.max.z += .265;
    box.min.y = -Infinity; box.max.y = Infinity;
    corridors.push(box);
  }
  posts.geometry.computeBoundingBox(); rails.geometry.computeBoundingBox();
  if (!posts.geometry.boundingBox || !rails.geometry.boundingBox) throw new Error('近邻开口缺少实际围栏几何');
  const matrix = new THREE.Matrix4(), centres: THREE.Vector3[] = [];
  const postMatrices: THREE.Matrix4[] = [], railMatrices: THREE.Matrix4[] = [];
  const removedPosts = new Set<number>(), removedRails = new Set<number>();
  for (let i = 0; i < posts.count; i++) {
    posts.getMatrixAt(i, matrix); postMatrices.push(matrix.clone());
    centres.push(new THREE.Vector3().setFromMatrixPosition(matrix.clone().premultiply(posts.matrixWorld)));
    const box = posts.geometry.boundingBox.clone().applyMatrix4(matrix.clone().premultiply(posts.matrixWorld));
    if (corridors.some(corridor => corridor.intersectsBox(box))) removedPosts.add(i);
  }
  const endpoints: number[][] = [];
  for (let i = 0; i < rails.count; i++) {
    rails.getMatrixAt(i, matrix); railMatrices.push(matrix.clone());
    const worldMatrix = matrix.clone().premultiply(rails.matrixWorld);
    const ends = [-.5, .5].map(y => new THREE.Vector3(0, y, 0).applyMatrix4(worldMatrix));
    const owners = ends.map(end => centres.findIndex(center => Math.hypot(end.x - center.x, end.z - center.z) < 2e-5));
    if (owners.some(owner => owner < 0)) throw new Error('原围栏横杆需要两端真实立柱');
    endpoints.push(owners);
    const box = rails.geometry.boundingBox.clone().applyMatrix4(worldMatrix);
    if (owners.some(owner => removedPosts.has(owner)) || corridors.some(corridor => corridor.intersectsBox(box)))
      removedRails.add(i);
  }
  if (!removedRails.size) throw new Error('近邻雪路未经过原实体围栏');
  // 只能在近邻一侧开口；西岸已验证的原围栏端头保持。
  if ([...removedPosts].some(i => centres[i].x < 8.5)
    || [...removedRails].some(i => endpoints[i].some(owner => centres[owner].x < 8.5)))
    throw new Error('近邻开口不得改动西岸原围栏');
  const compact = (mesh: THREE.InstancedMesh, matrices: THREE.Matrix4[], removed: Set<number>) => {
    const retained: number[] = [];
    for (let i = 0; i < matrices.length; i++) if (!removed.has(i)) {
      mesh.setMatrixAt(retained.length, matrices[i]); retained.push(i);
    }
    mesh.count = retained.length; mesh.instanceMatrix.needsUpdate = true;
    mesh.boundingBox = mesh.boundingSphere = null;
    return retained;
  };
  const retainedPosts = compact(posts, postMatrices, removedPosts), retainedRails = compact(rails, railMatrices, removedRails);
  const endPosts = [...new Set([...removedRails].flatMap(i => endpoints[i]).filter(i => !removedPosts.has(i)))];
  const state = { version: 1, cameraRadius: .23, margin: .035, removedPosts: [...removedPosts],
    removedRails: [...removedRails], retainedPosts, retainedRails, endPosts,
    sourcePostMatrices: postMatrices.map(m => m.toArray()), sourceRailMatrices: railMatrices.map(m => m.toArray()),
    endCentres: endPosts.map(i => centres[i].toArray()),
    note: '只修围栏包络，完整门廊路线仍需实际控制器与相机扫掠验证' };
  posts.parent.userData.neighbourTrailOpening = state;
  return state;
}
