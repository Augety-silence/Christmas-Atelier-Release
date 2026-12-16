import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { searchFocusGrid } from './FocusGridSearch';
import { holdJourneyControls, releaseJourneyControls, type JourneyControlState } from './JourneyMotion';

export type FocusBounds = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};
export type FocusRequest = 'moving' | 'detail' | 'blocked';
type Point = { x: number; z: number };
type FocusControls = Pick<OrbitControls, 'target' | 'enabled' | 'update'> &
  Partial<Pick<OrbitControls, 'autoRotate' | 'enableDamping'>>;
type Flight = {
  id: string;
  points: Point[];
  lengths: number[];
  distance: number;
  traveled: number;
  fromY: number;
  position: THREE.Vector3;
  fromTarget: THREE.Vector3;
  target: THREE.Vector3;
  elapsed: number;
  duration: number;
  controlsBefore: JourneyControlState;
};

const GRID_STEP = 0.08;
const SAMPLE_STEP = 0.02;
const finiteVector = (point: THREE.Vector3) =>
  [point.x, point.y, point.z].every(Number.isFinite);

/** 第一次靠近展板，真正站稳后第二次才打开详情；移动路径遵守人物净空。 */
export class ExhibitFocus {
  private flight: Flight | null = null;
  private arrived: {
    id: string;
    position: THREE.Vector3;
    target: THREE.Vector3;
  } | null = null;

  constructor(
    private camera: THREE.Camera,
    private controls: FocusControls,
    private canWalk: (x: number, z: number) => boolean,
    private bounds: FocusBounds,
    private safePoint?: (x: number, z: number) => boolean,
  ) {}

  get busy() {
    return this.flight !== null;
  }
  get focusedId() {
    return this.arrived &&
      this.inFront(this.arrived.position, this.arrived.target)
      ? this.arrived.id
      : null;
  }
  /** 副本仅供位置审计，调用方不能改变正在执行的路径。 */
  get plannedPath(): readonly THREE.Vector3[] {
    return (
      this.flight?.points.map(
        point => new THREE.Vector3(point.x, this.flight!.fromY, point.z),
      ) ?? []
    );
  }

  request(
    id: string,
    position: THREE.Vector3,
    target: THREE.Vector3,
  ): FocusRequest {
    if (this.busy || !id || !finiteVector(position) || !finiteVector(target))
      return 'blocked';
    if (!this.safe(this.camera.position) || !this.safe(position))
      return 'blocked';
    // 详情或面板会清除交互状态，实际站位仍是判断依据，避免原地重复靠近。
    if (this.inFront(position, target)) {
      this.arrived = { id, position: position.clone(), target: target.clone() };
      return 'detail';
    }
    const points = this.findPath(this.camera.position, position);
    if (!points) return 'blocked';
    const lengths = [0];
    for (let index = 1; index < points.length; index++) {
      lengths.push(
        lengths[index - 1] +
          Math.hypot(
            points[index].x - points[index - 1].x,
            points[index].z - points[index - 1].z,
          ),
      );
    }
    const distance = lengths[lengths.length - 1];
    this.arrived = null;
    this.flight = {
      id,
      points,
      lengths,
      distance,
      traveled: 0,
      fromY: this.camera.position.y,
      position: position.clone(),
      fromTarget: this.controls.target.clone(),
      target: target.clone(),
      elapsed: 0,
      duration: THREE.MathUtils.clamp(0.8 + distance * 0.18, 0.8, 1.8),
      controlsBefore: holdJourneyControls(this.controls),
    };
    return 'moving';
  }

