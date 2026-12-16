import * as THREE from 'three';

const SCARVES = ['entry-pastel-scarf', 'entry-black-white-scarf', 'knitted-scarf-gift'];
const PARTS = new Set([
  'continuous-draped-wool-two-ends', 'soft-curved-fringe-strands', 'soft-scarf-selvedges',
  'scarf-continuous-thick-cloth', 'scarf-knit-rolled-selvedge', 'scarf-loop-stitches-and-curved-fringe',
]);

interface ClothPart {
  mesh: THREE.Mesh;
  shared: THREE.BufferGeometry;
  owned: THREE.BufferGeometry;
  position: THREE.BufferAttribute;
  normal: THREE.BufferAttribute;
  restPosition: Float32Array;
  restNormal: Float32Array;
  rootPosition: Float32Array;
  rootNormal: Float32Array;
  /** 前/后端权重及其Y、Z导数；同一个形变场覆盖布面、包边和流苏。 */
  weights: Float32Array;
  toLocal: THREE.Matrix4;
  normalToLocal: THREE.Matrix3;
}

/** 详情副本的有限幅度阻尼摆动，来源围巾及其共享纹理始终保持不变。 */
export class InspectScarfMotion {
  private parts: ClothPart[] = [];
  // 每端依次为X、Z位置和速度。
  private states = new Float64Array(8);
  private yaw = 0;
  private pitch = 0;
  private previousYaw = 0;
  private previousPitch = 0;
  private modified = false;
  private disposed = false;
  private amplitude = 0;
  private depthSpan = 0;

  static create(root: THREE.Object3D) {
    const groups = SCARVES.map(name => root.name === name ? root : root.getObjectByName(name))
      .filter((value): value is THREE.Object3D => Boolean(value));
    return groups.length ? new InspectScarfMotion(groups) : null;
  }

  private constructor(groups: THREE.Object3D[]) {
    const point = new THREE.Vector3(), vector = new THREE.Vector3();
    for (const group of groups) {
      group.updateWorldMatrix(true, true);
      const inverse = group.matrixWorld.clone().invert();
      const localParts: ClothPart[] = [], bounds = new THREE.Box3();
      let bodyTop = -Infinity;
      group.traverse(object => {
        if (!(object instanceof THREE.Mesh) || !PARTS.has(object.name)) return;
        const shared = object.geometry as THREE.BufferGeometry;
        const owned = shared.clone();
        if (!owned.getAttribute('normal')) owned.computeVertexNormals();
        const position = owned.getAttribute('position') as THREE.BufferAttribute;
        const normal = owned.getAttribute('normal') as THREE.BufferAttribute;
        if (!position || position.itemSize !== 3 || normal.itemSize !== 3) { owned.dispose(); return; }
        position.setUsage(THREE.DynamicDrawUsage); normal.setUsage(THREE.DynamicDrawUsage);
        const transform = new THREE.Matrix4().multiplyMatrices(inverse, object.matrixWorld);
        const normals = new THREE.Matrix3().getNormalMatrix(transform);
        const toLocal = transform.clone().invert();
        const part: ClothPart = {
          mesh: object, shared, owned, position, normal,
          restPosition: new Float32Array(position.array), restNormal: new Float32Array(normal.array),
          rootPosition: new Float32Array(position.count * 3), rootNormal: new Float32Array(normal.count * 3),
          weights: new Float32Array(position.count * 6), toLocal,
          normalToLocal: new THREE.Matrix3().getNormalMatrix(toLocal),
        };
        for (let i = 0; i < position.count; i++) {
          point.fromBufferAttribute(position, i).applyMatrix4(transform);
          bounds.expandByPoint(point); point.toArray(part.rootPosition, i * 3);
          if (object.name === 'continuous-draped-wool-two-ends' || object.name === 'scarf-continuous-thick-cloth')
            bodyTop = Math.max(bodyTop, point.y);
          vector.fromBufferAttribute(normal, i).applyMatrix3(normals).normalize();
          vector.toArray(part.rootNormal, i * 3);
        }
        object.geometry = owned; localParts.push(part);
      });
      if (!localParts.length) continue;
      const size = bounds.getSize(vector);
      const length = Math.max(size.y, size.z, 0.2);
      const amplitude = length * (group.name === 'knitted-scarf-gift' ? 0.045 : 0.075);
      this.amplitude = Math.max(this.amplitude, amplitude);
      this.depthSpan = Math.max(this.depthSpan, size.z);
      const height = Math.max(size.y, 0.05);
      const heldTop = (Number.isFinite(bodyTop) ? bodyTop : bounds.max.y) - height * 0.025;
      const freeHeight = Math.max(heldTop - bounds.min.y, 0.05), span = Math.max(size.z * 1.5, 0.04);
      const middle = (bounds.min.z + bounds.max.z) / 2;
      for (const part of localParts) {
        for (let i = 0; i < part.position.count; i++) {
          const f = THREE.MathUtils.clamp((heldTop - part.rootPosition[i * 3 + 1]) / freeHeight, 0, 1);
          const weight = f * f * (3 - 2 * f);
          const derivative = -(6 * f - 6 * f * f) / freeHeight;
          const raw = 0.5 + (part.rootPosition[i * 3 + 2] - middle) / span;
          const front = THREE.MathUtils.clamp(raw, 0, 1), dz = raw > 0 && raw < 1 ? 1 / span : 0;
          part.weights.set([weight * front, weight * (1 - front), derivative * front,
            derivative * (1 - front), weight * dz, -weight * dz], i * 6);
        }
        part.owned.computeBoundingBox(); part.owned.computeBoundingSphere();
        part.owned.boundingBox?.expandByScalar(amplitude);
        if (part.owned.boundingSphere) part.owned.boundingSphere.radius += amplitude;
      }
      this.parts.push(...localParts);
    }
  }

