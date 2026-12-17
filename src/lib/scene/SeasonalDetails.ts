import * as THREE from 'three';

/** 松枝以实际枝轴与细针组成，不新增透明贴片或实时灯。 */
function evergreen(name: string, width: number, clusters: number, lift: (x: number) => number) {
  const root = new THREE.Group(); root.name = name;
  root.userData.cameraObstacle = false;
  const wood = new THREE.MeshStandardMaterial({ color: '#65523e', roughness: .95 });
  const pine = new THREE.MeshStandardMaterial({ color: '#38563d', roughness: .93 });
  const burgundy = new THREE.MeshStandardMaterial({ color: '#813c39', roughness: .62 });
  const axisGeometry = new THREE.CylinderGeometry(1, 1, 1, 5);
  const needlesGeometry = new THREE.CylinderGeometry(.0008, .0023, .075, 3);
  const berriesGeometry = new THREE.SphereGeometry(.015, 8, 6);
  const stems = new THREE.InstancedMesh(axisGeometry, wood, clusters * 2);
  const needles = new THREE.InstancedMesh(needlesGeometry, pine, clusters * 36);
  const berries = new THREE.InstancedMesh(berriesGeometry, burgundy, 9);
  stems.name = name + '-branch-axes'; needles.name = name + '-pine-needles'; berries.name = name + '-berries';
  const dummy = new THREE.Object3D(), up = new THREE.Vector3(0, 1, 0);
  const segment = (mesh: THREE.InstancedMesh, index: number, a: THREE.Vector3, b: THREE.Vector3, radius = 1) => {
    const direction = b.clone().sub(a);
    dummy.position.copy(a).add(b).multiplyScalar(.5);
    dummy.quaternion.setFromUnitVectors(up, direction.clone().normalize());
    dummy.scale.set(radius, mesh === stems ? direction.length() : direction.length() / .075, radius);
    dummy.updateMatrix(); mesh.setMatrixAt(index, dummy.matrix);
  };
  for (let i = 0; i < clusters; i++) {
    const x = -width / 2 + (i + .5) * width / clusters;
    const a = new THREE.Vector3(x, lift(x), 0);
    const b = new THREE.Vector3(x + .12, lift(x) + .037, .015);
    segment(stems, i * 2, a, b, .002);
    const end = new THREE.Vector3(x + .07, lift(x) + .065, .085 * (i % 2 ? 1 : -1));
    segment(stems, i * 2 + 1, a, end, .0015);
    for (let j = 0; j < 36; j++) {
      const t = .08 + Math.floor(j / 3) * .075, angle = j * 2.4 + i * .7;
      const base = a.clone().lerp(end, t);
      const tip = base.clone().add(new THREE.Vector3(.04 + Math.sin(i + j) * .011,
        .035 + Math.sin(angle) * .03, Math.cos(angle) * .052));
      segment(needles, i * 36 + j, base, tip);
    }
  }
  for (let i = 0; i < berries.count; i++) {
    const x = (Math.floor(i / 3) - 1) * width * .29 + (i % 3) * .02;
    dummy.position.set(x, lift(x) + .06 + (i % 2) * .015, .07);
    dummy.quaternion.identity(); dummy.scale.setScalar(1); dummy.updateMatrix(); berries.setMatrixAt(i, dummy.matrix);
  }
  for (const mesh of [stems, needles, berries]) { mesh.receiveShadow = true; root.add(mesh); }
  root.userData.addedRealtimeLights = 0;
  return root;
}

export function addPorchSeasonalDetails(root: THREE.Group, brass: THREE.Material) {
  const decor = new THREE.Group(); decor.name = 'porch-seasonal-details'; root.add(decor);
  decor.userData.cameraObstacle = false;
  const spray = evergreen('porch-pine-swag', 3.28, 28, x => -.085 * (1 - (x / 1.64) ** 2));
  spray.position.set(0, 3.23, 2.368); decor.add(spray);
  const hooks = new THREE.InstancedMesh(new THREE.BoxGeometry(.017, .055, .043), brass, 3);
  hooks.name = 'porch-pine-swag-fastenings';
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 1.4;
    dummy.position.set(x, 3.23 - .085 * (1 - (x / 1.64) ** 2), 2.3478);
    dummy.updateMatrix(); hooks.setMatrixAt(i, dummy.matrix);
  }
  decor.add(hooks);
  decor.userData.addedRealtimeLights = 0;
  return decor;
}

export function addWindowSeasonalDetails(window: THREE.Group, brass: THREE.Material) {
  const decor = new THREE.Group(); decor.name = 'window-seasonal-details'; window.add(decor);
  decor.userData.cameraObstacle = false;
  const spray = evergreen('window-sill-pine', 1.38, 18, () => 0);
  // 原窗台上表面局部y=-1.01；枝轴底面与它接触。
  spray.position.set(-.12, -1.006, .17); decor.add(spray);
  const wax = new THREE.MeshStandardMaterial({ color: '#e2d2b5', roughness: .83 });
  const flameMaterial = new THREE.MeshStandardMaterial({ color: '#ffdfa4', emissive: '#ffc777', emissiveIntensity: 1.7, roughness: .8 });
  const candleGeometry = new THREE.CylinderGeometry(.037, .041, .17, 16);
  const holderGeometry = new THREE.CylinderGeometry(.055, .047, .018, 16);
  const flameGeometry = new THREE.SphereGeometry(.009, 8, 6);
  for (const x of [-1, .88]) {
    const holder = new THREE.Mesh(holderGeometry, brass);
    holder.name = 'window-candle-holder'; holder.position.set(x, -1.001, .17); decor.add(holder);
    const candle = new THREE.Mesh(candleGeometry, wax);
    candle.name = 'window-wax-candle'; candle.position.set(x, -.907, .17); decor.add(candle);
    const flame = new THREE.Mesh(flameGeometry, flameMaterial);
    flame.name = 'window-candle-flame'; flame.scale.set(.72, 1.8, .72);
    flame.position.set(x, -.811, .17); decor.add(flame);
  }
  decor.traverse(object => { if ((object as THREE.Mesh).isMesh) (object as THREE.Mesh).receiveShadow = true; });
  decor.userData.addedRealtimeLights = 0;
  return decor;
}
