const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const THREE = require('three');

const filename = path.resolve(
  __dirname,
  '../src/lib/scene/props/PottedPlant.ts',
);
const compiled = new Module(filename, module);
compiled.filename = filename;
compiled.paths = Module._nodeModulePaths(path.dirname(filename));
compiled._compile(
  ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  }).outputText,
  filename,
);
const plant = compiled.exports.createPottedPlant();
plant.updateMatrixWorld(true);
const get = name => {
  const mesh = plant.getObjectByName(name);
  assert(mesh, `${name} exists`);
  return mesh;
};
const shell = get('plant-thick-terracotta-shell');
const soil = get('plant-recessed-soil');
const stems = get('plant-flexible-stems-and-petioles');
const leaves = get('plant-curved-leaf-blades');
const stones = get('plant-soil-pebbles');
const veins = get('plant-raised-leaf-veins');

// 每条边恰有两个相反方向的相邻面，并有朝外的正体积。
function closedSurface(geometry, start = 0, count = geometry.index.count) {
  const edges = new Map();
  const p = geometry.attributes.position;
  const index = geometry.index;
  let volume = 0;
  for (let i = start; i < start + count; i += 3) {
    const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const [a, b, c] = ids.map(id =>
      new THREE.Vector3().fromBufferAttribute(p, id),
    );
    assert(
      b.clone().sub(a).cross(c.clone().sub(a)).lengthSq() > 1e-24,
      'No collapsed triangles',
    );
    volume += a.dot(b.clone().cross(c)) / 6;
    for (let j = 0; j < 3; j++) {
      const u = ids[j];
      const v = ids[(j + 1) % 3];
      const key = u < v ? `${u}:${v}` : `${v}:${u}`;
      const edge = edges.get(key) || { count: 0, winding: 0 };
      edge.count++;
      edge.winding += u < v ? 1 : -1;
      edges.set(key, edge);
    }
  }
  for (const edge of edges.values()) {
    assert.equal(edge.count, 2, 'Closed welded shell without an open seam');
    assert.equal(edge.winding, 0, 'Consistent adjacent face winding');
  }
  assert(volume > 0, 'Outward-facing volume');
}
closedSurface(shell.geometry);
closedSurface(soil.geometry);
closedSurface(stems.geometry);
closedSurface(veins.geometry);
for (const leaf of leaves.userData.leaves)
  closedSurface(leaves.geometry, leaf.indexStart, leaf.indexCount);

const shellBounds = new THREE.Box3().setFromObject(shell);
assert(Math.abs(shellBounds.min.y) < 1e-8, 'Foot ring rests at y=0');
assert(Math.abs(shellBounds.max.y - 0.39) < 1e-6, 'Established pot height');
assert(
  shellBounds.max.x > 0.249 && shellBounds.max.x < 0.253,
  'Pot radius remains near 0.25',
);
assert.equal(shell.material.side, THREE.FrontSide);
const ray = new THREE.Raycaster();
shell.material.side = THREE.DoubleSide;
for (const y of [0.12, 0.2, 0.3]) {
  ray.set(new THREE.Vector3(0, y, 1), new THREE.Vector3(0, 0, -1));
  const hits = ray
    .intersectObject(shell)
    .map(hit => hit.point.z)
    .filter((z, i, all) => i === 0 || Math.abs(z - all[i - 1]) > 1e-6);
  assert.equal(hits.length, 4, 'A section crosses both outer and inner walls');
  assert(
    hits[0] - hits[1] > 0.013 && hits[0] - hits[1] < 0.027,
    'Real ceramic wall thickness',
  );
}
ray.set(new THREE.Vector3(0, 0.5, 0), new THREE.Vector3(0, -1, 0));
assert(
  Math.abs(ray.intersectObject(shell)[0].point.y - 0.058) < 1e-6,
  'Open mouth reaches inner floor',
);
shell.material.side = THREE.FrontSide;
const zones = new Set(shell.userData.profile.map(p => p.zone));
for (const zone of [
  'foot-ring',
  'rolled-rim',
  'inner-floor',
  'inner-wall',
  'outer-wall',
])
  assert(zones.has(zone), `${zone} belongs to the continuous ceramic section`);
const soilBounds = new THREE.Box3().setFromObject(soil);
assert(soilBounds.max.y < shellBounds.max.y - 0.025, 'Visible soil headspace');
const soilPositions = soil.geometry.attributes.position;
const topY = Array.from({ length: 801 }, (_, i) => soilPositions.getY(i));
assert(
  Math.max(...topY) - Math.min(...topY) > 0.008,
  'Actual uneven soil surface',
);
assert(
  soilBounds.max.x < 0.226 && soilBounds.min.y > 0.3,
  'Soil sits inside the mouth',
);
// 土壤外圈略埋入真实内壁，避免周围出现亮缝。
for (let i = 0; i < 80; i += 8) {
  const point = new THREE.Vector3().fromBufferAttribute(soilPositions, 721 + i);
  const direction = new THREE.Vector3(-point.x, 0, -point.z).normalize();
  ray.set(
    new THREE.Vector3(point.x, point.y, point.z).addScaledVector(
      direction,
      -0.02,
    ),
    direction,
  );
  shell.material.side = THREE.DoubleSide;
  const hits = ray.intersectObject(shell);
  const radial = Math.hypot(point.x, point.z);
  assert(
    hits.some(
      hit => Math.abs(Math.hypot(hit.point.x, hit.point.z) - radial) < 0.0015,
    ),
    'Soil edge meets inner wall',
  );
}
shell.material.side = THREE.FrontSide;

