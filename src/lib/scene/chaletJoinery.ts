import * as THREE from 'three';
import { createChaletSnowRimCandidate } from './exterior/ChaletSnowRimCandidate';
import { createChaletSnowDepositionCandidate } from './exterior/ChaletSnowDepositionCandidate';

type RoofPoint = { x: number; z: number };
type RoofPlane = (point: RoofPoint) => number;

/** 两个薄雪顶的真实并集，只在上下表面相交的窄带合并。 */
function joinedSnowRoofGeometry(porchBounds: THREE.Box3) {
  const slope = 0.28 / 1.04;
  const cosine = Math.cos(Math.atan(slope));
  const porchTop: RoofPlane = point =>
    2.87 - (point.z - 2.87) * slope + 0.092 / cosine;
  const porchBottom: RoofPlane = point =>
    2.87 - (point.z - 2.87) * slope + 0.047 / cosine;
  const xs = [-3.05, porchBounds.min.x, 0, porchBounds.max.x, 3.05];
  const zs = [-2.75, porchBounds.min.z, 2.75, porchBounds.max.z];
  const vertices: number[] = [];
  const clip = (polygon: RoofPoint[], distance: RoofPlane) => {
    const result: RoofPoint[] = [];
    polygon.forEach((a, index) => {
      const b = polygon[(index + 1) % polygon.length];
      const da = distance(a);
      const db = distance(b);
      if (da >= -1e-9) result.push(a);
      if (da < -1e-9 !== db < -1e-9) {
        const t = da / (da - db);
        result.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      }
    });
    return result;
  };
  const triangle = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) =>
    vertices.push(...a.toArray(), ...b.toArray(), ...c.toArray());
  const volume = (polygon: RoofPoint[], top: RoofPlane, bottom: RoofPlane) => {
    if (polygon.length < 3) return;
    const area = polygon.reduce((sum, point, index) => {
      const next = polygon[(index + 1) % polygon.length];
      return sum + point.x * next.z - next.x * point.z;
    }, 0);
    if (Math.abs(area) < 1e-9) return;
    const upper = polygon.map(
      point => new THREE.Vector3(point.x, top(point), point.z),
    );
    const lower = polygon.map(
      point => new THREE.Vector3(point.x, bottom(point), point.z),
    );
    for (let i = 1; i < polygon.length - 1; i++) {
      triangle(upper[0], upper[i + 1], upper[i]);
      triangle(lower[0], lower[i], lower[i + 1]);
    }
    polygon.forEach((_, index) => {
      const next = (index + 1) % polygon.length;
      triangle(upper[index], upper[next], lower[next]);
      triangle(upper[index], lower[next], lower[index]);
    });
  };
  for (let xi = 0; xi < xs.length - 1; xi++)
    for (let zi = 0; zi < zs.length - 1; zi++) {
      const middle = {
        x: (xs[xi] + xs[xi + 1]) / 2,
        z: (zs[zi] + zs[zi + 1]) / 2,
      };
      const hasMain = middle.z < 2.75;
      const hasPorch =
        middle.z > porchBounds.min.z &&
        middle.x > porchBounds.min.x &&
        middle.x < porchBounds.max.x;
      if (!hasMain && !hasPorch) continue;
      const tops: RoofPlane[] = [];
      const bottoms: RoofPlane[] = [];
      if (hasMain) {
        const side = middle.x < 0 ? -1 : 1;
        tops.push(point => 4.72 - side * point.x * (1.5 / 2.55));
        bottoms.push(point => 4.64 - side * point.x * (1.5 / 2.55));
      }
      if (hasPorch) {
        tops.push(porchTop);
        bottoms.push(porchBottom);
      }
      const cell = [
        { x: xs[xi], z: zs[zi] },
        { x: xs[xi + 1], z: zs[zi] },
        { x: xs[xi + 1], z: zs[zi + 1] },
        { x: xs[xi], z: zs[zi + 1] },
      ];
      let mergedCell = cell;
      if (tops.length === 2) {
        // 远离交线时，两层之间保留空气和木山墙。只有薄层本身
        // 相交才合并，避免把相隔一米多的屋面填成竖向实心雪墙。
        const mainAbove = clip(
          cell,
          point => bottoms[0](point) - tops[1](point),
        );
        const porchAbove = clip(
          cell,
          point => bottoms[1](point) - tops[0](point),
        );
        for (let layer = 0; layer < 2; layer++) {
          volume(mainAbove, tops[layer], bottoms[layer]);
          volume(porchAbove, tops[layer], bottoms[layer]);
        }
        mergedCell = clip(cell, point => tops[1](point) - bottoms[0](point));
        mergedCell = clip(
          mergedCell,
          point => tops[0](point) - bottoms[1](point),
        );
      }
      tops.forEach((top, topIndex) =>
        bottoms.forEach((bottom, bottomIndex) => {
          let polygon = mergedCell;
          tops.forEach((other, index) => {
            if (index !== topIndex)
              polygon = clip(polygon, point => top(point) - other(point));
          });
          bottoms.forEach((other, index) => {
            if (index !== bottomIndex)
              polygon = clip(polygon, point => other(point) - bottom(point));
          });
          volume(polygon, top, bottom);
        }),
      );
    }
  // 门廊两侧木顶高出主雪面的小楔边，用 7 cm 宽雪檐包口。
  // 底面只降到两屋面中较低者，中心山墙与独立薄雪层不受影响。
  for (const sign of [-1, 1]) {
    const x0 = sign > 0 ? 2.825 : -2.895;
    const x1 = sign > 0 ? 2.895 : -2.825;
    const band = [
      { x: x0, z: porchBounds.min.z },
      { x: x1, z: porchBounds.min.z },
      { x: x1, z: 2.75 },
      { x: x0, z: 2.75 },
    ];
    const mainLipBottom: RoofPlane = point =>
      4.715 - sign * point.x * (1.5 / 2.55);
    volume(
      clip(band, point => mainLipBottom(point) - porchBottom(point)),
      porchTop,
      porchBottom,
    );
    volume(
      clip(band, point => porchBottom(point) - mainLipBottom(point)),
      porchTop,
      mainLipBottom,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(vertices, 3),
  );
  // 面法线独立，顶部不混入封边法线造成黑色楔片。
  geometry.computeVertexNormals();
  return geometry;
}

