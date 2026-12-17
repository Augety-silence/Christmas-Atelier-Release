import * as THREE from 'three';

/** 折面纸星保留薄纸侧边、前后面、棉线和挂环，三份静态网格。 */
export function addWindowPaperStar(window: THREE.Group, brass: THREE.Material) {
  const root = new THREE.Group(); root.name = 'window-folded-paper-star';
  root.userData.cameraObstacle = false; window.add(root);
  const outer = .18, inner = .077, thickness = .0008;
  const edge = Array.from({ length: 10 }, (_, i) => {
    const angle = Math.PI / 2 + i * Math.PI / 5, radius = i % 2 ? inner : outer;
    return new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, i % 2 ? -.006 : .002);
  });
  const center = new THREE.Vector3(0, 0, .023), positions: number[] = [];
  const back = (point: THREE.Vector3) => point.clone().add(new THREE.Vector3(0, 0, -thickness));
  const triangle = (...points: THREE.Vector3[]) => points.forEach(p => positions.push(p.x, p.y, p.z));
  for (let i = 0; i < edge.length; i++) {
    const a = edge[i], b = edge[(i + 1) % edge.length];
    triangle(center, a, b); triangle(back(center), back(b), back(a));
    triangle(a, back(a), back(b)); triangle(a, back(b), b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals(); geometry.computeBoundingSphere();
  const paper = new THREE.MeshStandardMaterial({ color: '#eadbc1', roughness: .94 });
  const star = new THREE.Mesh(geometry, paper); star.name = 'paper-star-folded-shell';
  star.position.set(-.46, .35, .2); root.add(star);
  const cordTop = 1.15, cordBottom = star.position.y + outer;
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(.00055, .00055, cordTop - cordBottom, 8), paper);
  cord.name = 'paper-star-cotton-cord'; cord.position.set(star.position.x, (cordTop + cordBottom) / 2, .202);
  root.add(cord);
  // 挂环顶端接触原窗帘杆底面1.16m，棉线接触挂环底面1.15m。
  const hook = new THREE.Mesh(new THREE.TorusGeometry(.005, .0006, 3, 12), brass);
  hook.name = 'paper-star-brass-eyelet'; hook.position.set(star.position.x, 1.155, .202); root.add(hook);
  root.traverse(object => { if ((object as THREE.Mesh).isMesh) (object as THREE.Mesh).receiveShadow = true; });
  root.userData.addedRealtimeLights = 0;
  return root;
}
