import * as THREE from 'three';

type Point = { x: number; y: number; z: number };
const LIFT = .002, RADIUS_MULTIPLIER = 2.4, OPACITY = .14;

function clip(points: Point[], axis: 'x' | 'z', boundary: number, lower: boolean) {
  const result: Point[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const insideA = lower ? a[axis] >= boundary : a[axis] <= boundary;
    const insideB = lower ? b[axis] >= boundary : b[axis] <= boundary;
    if (insideA) result.push(a);
    if (insideA !== insideB) {
      const t = (boundary - a[axis]) / (b[axis] - a[axis]);
      result.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t });
    }
  }
  return result;
}

/** 返回未挂载的单批次根部遮蔽；调用方应在移树后生成，并挂到ground.parent。 */
export function createForestRootContact(trunks: THREE.InstancedMesh, ground: THREE.Mesh) {
  const terrain = ground.geometry, trunkGeometry = trunks.geometry;
  if (!(terrain instanceof THREE.PlaneGeometry) || !terrain.index
    || !(trunkGeometry instanceof THREE.CylinderGeometry)) throw new Error('根部遮蔽需要原雪地网格与圆柱树干');
  const columns = terrain.parameters.widthSegments, rows = terrain.parameters.heightSegments;
  const points = terrain.attributes.position, index = terrain.index, stride = columns + 1;
  const x0 = points.getX(0), z0 = points.getZ(0);
  const dx = (points.getX(columns) - x0) / columns;
  const dz = (points.getZ(rows * stride) - z0) / rows;
  if (!(dx > 0 && dz > 0) || points.count !== stride * (rows + 1)
    || index.count !== columns * rows * 6) throw new Error('根部遮蔽需要原规则雪地XZ网格与逐格三角索引');
  ground.updateWorldMatrix(true, false); trunks.updateWorldMatrix(true, false);
  const inverseGround = ground.matrixWorld.clone().invert(), instance = new THREE.Matrix4();
  const relative = new THREE.Matrix4(), base = new THREE.Vector3();
  let baseY = Infinity;
  for (let i = 0; i < trunkGeometry.attributes.position.count; i++)
    baseY = Math.min(baseY, trunkGeometry.attributes.position.getY(i));
  const positions: number[] = [], uv: number[] = [];
  const roots: { instance: number; base: number[]; receiverY: number; radius: number; triangles: number }[] = [];
  let skippedOutsideReceiver = 0;
  const triangle = (column: number, row: number, half: number) => {
    const offset = (row * columns + column) * 6 + half * 3;
    return Array.from({ length: 3 }, (_, i) => {
      const vertex = index.getX(offset + i);
      return { x: points.getX(vertex), y: points.getY(vertex), z: points.getZ(vertex) };
    });
  };
  const heightAt = (x: number, z: number) => {
    const column = Math.min(columns - 1, Math.floor((x - x0) / dx));
    const row = Math.min(rows - 1, Math.floor((z - z0) / dz));
    for (const half of [0, 1]) {
      const [a, b, c] = triangle(column, row, half);
      const determinant = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / determinant;
      const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / determinant;
      if (u >= -1e-8 && v >= -1e-8 && u + v <= 1 + 1e-8) return u * a.y + v * b.y + (1 - u - v) * c.y;
    }
    throw new Error('树根中心未落在对应雪地三角面');
  };
  for (let i = 0; i < trunks.count; i++) {
    trunks.getMatrixAt(i, instance);
    relative.multiplyMatrices(inverseGround, trunks.matrixWorld).multiply(instance);
    base.set(0, baseY, 0).applyMatrix4(relative);
    if (base.x < x0 || base.x > x0 + columns * dx || base.z < z0 || base.z > z0 + rows * dz) {
      skippedOutsideReceiver++; continue;
    }
    const e = relative.elements;
    const radius = trunkGeometry.parameters.radiusBottom * RADIUS_MULTIPLIER
      * Math.max(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[8], e[9], e[10]));
    if (!(radius > 0 && Number.isFinite(radius))) throw new Error('根部遮蔽需要有限的树干基底半径');
    const firstColumn = Math.max(0, Math.floor((base.x - radius - x0) / dx));
    const lastColumn = Math.min(columns - 1, Math.floor((base.x + radius - x0) / dx));
    const firstRow = Math.max(0, Math.floor((base.z - radius - z0) / dz));
    const lastRow = Math.min(rows - 1, Math.floor((base.z + radius - z0) / dz));
    const before = positions.length;
    for (let row = firstRow; row <= lastRow; row++) for (let column = firstColumn; column <= lastColumn; column++)
      for (const half of [0, 1]) {
        let polygon = triangle(column, row, half);
        polygon = clip(polygon, 'x', base.x - radius, true);
        polygon = clip(polygon, 'x', base.x + radius, false);
        polygon = clip(polygon, 'z', base.z - radius, true);
        polygon = clip(polygon, 'z', base.z + radius, false);
        for (let fan = 1; fan < polygon.length - 1; fan++) {
          const vertices = [polygon[0], polygon[fan], polygon[fan + 1]];
          const [a, b, c] = vertices;
          const area = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
          if (Math.abs(area) < 1e-12) continue;
          if (area > 0) [vertices[1], vertices[2]] = [vertices[2], vertices[1]];
          for (const p of vertices) {
            positions.push(p.x, p.y + LIFT, p.z);
            uv.push(.5 + (p.x - base.x) / (radius * 2), .5 - (p.z - base.z) / (radius * 2));
          }
        }
      }
    roots.push({ instance: i, base: base.toArray(), receiverY: heightAt(base.x, base.z), radius,
      triangles: (positions.length - before) / 9 });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  const material = new THREE.MeshBasicMaterial({ color: '#142030', transparent: true, opacity: OPACITY,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  material.name = 'forest-root-soft-contact-material';
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec2 vRootContactUv;\n' + shader.vertexShader.replace(
      '#include <uv_vertex>', '#include <uv_vertex>\nvRootContactUv = uv;');
    shader.fragmentShader = 'varying vec2 vRootContactUv;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
float rootContactRadius = length(vRootContactUv * 2.0 - 1.0);
diffuseColor.a *= 1.0 - smoothstep(0.35, 1.0, rootContactRadius);`);
  };
  material.customProgramCacheKey = () => 'forest-root-contact-v1';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'forest-root-soft-contact-shadows';
  // 几何在ground本地坐标中；与ground挂到同一父级并使用相同本地变换。
  mesh.matrixAutoUpdate = false; mesh.matrix.copy(ground.matrix);
  mesh.castShadow = false; mesh.receiveShadow = false;
  mesh.userData.cameraObstacle = false; mesh.raycast = () => {};
  const state = { version: 1, enabled: true, lift: LIFT, candidateOpacity: OPACITY,
    attachTo: 'ground.parent', roots, skippedOutsideReceiver, triangles: positions.length / 9,
    addedTextures: 0, addedLights: 0, draws: positions.length ? 1 : 0,
    setEnabled(value: boolean) { state.enabled = value; material.opacity = value ? OPACITY : 0; } };
  mesh.userData.forestRootContact = state;
  return mesh;
}
