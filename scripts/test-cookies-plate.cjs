const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const THREE = require('three');

const filename = path.resolve(
  __dirname,
  '../src/lib/scene/props/CookiesPlate.ts',
);
const result = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
  reportDiagnostics: true,
});
assert.equal(result.diagnostics.length, 0);
const compiled = new Module(filename, module);
compiled.filename = filename;
compiled.paths = Module._nodeModulePaths(path.dirname(filename));
compiled._compile(result.outputText, filename);
const root = compiled.exports.createCookiesPlate();
root.updateMatrixWorld(true);
const plate = root.getObjectByName('cookies-thick-ceramic-plate');
const bodies = root.getObjectByName('cookies-rounded-baked-bodies');
assert(plate && bodies, '盘面及曲面饼体必须可检查');
assert(bodies instanceof THREE.InstancedMesh);
assert.equal(bodies.count, 5, '必须保持五块共享几何的烤饼');

// 实际网格必须封闭，焊接边只能归属两个非退化三角形。
function inspectClosed(geometry) {
  const position = geometry.getAttribute('position');
  const index = geometry.index;
  const edges = new Map();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    a.fromBufferAttribute(position, ids[0]);
    b.fromBufferAttribute(position, ids[1]);
    c.fromBufferAttribute(position, ids[2]);
    assert(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-20, '不允许零面积面');
    for (let j = 0; j < 3; j++) {
      const u = ids[j];
      const v = ids[(j + 1) % 3];
      const key = u < v ? `${u}:${v}` : `${v}:${u}`;
      edges.set(key, (edges.get(key) || 0) + 1);
    }
  }
  assert(
    [...edges.values()].every(count => count === 2),
    '实体截面必须闭合焊接',
  );
}
inspectClosed(plate.geometry);
inspectClosed(bodies.geometry);

const ray = new THREE.Raycaster();
const down = new THREE.Vector3(0, -1, 0);
const up = new THREE.Vector3(0, 1, 0);
function top(mesh, x, z) {
  ray.set(new THREE.Vector3(x, 1, z), down);
  return ray.intersectObject(mesh)[0]?.point.y;
}
function bottom(mesh, x, z) {
  ray.set(new THREE.Vector3(x, -1, z), up);
  return ray.intersectObject(mesh)[0]?.point.y;
}
const cookieMeshes = Array.from({ length: 5 }, (_, i) => {
  const mesh = new THREE.Mesh(bodies.geometry, bodies.material);
  bodies.getMatrixAt(i, mesh.matrix);
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrixWorld(true);
  return mesh;
});
const centers = cookieMeshes.map(mesh =>
  new THREE.Vector3().setFromMatrixPosition(mesh.matrix),
);
for (let i = 0; i < 3; i++) {
  const center = centers[i];
  for (const [dx, dz] of [
    [0, 0],
    [0.02, 0],
    [-0.02, 0],
    [0, 0.02],
    [0, -0.02],
  ]) {
    const x = center.x + dx;
    const z = center.z + dz;
    assert(
      Math.abs(bottom(cookieMeshes[i], x, z) - top(plate, x, z)) < 1e-7,
      '底饼的真实底面应贴合浅盘平井，不能悬空',
    );
  }
}
for (const [upper, lower] of [
  [3, 0],
  [4, 1],
]) {
  const lowerCenter = centers[lower];
  const upperCenter = centers[upper];
  // 上饼重心与下饼中央接触片均落在同一实际支撑面上。
  for (const [x, z] of [
    [upperCenter.x, upperCenter.z],
    [lowerCenter.x, lowerCenter.z],
    [lowerCenter.x + 0.006, lowerCenter.z],
    [lowerCenter.x - 0.006, lowerCenter.z],
    [lowerCenter.x, lowerCenter.z + 0.006],
  ]) {
    assert(
      Math.abs(
        bottom(cookieMeshes[upper], x, z) - top(cookieMeshes[lower], x, z),
      ) < 1e-7,
      '叠饼需要来自真实几何的接触支撑',
    );
  }
  const positions = bodies.geometry.getAttribute('position');
  for (let j = 0; j < positions.count; j++) {
    if (positions.getY(j) > 0.006) continue;
    const point = new THREE.Vector3()
      .fromBufferAttribute(positions, j)
      .applyMatrix4(cookieMeshes[upper].matrix);
    const lowerTop = top(cookieMeshes[lower], point.x, point.z);
    if (lowerTop !== undefined)
      assert(point.y >= lowerTop - 1e-7, '上饼圆边及底部不能穿入下饼');
  }
}

