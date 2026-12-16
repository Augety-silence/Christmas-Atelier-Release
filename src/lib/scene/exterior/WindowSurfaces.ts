import * as THREE from 'three';

let windowSurface: THREE.MeshStandardMaterial | undefined;

/** 一张静态光色图表现窗后的薄帘与不同区域亮度，避免纯色发白。 */
export function createExteriorWindowSurface() {
  if (windowSurface) return windowSurface;
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('木屋窗光纹理生成失败');
  const glow = ctx.createRadialGradient(56, 118, 7, 64, 94, 122);
  glow.addColorStop(0, '#efca92');
  glow.addColorStop(0.45, '#dcb178');
  glow.addColorStop(1, '#9c7853');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, 128, 192);
  for (let x = 0; x < 128; x += 8) {
    ctx.fillStyle = `rgba(89,61,39,${x < 24 || x > 104 ? 0.13 : 0.035})`;
    ctx.fillRect(x, 0, 2, 192);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.name = 'exterior-curtain-window-light';
  map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshStandardMaterial({
    name: 'exterior-warm-window', map, emissiveMap: map,
    color: '#e4c49b', emissive: '#d3934e', emissiveIntensity: 0.3,
    roughness: 0.68, metalness: 0, envMapIntensity: 0.28,
  });
  windowSurface = material;
  return windowSurface;
}

/** 只替换外部木屋的门窗；室内共用门模型和灯光保持原状态。 */
export function softenExteriorDoorWindow(leaf: THREE.Group, windowMaterial: THREE.MeshStandardMaterial) {
  leaf.children.forEach(object => {
    if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.MeshStandardMaterial)) return;
    const material = object.material;
    if (material.emissiveIntensity <= 0 || material.emissive.getHex() === 0) return;
    const softened = windowMaterial.clone();
    softened.name = 'exterior-door-warm-window';
    softened.emissiveIntensity = 0.24;
    object.material = softened;
    material.dispose();
  });
}
