import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { holdJourneyControls, releaseJourneyControls, type JourneyControlState } from './JourneyMotion';

interface Access {
  host: HTMLElement;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  underground: () => boolean;
  switchFloor: (value: boolean) => void;
  downstairsPosition: THREE.Vector3;
  downstairsTarget: THREE.Vector3;
  upperEntrancePosition?: THREE.Vector3;
  planRoute?: (
    from: THREE.Vector3,
    to: THREE.Vector3,
  ) => THREE.Vector3[] | null;
}

/** 上下层使用同一个门槛淡化，不依赖帧数推进。 */
export class FloorJourney {
  private veil = document.createElement('div');
  private reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private moving = false;
  private crossed = false;
  private destination = false;
  private progress = 0;
  private from = new THREE.Vector3();
  private targetFrom = new THREE.Vector3();
  private upper = new THREE.Vector3();
  private upperTarget = new THREE.Vector3();
  private approach = new THREE.Vector3();
  private approachTarget = new THREE.Vector3();
  private upperEntrance = new THREE.Vector3(4.08, 0, 2.4);
  private route: THREE.Vector3[] = [];
  private routeLengths: number[] = [];
  private routeDistance = 0;
  private approachDuration = 0.65;
  private controlsBefore: JourneyControlState | null = null;
  private reducedMotion = false;
  private disposed = false;
  constructor(private access: Access) {
    if (access.upperEntrancePosition)
      this.upperEntrance.copy(access.upperEntrancePosition);
    this.veil.className = 'door-crossfade floor-crossfade';
    this.veil.setAttribute('aria-hidden', 'true');
    access.host.appendChild(this.veil);
    access.host.dataset.floorJourney = 'idle';
  }
  get busy() {
    return this.moving;
  }
  request(value: boolean) {
    if (this.moving || this.disposed || value === this.access.underground()) return;
    const { camera, controls, host } = this.access;
    if (value) {
      this.upper.copy(camera.position);
      this.upperTarget.copy(controls.target);
    }
    this.destination = value;
    this.crossed = false;
    this.progress = 0;
    this.from.copy(camera.position);
    this.targetFrom.copy(controls.target);
    this.approach.set(
      value ? this.upperEntrance.x - 1.05 : 0,
      1.68,
      value ? this.upperEntrance.z : this.access.downstairsPosition.z,
    );
    this.approachTarget.set(
      value ? this.upperEntrance.x : 0,
      1.55,
      value ? this.upperEntrance.z : 6.5,
    );
    const route = this.access.planRoute?.(this.from, this.approach);
    if (this.access.planRoute && !route) return;
    if (route && (route.length < 2 || route.some(p => ![p.x, p.y, p.z].every(Number.isFinite)))) return;
    this.route = route || [this.from.clone(), this.approach.clone()];
    this.routeLengths = [0];
    for (let i = 1; i < this.route.length; i++)
      this.routeLengths.push(
        this.routeLengths[i - 1] + this.route[i].distanceTo(this.route[i - 1]),
      );
    this.routeDistance = this.routeLengths[this.routeLengths.length - 1];
    this.approachDuration = this.access.planRoute
      ? THREE.MathUtils.clamp(0.65 + this.routeDistance * 0.12, 0.65, 1.75)
      : 0.65;
    this.moving = true;
    this.reducedMotion = this.reduced.matches;
    this.controlsBefore = holdJourneyControls(controls);
    host.dataset.floorJourney = value ? 'descending' : 'ascending';
    this.veil.setAttribute('data-destination', value ? 'basement' : 'interior');
    host.dispatchEvent(new CustomEvent('floor-start', { detail: value }));
  }
  update(dt: number) {
    if (!this.moving) return;
    const { camera, controls, host } = this.access;
    this.progress += Number.isFinite(dt) ? Math.max(0, dt) : 0;
    const crossing = this.reducedMotion ? 0.04 : this.approachDuration;
    const finish = this.reducedMotion ? 0.12 : crossing + 0.45;
    if (this.progress < crossing) {
      const t = THREE.MathUtils.clamp(this.progress / crossing, 0, 1);
      const ease = t * t * (3 - 2 * t);
      if (!this.reducedMotion) {
        this.placeAlongRoute(ease);
        camera.position.y = THREE.MathUtils.lerp(
          this.from.y,
          this.approach.y,
          ease,
        );
        controls.target.lerpVectors(this.targetFrom, this.approachTarget, ease);
      }
      this.veil.style.opacity = String(THREE.MathUtils.smoothstep(t, 0.65, 1));
    } else {
      if (!this.crossed) {
        this.veil.style.opacity = '1';
        this.crossed = true;
        this.access.switchFloor(this.destination);
        host.dataset.level = this.destination ? 'basement' : 'interior';
        host.dispatchEvent(
          new CustomEvent('level-change', { detail: this.destination }),
        );
        // 视线被门槛遮住时落在安全站位，避免穿越楼梯和家具后再显现。
        this.approach.copy(
          this.destination ? this.access.downstairsPosition : this.upper,
        );
        this.approachTarget.copy(
          this.destination ? this.access.downstairsTarget : this.upperTarget,
        );
        camera.position.copy(this.approach);
        controls.target.copy(this.approachTarget);
      }
      const t = THREE.MathUtils.clamp(
        (this.progress - crossing) / (finish - crossing),
        0,
        1,
      );
      this.veil.style.opacity = String(
        1 - THREE.MathUtils.smoothstep(t, 0, 0.4),
      );
      if (this.progress >= finish) {
        this.finish();
      }
    }
    camera.lookAt(controls.target);
  }
  cancel(): boolean {
    if (!this.moving) return false;
    const { camera, controls } = this.access;
    camera.position.copy(this.crossed ? this.approach : this.from);
    controls.target.copy(this.crossed ? this.approachTarget : this.targetFrom);
    camera.lookAt(controls.target);
    this.finish(true);
    return true;
  }
  private finish(cancelled = false) {
    const { camera, controls, host } = this.access;
    this.moving = false;
    this.veil.style.opacity = '0'; host.dataset.floorJourney = 'idle';
    if (this.controlsBefore) releaseJourneyControls(camera, controls, this.controlsBefore);
    this.controlsBefore = null;
    host.dispatchEvent(cancelled ? new CustomEvent('floor-end', { detail: { cancelled: true } }) : new CustomEvent('floor-end'));
  }
  private placeAlongRoute(progress: number) {
    const distance = this.routeDistance * progress;
    for (let i = 1; i < this.route.length; i++) {
      if (distance > this.routeLengths[i]) continue;
      const span = this.routeLengths[i] - this.routeLengths[i - 1];
      this.access.camera.position.lerpVectors(
        this.route[i - 1],
        this.route[i],
        span > 0 ? (distance - this.routeLengths[i - 1]) / span : 1,
      );
      return;
    }
    this.access.camera.position.copy(this.approach);
  }
  dispose() {
    if (this.disposed) return;
    this.cancel();
    this.disposed = true;
    this.veil.remove();
  }
}
