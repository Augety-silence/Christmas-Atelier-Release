import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fitSurfaceUV } from '../materials';

/** 平放的常青枝束，木茎与针叶合为一网格；复用原壁炉木材的全部贴图。 */
export function addMantelEvergreen(fireplace: THREE.Group, timber: THREE.MeshStandardMaterial) {
  const root = new THREE.Group(); root.name = 'mantel-resting-evergreen';
  root.position.set(0, 1.56, 0); root.userData.cameraObstacle = false;
  const material = timber.clone(); material.name = 'mantel-evergreen-shared-wood-maps';
  material.color.set('#ffffff'); material.vertexColors = true;
  material.roughness = .94; material.envMapIntensity = .14;
  if (material instanceof THREE.MeshPhysicalMaterial) material.clearcoat = 0;
  const parts: THREE.BufferGeometry[] = [];
  const records: { kind: string; start: number; count: number }[] = [];
  let nextVertex = 0;
  const append = (source: THREE.BufferGeometry, color: string, kind: string) => {
    const geometry = source.index ? source.toNonIndexed() : source;
    if (geometry !== source) source.dispose();
    fitSurfaceUV(geometry, .12, .12);
    const colors = new Float32Array(geometry.attributes.position.count * 3);
    const tint = new THREE.Color(color);
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    records.push({ kind, start: nextVertex, count: geometry.attributes.position.count });
    nextVertex += geometry.attributes.position.count; parts.push(geometry);
  };
  const stem = (a: THREE.Vector3, b: THREE.Vector3, radius: number, segments: number) => {
    const direction = b.clone().sub(a);
    const geometry = new THREE.CylinderGeometry(radius, radius, direction.length(), segments);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), direction.normalize()));
    return geometry.translate(...a.clone().add(b).multiplyScalar(.5).toArray());
  };
  const nodes = Array.from({ length: 9 }, (_, i) =>
    new THREE.Vector3(-.82 + i * .205, .004, .45 + Math.sin(i * .71) * .015));
  for (let i = 0; i < 8; i++) append(stem(nodes[i], nodes[i + 1], .004, 8), '#665143', 'spine');
  for (let i = 0; i < 19; i++) {
    const t = (i + .5) / 19 * 8, segment = Math.floor(t);
    const base = nodes[segment].clone().lerp(nodes[segment + 1], t - segment);
    const tip = base.clone().add(new THREE.Vector3(Math.sin(i * 1.9) * .025,
      .055 + (i % 3) * .013, i % 2 ? -.11 : .105));
    append(stem(base, tip, .0021, 6), '#665143', 'twig');
    for (let leaf = 0; leaf < 18; leaf++) {
      const row = Math.floor(leaf / 2), side = leaf % 2 ? 1 : -1;
      const at = base.clone().lerp(tip, .18 + row * .085);
      const length = .078 - row * .004;
      const direction = new THREE.Vector3(side * .86, .40 + row * .015, i % 2 ? -.20 : .20).normalize();
      const geometry = new THREE.OctahedronGeometry(1, 0);
      geometry.scale(.0032, length / 2, .0012);
      geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction));
      geometry.translate(...at.clone().addScaledVector(direction, length / 2 - .001).toArray());
      append(geometry, leaf % 3 ? '#42674d' : '#56745b', 'needle');
    }
  }
  const geometry = mergeGeometries(parts)!; parts.forEach(part => part.dispose());
  geometry.computeBoundingBox(); geometry.computeBoundingSphere(); geometry.name = 'mantel-closed-evergreen-branches';
  const mesh = new THREE.Mesh(geometry, material); mesh.name = 'mantel-evergreen-branches';
  mesh.receiveShadow = true; root.add(mesh); fireplace.add(root);
  root.userData.pieces = records;
  Object.assign(root.userData, { sprigs: 19, needles: 342, meshes: 1, extraTextures: 0, addedRealtimeLights: 0 });
  return root;
}
