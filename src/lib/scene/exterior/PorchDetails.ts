import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { randomSource, surfaceTexture, textileSurface } from '../materials';
import { addPorchSeasonalDetails } from '../SeasonalDetails';
import { addPorchPineconeBasket } from './PorchPineconeBasket';
import { addPorchLetterbox } from './PorchLetterbox';

interface PorchMaterials {
  timber: THREE.Material;
  dark: THREE.Material;
  snow: THREE.Material;
  brass: THREE.Material;
  pine: THREE.Material;
}

function ribbonGeometry(curve: THREE.CubicBezierCurve3, width: number) {
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  const segments = 28, thickness = 0.0018;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments, p = curve.getPoint(t), tangent = curve.getTangent(t);
    const normal = new THREE.Vector3(-tangent.y, tangent.x, 0).normalize();
    for (const face of [-1, 1]) for (const side of [-1, 1]) {
      const wave = Math.sin(t * Math.PI * 3) * 0.0017;
      const q = p.clone().addScaledVector(normal, side * width / 2);
      positions.push(q.x, q.y, q.z + face * thickness / 2 + wave);
      uv.push(side === -1 ? 0 : width / 0.08, t * curve.getLength() / 0.08);
    }
    if (i < segments) {
      const a = i * 4, b = a + 4;
      indices.push(a, b, a + 1, a + 1, b, b + 1,
        a + 2, a + 3, b + 2, a + 3, b + 3, b + 2,
        a, a + 2, b, a + 2, b + 2, b,
        a + 1, b + 1, a + 3, a + 3, b + 1, b + 3);
    }
  }
  indices.push(0, 1, 2, 1, 3, 2);
  const end = segments * 4;
  indices.push(end, end + 2, end + 1, end + 1, end + 2, end + 3);
  for (let i = 0; i < indices.length; i += 3)
    [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  return geometry;
}

let logEndgrain: THREE.CanvasTexture | undefined;

