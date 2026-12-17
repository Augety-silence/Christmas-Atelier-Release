import * as THREE from 'three';

let ring: THREE.BufferGeometry | undefined;

/** 同一闭合空心截面复用于砖口、顶盖和雪沿，保留能看到深度的烟道。 */
export function addNeighbourChimneyMouth(cabin: THREE.Group, brick: THREE.Material,
  capMaterial: THREE.Material, snow: THREE.Material) {
  if (!ring) {
    const shape = new THREE.Shape();
    shape.moveTo(-.5, -.5); shape.lineTo(.5, -.5);
    shape.lineTo(.5, .5); shape.lineTo(-.5, .5); shape.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-.25, -.25); hole.lineTo(-.25, .25);
    hole.lineTo(.25, .25); hole.lineTo(.25, -.25); hole.closePath();
    shape.holes.push(hole);
    ring = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, steps: 1, curveSegments: 1 });
    ring.rotateX(-Math.PI / 2); ring.translate(0, -.5, 0);
    ring.name = 'neighbour-closed-chimney-ring';
    ring.computeBoundingBox(); ring.computeBoundingSphere();
  }
  const add = (name: string, material: THREE.Material, size: [number, number, number], y: number) => {
    const mesh = new THREE.Mesh(ring, material); mesh.name = name;
    mesh.scale.set(...size); mesh.position.set(-1.2, y, -.5);
    mesh.receiveShadow = true; cabin.add(mesh);
  };
  add('chimney-mouth', brick, [.45, .16, .48], 4.305);
  add('chimney-cap', capMaterial, [.59, .13, .62], 4.44);
  add('chimney-snow', snow, [.61, .075, .64], 4.54);
}
