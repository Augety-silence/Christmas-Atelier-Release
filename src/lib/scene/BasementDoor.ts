import * as THREE from 'three';

export interface BasementDoorControl {
  setHover: (value: boolean) => void;
  setTravelling: (value: boolean) => void;
  update: (dt: number, reduced?: boolean) => void;
  readonly openness: number;
}

/** 半开的楼梯门与门后的下行台阶，共用上层入口的坐标原点。 */
export function addBasementDoor(
  root: THREE.Group,
  wood: THREE.Material,
  trim: THREE.Material,
  brass: THREE.Material,
): BasementDoorControl {
  const box = (
    parent: THREE.Group,
    material: THREE.Material,
    dimensions: [number, number, number],
    position: [number, number, number],
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...dimensions), material);
    mesh.position.set(...position);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  for (const x of [-0.615, 0.615])
    box(root, trim, [0.09, 2.5, 0.17], [x, 1.25, 0.015]);
  box(root, trim, [1.32, 0.09, 0.17], [0, 2.455, 0.015]);
  box(root, brass, [1.23, 0.025, 0.21], [0, 0.0225, 0.015]);
  const leaf = new THREE.Group();
  leaf.name = 'basement-door-leaf';
  leaf.position.set(-0.55, 0.06, 0);
  root.add(leaf);
  box(leaf, wood, [1.1, 2.32, 0.075], [0.55, 1.16, 0]);
  for (const side of [-1, 1]) {
    for (const y of [0.62, 1.65]) {
      box(leaf, trim, [0.85, 0.75, 0.025], [0.55, y, side * 0.045]);
      box(leaf, wood, [0.75, 0.65, 0.027], [0.55, y, side * 0.061]);
    }
    box(leaf, brass, [0.08, 0.2, 0.016], [0.94, 1.05, side * 0.05]);
    const spindle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 0.055, 32),
      brass,
    );
    spindle.rotation.x = Math.PI / 2;
    spindle.position.set(0.94, 1.06, side * 0.083);
    leaf.add(spindle);
    const handle = box(
      leaf,
      brass,
      [0.14, 0.025, 0.035],
      [0.895, 1.06, side * 0.112],
    );
    handle.name = 'basement-door-handle';
  }
  for (const y of [0.24, 1.08, 2]) {
    const hinge = new THREE.Mesh(
      new THREE.CylinderGeometry(0.021, 0.021, 0.12, 32),
      brass,
    );
    hinge.name = 'basement-door-hinge';
    hinge.position.set(-0.006, y, 0.04);
    leaf.add(hinge);
  }
  const mark = new THREE.Group();
  mark.name = 'downstairs-mark';
  leaf.add(mark);
  for (let i = 0; i < 3; i++)
    box(
      mark,
      brass,
      [0.13, 0.035, 0.016],
      [0.42 + i * 0.13, 1.86 - i * 0.1, 0.09],
    );
  box(mark, brass, [0.026, 0.14, 0.016], [0.73, 1.585, 0.09]);
  const arrow = new THREE.Shape();
  arrow.moveTo(-0.08, 0.04);
  arrow.lineTo(0.08, 0.04);
  arrow.lineTo(0, -0.07);
  arrow.closePath();
  const arrowhead = new THREE.Mesh(
    new THREE.ExtrudeGeometry(arrow, { depth: 0.016, bevelEnabled: false }),
    brass,
  );
  arrowhead.position.set(0.73, 1.48, 0.082);
  mark.add(arrowhead);
  const hit = box(
    root,
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
    [1.19, 2.4, 0.01],
    [0, 1.22, 0.13],
  );
  hit.name = 'basement-door-hit';
  hit.castShadow = hit.receiveShadow = false;
  // 下行方向在门后的负 Z：短平台后逐级降低，入口不靠字牌说明。
  const stairwell = new THREE.Group();
  stairwell.name = 'downstairs-preview';
  root.add(stairwell);
  box(stairwell, wood, [1.16, 0.09, 0.47], [0, -0.045, -0.22]);
  const steps = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.16, 0.12, 0.31),
    wood,
    7,
  );
  steps.name = 'descending-steps';
  steps.castShadow = steps.receiveShadow = true;
  const transform = new THREE.Object3D();
  for (let i = 0; i < 7; i++) {
    transform.position.set(0, -0.16 * (i + 1) - 0.06, -0.6 - i * 0.29);
    transform.updateMatrix();
    steps.setMatrixAt(i, transform.matrix);
  }
  stairwell.add(steps);
  const lining = new THREE.MeshStandardMaterial({
    color: '#b8a486',
    roughness: 0.93,
  });
  for (const x of [-0.625, 0.625])
    box(stairwell, lining, [0.1, 3.73, 2.8], [x, 0.595, -1.4]);
  box(stairwell, lining, [1.35, 3.73, 0.1], [0, 0.595, -2.78]);
  box(stairwell, lining, [1.35, 0.08, 2.8], [0, 2.445, -1.4]);
  const glowMaterial = new THREE.MeshBasicMaterial({
    color: '#ffdfa6',
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.09, 2.33),
    glowMaterial,
  );
  glow.name = 'basement-door-warmth';
  glow.position.set(0, 1.22, -0.38);
  stairwell.add(glow);
  const spill = new THREE.Mesh(
    new THREE.PlaneGeometry(1.2, 1.4),
    new THREE.MeshBasicMaterial({
      color: '#ffd294',
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  spill.rotation.x = -Math.PI / 2;
  spill.position.set(0, 0.016, 0.52);
  root.add(spill);
  const stairLight = new THREE.PointLight('#ffd09c', 2.8, 4.4, 2);
  stairLight.position.set(0, 1.3, -0.75);
  root.add(stairLight);
  const insideLight = new THREE.PointLight('#ffd7a4', 1.2, 2.1, 2);
  insideLight.position.set(0, 1.75, 0.2);
  root.add(insideLight);
  let hover = false;
  let travelling = false;
  let angle = THREE.MathUtils.degToRad(15);
  leaf.rotation.y = -angle;
  const control: BasementDoorControl = {
    setHover(value) {
      hover = value;
    },
    setTravelling(value) {
      travelling = value;
    },
    get openness() {
      return angle / (Math.PI / 2);
    },
    update(dt, reduced = false) {
      const target = THREE.MathUtils.degToRad(
        travelling ? 75 : hover ? 45 : 15,
      );
      angle = reduced
        ? target
        : THREE.MathUtils.damp(
            angle,
            target,
            target > angle ? 4.3 : 6.1,
            Math.max(0, dt),
          );
      leaf.rotation.y = -angle;
      const brightness = THREE.MathUtils.smoothstep(angle, 0.18, 1.1);
      glowMaterial.opacity = 0.17 + brightness * 0.27;
      spill.material.opacity = 0.08 + brightness * 0.1;
      stairLight.intensity = 2.2 + brightness * 1.5;
      insideLight.intensity = 0.7 + brightness;
    },
  };
  root.userData.basementDoor = control;
  return control;
}