function logEndTexture() {
  if (logEndgrain) return logEndgrain;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('木柴切面纹理生成失败');
  ctx.fillStyle = '#c7a579'; ctx.fillRect(0, 0, 256, 256);
  const rand = randomSource(7193);
  for (let ring = 7; ring < 126; ring += 7 + rand() * 3) {
    ctx.beginPath();
    for (let i = 0; i <= 100; i++) {
      const a = i / 100 * Math.PI * 2;
      const radius = ring + Math.sin(a * 3 + ring) * 1.2 + Math.sin(a * 7) * 0.7;
      const x = 124 + Math.cos(a) * radius, y = 130 + Math.sin(a) * radius;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.strokeStyle = `rgba(102,65,36,${0.17 + rand() * 0.19})`;
    ctx.lineWidth = 0.8 + rand() * 0.8; ctx.stroke();
  }
  ctx.strokeStyle = '#715032'; ctx.lineWidth = 1.7;
  for (let i = 0; i < 5; i++) {
    const a = i * 1.4 + 0.27;
    ctx.beginPath(); ctx.moveTo(124 + Math.cos(a) * 122, 130 + Math.sin(a) * 122);
    ctx.lineTo(124 + Math.cos(a + 0.018) * (58 + i * 8), 130 + Math.sin(a + 0.018) * (58 + i * 8));
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'porch-log-endgrain'; texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  logEndgrain = texture;
  return texture;
}

export function addPorchDetails(root: THREE.Group, doorLeaf: THREE.Group, materials: PorchMaterials) {
  const detail = new THREE.Group(); detail.name = 'winter-porch-details'; root.add(detail);
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const box = (parent: THREE.Group, name: string, material: THREE.Material,
    size: [number, number, number], position: [number, number, number]) => {
    const mesh = new THREE.Mesh(unitBox, material); mesh.name = name;
    mesh.scale.set(...size); mesh.position.set(...position);
    mesh.castShadow = mesh.receiveShadow = true; parent.add(mesh); return mesh;
  };

  // 花环挂在门扇外面的挂钩上，随门一起转动，完全离开雪檐和门框。
  const wreath = new THREE.Group(); wreath.name = 'porch-evergreen-wreath';
  wreath.position.set(0.51, 1.59, 0.125); doorLeaf.add(wreath);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.031, 8, 64), materials.pine);
  ring.name = 'wreath-branch-core'; ring.castShadow = true; wreath.add(ring);
  const leaves = new THREE.InstancedMesh(new THREE.ConeGeometry(0.018, 0.1, 5), materials.pine, 96);
  leaves.name = 'wreath-evergreen-sprigs';
  const dummy = new THREE.Object3D();
  for (let i = 0; i < leaves.count; i++) {
    const a = i / leaves.count * Math.PI * 2;
    const radius = 0.222 + Math.sin(i * 2.7) * 0.012;
    dummy.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0.01 + (i % 3) * 0.013);
    dummy.rotation.set(0.18 * Math.sin(i), 0.16 * Math.cos(i), a - Math.PI / 2 + 0.48 + (i % 3 - 1) * 0.3);
    dummy.scale.set(0.9 + (i % 4) * 0.08, 0.8 + (i % 5) * 0.07, 0.72);
    dummy.updateMatrix(); leaves.setMatrixAt(i, dummy.matrix);
  }
  leaves.castShadow = true; wreath.add(leaves);
  const berryMaterial = new THREE.MeshStandardMaterial({ color: '#9a3d38', roughness: 0.67 });
  const berries = new THREE.InstancedMesh(new THREE.SphereGeometry(0.016, 12, 8), berryMaterial, 12);
  berries.name = 'wreath-red-berries';
  for (let i = 0; i < berries.count; i++) {
    const a = 0.42 + Math.floor(i / 3) * 1.45 + (i % 3) * 0.08;
    const radius = 0.23 + (i % 3 - 1) * 0.015;
    dummy.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0.055);
    dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
    berries.setMatrixAt(i, dummy.matrix);
  }
  wreath.add(berries);
  const ribbon = textileSurface('#571622', 'velvet').clone();
  ribbon.name = 'porch-burgundy-velvet-ribbon';
  ribbon.sheen = 0.04;
  ribbon.sheenColor.set('#45111b');
  ribbon.sheenRoughness = 0.98;
  ribbon.envMapIntensity = 0.08;
  const bow = new THREE.Group(); bow.name = 'porch-soft-ribbon-bow'; bow.position.set(0, -0.193, 0.07);
  wreath.add(bow);
  for (const sign of [-1, 1]) {
    const loop = new THREE.CubicBezierCurve3(new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(sign * 0.17, 0.10, 0.012), new THREE.Vector3(sign * 0.17, -0.075, 0.028),
      new THREE.Vector3(0, 0.002, 0.012));
    const tail = new THREE.CubicBezierCurve3(new THREE.Vector3(sign * 0.012, -0.006, 0.02),
      new THREE.Vector3(sign * 0.025, -0.058, 0.026), new THREE.Vector3(sign * 0.064, -0.09, 0.028),
      new THREE.Vector3(sign * 0.061, -0.155, 0.014));
    for (const [name, curve, width] of [['ribbon-loop', loop, 0.036], ['ribbon-tail', tail, 0.026]] as const) {
      const cloth = new THREE.Mesh(ribbonGeometry(curve, width), ribbon);
      cloth.name = name; cloth.castShadow = true; bow.add(cloth);
    }
  }
  const knot = new THREE.Mesh(new RoundedBoxGeometry(0.042, 0.044, 0.023, 3, 0.01), ribbon);
  knot.name = 'ribbon-soft-knot'; knot.position.z = 0.019; bow.add(knot);
  const hook = box(doorLeaf, 'wreath-door-hook', materials.brass, [0.016, 0.054, 0.022], [0.51, 1.982, 0.0535]);
  const hanger = new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(
    new THREE.Vector3(0.51, 1.995, 0.066), new THREE.Vector3(0.51, 1.838, 0.125)), 1, 0.0023, 6), materials.brass);
  hanger.name = 'wreath-hanging-wire'; doorLeaf.add(hanger);
  hook.userData.attachedToDoor = true;

  // 柴架先落在门廊地板上；所有圆木接触托架，前后切面都有年轮。
  const rack = new THREE.Group(); rack.name = 'porch-firewood-rack'; rack.position.set(1.47, 0, 3.12); detail.add(rack);
  box(rack, 'firewood-rack-base', materials.dark, [1.02, 0.10, 0.55], [0, 0.59, 0]);
  for (const x of [-0.49, 0.49]) for (const z of [-0.245, 0.245])
    box(rack, 'firewood-rack-upright', materials.dark, [0.042, 0.81, 0.042], [x, 0.945, z]);
  const bark = new THREE.MeshStandardMaterial({ color: '#625044', map: surfaceTexture('bark'), roughness: 0.98 });
  const cut = new THREE.MeshStandardMaterial({ color: '#ffffff', map: logEndTexture(), roughness: 0.98 });
  const logs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.11, 0.48, 24), bark, 9);
  logs.name = 'porch-stacked-firewood';
  const logEnds = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 32), cut, 18);
  logEnds.name = 'porch-firewood-cut-ends';
  let index = 0;
  for (let row = 0; row < 3; row++) for (let column = 0; column < 4 - row; column++) {
    const x = -0.33 + column * 0.22 + row * 0.11, y = 0.75 + row * 0.1905;
    dummy.position.set(x, y, 0); dummy.rotation.set(Math.PI / 2, 0, 0); dummy.scale.setScalar(1);
    dummy.updateMatrix(); logs.setMatrixAt(index, dummy.matrix);
    for (const sign of [-1, 1]) {
      dummy.position.set(x, y, sign * 0.2407); dummy.rotation.set(0, sign < 0 ? Math.PI : 0, 0);
      dummy.scale.setScalar(sign > 0 ? 0.0895 : 0.1095); dummy.updateMatrix();
      logEnds.setMatrixAt(index * 2 + (sign > 0 ? 1 : 0), dummy.matrix);
    }
    index++;
  }
  logs.castShadow = true; rack.add(logs, logEnds);

  // 木长凳与左侧花箱在进深上错开，门扇扫掠区留出半米。
  const bench = new THREE.Group(); bench.name = 'porch-snow-dusted-bench';
  bench.position.set(-1.55, 0, 3.06); detail.add(bench);
  box(bench, 'porch-bench-seat', materials.timber, [1.2, 0.075, 0.4], [0, 0.9775, 0]);
  for (const x of [-0.49, 0.49]) for (const z of [-0.14, 0.14])
    box(bench, 'porch-bench-leg', materials.dark, [0.065, 0.4, 0.065], [x, 0.74, z]);
  box(bench, 'porch-bench-back', materials.timber, [1.21, 0.46, 0.057], [0, 1.275, -0.17]);
  for (const x of [-0.49, 0.49])
    box(bench, 'porch-bench-back-support', materials.dark, [0.054, 0.69, 0.054], [x, 1.07, -0.168]);
  const dust = new THREE.Mesh(new RoundedBoxGeometry(1.16, 0.016, 0.09, 3, 0.006), materials.snow);
  dust.name = 'porch-bench-snow-dust'; dust.position.set(0, 1.0205, 0.153); bench.add(dust);
  addPorchPineconeBasket(bench, materials.timber);
  const mat = new THREE.Mesh(new RoundedBoxGeometry(0.97, 0.025, 0.55, 3, 0.008), textileSurface('#766047', 'wool'));
  mat.name = 'porch-woven-doormat'; mat.position.set(0, 0.5525, 3.02); mat.receiveShadow = true; detail.add(mat);

  // 山墙木构贴在原垂直山墙面上；中央留白，门廊薄雪并集不变。
  box(detail, 'gable-collar-beam', materials.dark, [3.72, 0.095, 0.083], [0, 3.21, 2.2915]);
  for (const sign of [-1, 1]) {
    const start = new THREE.Vector3(sign * 1.8, 3.26, 2.292), end = new THREE.Vector3(sign * 0.78, 4.02, 2.292);
    const center = start.clone().add(end).multiplyScalar(0.5), length = start.distanceTo(end);
    const brace = box(detail, 'gable-diagonal-brace', materials.timber, [length, 0.075, 0.07], center.toArray() as [number, number, number]);
    brace.rotation.z = Math.atan2(end.y - start.y, end.x - start.x);
  }
  detail.userData.addedRealtimeLights = 0;
  addPorchLetterbox(detail, unitBox, materials.dark, materials.brass);
  addPorchSeasonalDetails(root, materials.brass);
  return { detail, wreath };
}
