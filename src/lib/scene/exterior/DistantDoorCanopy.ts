import * as THREE from 'three';

/** 入口构件与门共用米制缩放；窄雨棚避开两侧窗，后沿嵌入木墙。 */
export function distantDoorCanopy() {
  const parts: { geometry: THREE.BufferGeometry; hex: string; tag: number }[] = [];
  const roof = (thickness: number, centerY: number) => {
    const geometry = new THREE.BoxGeometry(.194, thickness, .15);
    const p = geometry.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) - p.getZ(i) * .12);
    geometry.computeVertexNormals();
    return geometry.translate(0, centerY, .572);
  };
  parts.push({ geometry: roof(.013, .510), hex: '#544436', tag: 2 });
  parts.push({ geometry: roof(.009, .521), hex: '#c4d1d1', tag: 3 });
  for (const x of [-.080, .080]) {
    const start = new THREE.Vector3(x, .431, .504);
    const end = new THREE.Vector3(x, .4987, .615);
    const direction = end.clone().sub(start);
    const brace = new THREE.BoxGeometry(.016, direction.length(), .014);
    brace.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), direction.clone().normalize()));
    brace.translate(...start.clone().add(end).multiplyScalar(.5).toArray());
    parts.push({ geometry: brace, hex: '#827460', tag: 4 });
    parts.push({ geometry: new THREE.BoxGeometry(.020, .104, .012)
      .translate(x, .46, .500), hex: '#544436', tag: 5 });
  }
  parts.push({ geometry: new THREE.BoxGeometry(.017, .039, .004)
    .translate(.049, .218, .514), hex: '#827460', tag: 6 });
  parts.push({ geometry: new THREE.BoxGeometry(.005, .026, .014)
    .translate(.049, .218, .520), hex: '#a58b55', tag: 7 });
  return parts;
}
