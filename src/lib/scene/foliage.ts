import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { randomSource } from './materials';
import { drawFrostedPineSpray, drawOriginalFrostedPineSpray } from './exterior/FrostedPineSpray';

const pineTextures = new Map<boolean, THREE.CanvasTexture>();

export function pineSprayTexture(frosted = false) {
  const cached = pineTextures.get(frosted);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法绘制松枝素材');
  let frostAudit: ReturnType<typeof drawFrostedPineSpray> | undefined;
  if (frosted) frostAudit = drawFrostedPineSpray(ctx);
  else {
  const rand = randomSource(3409);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#594c35';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(30, 256);
  ctx.quadraticCurveTo(490, 246, 1000, 256);
  ctx.stroke();
  for (let branch = 0; branch < 29; branch++) {
    const x = 35 + branch * 32;
    const width = Math.sin((branch / 31) * Math.PI) * 180 + 18;
    for (const side of [-1, 1]) {
      const endX = Math.min(x + 100, 1007);
      const endY = 256 + side * width;
      ctx.strokeStyle = '#597058';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, 256);
      ctx.lineTo(endX, endY);
      ctx.stroke();
      for (let leaf = 0; leaf < 23; leaf++) {
        const t = leaf / 23;
        const nx = x + (endX - x) * t;
        const ny = 256 + (endY - 256) * t;
        const length = 20 + rand() * 28;
        ctx.lineWidth = 1.1 + rand() * 1.1;
        ctx.strokeStyle =
          frosted && rand() > 0.63
            ? `rgba(224,237,229,${0.75 + rand() * 0.25})`
            : `rgb(${25 + rand() * 24},${55 + rand() * 40},${35 + rand() * 26})`;
        for (const flip of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(nx, ny);
          ctx.lineTo(nx + length * 0.65, ny + side * flip * length * 0.65);
          ctx.stroke();
        }
      }
    }
  }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = frosted ? 'landscape-frosted-pine-spray' : 'tree-natural-pine-spray';
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  if (frosted) {
    const state = { variant: 'candidate', audit: frostAudit,
      paint: (variant: 'original' | 'candidate') => {
        if (variant !== 'original' && variant !== 'candidate') throw new Error('未知霜松A/B分支');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        state.audit = variant === 'candidate' ? drawFrostedPineSpray(ctx) : undefined;
        if (variant === 'original') drawOriginalFrostedPineSpray(ctx);
        state.variant = variant;
        texture.needsUpdate = true;
      } };
    texture.userData.frostedPineSpray = state;
  }
  pineTextures.set(frosted, texture);
  return texture;
}

export function firGeometry(height = 6, radius = 2, tiers = 14) {
  const rand = randomSource(904);
  const cards: THREE.BufferGeometry[] = [];
  const plane = new THREE.PlaneGeometry(1, 1);
  const dummy = new THREE.Object3D();
  for (let level = 0; level < tiers; level++) {
    const y = 0.5 + (level / tiers) * (height - 0.7);
    const r = radius * (1 - level / (tiers + 1)) ** 0.92;
    const distant = tiers <= 16;
    const count = distant
      ? Math.max(4, 8 - Math.floor(level / 4))
      : Math.max(5, 12 - Math.floor(level / 4));
    for (let branch = 0; branch < count; branch++) {
      const angle =
        (branch / count) * Math.PI * 2 + level * 2.3999 + (rand() - 0.5) * 0.16;
      const length = r * (0.84 + rand() * 0.2);
      for (let cross = 0; cross < (distant ? 2 : 3); cross++) {
        dummy.position.set(
          Math.cos(angle) * length * 0.53,
          y + 0.06 + (rand() - 0.5) * 0.16,
          Math.sin(angle) * length * 0.53,
        );
        dummy.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -angle);
        dummy.quaternion.multiply(
          new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(1, 0, 0),
            (cross * Math.PI) / (distant ? 2 : 3),
          ),
        );
        dummy.quaternion.multiply(
          new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(0, 0, 1),
            -0.06 + rand() * 0.16,
          ),
        );
        dummy.scale.set(length * 1.16, Math.max(0.13, length * 0.54), 1);
        dummy.updateMatrix();
        cards.push(plane.clone().applyMatrix4(dummy.matrix));
      }
    }
  }
  const geometry = mergeGeometries(cards);
  for (const card of cards) card.dispose();
  plane.dispose();
  if (!geometry) throw new Error('松林模型合并失败');
  return geometry;
}

export function firMaterial() {
  return new THREE.MeshStandardMaterial({
    map: pineSprayTexture(true),
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    roughness: 0.92,
    color: '#a8c4ab',
  });
}
