import type { WalkBounds, WalkObstacle } from './WalkControls';
import type { FocusBounds } from './ExhibitFocus';

const DEFAULT_BOUNDS = { minX: -3.92, maxX: 3.92, minZ: -3.27, maxZ: 4.12 };

/** 对照候选：保留canWalkAt数值判定，仅用for替代每点some闭包。 */
export function canWalkAtFor(x: number, z: number, inside: boolean,
  obstacles: WalkObstacle[], bounds?: WalkBounds) {
  const limit = bounds || DEFAULT_BOUNDS;
  if (inside && (x < limit.minX || x > limit.maxX || z < limit.minZ || z > limit.maxZ)) return false;
  if (!inside && (Math.abs(x) > 22 || z < -23 || z > 25)) return false;
  for (let i = 0, length = obstacles.length; i < length; i++) {
    if (!(i in obstacles)) continue;
    const b = obstacles[i];
    if (x > b.minX - .2 && x < b.maxX + .2 && z > b.minZ - .2 && z < b.maxZ + .2) return false;
  }
  return true;
}

/**
 * 纯数值障碍候选：一次障碍循环检查中心与四个一厘米侧点。
 * 保留原x±.01与b.minX-.2等操作，十字没有扩为矩形；不缓存格点或障碍范围。
 * 输入为实际WalkObstacle数值对象，不承诺getter/proxy副作用的求值次序。
 */
export function createFocusWalkPredicate(inside: boolean, obstacles: WalkObstacle[],
  focusBounds: FocusBounds, walkBounds?: WalkBounds) {
  const limit = walkBounds || DEFAULT_BOUNDS;
  return (x: number, z: number) => {
    if (!(x >= focusBounds.minX && x <= focusBounds.maxX && z >= focusBounds.minZ && z <= focusBounds.maxZ)) return false;
    const xm = x - .01, xp = x + .01, zm = z - .01, zp = z + .01;
    // 极值点包含其间的中心；仍对原侧点与原边界作比较。
    if (inside && (xm < limit.minX || xp > limit.maxX || zm < limit.minZ || zp > limit.maxZ)) return false;
    if (!inside && (Math.abs(xm) > 22 || Math.abs(xp) > 22 || zm < -23 || zp > 25)) return false;
    for (let i = 0, length = obstacles.length; i < length; i++) {
      if (!(i in obstacles)) continue;
      const b = obstacles[i], minX = b.minX - .2, maxX = b.maxX + .2,
        minZ = b.minZ - .2, maxZ = b.maxZ + .2;
      const centerX = x > minX && x < maxX, centerZ = z > minZ && z < maxZ;
      if ((centerZ && (centerX || (xm > minX && xm < maxX) || (xp > minX && xp < maxX))) ||
        (centerX && ((zm > minZ && zm < maxZ) || (zp > minZ && zp < maxZ)))) return false;
    }
    return true;
  };
}