for (const contact of stems.userData.contacts) {
  const root = new THREE.Vector3(...contact.root);
  ray.set(new THREE.Vector3(root.x, 0.5, root.z), new THREE.Vector3(0, -1, 0));
  const top = ray.intersectObject(soil)[0];
  assert(
    top && top.point.y > root.y && top.point.y - root.y < 0.01,
    'Stem starts embedded in soil',
  );
  const end = new THREE.Vector3(...contact.leaf);
  ray.set(
    end.clone().add(new THREE.Vector3(0, 0.02, 0)),
    new THREE.Vector3(0, -1, 0),
  );
  const leafHits = ray.intersectObject(leaves);
  assert(
    leafHits.some(hit => hit.point.distanceTo(end) < 0.004),
    'Petiole physically meets leaf blade',
  );
}
const instanceMatrix = new THREE.Matrix4();
stones.geometry.computeBoundingBox();
for (let i = 0; i < stones.count; i++) {
  stones.getMatrixAt(i, instanceMatrix);
  const bounds = stones.geometry.boundingBox;
  const instanceBounds = bounds.clone().applyMatrix4(instanceMatrix);
  const contact = stones.userData.contacts[i];
  assert(
    instanceBounds.min.y < contact[1] && instanceBounds.max.y > contact[1],
    'Pebble partly embedded in soil',
  );
}
assert(
  stones.isInstancedMesh && stones.count === 7,
  'Small pebbles share one draw',
);

// 叶子在局部法向上有真实拱度与卷边；上下表面使用不同顶点色。
const lp = leaves.geometry.attributes.position;
const lc = leaves.geometry.attributes.color;
for (const leaf of leaves.userData.leaves) {
  const base = new THREE.Vector3(...leaf.base);
  const normal = new THREE.Vector3(...leaf.normal);
  let min = Infinity;
  let max = -Infinity;
  let colorMin = Infinity;
  let colorMax = -Infinity;
  for (let j = leaf.vertexStart; j < leaf.vertexStart + leaf.vertexCount; j++) {
    const height = new THREE.Vector3()
      .fromBufferAttribute(lp, j)
      .sub(base)
      .dot(normal);
    min = Math.min(min, height);
    max = Math.max(max, height);
    const luminance = lc.getX(j) + lc.getY(j) + lc.getZ(j);
    colorMin = Math.min(colorMin, luminance);
    colorMax = Math.max(colorMax, luminance);
  }
  assert(max - min > 0.04, 'Leaf has geometric arch and drooping pointed tip');
  assert(colorMax > colorMin * 1.5, 'Leaf back is visibly darker');
  const centerIndex = leaf.vertexStart + 2 + 11 * 11 + 5;
  const edgeIndex = leaf.vertexStart + 2 + 11 * 11;
  const center = new THREE.Vector3().fromBufferAttribute(lp, centerIndex);
  const edge = new THREE.Vector3().fromBufferAttribute(lp, edgeIndex);
  assert(
    edge.clone().sub(center).dot(normal) > 0.0001,
    'Lightly rolled edge is modeled',
  );
}
assert.equal(leaves.userData.leaves.length, 9);
assert(
  veins.geometry.attributes.position.count > 1000,
  'Curved vein geometry exists',
);

let triangles = 0;
let draws = 0;
plant.traverse(mesh => {
  assert(!mesh.isLight, 'No added light sources');
  if (!mesh.isMesh) return;
  assert(mesh.name && mesh.userData.part, 'Named inspectable meshes');
  assert.equal(
    mesh.material.side,
    THREE.FrontSide,
    'Opaque surfaces use outward normals',
  );
  assert(
    !mesh.material.transparent && !mesh.material.transmission,
    'No expensive transparent material',
  );
  const normal = mesh.geometry.attributes.normal;
  const position = mesh.geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    assert(
      Number.isFinite(position.getX(i)) &&
        Number.isFinite(position.getY(i)) &&
        Number.isFinite(position.getZ(i)),
      'Finite positions',
    );
    const n = new THREE.Vector3().fromBufferAttribute(normal, i);
    assert(
      Number.isFinite(n.length()) && n.length() > 0.95 && n.length() < 1.05,
      'Finite unit normals',
    );
  }
  triangles +=
    ((mesh.geometry.index?.count || position.count) / 3) *
    (mesh.isInstancedMesh ? mesh.count : 1);
  draws += Array.isArray(mesh.material) ? mesh.geometry.groups.length : 1;
});
const bounds = new THREE.Box3().setFromObject(plant);
const size = bounds.getSize(new THREE.Vector3());
assert(Math.abs(bounds.min.y) < 1e-8, 'Bottom-origin group');
assert(
  bounds.max.y > 0.935 && bounds.max.y < 0.98,
  'Overall leaf height stays near 0.96',
);
assert(size.x <= 0.75 && size.z <= 0.75, 'Preserved window-side footprint');
assert(triangles <= 35000 && draws <= 12, 'Rendering budget');
assert.equal(triangles, plant.userData.triangleCount);
assert.equal(draws, plant.userData.drawCalls);
console.log(
  JSON.stringify(
    {
      ok: true,
      triangles,
      draws,
      leafCount: plant.userData.leafCount,
      bounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
      size: size.toArray(),
    },
    null,
    2,
  ),
);
