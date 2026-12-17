import * as THREE from 'three';

type Triple = [number, number, number];

/** 两窗之间的壁挂信箱；空投信口、遮雨盖和四个背部固定座。 */
export function addPorchLetterbox(porch: THREE.Group, geometry: THREE.BoxGeometry,
  dark: THREE.Material, brass: THREE.Material) {
  const root = new THREE.Group(); root.name = 'porch-wall-letterbox';
  root.position.set(.758, 1.48, 2.25);
  // 墙体已经保护这一位置，薄附属件不扩充相机扫掠列表。
  root.userData.cameraObstacle = false; porch.add(root);
  const enamel = new THREE.MeshStandardMaterial({ color: '#34483f',
    metalness: .42, roughness: .58, envMapIntensity: .4 });
  enamel.name = 'porch-letterbox-sage-enamel';
  const parts: Record<string, { size: Triple; position: Triple; angle: number }[]> = {
    shell: [], hardware: [], recess: [],
  };
  const add = (kind: keyof typeof parts, size: Triple, position: Triple, angle = 0) =>
    parts[kind].push({ size, position, angle });
  add('shell', [.232, .30, .012], [0, .15, .016]);
  for (const sign of [-1, 1]) add('shell', [.012, .30, .098], [sign * .11, .15, .065]);
  add('shell', [.232, .012, .11], [0, .006, .065]);
  // 下部取信门与上缘之间保留12mm真实缝隙，后方可见暗背板。
  add('shell', [.208, .218, .012], [0, .117, .111]);
  add('shell', [.208, .062, .012], [0, .269, .111]);
  add('shell', [.254, .012, .134], [0, .305, .068], -.10);
  add('recess', [.208, .026, .004], [0, .232, .024]);
  const mountingCentres: Triple[] = [];
  for (const x of [-.083, .083]) for (const y of [.04, .26]) {
    add('hardware', [.014, .014, .010], [x, y, .005]);
    mountingCentres.push([x, y, 0]);
  }
  for (const x of [-.07, .07]) add('hardware', [.016, .012, .006], [x, .209, .120]);
  add('hardware', [.028, .018, .006], [.065, .065, .120]);
  add('recess', [.005, .010, .003], [.065, .065, .1245]);
  const dummy = new THREE.Object3D();
  for (const [kind, material] of [['shell', enamel], ['hardware', brass], ['recess', dark]] as const) {
    const entries = parts[kind], mesh = new THREE.InstancedMesh(geometry, material, entries.length);
    mesh.name = `letterbox-${kind}`;
    entries.forEach((part, i) => {
      dummy.position.set(...part.position); dummy.scale.set(...part.size);
      dummy.rotation.set(part.angle, 0, 0); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.receiveShadow = true; root.add(mesh);
  }
  Object.assign(root.userData, { mountingCentres, addedRealtimeLights: 0, slotHeight: .012 });
  return root;
}
