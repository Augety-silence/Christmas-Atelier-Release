import * as THREE from 'three';
import { randomSource } from './materials';

const vertexShader = `
  attribute vec4 seed;
  uniform float time;
  uniform float viewportHeight;
  uniform float snow;
  uniform vec3 snowCenter;
  varying float opacity;
  varying vec3 tint;
  void main() {
    float t = time;
    vec3 p = position;
    if (snow > 0.5) {
      p.x = mod(p.x + 16.0 - snowCenter.x + t * 0.18 + (0.16 / 0.23) * (1.0 - cos(t * 0.23))
        + sin(t * 0.7 + seed.x * 6.28) * 0.12, 32.0) - 16.0 + snowCenter.x;
      p.y = mod(p.y - t * (0.32 + seed.y * 0.82), 16.0);
      p.z = mod(p.z + 16.0 - snowCenter.z + (0.06 / 0.19) * (1.0 - cos(t * 0.19)), 32.0) - 16.0 + snowCenter.z;
    } else {
      p += vec3(sin(t * 0.17 + seed.x * 6.28) * 0.24,
        sin(t * 0.21 + seed.y * 6.28) * 0.16,
        cos(t * 0.15 + seed.z * 6.28) * 0.20);
    }
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * view;
    float radius = mix(0.005 + seed.w * 0.009, 0.015 + seed.w * 0.035, snow);
    gl_PointSize = clamp(radius * viewportHeight / max(0.4, -view.z), 1.0, 16.0);
    float depthFade = smoothstep(0.6, 2.0, -view.z) * (1.0 - smoothstep(24.0, 44.0, -view.z));
    opacity = depthFade * mix(0.17 + seed.z * 0.15, 0.42 + seed.z * 0.30, snow);
    opacity *= mix(0.76 + 0.24 * sin(t * 0.6 + seed.x * 6.28), 1.0, snow);
    if (snow > 0.5) {
      float snowEdgeX = 16.0 - abs(p.x - snowCenter.x);
      float snowEdgeY = min(p.y, 16.0 - p.y);
      float snowEdgeZ = 16.0 - abs(p.z - snowCenter.z);
      opacity *= smoothstep(0.20, 0.75, snowEdgeX) * smoothstep(0.20, 0.75, snowEdgeY)
        * smoothstep(0.20, 0.75, snowEdgeZ);
    }
    tint = mix(mix(vec3(0.38, 0.53, 0.66), vec3(0.95, 0.66, 0.35), seed.y),
      vec3(0.76, 0.86, 0.92), snow);
  }
`;
const fragmentShader = `
  varying float opacity;
  varying vec3 tint;
  void main() {
    float radius = length(gl_PointCoord - 0.5) * 2.0;
    float alpha = exp(-radius * radius * 3.8) * (1.0 - smoothstep(0.55, 1.0, radius)) * opacity;
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(tint, alpha);
  }
`;

/** 固定缓冲区与绝对时间轨迹，室外雪和室内光尘共用现有渲染循环。 */
export class AtmosphereParticles {
  private previousTime: number | undefined;
  private phase = 0;
  private readonly snowCenter = new THREE.Vector3();
  /** 正常探索的视觉相位；摄影seek不会改写这份时钟。 */
  get visualTime() { return this.phase; }
  /** 摄影恢复的中心快照；uniform中的Vector3始终复用。 */
  get center() { return { x: this.snowCenter.x, z: this.snowCenter.z }; }
  readonly exterior: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly interior: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly basement: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  constructor(scene: THREE.Scene, upper: THREE.Group, lower: THREE.Group) {
    this.exterior = this.create(3200, true, 7821);
    this.exterior.name = 'winter-layered-snow';
    this.interior = this.create(144, false, 7822);
    this.interior.name = 'upper-window-and-hearth-motes';
    this.basement = this.create(104, false, 7823);
    this.basement.name = 'basement-reading-light-motes';
    scene.add(this.exterior);
    upper.add(this.interior);
    lower.add(this.basement);
  }
  private create(count: number, snowy: boolean, initialSeed: number) {
    const random = randomSource(initialSeed);
    const position = new Float32Array(count * 3), seed = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      position[i * 3] = snowy ? (random() - 0.5) * 32 : -4.7 + random() * 6.2;
      position[i * 3 + 1] = snowy ? random() * 16 : 0.6 + random() * 2.25;
      position[i * 3 + 2] = snowy ? (random() - 0.5) * 32 : -3.5 + random() * 5.3;
      for (let j = 0; j < 4; j++) seed[i * 4 + j] = random();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    const material = new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 }, viewportHeight: { value: 1080 },
        snow: { value: Number(snowy) }, snowCenter: { value: this.snowCenter } },
      vertexShader, fragmentShader, transparent: true, depthWrite: false,
      blending: snowy ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.userData.dynamic = true;
    points.userData.cameraObstacle = false;
    points.userData.disposableAtmosphere = true;
    return points;
  }
  resize(height: number) {
    for (const points of [this.exterior, this.interior, this.basement])
      points.material.uniforms.viewportHeight.value = Number.isFinite(height) ? Math.max(1, height) : 1080;
  }
  update(time: number, level: number, amount: number, reduced: boolean, hardware: boolean,
    center?: { x: number; z: number }) {
    if (!Number.isFinite(time)) {
      this.seek(this.phase, level, amount, hardware, center);
      return;
    }
    const next = Math.max(0, time);
    if (this.previousTime === undefined || next < this.previousTime) this.phase = next;
    else if (!reduced) this.phase += next - this.previousTime;
    this.previousTime = next;
    this.seek(this.phase, level, amount, hardware, center);
  }
  /** 只提交确定性画面，乱序摄影帧不改变探索时钟或冻结状态。 */
  seek(time: number, level: number, amount: number, hardware: boolean, center?: { x: number; z: number }) {
    if (center) {
      if (Number.isFinite(center.x)) this.snowCenter.x = center.x;
      if (Number.isFinite(center.z)) this.snowCenter.z = center.z;
    }
    for (const points of [this.exterior, this.interior, this.basement]) {
      points.material.uniforms.time.value = Math.max(0, Number.isFinite(time) ? time : 0);
    }
    this.exterior.visible = hardware && level === 0 && amount > 0;
    const density = Number.isFinite(amount) ? THREE.MathUtils.clamp(amount / 100, 0, 1) : 0;
    this.exterior.geometry.setDrawRange(0, Math.floor(3200 * density));
    this.interior.visible = hardware && level === 1;
    this.basement.visible = hardware && level === 2;
  }
}
