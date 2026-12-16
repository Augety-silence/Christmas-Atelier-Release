import * as THREE from 'three';

/** 静态甜点造模专用：按固定射线方向投影真实三角面，保留 Three 的绕序与最近命中规则。
 * 索引只在造模闭包中存在，不附加到场景、不改变几何或渲染资源；构建后网格不可移动。 */
export class DessertSurfaceIndex {
  private readonly matrixWorld: THREE.Matrix4;
  private readonly inverse: THREE.Matrix4;
  private readonly direction: THREE.Vector3;
  private readonly u: THREE.Vector3;
  private readonly v: THREE.Vector3;
  private readonly cells: number[][];
  private readonly divisions: number;
  private readonly minU: number;
  private readonly minV: number;
  private readonly width: number;
  private readonly height: number;
  private readonly padding: number;
  private readonly ray = new THREE.Ray();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly c = new THREE.Vector3();
  private readonly point = new THREE.Vector3();
  private readonly worldPoint = new THREE.Vector3();

  constructor(private readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>, direction: THREE.Vector3) {
    mesh.updateMatrixWorld(true);
    this.matrixWorld = mesh.matrixWorld.clone();
    this.inverse = this.matrixWorld.clone().invert();
    this.direction = direction.clone().transformDirection(this.inverse);
    // 垂直承托沿 XZ 建格；切面射线沿其真实法线建立局部二维投影。
    const vertical = this.direction.x === 0 && this.direction.z === 0;
    this.u = vertical
      ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(this.direction).normalize();
    this.v = vertical
      ? new THREE.Vector3(0, 0, 1) : this.direction.clone().cross(this.u).normalize();
    const geometry = mesh.geometry, positions = geometry.attributes.position, index = geometry.index;
    const count = index?.count ?? positions.count;
    const start = Math.max(0, geometry.drawRange.start), end = Math.min(count, start + geometry.drawRange.count);
    const projections = new Float64Array(positions.count * 2);
    let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
    for (let i = 0; i < positions.count; i++) {
      this.a.fromBufferAttribute(positions, i);
      const u = this.a.dot(this.u), v = this.a.dot(this.v);
      projections[i * 2] = u; projections[i * 2 + 1] = v;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u);
      minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    this.minU = minU; this.minV = minV;
    this.width = Math.max(maxU - minU, 1e-12); this.height = Math.max(maxV - minV, 1e-12);
    this.padding = Math.max(this.width, this.height) * 1e-9 + 1e-12;
    this.divisions = Math.min(48, Math.max(4, Math.ceil(Math.sqrt((end - start) / 24))));
    this.cells = Array.from({ length: this.divisions ** 2 }, () => []);
    const cellU = (value: number) => this.cell(value, minU, this.width);
    const cellV = (value: number) => this.cell(value, minV, this.height);
    for (let i = start; i < end; i += 3) {
      const a = (index ? index.getX(i) : i) * 2, b = (index ? index.getX(i + 1) : i + 1) * 2;
      const c = (index ? index.getX(i + 2) : i + 2) * 2;
      // 外扩仅让边界候选更保守，实际命中仍调用未经放宽的 Three.Ray.intersectTriangle。
      const lowU = cellU(Math.min(projections[a], projections[b], projections[c]) - this.padding);
      const highU = cellU(Math.max(projections[a], projections[b], projections[c]) + this.padding);
      const lowV = cellV(Math.min(projections[a + 1], projections[b + 1], projections[c + 1]) - this.padding);
      const highV = cellV(Math.max(projections[a + 1], projections[b + 1], projections[c + 1]) + this.padding);
      for (let v = lowV; v <= highV; v++) for (let u = lowU; u <= highU; u++)
        this.cells[v * this.divisions + u].push(i);
    }
  }

  private cell(value: number, minimum: number, extent: number) {
    return Math.max(0, Math.min(this.divisions - 1, Math.floor((value - minimum) / extent * this.divisions)));
  }

  firstPoint(origin: THREE.Vector3, target: THREE.Vector3): THREE.Vector3 | null {
    this.ray.origin.copy(origin).applyMatrix4(this.inverse);
    this.ray.direction.copy(this.direction);
    const u = this.ray.origin.dot(this.u), v = this.ray.origin.dot(this.v);
    if (u < this.minU - this.padding || u > this.minU + this.width + this.padding
      || v < this.minV - this.padding || v > this.minV + this.height + this.padding) return null;
    const candidates = this.cells[this.cell(v, this.minV, this.height) * this.divisions + this.cell(u, this.minU, this.width)];
    const index = this.mesh.geometry.index, positions = this.mesh.geometry.attributes.position;
    const side = this.mesh.material.side;
    let nearest = Infinity, found = false;
    for (const i of candidates) {
      this.a.fromBufferAttribute(positions, index ? index.getX(i) : i);
      this.b.fromBufferAttribute(positions, index ? index.getX(i + 1) : i + 1);
      this.c.fromBufferAttribute(positions, index ? index.getX(i + 2) : i + 2);
      const hit = side === THREE.BackSide
        ? this.ray.intersectTriangle(this.c, this.b, this.a, true, this.point)
        : this.ray.intersectTriangle(this.a, this.b, this.c, side === THREE.FrontSide, this.point);
      if (!hit) continue;
      this.worldPoint.copy(hit).applyMatrix4(this.matrixWorld);
      const distance = origin.distanceTo(this.worldPoint);
      if (distance < nearest) { nearest = distance; target.copy(this.worldPoint); found = true; }
    }
    return found ? target : null;
  }
}
