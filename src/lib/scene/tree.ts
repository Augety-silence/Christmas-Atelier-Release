import * as THREE from 'three';
import { firGeometry, pineSprayTexture } from './foliage';
import { cylinderBetween, randomSource, surfaceTexture } from './materials';
import { THEMES, type ThemeId } from './types';
import { createNeedleGeometry } from './NeedleGeometry';

export interface FloatingOrnament {
  object: THREE.Object3D;
  home: THREE.Vector3;
  away: THREE.Vector3;
}
export function createTree(compact: boolean) {
  const root = new THREE.Group();
  const rand = randomSource();
  const dummy = new THREE.Object3D();
  const bark = surfaceTexture('bark');
  const barkMaterial = new THREE.MeshStandardMaterial({
    color: '#675648',
    map: bark,
    bumpMap: bark,
    bumpScale: 0.06,
    roughness: 0.98,
  });
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.17, 5.7, 32),
    barkMaterial,
  );
  trunk.position.y = 2.95;
  trunk.castShadow = true;
  root.add(trunk);
  const branchData: Array<{
    start: THREE.Vector3;
    end: THREE.Vector3;
    length: number;
    angle: number;
  }> = [];
  for (let tier = 0; tier < 21; tier++) {
    const y = 0.65 + tier * 0.245;
    const radius = 2.1 * (1 - tier / 23) ** 0.94;
    const count = Math.max(5, 13 - Math.floor(tier / 3));
    for (let j = 0; j < count; j++) {
      const angle = (j / count) * Math.PI * 2 + tier * 2.39996 + rand() * 0.18;
      const length = radius * (0.8 + rand() * 0.25);
      branchData.push({
        start: new THREE.Vector3(0, y, 0),
        end: new THREE.Vector3(
          Math.cos(angle) * length,
          y + 0.12 + rand() * 0.18,
          Math.sin(angle) * length,
        ),
        length,
        angle,
      });
    }
  }
  const branches = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.3, 1, 1, 64),
    barkMaterial,
    branchData.length,
  );
  branches.castShadow = true;
  for (let i = 0; i < branchData.length; i++) {
    cylinderBetween(branchData[i].start, branchData[i].end, 0.035, dummy);
    branches.setMatrixAt(i, dummy.matrix);
  }
  root.add(branches);
  const perBranch = compact ? 95 : 190;
  const needleCount = branchData.length * perBranch;
  const needles = new THREE.InstancedMesh(
    createNeedleGeometry(0.009),
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.88,
      metalness: 0.02,
    }),
    needleCount,
  );
  const frosted = new THREE.InstancedMesh(
    createNeedleGeometry(0.01),
    new THREE.MeshStandardMaterial({ color: '#eaf3e7', roughness: 0.94 }),
    Math.floor(needleCount / 9),
  );
  let frostIndex = 0;
  const color = new THREE.Color();
  for (let i = 0; i < needleCount; i++) {
    const branch = branchData[Math.floor(i / perBranch)];
    const t = 0.12 + rand() * 0.91;
    const side =
      (rand() - 0.5) *
      0.78 *
      Math.sin(t * Math.PI) *
      Math.min(branch.length, 1.3);
    dummy.position.lerpVectors(branch.start, branch.end, t);
    dummy.position.x += -Math.sin(branch.angle) * side;
    dummy.position.z += Math.cos(branch.angle) * side;
    dummy.position.y += (rand() - 0.38) * 0.19;
    const direction = new THREE.Vector3(
      Math.cos(branch.angle) * 0.6 - Math.sin(branch.angle) * Math.sign(side),
      0.3 + rand(),
      Math.sin(branch.angle) * 0.6 + Math.cos(branch.angle) * Math.sign(side),
    ).normalize();
    dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
    dummy.scale.set(1, 0.09 + rand() * 0.15, 1);
    dummy.updateMatrix();
    needles.setMatrixAt(i, dummy.matrix);
    color.setHSL(
      0.3 + rand() * 0.06,
      0.28 + rand() * 0.18,
      0.13 + rand() * 0.13,
    );
    needles.setColorAt(i, color);
    if (i % 9 === 0 && frostIndex < frosted.count) {
      dummy.position.y += 0.055;
      dummy.scale.y *= 0.8;
      dummy.updateMatrix();
      frosted.setMatrixAt(frostIndex++, dummy.matrix);
    }
  }
  root.add(needles, frosted);
  const foliage = new THREE.Mesh(
    firGeometry(5.8, 2.05, 24),
    new THREE.MeshStandardMaterial({
      map: pineSprayTexture(false),
      alphaTest: 0.35,
      side: THREE.DoubleSide,
      roughness: 0.88,
      color: '#d8e3c5',
    }),
  );
  foliage.castShadow = true;
  foliage.receiveShadow = true;
  root.add(foliage);
  const themeMaterials = Array.from(
    { length: 3 },
    (_, i) =>
      new THREE.MeshPhysicalMaterial({
        color: THEMES.classic.colors[i],
        metalness: i === 1 ? 0.85 : 0.28,
        roughness: i === 1 ? 0.22 : 0.15,
        clearcoat: 1,
        clearcoatRoughness: 0.12,
      }),
  );
  const goldMaterial = new THREE.MeshStandardMaterial({
    color: '#d4b779',
    metalness: 0.85,
    roughness: 0.24,
  });
  const ornamentGeometry = new THREE.SphereGeometry(1, 48, 32);
  const capGeometry = new THREE.CylinderGeometry(0.028, 0.031, 0.038, 32);
  const ringGeometry = new THREE.TorusGeometry(0.021, 0.004, 8, 32);
  const ornaments: FloatingOrnament[] = [];
  for (let i = 0; i < 95; i++) {
    const y = 0.85 + rand() * 4.65;
    const radius = ((5.8 - y) / 5.2) * 1.99;
    const angle = i * 2.39996;
    const group = new THREE.Group();
    const ball = new THREE.Mesh(ornamentGeometry, themeMaterials[i % 3]);
    const size = 0.075 + rand() * 0.075;
    ball.scale.setScalar(size);
    ball.castShadow = true;
    const cap = new THREE.Mesh(capGeometry, goldMaterial);
    cap.position.y = size + 0.009;
    const ring = new THREE.Mesh(ringGeometry, goldMaterial);
    ring.position.y = size + 0.047;
    group.add(ball, cap, ring);
    group.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    const home = group.position.clone();
    ornaments.push({
      object: group,
      home,
      away: new THREE.Vector3(
        Math.cos(angle) * (3 + rand() * 2),
        y + rand() * 2,
        Math.sin(angle) * (3 + rand() * 2),
      ),
    });
    root.add(group);
  }
  const wirePoints = Array.from({ length: 480 }, (_, i) => {
    const t = i / 479;
    const y = 0.72 + t * 4.97;
    const angle = t * Math.PI * 2 * 6.5;
    const radius = ((5.9 - y) / 5.2) * 2.02;
    return new THREE.Vector3(
      Math.cos(angle) * radius,
      y + Math.sin(angle * 2) * 0.055,
      Math.sin(angle) * radius,
    );
  });
  root.add(
    new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(wirePoints),
        480,
        0.009,
        12,
        false,
      ),
      goldMaterial,
    ),
  );
  const lightMaterial = new THREE.MeshStandardMaterial({
    color: '#fff1c7',
    emissive: '#ffe2a1',
    emissiveIntensity: 5,
    roughness: 0.3,
  });
  const bulbs = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.028, 24, 16),
    lightMaterial,
    240,
  );
  for (let i = 0; i < bulbs.count; i++) {
    dummy.position.copy(wirePoints[i * 2]);
    dummy.quaternion.identity();
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    bulbs.setMatrixAt(i, dummy.matrix);
  }
  root.add(bulbs);
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const angle = (i * Math.PI) / 5 + Math.PI / 2;
    const radius = i % 2 ? 0.18 : 0.4;
    if (i === 0)
      starShape.moveTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
    else starShape.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
  }
  starShape.closePath();
  const starMaterial = new THREE.MeshStandardMaterial({
    color: '#ffdf8e',
    metalness: 0.8,
    roughness: 0.18,
    emissive: '#ffcf65',
    emissiveIntensity: 1.6,
  });
  const star = new THREE.Mesh(
    new THREE.ExtrudeGeometry(starShape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.03,
      bevelSegments: 2,
    }),
    starMaterial,
  );
  star.position.y = 6.05;
  root.add(star);
  const warmLights: THREE.PointLight[] = [];
  for (let i = 0; i < 3; i++) {
    const light = new THREE.PointLight('#ffe2a1', 15, 5, 2);
    light.position.set(i === 0 ? 0 : i === 1 ? 1.1 : -1.1, 1.5 + i * 1.6, 0.7);
    root.add(light);
    warmLights.push(light);
  }
  function setTheme(theme: ThemeId) {
    for (let i = 0; i < 3; i++)
      themeMaterials[i].color.set(THEMES[theme].colors[i]);
    lightMaterial.emissive.set(THEMES[theme].light);
    for (const light of warmLights) light.color.set(THEMES[theme].light);
  }
  return {
    root,
    needles,
    frosted,
    branches,
    ornaments,
    bulbs,
    star,
    lightMaterial,
    warmLights,
    setTheme,
    needleCount,
    foliage,
    branchData,
  };
}
