import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fitSurfaceUV } from '../materials';

/** 保留闭合旋转壳，去掉旋转轴重复顶点产生的零面积三角。 */
function shell(points: THREE.Vector2[], segments: number) {
  const source = new THREE.LatheGeometry(points, segments), position = source.attributes.position;
  const index = source.index!.array, kept: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < index.length; i += 3) {
    a.fromBufferAttribute(position, index[i]); b.fromBufferAttribute(position, index[i + 1]);
    c.fromBufferAttribute(position, index[i + 2]);
    if (b.sub(a).cross(c.sub(a)).lengthSq() > 1e-20) kept.push(index[i], index[i + 1], index[i + 2]);
  }
  source.setIndex(kept); const result = source.toNonIndexed(); source.dispose();
  result.computeBoundingBox(); result.computeBoundingSphere(); return result;
}

/** 一片有背面厚度和拱起鳞脊的木鳞，前后扇面构成闭合凸壳。 */
function scaleShell() {
  const edge = [[0, .012, 0], [.01, .008, .001], [.014, -.002, .002], [.011, -.012, .003],
    [0, -.018, .003], [-.011, -.012, .003], [-.014, -.002, .002], [-.01, .008, .001]];
  const positions: number[] = [];
  for (let i = 0; i < edge.length; i++) {
    const a = edge[i], b = edge[(i + 1) % edge.length];
    positions.push(0, -.005, .010, ...b, ...a, 0, -.005, -.002, ...a, ...b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(positions.length / 3 * 2), 2));
  geometry.computeVertexNormals(); return geometry;
}

function coneGeometry() {
  const points = [[0, 0], [.018, 0], [.028, .022], [.028, .063], [.021, .105], [0, .13]];
  const core = shell(points.map(p => new THREE.Vector2(p[0], p[1])), 16), leaf = scaleShell();
  const parts = [core];
  for (let row = 0; row < 7; row++) {
    const y = .026 + row * .014;
    const radius = row < 3 ? .025 : .025 - (row - 2) * .003;
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4 + (row % 2) * Math.PI / 8 + row * .07;
      const scale = leaf.clone();
      scale.scale(1 - row * .045, 1 - row * .035, 1);
      scale.translate(0, y, radius); scale.rotateY(angle); parts.push(scale);
    }
  }
  const geometry = mergeGeometries(parts)!;
  parts.forEach(part => part.dispose()); leaf.dispose();
  fitSurfaceUV(geometry, .12, .12); geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  geometry.name = 'closed-layered-pinecone'; return geometry;
}

/** 两枚木鳞松果与浅陶碗，复用室内原木、陶白材质，只有两个网格。 */
export function addBookshelfPinecones(shelf: THREE.Group, timber: THREE.Material, ceramic: THREE.Material) {
  const root = new THREE.Group(); root.name = 'bookshelf-winter-pinecones';
  root.position.set(.10, 2.04, 0); root.userData.cameraObstacle = false; shelf.add(root);
  const profile = [[0, 0], [.09, 0], [.104, .006], [.145, .045], [.143, .053], [.135, .045], [.11, .013], [0, .013]];
  const bowl = new THREE.Mesh(shell(profile.map(p => new THREE.Vector2(p[0], p[1])), 24), ceramic);
  bowl.name = 'pinecone-ceramic-bowl'; root.add(bowl);
  const cones = new THREE.InstancedMesh(coneGeometry(), timber, 2), dummy = new THREE.Object3D();
  cones.name = 'pinecone-layered-scales'; cones.userData.scalesPerCone = 56;
  for (let i = 0; i < 2; i++) {
    dummy.position.set(i === 0 ? -.045 : .046, .013, i === 0 ? .008 : -.012);
    dummy.rotation.set(0, i === 0 ? .26 : -.43, 0); dummy.scale.setScalar(i === 0 ? 1 : .84);
    dummy.updateMatrix(); cones.setMatrixAt(i, dummy.matrix);
  }
  cones.instanceMatrix.needsUpdate = true; cones.computeBoundingSphere(); root.add(cones);
  for (const mesh of [bowl, cones]) mesh.receiveShadow = true;
  Object.assign(root.userData, { supportY: 2.04, innerFloor: .013, cones: 2, scalesPerCone: 56,
    meshes: 2, extraTextures: 0, extraMaterials: 0, addedRealtimeLights: 0 });
  return root;
}
