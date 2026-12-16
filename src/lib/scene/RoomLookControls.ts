import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/** 室内外拖动只转头；滚轮沿视线移动，逐步检查人物净空。 */
export class RoomLookControls {
  private pointer: number | null = null;
  private gestureVersion = 0;
  private disposed = false;
  private dragging = false;
  private start = new THREE.Vector2();
  private last = new THREE.Vector2();
  private current = new THREE.Vector2();
  private direction = new THREE.Vector3();
  private spherical = new THREE.Spherical();
  private wheelRemaining = 0;
  /** 尚未消费的导航输入也会使旧鼠标悬停失效，避免下一帧前误拿起。 */
  get pendingDistance() { return this.wheelRemaining; }
  constructor(
    private element: HTMLElement,
    private camera: THREE.PerspectiveCamera,
    private controls: OrbitControls,
    private available: () => boolean,
    private canWalk: (x: number, z: number) => boolean,
    private onNavigate: () => void = () => {},
    private heightBounds?: () => readonly [number, number],
  ) {
    element.addEventListener('pointerdown', this.down);
    element.addEventListener('pointermove', this.move);
    element.addEventListener('pointerup', this.end);
    element.addEventListener('pointercancel', this.end);
    element.addEventListener('lostpointercapture', this.onCaptureLost);
    element.addEventListener('wheel', this.wheel, { passive: false });
    window.addEventListener('blur', this.clear);
    if (typeof document !== 'undefined')
      document.addEventListener('visibilitychange', this.onVisibility);
  }
  /** 按键或虚拟行走接管时取消滚轮余量，保留另一只手正在进行的环顾。 */
  cancelMotion() { this.wheelRemaining = 0; }
  clear = () => {
    this.cancelMotion();
    const pointer = this.pointer;
    this.gestureVersion++;
    this.pointer = null;
    this.dragging = false;
    if (pointer !== null && this.element.hasPointerCapture?.(pointer))
      this.element.releasePointerCapture(pointer);
  };
  private onVisibility = () => {
    if (document.hidden) this.clear();
  };
  private end = (e: PointerEvent) => {
    if (e.pointerId === this.pointer) this.clear();
  };
  private onCaptureLost = (e: PointerEvent) => {
    if (e.pointerId !== this.pointer) return;
    const version = this.gestureVersion;
    // 与主交互保持同一微任务检查：旧捕获通知不能终止同 id 的新环顾手势。
    Promise.resolve().then(() => {
      if (this.disposed || version !== this.gestureVersion || e.pointerId !== this.pointer ||
          this.element.hasPointerCapture?.(e.pointerId)) return;
      this.clear();
    });
  };
  private down = (e: PointerEvent) => {
    if (
      this.disposed || !this.available() || (!e.isPrimary && e.pointerType !== 'touch') || e.button !== 0 ||
      this.pointer !== null
    ) return;
    this.cancelMotion();
    this.pointer = e.pointerId;
    this.gestureVersion++;
    this.dragging = false;
    this.start.set(e.clientX, e.clientY);
    this.last.copy(this.start);
    this.element.setPointerCapture?.(e.pointerId);
  };
  private move = (e: PointerEvent) => {
    if (e.pointerId !== this.pointer) return;
    if (!this.available() || !(e.buttons & 1)) {
      this.clear();
      return;
    }
    const current = this.current.set(e.clientX, e.clientY);
    if (!this.dragging) {
      if (current.distanceTo(this.start) < 7) return;
      this.dragging = true;
    }
    this.onNavigate();
    const spherical = this.spherical.setFromVector3(
      this.direction.copy(this.controls.target).sub(this.camera.position),
    );
    spherical.radius = Math.max(0.6, spherical.radius);
    spherical.theta -= (current.x - this.last.x) * 0.0035;
    spherical.phi = THREE.MathUtils.clamp(
      spherical.phi + (current.y - this.last.y) * 0.0035,
      0.08,
      Math.PI - 0.08,
    );
    this.controls.target
      .copy(this.camera.position)
      .add(this.direction.setFromSpherical(spherical));
    this.camera.lookAt(this.controls.target);
    this.last.copy(current);
  };
  private wheel = (e: WheelEvent) => {
    if (!this.available() || e.ctrlKey || e.metaKey) return;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2
      ? Math.max(1, this.element.clientHeight) : 1;
    const distance = -e.deltaY * unit * 0.002;
    if (!Number.isFinite(distance) || distance === 0) return;
    e.preventDefault();
    if (this.pointer !== null) return;
    if (distance * this.wheelRemaining < 0) this.cancelMotion();
    this.wheelRemaining = THREE.MathUtils.clamp(
      this.wheelRemaining + THREE.MathUtils.clamp(distance, -0.35, 0.35), -0.35, 0.35,
    );
    this.onNavigate();
  };
  /** 使用现有渲染循环推进短暂滚轮余量；拖动本身始终直接跟随指针。 */
  update(dt: number, reducedMotion = false): boolean {
    if (!this.available() || (typeof document !== 'undefined' && document.hidden)) {
      this.clear();
      return false;
    }
    if (this.wheelRemaining === 0 || !Number.isFinite(dt) || dt <= 0) return false;
    const distance = reducedMotion ? this.wheelRemaining :
      this.wheelRemaining * (1 - Math.exp(-Math.min(dt, 0.05) / 0.045));
    this.wheelRemaining -= distance;
    // 收尾消费剩余距离，避免小幅输入因截断而少走一步。
    const finishing = Math.abs(this.wheelRemaining) < 0.00001;
    const moved = this.moveDistance(distance + (finishing ? this.wheelRemaining : 0));
    if (finishing || !moved) this.cancelMotion();
    return moved;
  }
  /** 按钮立即沿视线移动；上下限内保持相机和观察点同步。 */
  step(distance: number) {
    this.cancelMotion();
    this.moveDistance(distance);
  }
  private moveDistance(distance: number): boolean {
    if (!this.available() || !Number.isFinite(distance) || distance === 0) return false;
    this.onNavigate();
    this.camera.getWorldDirection(this.direction);
    if (!this.heightBounds) this.direction.y = 0;
    if (this.direction.lengthSq() < 0.001) return false;
    this.direction.normalize();
    distance = THREE.MathUtils.clamp(distance, -0.35, 0.35);
    const steps = Math.max(1, Math.ceil(Math.abs(distance) / 0.015));
    const delta = this.direction.multiplyScalar(distance / steps);
    let moved = false;
    for (let i = 0; i < steps; i++) {
      const x = this.camera.position.x + delta.x;
      const z = this.camera.position.z + delta.z;
      if (!this.canWalk(x, z)) break;
      let dy = delta.y;
      if (this.heightBounds) {
        const [min, max] = this.heightBounds();
        const y = this.camera.position.y;
        const next = y > max ? Math.min(y, Math.max(max, y + dy)) :
          y < min ? Math.max(y, Math.min(min, y + dy)) : THREE.MathUtils.clamp(y + dy, min, max);
        dy = next - y;
      }
      this.camera.position.x = x; this.camera.position.z = z;
      this.camera.position.y += dy;
      this.controls.target.x += delta.x; this.controls.target.z += delta.z;
      this.controls.target.y += dy;
      moved ||= delta.x !== 0 || delta.z !== 0 || dy !== 0;
    }
    this.camera.lookAt(this.controls.target);
    return moved;
  }
  dispose() {
    this.disposed = true;
    this.clear();
    this.element.removeEventListener('pointerdown', this.down);
    this.element.removeEventListener('pointermove', this.move);
    this.element.removeEventListener('pointerup', this.end);
    this.element.removeEventListener('pointercancel', this.end);
    this.element.removeEventListener('lostpointercapture', this.onCaptureLost);
    this.element.removeEventListener('wheel', this.wheel);
    window.removeEventListener('blur', this.clear);
    if (typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', this.onVisibility);
  }
}
