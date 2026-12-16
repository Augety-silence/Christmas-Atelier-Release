import * as THREE from 'three';

/** 两侧共用的门框、铰链与门扇；所有尺寸以门槛为原点。 */
export function createCabinDoor(
  wood: THREE.Material,
  trim: THREE.Material,
  direction = -1,
) {
  const root = new THREE.Group();
  root.name = 'cabin-door';
  root.userData.door = true;
  const brass = new THREE.MeshStandardMaterial({
    color: '#b99b62',
    metalness: 0.75,
    roughness: 0.32,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: '#f5d6a1',
    emissive: '#ffc077',
    emissiveIntensity: 0.4,
    roughness: 0.3,
  });
  const box = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    m: THREE.Material,
    parent = root,
  ) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    parent.add(o);
    return o;
  };
  for (const x of [-0.58, 0.58]) box(0.1, 2.42, 0.23, x, 1.21, 0, trim);
  box(1.26, 0.11, 0.23, 0, 2.42, 0, trim);
  box(1.18, 0.055, 0.3, 0, 0.025, 0, brass);
  // 固定的透明拾取面让门扇旋开后，门洞仍能稳定悬停与点击。
  const hit = box(
    1.16,
    2.38,
    0.015,
    0,
    1.22,
    0.14,
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );
  hit.castShadow = hit.receiveShadow = false;
  const leaf = new THREE.Group();
  leaf.name = 'door-leaf';
  leaf.position.set(-0.51, 0.06, 0);
  root.add(leaf);
  // 玻璃周围的实木分段，避免把玻璃叠在一整块不透明门板上。
  box(1.02, 1.28, 0.085, 0.51, 0.64, 0, wood, leaf);
  box(1.02, 0.3, 0.085, 0.51, 2.07, 0, wood, leaf);
  for (const x of [0.125, 0.895]) box(0.25, 0.64, 0.085, x, 1.6, 0, wood, leaf);
  box(0.52, 0.64, 0.03, 0.51, 1.6, 0, glass, leaf);
  for (const z of [-0.048, 0.048]) {
    for (const x of [0.235, 0.785])
      box(0.035, 0.7, 0.025, x, 1.6, z, trim, leaf);
    for (const y of [1.265, 1.935])
      box(0.58, 0.035, 0.025, 0.51, y, z, trim, leaf);
    box(0.8, 0.69, 0.028, 0.51, 0.59, z, trim, leaf);
    box(0.73, 0.62, 0.035, 0.51, 0.59, z * 1.2, wood, leaf);
    box(0.05, 0.18, 0.02, 0.87, 1, z * 1.4, brass, leaf);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.037, 24, 16), brass);
    knob.position.set(0.87, 1, z * 2.3);
    leaf.add(knob);
  }
  for (const y of [0.28, 1.1, 1.95]) {
    const hinge = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.11, 32),
      brass,
    );
    hinge.position.set(-0.01, y, 0.055);
    leaf.add(hinge);
  }
  const spill = new THREE.Mesh(
    new THREE.PlaneGeometry(1.7, 2.8),
    new THREE.MeshBasicMaterial({
      color: '#ffc477',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );
  spill.rotation.x = -Math.PI / 2;
  spill.position.set(0.22, 0.04, 1.05);
  root.add(spill);
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = 64;
  glowCanvas.height = 128;
  const glowContext = glowCanvas.getContext('2d');
  if (!glowContext) throw new Error('门洞光晕生成失败');
  const gradient = glowContext.createRadialGradient(32, 64, 8, 32, 64, 72);
  gradient.addColorStop(0, '#fff4d8');
  gradient.addColorStop(0.55, '#ffe4ab');
  gradient.addColorStop(1, '#eab77c');
  glowContext.fillStyle = gradient;
  glowContext.fillRect(0, 0, 64, 128);
  const glowMap = new THREE.CanvasTexture(glowCanvas);
  glowMap.colorSpace = THREE.SRGBColorSpace;
  const portal = new THREE.Mesh(
    new THREE.PlaneGeometry(1.075, 2.34),
    new THREE.MeshBasicMaterial({
      map: glowMap,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  );
  portal.name = 'warm-doorway';
  portal.position.set(0, 1.23, -0.11);
  root.add(portal);
  const light = new THREE.PointLight('#ffbe76', 0, 4, 2);
  light.position.set(0.3, 1.25, 0.24);
  root.add(light);
  let target = 0;
  let openness = 0;
  return {
    root,
    leaf,
    setOpen(value: number) {
      target = THREE.MathUtils.clamp(value, 0, 1);
    },
    get openness() {
      return openness;
    },
    update(dt: number, reduced = false) {
      openness = reduced
        ? target
        : THREE.MathUtils.damp(
            openness,
            target,
            target > openness ? 3.2 : 5,
            dt,
          );
      leaf.rotation.y = openness * 1.38 * direction;
      light.intensity = openness * 5;
      portal.material.opacity = THREE.MathUtils.smoothstep(openness, 0, 0.38);
      spill.material.opacity = openness * 0.14;
    },
  };
}
