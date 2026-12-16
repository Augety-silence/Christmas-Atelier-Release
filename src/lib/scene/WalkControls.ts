import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export interface WalkBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface WalkObstacle {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export function canWalkAt(
  x: number,
  z: number,
  inside: boolean,
  obstacles: WalkObstacle[],
  bounds?: WalkBounds,
) {
  const radius = 0.2;
  const limit = bounds || { minX: -3.92, maxX: 3.92, minZ: -3.27, maxZ: 4.12 };
  if (
    inside &&
    (x < limit.minX || x > limit.maxX || z < limit.minZ || z > limit.maxZ)
  )
    return false;
  if (!inside && (Math.abs(x) > 22 || z < -23 || z > 25)) return false;
  return !obstacles.some(
    b =>
      x > b.minX - radius &&
      x < b.maxX + radius &&
      z > b.minZ - radius &&
      z < b.maxZ + radius,
  );
}

export function walkDelta(
  forward: THREE.Vector3,
  horizontal: number,
  vertical: number,
  distance: number,
  followPitch = false,
) {
  const direction = new THREE.Vector3(forward.x, 0, forward.z);
  if (direction.lengthSq() < 0.001) direction.set(0, 0, -1);
  direction.normalize();
  const right = new THREE.Vector3(-direction.z, 0, direction.x);
  if (followPitch) direction.copy(forward).normalize();
  return direction
    .multiplyScalar(vertical)
    .addScaledVector(right, horizontal)
    .normalize()
    .multiplyScalar(distance);
}

/** 沿视线升降；从高预设起步时允许逐步返回范围，避免第一步跳落。 */
export function boundedWalkHeight(current: number, delta: number, min: number, max: number) {
  if (current > max) return Math.min(current, Math.max(max, current + delta));
  if (current < min) return Math.max(current, Math.min(min, current + delta));
  return THREE.MathUtils.clamp(current + delta, min, max);
}

/** 与自动靠近一致的一厘米边缘余量，手动走到墙边后仍可继续交互。 */
export function canWalkSafelyAt(
  x: number,
  z: number,
  inside: boolean,
  obstacles: WalkObstacle[],
  bounds?: WalkBounds,
) {
  const safe = (px: number, pz: number) =>
    canWalkAt(px, pz, inside, obstacles, bounds);
  return (
    safe(x, z) &&
    (!inside ||
      (safe(x - 0.01, z) &&
        safe(x + 0.01, z) &&
        safe(x, z - 0.01) &&
        safe(x, z + 0.01)))
  );
}

export class WalkControls {
  private keys = new Set<string>();
  private virtualKeys = new Set<'forward' | 'backward'>();
  private active = false;
  private forward = new THREE.Vector3();
  private obstacles: WalkObstacle[] = [];
  private roomBounds?: WalkBounds;
  private interiorObstacles: WalkObstacle[] = [
    { minX: -3.95, maxX: -1.2, minZ: -3.3, maxZ: -2.18 },
    { minX: 0.95, maxX: 4.02, minZ: -1.66, maxZ: -0.1 },
    { minX: -0.72, maxX: 1.22, minZ: 0.44, maxZ: 1.56 },
    { minX: -3.62, maxX: -2.78, minZ: 1.48, maxZ: 2.32 },
  ];
  private exteriorObstacles: WalkObstacle[] = [
    { minX: -2.1, maxX: 2.1, minZ: -1.9, maxZ: 2.15 },
    { minX: 2.35, maxX: 8.95, minZ: -8.0, maxZ: -2.2 },
  ];
  private originalExteriorObstacles = this.exteriorObstacles;
  constructor(
    private camera: THREE.PerspectiveCamera,
    private controls: OrbitControls,
    private inside: () => boolean,
    private blocked: () => boolean,
    private onNavigate: () => void = () => {},
    private heightBounds?: () => readonly [number, number],
  ) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.clear);
    document.addEventListener('visibilitychange', this.clear);
  }
  private unavailable() {
    const focus = document.activeElement;
    return (
      document.hidden ||
      this.blocked() ||
      !!document.querySelector('dialog[open]') ||
      (!!focus &&
        focus.matches('input, textarea, select, [contenteditable="true"]'))
    );
  }
  private onKeyDown = (event: KeyboardEvent) => {
    if (
      !['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(event.code) ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
    )
      return;
    if (this.unavailable()) {
      this.clear();
      return;
    }
    event.preventDefault();
    this.keys.add(event.code);
  };
  private onKeyUp = (event: KeyboardEvent) => {
    this.keys.delete(event.code);
  };
  /** 触屏按住行走复用键盘的方向、速度和碰撞，不替换实体按键。 */
  setIntent(direction: 'forward' | 'backward', pressed: boolean) {
    if (!pressed) {
      this.virtualKeys.delete(direction);
      return;
    }
    if (this.unavailable()) {
      this.clear();
      return;
    }
    this.virtualKeys.add(direction);
  }
  clear = () => {
    this.keys.clear();
    this.virtualKeys.clear();
    this.active = false;
  };
  /** 保留原树与木屋障碍，幂等注册宏观世界的分段实体边界。 */
  setExteriorObstacles(additional: readonly WalkObstacle[]) {
    this.exteriorObstacles = [...this.originalExteriorObstacles, ...additional.map(box => ({ ...box }))];
  }
  setInteriorObstacles(root: THREE.Object3D, bounds?: WalkBounds) {
    this.roomBounds = bounds;
    root.updateWorldMatrix(true, true);
    const additional: WalkObstacle[] = [];
    root.traverse(object => {
      if (!object.userData.walkObstacle) return;
      const box = new THREE.Box3().setFromObject(object);
      if (!box.isEmpty())
        additional.push({
          minX: box.min.x,
          maxX: box.max.x,
          minZ: box.min.z,
          maxZ: box.max.z,
        });
    });
    this.obstacles = additional;
  }
  canWalk(x: number, z: number) {
    const indoor = this.inside();
    const blockers = indoor
      ? this.roomBounds
        ? this.obstacles
        : [...this.interiorObstacles, ...this.obstacles]
      : this.exteriorObstacles;
    return canWalkSafelyAt(x, z, indoor, blockers, this.roomBounds);
  }
  update(dt: number) {
    if (this.unavailable()) {
      this.clear();
      return false;
    }
    const horizontal =
      Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA'));
    const vertical =
      Number(this.keys.has('KeyW') || this.virtualKeys.has('forward')) -
      Number(this.keys.has('KeyS') || this.virtualKeys.has('backward'));
    if (!horizontal && !vertical) {
      this.active = false;
      return false;
    }
    this.controls.autoRotate = false;
    this.onNavigate();
    this.active = true;
    this.camera.getWorldDirection(this.forward);
    const delta = walkDelta(
      this.forward,
      horizontal,
      vertical,
      Math.min(dt, 0.05) * 2.2,
      Boolean(this.heightBounds),
    );
    let moved = false;
    const beforeX = this.camera.position.x, beforeZ = this.camera.position.z;
    for (const axis of ['x', 'z'] as const) {
      const x = this.camera.position.x + (axis === 'x' ? delta.x : 0);
      const z = this.camera.position.z + (axis === 'z' ? delta.z : 0);
      if (!this.canWalk(x, z)) continue;
      this.camera.position[axis] += delta[axis];
      this.controls.target[axis] += delta[axis];
      moved = moved || Math.abs(delta[axis]) > 0.0001;
    }
    if (moved && this.heightBounds && Math.abs(delta.y) > 1e-10) {
      // 只按真正走出的前后距离升降；被家具挡住时不能原地爬升。
      const requested = delta.x * this.forward.x + delta.z * this.forward.z;
      const accepted = (this.camera.position.x - beforeX) * this.forward.x +
        (this.camera.position.z - beforeZ) * this.forward.z;
      const fraction = Math.abs(requested) > 1e-10
        ? THREE.MathUtils.clamp(accepted / requested, 0, 1) : 0;
      const [min, max] = this.heightBounds();
      const y = boundedWalkHeight(this.camera.position.y, delta.y * fraction, min, max);
      this.controls.target.y += y - this.camera.position.y;
      this.camera.position.y = y;
    }
    return moved;
  }
  dispose() {
    this.clear();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.clear);
    document.removeEventListener('visibilitychange', this.clear);
  }
}