  update(dt: number, reduced = false) {
    const flight = this.flight;
    if (!flight) return;
    const elapsed = reduced
      ? flight.duration
      : flight.elapsed + (Number.isFinite(dt) ? Math.max(0, dt) : 0);
    const progress = Math.min(1, elapsed / flight.duration);
    const ease = progress * progress * (3 - 2 * progress);
    const traveled = flight.distance * ease;
    // 慢帧也逐段检查跨过的实际路径；新出现的障碍会停止移动并归还控制。
    if (
      !this.safe(this.camera.position) ||
      !this.safeRange(flight, flight.traveled, traveled)
    ) {
      this.cancel();
      return;
    }
    const point = this.atDistance(flight, traveled);
    this.camera.position.set(
      point.x,
      THREE.MathUtils.lerp(flight.fromY, flight.position.y, ease),
      point.z,
    );
    this.controls.target.lerpVectors(flight.fromTarget, flight.target, ease);
    this.controls.update();
    // OrbitControls 可能存在阻尼残量；当前帧重新提交指定姿态，避免积累偏离路径。
    this.camera.position.set(
      point.x,
      THREE.MathUtils.lerp(flight.fromY, flight.position.y, ease),
      point.z,
    );
    this.controls.target.lerpVectors(flight.fromTarget, flight.target, ease);
    this.camera.lookAt(this.controls.target);
    flight.elapsed = elapsed;
    flight.traveled = traveled;
    if (progress >= 1) {
      this.camera.position.copy(flight.position);
      this.controls.target.copy(flight.target);
      this.camera.lookAt(flight.target);
      this.arrived = {
        id: flight.id,
        position: flight.position.clone(),
        target: flight.target.clone(),
      };
      releaseJourneyControls(this.camera, this.controls, flight.controlsBefore);
      this.flight = null;
    }
  }

  cancel() {
    if (this.flight) releaseJourneyControls(this.camera, this.controls, this.flight.controlsBefore);
    this.flight = null;
    this.arrived = null;
  }
  clear() {
    this.cancel();
  }

  /** 门槛动画也使用同一条家具避让路径。 */
  planPath(start: THREE.Vector3, goal: THREE.Vector3) {
    if (!this.safe(start) || !this.safe(goal)) return null;
    return (
      this.findPath(start, goal)?.map(
        p => new THREE.Vector3(p.x, start.y, p.z),
      ) ?? null
    );
  }

