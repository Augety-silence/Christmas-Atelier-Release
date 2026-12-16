import * as THREE from 'three';

export const DEFAULT_SMOKE_WISPS = Object.freeze({ textureSize: 128, seed: 0x51a0c3 });
const ownerKey = Symbol.for('christmas-atelier.smoke-wisps-candidate.owner');
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const smooth = (value: number) => { const q = clamp(value); return q * q * (3 - 2 * q); };

export interface SmokeWispTextureOptions { textureSize?: number; seed?: number }
export interface SmokeWispTextureData { data: Uint8Array; width: number; height: number; seed: number }
export interface SmokeWispWorld {
  chalet: { root: THREE.Group };
  update: (time: number) => void;
  seek: (time: number) => void;
}

/** 固定格点值噪声；不使用随机时钟、DOM画布或逐帧纹理绘制。 */
function lattice(x: number, y: number, seed: number) {
  let n = Math.imul(x, 0x1f123bb5) ^ Math.imul(y, 0x5f356495) ^ seed;
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return ((n ^ (n >>> 16)) >>> 0) / 0xffffffff;
}

function noise(x: number, y: number, seed: number) {
  const ix = Math.floor(x), iy = Math.floor(y), tx = smooth(x - ix), ty = smooth(y - iy);
  const a = lattice(ix, iy, seed), b = lattice(ix + 1, iy, seed);
  const c = lattice(ix, iy + 1, seed), d = lattice(ix + 1, iy + 1, seed);
  return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
}

