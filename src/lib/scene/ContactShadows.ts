import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** 小范围静态承托遮蔽；一次绘制，避免为全部家具再渲染一遍场景。 */
export function addFurnitureContactShadows(root: THREE.Group, floor: number) {
  const names = new Set(['sofa', 'window-reading-chair', 'memory-floor-nest', 'lazy-chaise', 'reading-leather-ottoman',
    'floor-pouf', 'basement-bed', 'basement-reading-sofa', 'basement-floor-nest',
    'basement-reading-chaise', 'basement-lazy-chaise']);
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  const receivers: THREE.Box3[] = [];
  const rugs = new Set(['living-woven-rug', 'bedroom-rug', 'basement-reading-rug']);
  root.traverse(object => {
    if (rugs.has(object.name)) receivers.push(new THREE.Box3().setFromObject(object, true).applyMatrix4(inverse));
  });
  const parts: THREE.BufferGeometry[] = [];
  let furnitureCount = 0;
  root.traverse(object => {
    if (!names.has(object.name)) return;
    const bounds = new THREE.Box3().setFromObject(object, true).applyMatrix4(inverse);
    if (bounds.isEmpty()) return;
    const size = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
    const width = size.x * 1.12, depth = size.z * 1.12;
    const minX = center.x - width / 2, maxX = center.x + width / 2;
    const minZ = center.z - depth / 2, maxZ = center.z + depth / 2;
    const relevant = receivers.filter(box => box.max.x > minX && box.min.x < maxX &&
      box.max.z > minZ && box.min.z < maxZ);
    const cuts = (min: number, max: number, axis: 'x' | 'z') => [...new Set([min, max,
      ...relevant.flatMap(box => [box.min[axis], box.max[axis]]).filter(value => value > min && value < max)])]
      .sort((a, b) => a - b);
    const xs = cuts(minX, maxX, 'x'), zs = cuts(minZ, maxZ, 'z');
    for (let x = 1; x < xs.length; x++) for (let z = 1; z < zs.length; z++) {
      const cx = (xs[x - 1] + xs[x]) / 2, cz = (zs[z - 1] + zs[z]) / 2;
      const support = relevant.filter(box => cx > box.min.x && cx < box.max.x && cz > box.min.z && cz < box.max.z);
      const height = Math.max(floor + .0035, ...support.map(box => box.max.y + .0015));
      const geometry = new THREE.PlaneGeometry(xs[x] - xs[x - 1], zs[z] - zs[z - 1]);
      geometry.rotateX(-Math.PI / 2);
      geometry.translate(cx, height, cz);
      const positions = geometry.attributes.position, uv = geometry.attributes.uv;
      for (let i = 0; i < positions.count; i++)
        uv.setXY(i, (positions.getX(i) - minX) / width, 1 - (positions.getZ(i) - minZ) / depth);
      parts.push(geometry);
    }
    furnitureCount++;
  });
  if (!parts.length) return;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) { parts.forEach(part => part.dispose()); return; }
  const image = context.createImageData(128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const u = Math.abs((x - 63.5) / 63.5), v = Math.abs((y - 63.5) / 63.5);
    const radius = Math.pow(Math.pow(u, 4) + Math.pow(v, 4), 0.25);
    const alpha = Math.exp(-Math.pow(radius / 0.70, 4)) * (1 - THREE.MathUtils.smoothstep(radius, 0.76, 1));
    const offset = (y * 128 + x) * 4;
    image.data[offset] = 18; image.data[offset + 1] = 14; image.data[offset + 2] = 11;
    image.data[offset + 3] = Math.round(alpha * 255);
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const geometry = mergeGeometries(parts, false)!;
  parts.forEach(part => part.dispose());
  const shadow = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    map: texture, transparent: true, opacity: 0.28, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }));
  shadow.name = 'furniture-soft-contact-shadows';
  shadow.userData.cameraObstacle = false;
  shadow.userData.contactShadows = furnitureCount;
  shadow.userData.receiverPatches = parts.length;
  root.add(shadow);
}
