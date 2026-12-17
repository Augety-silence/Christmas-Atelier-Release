import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** 长凳上的小松果篮：实体藤编、闭合底板和交叠鳞片，三批静态网格。 */
export function addPorchPineconeBasket(bench: THREE.Group, wicker: THREE.Material) {
  const root = new THREE.Group(); root.name = 'porch-pinecone-basket';
  root.position.set(-.18, 1.015, -.025);
  root.userData.cameraObstacle = false; bench.add(root);
  const weave: THREE.BufferGeometry[] = [], cores: THREE.BufferGeometry[] = [], scales: THREE.BufferGeometry[] = [];
  const bottom = new THREE.CylinderGeometry(.143, .143, .014, 24);
  bottom.scale(1, 1, .63).translate(0, .007, 0); weave.push(bottom);
  for (let row = 0; row < 7; row++) {
    const radius = .146 + row * .004;
    const ring = new THREE.TorusGeometry(radius, row === 6 ? .0045 : .0027, 4, 36);
    ring.rotateX(Math.PI / 2).scale(1, 1, .63).translate(0, .022 + row * .027, 0); weave.push(ring);
  }
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * Math.PI * 2;
    const start = new THREE.Vector3(Math.sin(a) * .142, .009, Math.cos(a) * .142 * .63);
    const end = new THREE.Vector3(Math.sin(a) * .17, .187, Math.cos(a) * .17 * .63);
    weave.push(new THREE.TubeGeometry(new THREE.LineCurve3(start, end), 1, .0027, 4, false));
  }
  const handle = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-.168, .176, 0), new THREE.Vector3(-.16, .3, 0),
    new THREE.Vector3(0, .386, 0), new THREE.Vector3(.16, .3, 0), new THREE.Vector3(.168, .176, 0),
  ]);
  weave.push(new THREE.TubeGeometry(handle, 28, .0045, 5, false));
  const profile = [[.017, 0], [.031, .024], [.039, .061], [.035, .104], [.023, .145], [0, .178]];
  const radiusAt = (y: number) => {
    const index = profile.findIndex(point => point[1] >= y);
    if (index < 0) return profile[profile.length - 1][0];
    if (index === 0) return profile[0][0];
    const a = profile[index - 1], b = profile[index];
    return a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]);
  };
  const leaf = new THREE.OctahedronGeometry(1, 0), dummy = new THREE.Object3D();
  for (const [x, z, size, turn] of [[-.076, -.012, 1.06, -.2], [.018, .03, .96, .4], [.081, -.025, 1.17, -.6]]) {
    const placement = new THREE.Matrix4().compose(new THREE.Vector3(x, .014, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, turn, 0)), new THREE.Vector3(size, size, size));
    const core = new THREE.LatheGeometry(profile.map(point => new THREE.Vector2(...point as [number, number])), 12);
    core.applyMatrix4(placement); cores.push(core);
    for (let row = 0; row < 5; row++) for (let i = 0; i < 10; i++) {
      const y = .028 + row * .029, angle = (i + (row % 2) * .5) * Math.PI / 5;
      const radius = radiusAt(y) + .001;
      dummy.position.set(Math.sin(angle) * radius, y, Math.cos(angle) * radius);
      dummy.rotation.set(.26, angle, 0); dummy.scale.set(.011, .018 - row * .001, .0032); dummy.updateMatrix();
      scales.push(leaf.clone().applyMatrix4(dummy.matrix).applyMatrix4(placement));
    }
  }
  leaf.dispose();
  const coreMaterial = new THREE.MeshStandardMaterial({ color: '#604b36', roughness: .96 });
  const scaleMaterial = new THREE.MeshStandardMaterial({ color: '#89674b', roughness: .95 });
  for (const [name, parts, material] of [
    ['basket-woven-shell', weave, wicker], ['basket-pinecone-cores', cores, coreMaterial],
    ['basket-pinecone-scales', scales, scaleMaterial],
  ] as const) {
    // Torus/Tube/Lathe有索引，鳞片没有；全部转为无索引再合并。
    const normalized = parts.map(part => part.index ? part.toNonIndexed() : part);
    const geometry = mergeGeometries(normalized, false);
    normalized.forEach(part => part.dispose()); parts.forEach(part => { if (!normalized.includes(part)) part.dispose(); });
    if (!geometry) throw Error('松果篮几何无法合并');
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material); mesh.name = name;
    mesh.receiveShadow = true; root.add(mesh);
  }
  root.userData.pinecones = 3; root.userData.addedRealtimeLights = 0;
  return root;
}
