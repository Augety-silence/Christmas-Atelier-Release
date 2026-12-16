import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { createCabinDoor } from './CabinDoor';
import { holdJourneyControls, releaseJourneyControls, type JourneyControlState } from './JourneyMotion';

type Door = ReturnType<typeof createCabinDoor>;
interface Access {
  host: HTMLElement;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  exterior: Door;
  interior: Door;
  interiorRestPosition?: THREE.Vector3;
  interiorRestTarget?: THREE.Vector3;
  inside: () => boolean;
  switchRoom: (inside: boolean) => void;
  planInteriorRoute?: (
    from: THREE.Vector3,
    to: THREE.Vector3,
  ) => THREE.Vector3[] | null;
}
export class RoomJourney {
  private veil = document.createElement('div');
  private reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private progress = 0;
  private destination = false;
  private moving = false;
  private crossed = false;
  private held = false;
  private hover = false;
  private from = new THREE.Vector3();
  private fromTarget = new THREE.Vector3();
  private approach = new THREE.Vector3();
  private approachTarget = new THREE.Vector3();
  private outdoor = new THREE.Vector3();
  private outdoorTarget = new THREE.Vector3();
  private route: THREE.Vector3[] | null = null;
  private routeLengths: number[] = [];
  private routeDistance = 0;
  private approachDuration = 0.78;
  private controlsBefore: JourneyControlState | null = null;
  private reducedMotion = false;
  private disposed = false;
  constructor(private access: Access) {
    this.veil.className = 'door-crossfade';
    this.veil.setAttribute('aria-hidden', 'true');
    access.host.appendChild(this.veil);
    access.host.dataset.room = 'exterior';
    access.host.dataset.journey = 'idle';
  }
  get busy() {
    return this.moving;
  }
  private door() {
    return this.access.inside() ? this.access.interior : this.access.exterior;
  }
  private exteriorPoint(z: number, y = 1.65) {
    this.access.exterior.root.updateWorldMatrix(true, false);
    return this.access.exterior.root.localToWorld(new THREE.Vector3(0, y, z));
  }
  private interiorPoint(z: number, y = 1.63) {
    this.access.interior.root.updateWorldMatrix(true, false);
    return this.access.interior.root.localToWorld(new THREE.Vector3(0, y, z));
  }
  hoverDoor(value: boolean) {
    if (this.disposed) return;
    this.hover = value;
    if (!this.moving) this.door().setOpen(this.held ? 1 : value ? 0.27 : 0);
  }
  pushDoor() {
    if (this.moving || this.disposed) return;
    this.held = !this.held;
    this.door().setOpen(this.held ? 1 : this.hover ? 0.27 : 0);
    this.access.host.dataset.doorHeld = String(this.held);
    this.faceDoor();
  }
  faceDoor() {
    if (this.moving || this.disposed) return;
    const { camera, controls } = this.access;
    if (this.access.inside()) {
      if (!this.access.planInteriorRoute) {
        camera.position.copy(this.interiorPoint(1.65));
        camera.position.x += 0.15;
      }
      controls.target.copy(this.interiorPoint(-0.05, 1.45));
    } else {
      camera.position.copy(this.exteriorPoint(3.2));
      controls.target.copy(this.exteriorPoint(0, 1.3));
    }
    if (this.access.inside()) camera.lookAt(controls.target);
    else controls.update();
  }
  request(value: boolean) {
    if (this.moving || this.disposed || this.access.inside() === value) return;
    const { camera, controls, host } = this.access;
    if (value) {
      this.outdoor.copy(camera.position);
      this.outdoorTarget.copy(controls.target);
    }
    this.destination = value;
    this.progress = 0;
    this.crossed = false;
    this.from.copy(camera.position);
    this.fromTarget.copy(controls.target);
    this.approach.copy(
      value ? this.exteriorPoint(0.9) : this.interiorPoint(0.5),
    );
    this.approachTarget.copy(
      value ? this.exteriorPoint(-1.2, 1.35) : this.interiorPoint(-1.2, 1.45),
    );
    this.route = value
      ? null
      : this.access.planInteriorRoute?.(this.from, this.approach) || null;
    if (!value && this.access.planInteriorRoute && !this.route) return;
    if (this.route && (this.route.length < 2 || this.route.some(p => ![p.x, p.y, p.z].every(Number.isFinite)))) return;
    this.routeLengths = [0];
    if (this.route)
      for (let i = 1; i < this.route.length; i++)
        this.routeLengths.push(
          this.routeLengths[i - 1] +
            this.route[i].distanceTo(this.route[i - 1]),
        );
    this.routeDistance = this.routeLengths[this.routeLengths.length - 1];
    this.approachDuration = this.route
      ? THREE.MathUtils.clamp(0.78 + this.routeDistance * 0.12, 0.78, 1.9)
      : 0.78;
    this.moving = true;
    this.reducedMotion = this.reduced.matches;
    this.door().setOpen(1);
    this.controlsBefore = holdJourneyControls(controls);
    host.dataset.journey = value ? 'entering' : 'exiting';
    this.veil.setAttribute('data-destination', value ? 'interior' : 'exterior');
    host.dispatchEvent(new CustomEvent('room-start', { detail: value }));
  }
  update(dt: number) {
    if (this.disposed) return;
    dt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    const { camera, controls, host, exterior, interior } = this.access;
    exterior.update(dt, this.reduced.matches);
    interior.update(dt, this.reduced.matches);
    host.dataset.doorOpen = this.door().openness.toFixed(3);
    if (!this.moving) return;
    this.progress += dt;
    const crossAt = this.reducedMotion ? 0.08 : this.approachDuration;
    const finishAt = crossAt + (this.reducedMotion ? 0.12 : 0.62);
    if (!this.crossed && this.progress < crossAt) {
      const t = Math.min(1, this.progress / (crossAt - 0.1));
      const ease = t * t * (3 - 2 * t);
      if (!this.reducedMotion) {
        if (this.route) this.placeAlongRoute(ease);
        else camera.position.lerpVectors(this.from, this.approach, ease);
        controls.target.lerpVectors(this.fromTarget, this.approachTarget, ease);
      }
      this.veil.style.opacity = String(
        THREE.MathUtils.smoothstep(this.progress, crossAt - 0.17, crossAt),
      );
    } else {
      if (!this.crossed) {
        this.veil.style.opacity = '1';
        this.crossed = true;
        this.access.switchRoom(this.destination);
        host.dataset.room = this.destination ? 'interior' : 'exterior';
        this.door().setOpen(1);
        if (this.destination) {
          this.from.copy(this.interiorPoint(0.35));
          this.fromTarget.copy(
            this.access.interiorRestTarget || new THREE.Vector3(0, 1.5, -1.8),
          );
          this.approach.copy(
            this.access.interiorRestPosition ||
              new THREE.Vector3(0, 2.05, 3.55),
          );
          this.approachTarget.copy(
            this.access.interiorRestTarget || new THREE.Vector3(0, 1.55, -1.9),
          );
        } else {
          this.from.copy(this.exteriorPoint(0.9));
          this.fromTarget.copy(this.exteriorPoint(0, 1.3));
          this.approach.copy(this.outdoor);
          this.approachTarget.copy(this.outdoorTarget);
        }
        host.dispatchEvent(
          new CustomEvent('room-change', { detail: this.destination }),
        );
      }
      const t = Math.min(1, (this.progress - crossAt) / (finishAt - crossAt));
      const ease = t * t * (3 - 2 * t);
      camera.position.lerpVectors(
        this.from,
        this.approach,
        this.reducedMotion ? 1 : ease,
      );
      controls.target.lerpVectors(
        this.fromTarget,
        this.approachTarget,
        this.reducedMotion ? 1 : ease,
      );
      this.veil.style.opacity = String(
        1 - THREE.MathUtils.smoothstep(this.progress - crossAt, 0, 0.25),
      );
      if (this.progress >= finishAt) {
        this.finish();
      }
    }
    camera.lookAt(controls.target);
  }
  /** 门槛前回原站位；已换场景时留在新场景的安全终点，不重复房间事件。 */
  cancel(): boolean {
    if (!this.moving) return false;
    const { camera, controls } = this.access;
    camera.position.copy(this.crossed ? this.approach : this.from);
    controls.target.copy(this.crossed ? this.approachTarget : this.fromTarget);
    camera.lookAt(controls.target);
    this.finish(true);
    return true;
  }
  private finish(cancelled = false) {
    const { camera, controls, host, exterior, interior } = this.access;
    this.moving = false;
    this.held = this.hover = false;
    exterior.setOpen(0); interior.setOpen(0);
    this.veil.style.opacity = '0';
    host.dataset.journey = 'idle'; host.dataset.doorHeld = 'false';
    if (this.controlsBefore) releaseJourneyControls(camera, controls, this.controlsBefore);
    this.controlsBefore = null;
    host.dispatchEvent(cancelled ? new CustomEvent('room-end', { detail: { cancelled: true } }) : new CustomEvent('room-end'));
  }
  private placeAlongRoute(progress: number) {
    if (!this.route) return;
    const distance = this.routeDistance * progress;
    for (let i = 1; i < this.route.length; i++) {
      if (distance > this.routeLengths[i]) continue;
      const span = this.routeLengths[i] - this.routeLengths[i - 1];
      this.access.camera.position.lerpVectors(
        this.route[i - 1],
        this.route[i],
        span > 0 ? (distance - this.routeLengths[i - 1]) / span : 1,
      );
      this.access.camera.position.y = THREE.MathUtils.lerp(
        this.from.y,
        this.approach.y,
        progress,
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