/** 一次生成白色RGBA与软烟alpha；低频团块相互重叠，细噪声只调制内部密度。 */
export function createSmokeWispTextureData(options: SmokeWispTextureOptions = {}): SmokeWispTextureData {
  const size = options.textureSize ?? DEFAULT_SMOKE_WISPS.textureSize;
  const seed = options.seed ?? DEFAULT_SMOKE_WISPS.seed;
  if (!Number.isInteger(size) || size < 64 || size > 256 || (size & (size - 1)) !== 0 ||
      !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new Error('柔烟纹理要求64至256的二次幂尺寸和无符号32位种子。');
  const data = new Uint8Array(size * size * 4);
  const lobes = Array.from({ length: 6 }, (_, i) => ({
    x: (lattice(i, 7, seed) - .5) * .25,
    y: -.60 + i * .24,
    sx: .24 + lattice(i, 11, seed) * .09,
    sy: .21 + lattice(i, 19, seed) * .07,
    weight: .73 + lattice(i, 23, seed) * .30,
  }));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / (size - 1) * 2 - 1, v = y / (size - 1) * 2 - 1;
    const low = noise(u * 2.8 + 4.3, v * 3.1 + 5.7, seed);
    const middle = noise(u * 6.4 + 9.1, v * 7.2 + 3.2, seed ^ 0x9347);
    const fine = noise(u * 15.7 + 5.6, v * 17.3 + 8.2, seed ^ 0x6371);
    const warpedU = u + (low - .5) * .13 + .045 * Math.sin(v * 7.1 + .7);
    let body = 0;
    for (const lobe of lobes) {
      const dx = (warpedU - lobe.x) / lobe.sx, dy = (v - lobe.y) / lobe.sy;
      body += lobe.weight * Math.exp(-.5 * (dx * dx + dy * dy));
    }
    const radius = Math.hypot(u / .96, v / .99);
    const edge = 1 - smooth((radius - .64) / .36);
    const alpha = clamp(edge * (1 - Math.exp(-body)) * (.62 + .38 * low) * (.86 + .14 * middle) * (.91 + .09 * fine));
    const i = (y * size + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = 255;
    data[i + 3] = Math.round(alpha * 255);
  }
  return { data, width: size, height: size, seed };
}

export function createSmokeWispTexture(options: SmokeWispTextureOptions = {}) {
  const source = createSmokeWispTextureData(options);
  const texture = new THREE.DataTexture(source.data, source.width, source.height, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.name = 'candidate-static-soft-smoke-wisps';
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.premultiplyAlpha = false;
  texture.flipY = false;
  texture.needsUpdate = true;
  texture.userData.smokeWispsCandidate = { seed: source.seed, size: source.width, static: true };
  return texture;
}

/** 只描述烟团形态；绝对时间求值，不积累上帧scale或旋转。原周期及基础scale保持。 */
export function sampleSmokeWispShape(time: number, index: number) {
  if (!Number.isFinite(time) || time < 0 || !Number.isInteger(index) || index < 0 || index >= 9)
    throw new Error('柔烟形态要求有限非负时间和原九团索引。');
  const phase = (time * .15 + index / 9) % 1;
  const ageWeight = smooth(phase), envelope = Math.sin(Math.PI * phase);
  const widthFactor = .64 + .15 * ageWeight + .025 * envelope * Math.sin(index * 1.71 + phase * 4.2);
  const heightFactor = 1.32 + .12 * ageWeight + .035 * envelope * Math.sin(index * 1.13 + phase * 3.1 + .4);
  const scale = .28 + phase * .9;
  return { phase, scaleX: scale * widthFactor, scaleY: scale * heightFactor, scaleZ: scale,
    rotationOffset: .09 * envelope * Math.sin(index * 1.57 + phase * 2.3), widthFactor, heightFactor };
}

/** 当前生产world作为基线；每个原入口只调用一次，之后仅改九Sprite的map/scale/rotation。 */
export function installSmokeWispsCandidate(world: SmokeWispWorld, options: SmokeWispTextureOptions = {}) {
  const smoke = world?.chalet?.root.getObjectByName('chalet-chimney-smoke');
  const puffs = smoke?.children as THREE.Sprite[] | undefined;
  const worldOwner = world as SmokeWispWorld & { [ownerKey]?: object };
  const smokeOwner = smoke as (THREE.Object3D & { [ownerKey]?: object }) | undefined;
  if (!smoke || !puffs || puffs.length !== 9 || puffs.some(puff => !puff.isSprite || !puff.material?.isSpriteMaterial ||
      !puff.material.map || !Number.isFinite(puff.material.rotation)) || new Set(puffs.map(puff => puff.material)).size !== 9 ||
      typeof world.update !== 'function' || typeof world.seek !== 'function')
    throw new Error('柔烟候选需要当前world原九个Sprite、九个独立SpriteMaterial和已有map。');
  if (worldOwner[ownerKey] || smokeOwner?.[ownerKey]) throw new Error('柔烟候选已有接管，必须先释放。');
  const originals = { update: world.update, seek: world.seek };
  const descriptors = { update: Object.getOwnPropertyDescriptor(world, 'update'), seek: Object.getOwnPropertyDescriptor(world, 'seek') };
  const before = puffs.map(puff => ({ puff, material: puff.material, map: puff.material.map,
    scale: puff.scale.clone(), rotation: puff.material.rotation }));
  const texture = createSmokeWispTexture(options), owner = {};
  let disposed = false, depth = 0, applicationCount = 0;
  let last: Array<{ scale: THREE.Vector3; rotation: number }> | undefined;
  let disposal: { restored: boolean; textureDisposed: boolean; conflicts: string[] } | undefined;
  const apply = (time: number) => {
    if (disposed) throw new Error('柔烟候选已释放。');
    if (!Number.isFinite(time) || time < 0) throw new Error('柔烟候选要求有限非负时间。');
    if (smoke.children.length !== 9 || before.some((item, i) => smoke.children[i] !== item.puff ||
        item.puff.material !== item.material || item.material.map !== texture))
      throw new Error('柔烟候选的Sprite/材质/纹理所有权已经改变。');
    const shapes = before.map((_, i) => sampleSmokeWispShape(time, i));
    before.forEach((item, i) => {
      const shape = shapes[i];
      item.puff.scale.set(shape.scaleX, shape.scaleY, shape.scaleZ);
      item.material.rotation = item.rotation + shape.rotationOffset;
    });
    last = before.map(item => ({ scale: item.puff.scale.clone(), rotation: item.material.rotation }));
    applicationCount++;
  };
  const wrap = (original: (time: number) => void) => function (this: SmokeWispWorld, time: number) {
    if (disposed) { original.call(this, time); return; }
    if (!Number.isFinite(time) || time < 0) throw new Error('柔烟候选要求有限非负时间。');
    depth++;
    let completed = false;
    try { original.call(this, time); completed = true; }
    finally { depth--; }
    // 某些world.update借用公开seek时只在外层应用；不再次更新world/chalet/礼盒。
    if (completed && depth === 0) apply(time);
  };
  const update = wrap(originals.update), seek = wrap(originals.seek);
  const dispose = () => {
    if (disposed) return disposal!;
    disposed = true;
    const conflicts: string[] = [];
    const restore = (name: string, action: () => void) => { try { action(); } catch (error) { conflicts.push(`${name}: ${String(error)}`); } };
    for (const key of ['update', 'seek'] as const) restore(key, () => {
      if (world[key] !== (key === 'update' ? update : seek) && world[key] !== originals[key]) { conflicts.push(`external-${key}`); return; }
      const descriptor = descriptors[key];
      if (descriptor) Object.defineProperty(world, key, descriptor); else delete (world as Partial<SmokeWispWorld>)[key];
    });
    before.forEach((item, i) => {
      restore(`map-${i}`, () => { if (item.material.map === texture) item.material.map = item.map; else if (item.material.map !== item.map) conflicts.push(`external-map-${i}`); });
      restore(`shape-${i}`, () => {
        if (last && item.puff.scale.equals(last[i].scale)) item.puff.scale.copy(item.scale);
        else if (last && !item.puff.scale.equals(item.scale)) conflicts.push(`external-scale-${i}`);
        if (!last || item.material.rotation === last[i].rotation) item.material.rotation = item.rotation;
        else if (item.material.rotation !== item.rotation) conflicts.push(`external-rotation-${i}`);
      });
    });
    restore('world-owner', () => { if (worldOwner[ownerKey] === owner) delete worldOwner[ownerKey]; });
    restore('smoke-owner', () => { if (smokeOwner?.[ownerKey] === owner) delete smokeOwner[ownerKey]; });
    let textureDisposed = false;
    restore('texture', () => { texture.dispose(); textureDisposed = true; });
    disposal = { restored: conflicts.length === 0, textureDisposed, conflicts };
    return disposal;
  };
  try {
    Object.defineProperty(worldOwner, ownerKey, { value: owner, configurable: true });
    Object.defineProperty(smokeOwner, ownerKey, { value: owner, configurable: true });
    world.update = update; world.seek = seek;
    before.forEach(item => { item.material.map = texture; });
  } catch (error) { dispose(); throw error; }
  return {
    texture, apply, dispose,
    stats() { return { spriteCount: 9, materialCount: 9, sharedTextureCount: 1, applicationCount, disposed,
      textureSize: texture.image.width, textureVersion: texture.version, textureBytes: texture.image.data.byteLength,
      cpuMipmapBytes: 0, estimatedGpuMipBytes: (4 * texture.image.width * texture.image.width * 4 - 4) / 3,
      addedSprites: 0, addedMaterials: 0, addedDraws: 0, shaderHooks: 0 }; },
  };
}
