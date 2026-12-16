import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { randomSource } from '../materials';

function frostTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 768; canvas.height = 576;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('窗霜纹理生成失败');
  const rand = randomSource(2501);
  const w = 384, h = 288;
  for (let row = 0; row < 2; row++) for (let col = 0; col < 2; col++) {
    const ox = col * w, oy = row * h;
    c.save(); c.beginPath(); c.rect(ox, oy, w, h); c.clip();
    // Clear central panes; frost gathers along the cold frame, especially below.
    for (const [x0, y0, x1, y1, depth] of [
      [ox, oy, ox + 27, oy, 1], [ox + w, oy, ox + w - 27, oy, 1],
      [ox, oy, ox, oy + 20, .7], [ox, oy + h, ox, oy + h - 52, 1],
    ]) {
      const gradient = c.createLinearGradient(x0, y0, x1, y1);
      gradient.addColorStop(0, `rgba(197,220,225,${.38 * depth})`);
      gradient.addColorStop(.45, `rgba(187,211,222,${.12 * depth})`);
      gradient.addColorStop(1, 'rgba(187,211,222,0)');
      c.fillStyle = gradient; c.fillRect(ox, oy, w, h);
    }
    // Short feathering crystals grow inward, never a flat white perimeter.
    for (let i = 0; i < 90; i++) {
      const side = i % 4, length = 9 + rand() * (side === 3 ? 43 : 24);
      const x = side < 2 ? ox + (side ? w : 0) : ox + rand() * w;
      const y = side < 2 ? oy + rand() * h : oy + (side === 3 ? h : 0);
      const angle = (side === 0 ? 0 : side === 1 ? Math.PI : side === 2 ? Math.PI / 2 : -Math.PI / 2) + (rand() - .5) * .75;
      const dx = Math.cos(angle), dy = Math.sin(angle);
      c.strokeStyle = `rgba(221,238,240,${.12 + rand() * .27})`; c.lineWidth = .55 + rand() * .45;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + dx * length, y + dy * length);
      for (let branch = 1; branch < 7; branch++) {
        const t = branch / 8, bx = x + dx * length * t, by = y + dy * length * t;
        for (const sign of [-1, 1]) {
          const a = angle + sign * .78, reach = length * (1 - t) * .29;
          c.moveTo(bx, by); c.lineTo(bx + Math.cos(a) * reach, by + Math.sin(a) * reach);
        }
      }
      c.stroke();
    }
    // Sparse condensation beads carry a dark underside and a tiny highlight.
    for (let i = 0; i < 44; i++) {
      const x = ox + 8 + rand() * (w - 16), y = oy + h * (.58 + rand() * .39);
      const r = .7 + rand() * 1.4;
      c.fillStyle = 'rgba(34,59,70,.16)'; c.beginPath(); c.ellipse(x, y + .8, r, r * 1.25, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgba(217,235,239,.45)'; c.lineWidth = .7;
      c.beginPath(); c.arc(x - .15, y - .25, r * .68, Math.PI, Math.PI * 1.8); c.stroke();
    }
    c.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'four-pane-frost-and-condensation';
  texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
  return texture;
}

export function addWinterWindowDetails(window: THREE.Group) {
  const root = new THREE.Group(); root.name = 'winter-window-details';
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(2.45, 1.95),
    new THREE.MeshPhysicalMaterial({ name: 'winter-window-glazing',
      color: '#bcced7', transparent: true, opacity: .055, roughness: .18,
      clearcoat: 1, clearcoatRoughness: .16, depthWrite: false }));
  glass.name = 'winter-window-thin-glass'; glass.position.z = .018; root.add(glass);
  const frost = new THREE.Mesh(new THREE.PlaneGeometry(2.45, 1.95),
    new THREE.MeshPhysicalMaterial({ name: 'winter-window-frost',
      color: '#e2edef', map: frostTexture(), transparent: true, opacity: .82,
      roughness: .5, clearcoat: .35, clearcoatRoughness: .25,
      emissive: '#859ca7', emissiveIntensity: .08, depthWrite: false }));
  frost.name = 'winter-window-frost-and-beads'; frost.position.z = .025; root.add(frost);
  const parts: THREE.BufferGeometry[] = [];
  parts.push(new RoundedBoxGeometry(.037, .12, .014, 2, .004).translate(.026, -.055, .109));
  parts.push(new RoundedBoxGeometry(.12, .022, .020, 2, .006).translate(.068, -.052, .132));
  const pivot = new THREE.SphereGeometry(.015, 12, 8);
  parts.push(pivot.toNonIndexed().scale(1, 1, .72).translate(.014, -.052, .126)); pivot.dispose();
  const joined = mergeGeometries(parts, false); parts.forEach(part => part.dispose());
  if (!joined) throw new Error('窗扣几何合并失败');
  const latch = new THREE.Mesh(joined, new THREE.MeshStandardMaterial({
    name: 'winter-window-aged-brass', color: '#b79458', metalness: .72, roughness: .32 }));
  latch.name = 'winter-window-brass-latch'; latch.castShadow = latch.receiveShadow = true; root.add(latch);
  const screws = new THREE.Group(); screws.name = 'winter-window-latch-screws';
  const screwMaterial = new THREE.MeshStandardMaterial({color:'#796b4c',metalness:.6,roughness:.4});
  const screwGeometry = new THREE.CylinderGeometry(.003, .003, .002, 10);
  for (const y of [-.10, -.01]) {
    const screw = new THREE.Mesh(screwGeometry, screwMaterial);
    screw.rotation.x = Math.PI / 2; screw.position.set(.026,y,.118); screws.add(screw);
  }
  root.add(screws); window.add(root);
  root.userData = { panes: 4, frostTextureSize: [768, 576], clearPaneCentres: true,
    newTextures: 1, newLights: 0, newDraws: 5, walkObstacle: false };
  return root;
}