export function addChaletJoinery(
  root: THREE.Group,
  timber: THREE.Material,
  dark: THREE.Material,
  snow: THREE.Material,
  stone: THREE.Material,
) {
  const box = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    m = timber,
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  // 门廊地板和基础之间没有悬空的叠层台阶。
  box(5.45, 0.22, 1.14, 0, 0.39, 2.83, dark);
  for (let i = 0; i < 24; i++)
    box(0.219, 0.04, 1.14, -2.6 + i * 0.226, 0.52, 2.83);
  for (let i = 0; i < 3; i++) {
    const top = 0.15 + i * 0.115;
    box(2.45, top, 0.35, 0, top / 2, 4.1 - i * 0.35, dark);
    box(2.49, 0.04, 0.36, 0, top + 0.02, 4.1 - i * 0.35);
    box(2.4, 0.012, 0.32, 0, top + 0.045, 4.1 - i * 0.35, snow);
  }
  for (const x of [-2.5, 2.5]) {
    box(0.2, 2.16, 0.2, x, 1.59, 3.32, dark);
    box(0.3, 0.12, 0.3, x, 0.57, 3.32, stone);
    box(0.3, 0.12, 0.3, x, 2.61, 3.32, timber);
    for (const side of [x < 0 ? 1 : -1]) {
      const brace = box(0.09, 0.64, 0.1, x + side * 0.2, 2.39, 3.32, timber);
      brace.rotation.z = -side * 0.72;
      brace.name = 'porch-brace';
    }
  }
  box(5.45, 0.16, 0.18, 0, 2.68, 3.32, dark);
  box(5.4, 0.14, 0.14, 0, 2.96, 2.28, dark);
  const slope = Math.atan2(0.28, 1.04);
  const leanRoof = box(5.75, 0.1, 1.3, 0, 2.87, 2.87, dark);
  leanRoof.rotation.x = slope;
  leanRoof.name = 'porch-roof-timber';
  // 沿同一屋面法线放置雪层，接触木顶并进入 3 mm，消除旧的
  // 竖向偏移造成的悬空楔缝；宽度和深度只保留 1 cm 的自然雪檐。
  const normal = new THREE.Vector3(0, Math.cos(slope), Math.sin(slope));
  const cover = box(5.77, 0.045, 1.32, 0, 2.87, 2.87, snow);
  cover.position.addScaledVector(normal, 0.05 + 0.0225 - 0.003);
  cover.rotation.x = slope;
  cover.name = 'porch-roof-snow';
  const mainCover = root.getObjectByName('chalet-roof-snow') as
    | THREE.Mesh
    | undefined;
  if (mainCover) {
    cover.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(cover);
    mainCover.geometry.dispose();
    const joined = joinedSnowRoofGeometry(bounds);
    try {
      const rim = createChaletSnowRimCandidate(joined);
      try {
        const deposition = createChaletSnowDepositionCandidate(rim.geometry);
        mainCover.geometry = deposition.geometry;
        mainCover.userData.snowDepositionVersion = 2;
      } finally { rim.geometry.dispose(); }
      mainCover.userData.snowRimTopologyVersion = 3;
    } finally { joined.dispose(); }
    mainCover.userData.joinedPorchRoof = true;
    mainCover.userData.porchSnowBounds = bounds;
    root.remove(cover);
    cover.geometry.dispose();
  }
  for (let i = 0; i < 8; i++) {
    const rafter = box(0.08, 0.13, 1.22, -2.5 + i * 0.715, 2.8, 2.87, timber);
    rafter.rotation.x = slope;
  }
  // 主屋顶斜梁贴合山墙的 1.5 / 2.55 坡度，封檐板遮住薄面边缘。
  for (const z of [-2.74, 2.74])
    for (const sign of [-1, 1]) {
      const beam = box(3.53, 0.16, 0.14, sign * 1.52, 3.655, z, dark);
      beam.rotation.z = -sign * Math.atan(1.5 / 2.55);
    }
  box(0.18, 0.18, 5.6, 0, 4.55, 0, dark);
  for (const x of [-2.48, 2.48]) box(0.19, 0.12, 4.48, x, 3.05, 0, dark);
  for (let i = 0; i < 14; i++) {
    const z = -2.5 + i * 0.385;
    for (const sign of [-1, 1]) {
      const rafter = box(3.5, 0.09, 0.08, sign * 1.5, 3.65, z, timber);
      rafter.rotation.z = -sign * Math.atan(1.5 / 2.55);
    }
  }
  for (const x of [-2.6, 2.6]) {
    box(0.15, 0.09, 5.55, x, 3.02, 0, dark);
    const pipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 2.55, 32),
      dark,
    );
    pipe.position.set(x, 1.69, -2.21);
    root.add(pipe);
  }
}
