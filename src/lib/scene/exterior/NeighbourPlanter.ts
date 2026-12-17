import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Triple = [number, number, number];
type Part = { size: Triple; position: Triple; angle?: number };
let sharedSprig: THREE.BufferGeometry | undefined;

/** 实体常青小枝取代平整绿块；27枝共用一件封闭几何，仍沿用原绿植实例批次。 */
export function neighbourPlanterSprig() {
  if (sharedSprig) return sharedSprig;
  const parts: THREE.BufferGeometry[] = [];
  const stem = new THREE.BoxGeometry(.055, 1.04, .025).translate(0, .02, 0);
  parts.push(stem.toNonIndexed()); stem.dispose();
  const spear = (from: THREE.Vector3, to: THREE.Vector3, width: number, depth: number) => {
    const direction = to.clone().sub(from), geometry = new THREE.OctahedronGeometry(1);
    geometry.scale(width, direction.length() / 2, depth);
    geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())));
    const center = from.clone().add(to).multiplyScalar(.5);
    geometry.translate(center.x, center.y, center.z); parts.push(geometry);
  };
  for (let level = 0; level < 3; level++) for (const sign of [-1, 1]) {
    const from = new THREE.Vector3(0, -.30 + level * .26, 0);
    const to = new THREE.Vector3(sign * (.40 - level * .075), -.06 + level * .24, .16 + level * .035);
    spear(from, to, .025, .018);
    for (const [needle, fraction] of [.15, .30, .45, .60, .75, .90].entries()) {
      const start = from.clone().lerp(to, fraction);
      const tip = start.clone().add(new THREE.Vector3(sign * (.12 + (1-fraction)*.055),
        .045 + .07 * Math.sin(fraction * Math.PI), needle % 2 ? -(.025 + fraction * .012) : .17 + fraction * .04));
      spear(start, tip, .060, .033);
    }
  }
  sharedSprig = mergeGeometries(parts)!; parts.forEach(part => part.dispose());
  sharedSprig.name = 'neighbour-closed-planter-evergreen';
  sharedSprig.computeBoundingBox(); sharedSprig.computeBoundingSphere();
  return sharedSprig;
}

/** 土床承托枝根，箱体前移75mm，使枝叶避开原雪窗台的实体体积。 */
export function addNeighbourPlanterSoilParts(seam: Part[], planterX: number) {
  const firstInstance = seam.length;
  seam.push({ size: [.87, .1425, .18], position: [planterX, .97375, 2.3175] });
  return { firstInstance, planterX, bottom: .9025, top: 1.045, sprigs: 9,
    sprigTriangles: 348, extraTriangles: 9 * (348 - 12) + 12 };
}
