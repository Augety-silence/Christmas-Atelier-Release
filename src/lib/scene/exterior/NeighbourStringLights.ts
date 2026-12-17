import * as THREE from 'three';

type Triple = [number, number, number];
type Part = { size: Triple; position: Triple; angle?: number };

/** 小灯串固定在斜檐下，线缆和灯座追加原金属/窗套批次。 */
export function addNeighbourStringLightParts(trim: Part[], metal: Part[], index: number) {
  const firstTrim = trim.length, firstMetal = metal.length, pins: Triple[] = [], bulbs: Triple[] = [];
  const slope = 1.4 / 2.38, normal = Math.sqrt(1 + slope * slope);
  for (const x of [-2.18, -1.09, 0, 1.09, 2.18]) {
    const y = 3.86 - slope * Math.abs(x) - .0435 * normal - .077;
    pins.push([x, y, 2.565]);
    metal.push({ size: [.009, .09, .016], position: [x, y + .046, 2.539] });
    metal.push({ size: [.014, .007, .032], position: [x, y + .003, 2.552] });
  }
  const point = (span: number, t: number): Triple => {
    const a = pins[span], b = pins[span + 1], sag = .045 + index * .006;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 4 * sag * t * (1 - t), a[2]];
  };
  for (let span = 0; span < 4; span++) {
    for (let section = 0; section < 8; section++) {
      const a = point(span, section / 8), b = point(span, (section + 1) / 8);
      trim.push({ size: [Math.hypot(b[0] - a[0], b[1] - a[1]) + .002, .0035, .0035],
        position: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, a[2]], angle: Math.atan2(b[1] - a[1], b[0] - a[0]) });
    }
    for (let bulb = 0; bulb < 6; bulb++) {
      const p = point(span, (bulb + .5) / 6);
      bulbs.push([p[0], p[1] - .031, p[2]]);
    }
  }
  const firstSocket = metal.length;
  for (const p of bulbs) metal.push({ size: [.011, .024, .011], position: [p[0], p[1] + .021, p[2]] });
  return { firstTrim, firstMetal, firstSocket, pins, bulbs, wireSegments: 32,
    extraFrameTriangles: (trim.length - firstTrim + metal.length - firstMetal) * 12 };
}

/** 三户共用一批小灯泡，暖色仅由自身颜色提供，不增加实时光源。 */
export function addNeighbourStringLights(root: THREE.Group) {
  const homes = root.children.filter(home => home.name.startsWith('neighbour-house-'));
  const geometry = new THREE.SphereGeometry(.017, 8, 4);
  const material = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe8b5').multiplyScalar(1.65) });
  material.name = 'neighbour-warm-festoon-bulbs';
  const batch = new THREE.InstancedMesh(geometry, material, homes.length * 24);
  batch.name = 'neighbour-eave-light-bulbs'; batch.userData.cameraObstacle = false;
  const dummy = new THREE.Object3D(); let at = 0;
  for (const [index, home] of homes.entries()) {
    const craft = home.getObjectByName('neighbour-crafted-details')!;
    const info = craft.userData.stringLights as ReturnType<typeof addNeighbourStringLightParts>;
    home.updateMatrix();
    for (const p of info.bulbs) {
      dummy.position.set(...p); dummy.updateMatrix();
      batch.setMatrixAt(at, home.matrix.clone().multiply(dummy.matrix));
      batch.setColorAt(at++, new THREE.Color(['#fff8ea', '#ffe6c8', '#f4f1df'][index]));
    }
  }
  batch.instanceMatrix.needsUpdate = true;
  if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
  batch.computeBoundingSphere();
  Object.assign(batch.userData, { homes: homes.length, bulbsPerHome: 24, trianglesPerBulb: 48,
    extraTriangles: homes.length * (792 + 24 * 48), realtimeLights: 0 });
  root.add(batch);
  return batch;
}