  get active() {
    if (this.disposed || !this.parts.length) return false;
    return this.yaw !== 0 || this.pitch !== 0 || this.previousYaw !== 0 || this.previousPitch !== 0 ||
      this.states.some(value => value !== 0);
  }
  get geometryCount() { return this.parts.length; }
  get maxDisplacement() { return this.amplitude; }

  rotate(yaw: number, pitch: number) {
    if (this.disposed || !Number.isFinite(yaw) || !Number.isFinite(pitch)) return;
    this.yaw = THREE.MathUtils.clamp(this.yaw + yaw, -Math.PI / 2, Math.PI / 2);
    this.pitch = THREE.MathUtils.clamp(this.pitch + pitch, -Math.PI / 2, Math.PI / 2);
  }

  update(dt: number, reduced = false) {
    if (this.disposed) return false;
    if (reduced) return this.reset();
    if (!this.active || !Number.isFinite(dt) || dt <= 0) return false;
    const elapsed = Math.min(dt, 0.05), steps = Math.ceil(elapsed * 120), h = elapsed / steps;
    const yaw = THREE.MathUtils.clamp(this.yaw / elapsed, -12, 12);
    const pitch = THREE.MathUtils.clamp(this.pitch / elapsed, -12, 12);
    const dyaw = yaw - this.previousYaw, dpitch = pitch - this.previousPitch;
    this.yaw = this.pitch = 0; this.previousYaw = yaw; this.previousPitch = pitch;
    for (let end = 0; end < 2; end++) {
      const i = end * 4, frequency = end === 0 ? 11.6 : 9.4;
      this.states[i + 2] -= dyaw * this.amplitude * (end === 0 ? 0.55 : 0.46);
      this.states[i + 3] -= dpitch * this.amplitude * (end === 0 ? 0.45 : 0.5);
      for (let step = 0; step < steps; step++) {
        this.states[i + 2] += (-frequency * frequency * this.states[i] - 8 * this.states[i + 2] - yaw * this.amplitude * 4.4) * h;
        this.states[i + 3] += (-frequency * frequency * this.states[i + 1] - 8 * this.states[i + 3] - pitch * this.amplitude * 4.8) * h;
        this.states[i] += this.states[i + 2] * h; this.states[i + 1] += this.states[i + 3] * h;
        const length = Math.hypot(this.states[i], this.states[i + 1]);
        if (length > this.amplitude) {
          this.states[i] *= this.amplitude / length; this.states[i + 1] *= this.amplitude / length;
          this.states[i + 2] *= 0.35; this.states[i + 3] *= 0.35;
        }
      }
    }
    // 保留原两层间距，限制Z方向差值，避免布层反转或互相挤穿。
    const difference = this.states[1] - this.states[5], limit = this.depthSpan * 0.12;
    if (Math.abs(difference) > limit) {
      const middle = (this.states[1] + this.states[5]) / 2, offset = Math.sign(difference) * limit / 2;
      this.states[1] = middle + offset; this.states[5] = middle - offset;
    }
    const quiet = this.states.every((value, index) => Math.abs(value) < this.amplitude * (index % 4 < 2 ? 0.001 : 0.01));
    if (quiet && yaw === 0 && pitch === 0) return this.reset();
    this.apply(); return true;
  }

  private apply() {
    const [xf, zf, , , xb, zb] = this.states;
    for (const part of this.parts) {
      const p = part.position.array as Float32Array, n = part.normal.array as Float32Array;
      const m = part.toLocal.elements, normal = part.normalToLocal.elements;
      for (let i = 0; i < part.position.count; i++) {
        const j = i * 3, k = i * 6, w = part.weights;
        const x = part.rootPosition[j] + xf * w[k] + xb * w[k + 1];
        const y = part.rootPosition[j + 1], z = part.rootPosition[j + 2] + zf * w[k] + zb * w[k + 1];
        p[j] = m[0] * x + m[4] * y + m[8] * z + m[12];
        p[j + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
        p[j + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
        const uxY = xf * w[k + 2] + xb * w[k + 3], uxZ = xf * w[k + 4] + xb * w[k + 5];
        const uzY = zf * w[k + 2] + zb * w[k + 3], uzZ = zf * w[k + 4] + zb * w[k + 5];
        const nx = part.rootNormal[j], nz = (part.rootNormal[j + 2] - uxZ * nx) / (1 + uzZ);
        const ny = part.rootNormal[j + 1] - uxY * nx - uzY * nz;
        const lx = normal[0] * nx + normal[3] * ny + normal[6] * nz;
        const ly = normal[1] * nx + normal[4] * ny + normal[7] * nz;
        const lz = normal[2] * nx + normal[5] * ny + normal[8] * nz;
        const scale = 1 / Math.max(1e-12, Math.hypot(lx, ly, lz));
        n[j] = lx * scale; n[j + 1] = ly * scale; n[j + 2] = lz * scale;
      }
      part.position.needsUpdate = true; part.normal.needsUpdate = true;
    }
    this.modified = true;
  }

  reset() {
    this.states.fill(0); this.yaw = this.pitch = this.previousYaw = this.previousPitch = 0;
    if (!this.modified) return false;
    for (const part of this.parts) {
      (part.position.array as Float32Array).set(part.restPosition);
      (part.normal.array as Float32Array).set(part.restNormal);
      part.position.needsUpdate = true; part.normal.needsUpdate = true;
    }
    this.modified = false; return true;
  }

  dispose() {
    if (this.disposed) return;
    this.reset();
    for (const part of this.parts) { part.mesh.geometry = part.shared; part.owned.dispose(); }
    this.parts.length = 0; this.disposed = true;
  }
}
