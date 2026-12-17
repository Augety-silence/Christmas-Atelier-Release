import * as THREE from 'three';

let shared: THREE.BufferGeometry | undefined;
let collisionBoxes: { min: number[]; max: number[] }[] | undefined;
const COLUMNS = 12, ROWS = 20, STRIDE = COLUMNS + 1;
const LAYER_VERTICES = STRIDE * (ROWS + 1);

/** 按原网格两坡分区保守包住上下雪面，避免旋转后的整顶粗盒扩张。 */
export function neighbourSnowRoofCollisionBoxes() {
  if (collisionBoxes) return collisionBoxes;
  const p = neighbourSnowRoof().attributes.position;
  collisionBoxes = [];
  const middleColumn = COLUMNS / 2;
  for (const [firstColumn, lastColumn] of [[0, middleColumn], [middleColumn, COLUMNS]]) {
    const bounds = new THREE.Box3(), point = new THREE.Vector3();
    for (let row = 0; row <= ROWS; row++) for (let column = firstColumn; column <= lastColumn; column++)
      for (const offset of [0, LAYER_VERTICES])
        bounds.expandByPoint(point.fromBufferAttribute(p, row * STRIDE + column + offset));
    collisionBoxes.push({ min: bounds.min.toArray(), max: bounds.max.toArray() });
  }
  return collisionBoxes;
}

/** 封闭的薄积雪体：底面嵌入原斜屋面，顶部风积和檐边在厘米范围内变化。 */
export function neighbourSnowRoof() {
  if (shared) return shared;
  const columns = COLUMNS, rows = ROWS, stride = STRIDE;
  const count = LAYER_VERTICES, positions: number[] = [], uv: number[] = [], indices: number[] = [];
  for (const top of [true, false]) for (let row = 0; row <= rows; row++) {
    const z = -2.5 + row * 5 / rows;
    for (let column = 0; column <= columns; column++) {
      const x = -2.405 + column * 4.81 / columns;
      const roof = 4 - Math.abs(x) * 1.4 / 2.38;
      const edge = Math.min(2.405 - Math.abs(x), 2.5 - Math.abs(z));
      const rolled = THREE.MathUtils.smoothstep(edge, 0, .24);
      // 迎风檐较薄，背风坡留宽缓积雪；边缘也有小幅变化，避免整片平板轮廓。
      const lee = .5 + .5 * Math.sin(x * 1.8 + z * .55);
      const drift = .013 * Math.sin(x * 2.4 + z * 1.7) + .010 * Math.cos(z * 3.1 - x * .8);
      const rim = .006 * Math.sin(z * 4.1 + x * 3.6) * (1 - rolled * .5);
      // 局部背风雪垄远离左侧烟囱，保留收口净空；宽缓坡面不新增网格细分。
      const ridge = .095 * Math.exp(-(((x - .72) / .65) ** 2 + ((z - .35) / 1.4) ** 2));
      const thickness = .061 + (.039 + .018 * lee + drift + ridge) * rolled + rim;
      positions.push(x, roof + (top ? thickness : -.006), z);
      // 复用180米雪地底色的UV尺度；材质自身repeat=24，不能把24次重复挤进5米雪顶。
      // 与雪地的-Z纹理方向一致；局部坐标保留三户共享几何。
      uv.push((x + 90) / 180, (90 - z) / 180);
    }
  }
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const a = row * stride + column, b = a + 1, c = a + stride, d = c + 1;
    indices.push(a, c, b, b, c, d, a + count, b + count, c + count, b + count, d + count, c + count);
  }
  const boundary: number[] = [];
  for (let x = 0; x < columns; x++) boundary.push(x);
  for (let z = 0; z < rows; z++) boundary.push(z * stride + columns);
  for (let x = columns; x > 0; x--) boundary.push(rows * stride + x);
  for (let z = rows; z > 0; z--) boundary.push(z * stride);
  for (let i = 0; i < boundary.length; i++) {
    const a = boundary[i], b = boundary[(i + 1) % boundary.length];
    indices.push(a, b, a + count, b, b + count, a + count);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.name = 'neighbour-closed-soft-snow-roof';
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  shared = geometry;
  return geometry;
}