// 所有饼体顶点都位于实际盘面之上，相邻底饼之间有清晰间隙。
const positions = bodies.geometry.getAttribute('position');
for (const mesh of cookieMeshes) {
  for (let i = 0; i < positions.count; i++) {
    const point = new THREE.Vector3()
      .fromBufferAttribute(positions, i)
      .applyMatrix4(mesh.matrix);
    const plateTop = top(plate, point.x, point.z);
    assert(
      plateTop !== undefined && point.y >= plateTop - 1e-7,
      '烤饼不得穿盘或越出盘沿',
    );
  }
}
for (const layer of [
  [0, 1, 2],
  [3, 4],
]) {
  for (let i = 0; i < layer.length; i++) {
    for (let j = i + 1; j < layer.length; j++) {
      assert(
        centers[layer[i]]
          .clone()
          .setY(0)
          .distanceTo(centers[layer[j]].clone().setY(0)) > 0.105,
        '同层烤饼不能相交',
      );
    }
  }
}
assert(Math.abs(top(plate, 0, 0) - 0.016) < 1e-7);
assert(top(plate, 0.183, 0) - top(plate, 0, 0) > 0.018, '盘沿需要明显高于凹盘');
assert(bottom(plate, 0.115, 0) < 1e-7, '足圈必须真正接触桌面');
assert(bottom(plate, 0, 0) > 0.006, '中央盘底由足圈抬起');
assert(top(plate, 0, 0) - bottom(plate, 0, 0) >= 0.0075, '陶瓷必须有真实底厚');

// 用饼体射线验证拱面和圆边，不能由圆柱换色代替。
const body = new THREE.Mesh(bodies.geometry, bodies.material);
body.updateMatrixWorld(true);
const crown = top(body, 0, 0);
const shoulder = top(body, 0.04, 0);
const edgeTop = top(body, 0.05, 0);
assert(
  crown - shoulder > 0.0025 && shoulder - edgeTop > 0.004,
  '饼顶到外缘应连续下弯',
);
assert(bottom(body, 0.049, 0) > 0.001, '下边缘必须圆润收起');
const topHeights = new Set();
const colors = bodies.geometry.getAttribute('color');
const bakedColors = new Set();
for (let i = 0; i < positions.count; i++) {
  if (positions.getY(i) > 0.02) topHeights.add(positions.getY(i).toFixed(6));
  bakedColors.add(
    [colors.getX(i), colors.getY(i), colors.getZ(i)]
      .map(n => n.toFixed(3))
      .join(','),
  );
}
assert(topHeights.size > 100, '细孔及拱面需要真实空间变化');
const depressedPores = bodies.userData.pores.filter(({ x, z }) => {
  const shoulder = Math.max(0, (Math.hypot(x, z) - 0.016) / 0.031);
  const unpittedTop = 0.027 - 0.005 * shoulder ** 2;
  return unpittedTop - top(body, x, z) > 0.0003;
});
assert(depressedPores.length >= 12, '烘焙细孔必须由真实网格凹陷形成');
assert(
  bakedColors.size > 100 && bodies.material.vertexColors,
  '烘焙深浅需要顶点渐变',
);
assert(bodies.instanceColor, '不同饼体必须带独立烘焙色');
for (const name of [
  'cookies-chocolate-pieces',
  'cookies-almond-slivers',
  'cookies-sparse-icing-grains',
]) {
  const mesh = root.getObjectByName(name);
  assert(
    mesh instanceof THREE.InstancedMesh && mesh.count > 0,
    '重复细件必须实例化',
  );
  const vertices = mesh.geometry.getAttribute('position');
  for (let i = 0; i < mesh.count; i++) {
    const matrix = new THREE.Matrix4();
    mesh.getMatrixAt(i, matrix);
    let minGap = Infinity;
    let maxGap = -Infinity;
    for (let j = 0; j < vertices.count; j++) {
      const point = new THREE.Vector3()
        .fromBufferAttribute(vertices, j)
        .applyMatrix4(matrix);
      const heights = cookieMeshes
        .map(cookie => top(cookie, point.x, point.z))
        .filter(y => y !== undefined);
      assert(heights.length > 0, '每片配料必须落在真实饼面范围内');
      const gap = point.y - Math.max(...heights);
      minGap = Math.min(minGap, gap);
      maxGap = Math.max(maxGap, gap);
    }
    assert(
      minGap <= 0.00001 && maxGap > 0.0001,
      `${name} 第 ${i} 件必须嵌入并露出真实饼面`,
    );
  }
}

const bounds = new THREE.Box3().setFromObject(root);
assert(Math.abs(bounds.min.y) < 1e-7, '组件原点必须接触桌面');
assert(bounds.max.y <= 0.105, '高度需维持既有尺度');
assert(
  bounds.min.x >= -0.195 &&
    bounds.max.x <= 0.195 &&
    bounds.min.z >= -0.195 &&
    bounds.max.z <= 0.195,
  '盘子包围半径约 .19',
);
let triangles = 0;
let draws = 0;
root.traverse(object => {
  if (!(object instanceof THREE.Mesh)) return;
  draws++;
  assert(object.name && object.userData.part, '每件细节需可定位');
  assert.equal(object.material.side, THREE.FrontSide);
  const geometryTriangles =
    (object.geometry.index?.count ??
      object.geometry.getAttribute('position').count) / 3;
  triangles +=
    geometryTriangles *
    (object instanceof THREE.InstancedMesh ? object.count : 1);
});
assert(triangles <= 25000, '有效三角预算包含全部实例');
assert(draws <= 12, '绘制预算必须满足上限');
assert.equal(triangles, root.userData.triangleCount);
console.log(
  JSON.stringify(
    {
      ok: true,
      triangles,
      draws,
      bounds: root.userData.bounds,
      cookies: 5,
      supports: '3 on ceramic well + 2 on lower cookie crowns',
    },
    null,
    2,
  ),
);
