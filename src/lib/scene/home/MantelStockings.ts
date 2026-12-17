import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { textileSurface } from '../materials';

/** 两只羊毛圣诞袜共用袋身、折口、吊环与固定钩四个实例批次。 */
export function addMantelStockings(fireplace: THREE.Group, iron: THREE.Material) {
  const root = new THREE.Group(); root.name = 'mantel-wool-stockings';
  root.userData.cameraObstacle = false; fireplace.add(root);
  const profile = new THREE.Shape();
  profile.moveTo(-.10, 0); profile.lineTo(.10, 0); profile.lineTo(.10, -.31);
  profile.quadraticCurveTo(.10, -.355, .17, -.37);
  profile.quadraticCurveTo(.285, -.393, .28, -.46);
  profile.quadraticCurveTo(.275, -.535, .20, -.54);
  profile.lineTo(-.01, -.54);
  profile.quadraticCurveTo(-.13, -.525, -.13, -.445);
  profile.quadraticCurveTo(-.13, -.38, -.10, -.33); profile.closePath();
  const bodyGeometry = new THREE.ExtrudeGeometry(profile, {
    depth: .032, steps: 1, bevelEnabled: true, bevelThickness: .002, bevelSize: .002,
    bevelSegments: 1, curveSegments: 8,
  });
  bodyGeometry.translate(0, 0, -.016);
  const p = bodyGeometry.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + .01 * Math.sin(-p.getY(i) * 6) *
    (.65 + .35 * Math.cos(p.getX(i) * 12)));
  bodyGeometry.computeVertexNormals();
  const cuffGeometry = new RoundedBoxGeometry(.224, .11, .05, 1, .005);
  // 正面、折口与窄侧带按真实尺寸铺8cm织纹，避免拉长成一整只袜子的图案。
  for (const geometry of [bodyGeometry, cuffGeometry]) {
    const position = geometry.attributes.position, normal = geometry.attributes.normal, uv = geometry.attributes.uv;
    for (let i = 0; i < position.count; i++) {
      const top = Math.abs(normal.getY(i)) > .9;
      uv.setXY(i, (Math.abs(normal.getX(i)) > .9 ? position.getZ(i) : position.getX(i)) / .08,
        (top ? position.getZ(i) : position.getY(i)) / .08);
    }
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  }
  const loopPoints = Array.from({ length: 24 }, (_, i) => {
    const angle = i * Math.PI * 2 / 24;
    return new THREE.Vector3(Math.cos(angle) * .013, Math.sin(angle) * .037, 0);
  });
  const loopCurve = new THREE.CatmullRomCurve3(loopPoints, true);
  const loopGeometry = new THREE.TubeGeometry(loopCurve, 24, .0023, 4, true);
  const loopUV = loopGeometry.attributes.uv;
  for (let i = 0; i < loopUV.count; i++) loopUV.setXY(i, loopUV.getX(i) * loopCurve.getLength() / .08,
    loopUV.getY(i) * Math.PI * 2 * .0023 / .08);
  const clipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.562, .58), new THREE.Vector3(0, 1.578, .63),
    new THREE.Vector3(0, 1.553, .658), new THREE.Vector3(0, 1.526, .668),
    new THREE.Vector3(0, 1.525, .654), new THREE.Vector3(0, 1.552, .633),
  ], true);
  const clipGeometry = new THREE.TubeGeometry(clipCurve, 20, .0028, 5, true);
  const wool = textileSurface('#ffffff', 'wool');
  const cream = textileSurface('#e4dbc7', 'wool');
  const bodies = new THREE.InstancedMesh(bodyGeometry, wool, 2);
  const cuffs = new THREE.InstancedMesh(cuffGeometry, cream, 2);
  const loops = new THREE.InstancedMesh(loopGeometry, cream, 2);
  const clips = new THREE.InstancedMesh(clipGeometry, iron, 2);
  bodies.name = 'stocking-wool-bodies'; cuffs.name = 'stocking-folded-cuffs';
  loops.name = 'stocking-wool-hanging-loops'; clips.name = 'stocking-mantel-clips';
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 2; i++) {
    const x = i === 0 ? -1.07 : 1.07;
    dummy.rotation.set(0, i === 0 ? 0 : Math.PI, 0);
    dummy.position.set(x, 1.45, .666); dummy.updateMatrix(); bodies.setMatrixAt(i, dummy.matrix);
    bodies.setColorAt(i, new THREE.Color(i === 0 ? '#7d3c3b' : '#4c6957'));
    dummy.rotation.set(0, 0, 0); dummy.position.set(x, 1.445, .666); dummy.updateMatrix(); cuffs.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, 1.532, .658); dummy.updateMatrix(); loops.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, 0, 0); dummy.updateMatrix(); clips.setMatrixAt(i, dummy.matrix);
  }
  for (const mesh of [bodies, cuffs, loops, clips]) {
    mesh.instanceMatrix.needsUpdate = true; mesh.receiveShadow = true;
    mesh.computeBoundingSphere(); root.add(mesh);
  }
  bodies.instanceColor!.needsUpdate = true;
  root.userData.addedRealtimeLights = 0;
  return root;
}
