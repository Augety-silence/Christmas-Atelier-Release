import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

interface Access {
  host: HTMLElement;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  restore: () => void;
}

/** 与现有渲染循环共用时间和相机；不创建场景、灯光或额外渲染循环。 */
export class ScenePresentation {
  private reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private veil = document.createElement('div');
  private held = false;
  private intro: {
    elapsed: number;
    from: THREE.Vector3;
    to: THREE.Vector3;
    target: THREE.Vector3;
    complete: () => void;
  } | null = null;
  private fade: {
    elapsed: number;
    from: number;
    applied: boolean;
    apply: () => void;
  } | null = null;

  constructor(private access: Access) {
    this.veil.className = 'door-crossfade presentation-crossfade';
    this.veil.setAttribute('aria-hidden', 'true');
    access.host.appendChild(this.veil);
  }
  get arriving() { return !!this.intro; }
  get changing() { return !!this.fade; }
  get blocked() { return this.held || this.arriving || this.changing; }
  hold(value: boolean) {
    this.held = value;
    if (this.blocked) this.lock();
    else this.access.restore();
  }
  private lock() {
    this.access.controls.enabled = false;
    this.access.controls.autoRotate = false;
  }
  arrive(complete: () => void) {
    if (this.intro || this.fade) return false;
    const { camera, controls, host } = this.access;
    const to = camera.position.clone();
    const target = controls.target.clone();
    this.intro = { elapsed: 0, from: to.clone().add(new THREE.Vector3(0.9, 0.75, 2.7)), to, target, complete };
    this.lock();
    host.dataset.arrival = 'arriving';
    if (this.reduced.matches) this.finishArrival();
    else {
      camera.position.copy(this.intro.from);
      camera.lookAt(target);
    }
    return true;
  }
  finishArrival() {
    const intro = this.intro;
    if (!intro) return;
    this.intro = null;
    this.access.camera.position.copy(intro.to);
    this.access.controls.target.copy(intro.target);
    this.access.camera.lookAt(intro.target);
    this.access.host.dataset.arrival = 'idle';
    if (!this.held) this.access.restore();
    intro.complete();
  }
  change(apply: () => void, label: string) {
    if (this.intro) this.finishArrival();
    if (this.reduced.matches || this.held) {
      this.finishChange();
      apply();
      return;
    }
    const wasChanging = !!this.fade;
    this.fade = { elapsed: 0, from: Number(this.veil.style.opacity || 0), applied: false, apply };
    this.lock();
    this.access.host.dataset.appearance = 'changing';
    if (!wasChanging)
      this.access.host.dispatchEvent(new CustomEvent('appearance-start', { detail: label }));
  }
  private finishChange() {
    if (!this.fade) return;
    this.fade = null;
    this.veil.style.opacity = '0';
    this.access.host.dataset.appearance = 'idle';
    if (!this.held) this.access.restore();
    this.access.host.dispatchEvent(new CustomEvent('appearance-end'));
  }
  update(dt: number) {
    const elapsed = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    if (this.intro) {
      const intro = this.intro;
      intro.elapsed += elapsed;
      const t = Math.min(1, intro.elapsed / 1.0);
      this.access.camera.position.lerpVectors(intro.from, intro.to, 1 - (1 - t) ** 3);
      this.access.camera.lookAt(intro.target);
      if (t === 1 || this.reduced.matches) this.finishArrival();
    }
    const fade = this.fade;
    if (!fade) return;
    fade.elapsed += elapsed;
    if (!fade.applied) {
      if (fade.elapsed < 0.12 && !this.reduced.matches) {
        const t = fade.elapsed / 0.12;
        this.veil.style.opacity = String(fade.from + (1 - fade.from) * (1 - (1 - t) ** 3));
      } else {
        // 即使慢帧跨过整段时间，也先画一帧完整遮罩，再显出新主题。
        this.veil.style.opacity = '1';
        fade.applied = true;
        fade.elapsed = 0.12;
        try { fade.apply(); }
        catch (error) { this.finishChange(); throw error; }
      }
    } else {
      this.veil.style.opacity = String(Math.max(0, 1 - (fade.elapsed - 0.12) / 0.16));
      if (fade.elapsed >= 0.28 || this.reduced.matches) this.finishChange();
    }
  }
  dispose() {
    this.intro = null;
    this.fade = null;
    this.veil.remove();
  }
}