  private inFront(position: THREE.Vector3, target: THREE.Vector3) {
    return (
      !this.busy &&
      this.camera.position.distanceTo(position) < 0.15 &&
      this.controls.target.distanceTo(target) < 0.2
    );
  }
  private safe(point: Point) {
    return (
      point.x >= this.bounds.minX &&
      point.x <= this.bounds.maxX &&
      point.z >= this.bounds.minZ &&
      point.z <= this.bounds.maxZ &&
      (this.safePoint
        ? this.safePoint(point.x, point.z)
        : this.canWalk(point.x, point.z) &&
          // 通用callback保持中心与四侧的原顺序和一厘米边缘余量。
          this.canWalk(point.x - 0.01, point.z) &&
          this.canWalk(point.x + 0.01, point.z) &&
          this.canWalk(point.x, point.z - 0.01) &&
          this.canWalk(point.x, point.z + 0.01))
    );
  }
  private straight(a: Point, b: Point, sampleStep = SAMPLE_STEP) {
    const count = Math.max(
      1,
      Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / sampleStep),
    );
    for (let step = 0; step <= count; step++) {
      const t = step / count;
      if (!this.safe({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }))
        return false;
    }
    return true;
  }
  private findPath(start: Point, goal: Point): Point[] | null {
    const from = { x: start.x, z: start.z };
    const to = { x: goal.x, z: goal.z };
    if (this.straight(from, to)) return [from, to];
    const columns =
      Math.ceil((this.bounds.maxX - this.bounds.minX) / GRID_STEP) + 1;
    const rows =
      Math.ceil((this.bounds.maxZ - this.bounds.minZ) / GRID_STEP) + 1;
    const total = columns * rows;
    // 展板场景有界；异常尺寸不分配无限网格。
    if (!Number.isFinite(total) || total > 100000 || total <= 0) return null;
    const pointAt = (index: number): Point => ({
      x: this.bounds.minX + (index % columns) * GRID_STEP,
      z: this.bounds.minZ + Math.floor(index / columns) * GRID_STEP,
    });
    const occupancy = new Int8Array(total);
    const legal = (index: number) => {
      if (occupancy[index] === 0)
        occupancy[index] = this.safe(pointAt(index)) ? 1 : -1;
      return occupancy[index] === 1;
    };
    const nearby = (point: Point) => {
      const centerX = Math.round((point.x - this.bounds.minX) / GRID_STEP);
      const centerZ = Math.round((point.z - this.bounds.minZ) / GRID_STEP);
      const candidates: number[] = [];
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          const x = centerX + dx;
          const z = centerZ + dz;
          if (x < 0 || x >= columns || z < 0 || z >= rows) continue;
          const index = z * columns + x;
          if (legal(index) && this.straight(point, pointAt(index)))
            candidates.push(index);
        }
      }
      return candidates;
    };
    const starts = nearby(from);
    const goals = new Set(nearby(to));
    if (!starts.length || !goals.size) return null;
    const search = searchFocusGrid({ columns, rows, starts, goals, legal,
      straight: (from, to) => this.straight(pointAt(from), pointAt(to)) });
    if (!search || search.found < 0) return null;
    const { found, previous } = search;
    const reversed: Point[] = [to];
    for (let index = found; index >= 0; index = previous[index])
      reversed.push(pointAt(index));
    reversed.push(from);
    const route = reversed.reverse();
    const compressed: Point[] = [route[0]];
    let anchor = 0;
    while (anchor < route.length - 1) {
      let next = route.length - 1;
      while (next > anchor + 1 && !this.straight(route[anchor], route[next]))
        next--;
      if (!this.straight(route[anchor], route[next])) return null;
      compressed.push(route[next]);
      anchor = next;
    }
    // 压缩采样相位可能擦过家具角；最终更细复验，必要时沿安全格点绕行。
    if (this.routeClear(compressed)) return this.softenCorners(compressed);
    return this.routeClear(route) ? this.softenCorners(route) : null;
  }
  /** 只在原人物净空内圆滑最多10厘米的转角；擦家具时保留原安全折线。 */
  private softenCorners(route: Point[]): Point[] {
    const rounded: Point[] = [route[0]];
    for (let i = 1; i < route.length - 1; i++) {
      const a = route[i - 1], corner = route[i], b = route[i + 1];
      const ax = corner.x - a.x, az = corner.z - a.z;
      const bx = b.x - corner.x, bz = b.z - corner.z;
      const incoming = Math.hypot(ax, az), outgoing = Math.hypot(bx, bz);
      const radius = Math.min(0.1, incoming * 0.25, outgoing * 0.25);
      const direction = incoming * outgoing > 1e-10 ? (ax * bx + az * bz) / (incoming * outgoing) : 1;
      if (radius < 0.004 || direction > 0.995 || direction < -0.95) {
        rounded.push(corner); continue;
      }
      const enter = { x: corner.x - ax / incoming * radius, z: corner.z - az / incoming * radius };
      const exit = { x: corner.x + bx / outgoing * radius, z: corner.z + bz / outgoing * radius };
      const samples = Math.max(4, Math.ceil(radius * 2 / 0.008));
      const arc: Point[] = [enter];
      for (let step = 1; step <= samples; step++) {
        const t = step / samples, u = 1 - t;
        arc.push({ x: u * u * enter.x + 2 * u * t * corner.x + t * t * exit.x,
          z: u * u * enter.z + 2 * u * t * corner.z + t * t * exit.z });
      }
      rounded.push(...(this.routeClear(arc) ? arc : [corner]));
    }
    rounded.push(route[route.length - 1]);
    return this.routeClear(rounded) ? rounded : route;
  }
  private routeClear(route: readonly Point[]) {
    for (let index = 1; index < route.length; index++) {
      const a = route[index - 1], b = route[index];
      // 最终规划用1毫米采样，避免斜线只擦入家具几毫米时被8毫米采样相位漏过。
      const count = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.001));
      for (let step = 0; step <= count; step++) {
        const t = step / count;
        if (!this.safe({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }))
          return false;
      }
    }
    return true;
  }
  private atDistance(flight: Flight, distance: number): Point {
    if (distance >= flight.distance)
      return flight.points[flight.points.length - 1];
    for (let index = 1; index < flight.lengths.length; index++) {
      if (distance > flight.lengths[index]) continue;
      const span = flight.lengths[index] - flight.lengths[index - 1];
      const t =
        span > 1e-10 ? (distance - flight.lengths[index - 1]) / span : 0;
      const a = flight.points[index - 1];
      const b = flight.points[index];
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    }
    return flight.points[flight.points.length - 1];
  }
  private safeRange(flight: Flight, from: number, to: number) {
    if (!this.safe(this.atDistance(flight, from))) return false;
    for (let index = 1; index < flight.lengths.length; index++) {
      const a = Math.max(from, flight.lengths[index - 1]);
      const b = Math.min(to, flight.lengths[index]);
      if (b < a) continue;
      if (
        !this.straight(this.atDistance(flight, a), this.atDistance(flight, b), 0.008)
      )
        return false;
    }
    return true;
  }
}
