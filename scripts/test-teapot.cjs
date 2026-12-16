const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const THREE = require('three');

const filename = path.resolve(__dirname, '../src/lib/scene/props/Teapot.ts');
const result = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
});
const compiled = new Module(filename, module);
compiled.filename = filename;
compiled.paths = Module._nodeModulePaths(path.dirname(filename));
compiled._compile(result.outputText, filename);
const teapot = compiled.exports.createTeapot();
teapot.updateMatrixWorld(true);
const named = name => {
  const object = teapot.getObjectByName(name);
  assert(object, `${name} must exist`);
  return object;
};
const body = named('teapot-hollow-body');
const lid = named('teapot-seated-domed-lid');
const spout = named('teapot-open-curved-spout');
const handle = named('teapot-curved-handle');
const ray = new THREE.Raycaster();
const uniqueHits = object =>
  ray
    .intersectObject(object)
    .filter(
      (hit, i, all) =>
        i === 0 || Math.abs(hit.distance - all[i - 1].distance) > 1e-6,
    );
const temporarilyDoubleSided = object => {
  const original = object.material;
  object.material = original.clone();
  object.material.side = THREE.DoubleSide;
  return () => {
    object.material.dispose();
    object.material = original;
  };
};

function closedManifold(geometry) {
  const edges = new Map();
  const positions = geometry.getAttribute('position');
  const indices = geometry.getIndex();
  let volume = 0;
  for (let i = 0; i < indices.count; i += 3) {
    const ids = [indices.getX(i), indices.getX(i + 1), indices.getX(i + 2)];
    const a = new THREE.Vector3().fromBufferAttribute(positions, ids[0]);
    const b = new THREE.Vector3().fromBufferAttribute(positions, ids[1]);
    const c = new THREE.Vector3().fromBufferAttribute(positions, ids[2]);
    assert(
      b.clone().sub(a).cross(c.clone().sub(a)).lengthSq() > 1e-20,
      'No collapsed faces',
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
    assert.equal(
      edge.count,
      2,
      'Every shell edge has two faces, including the pouring port',
    );
    assert.equal(edge.winding, 0, 'Adjacent faces share consistent winding');
  }
  assert(volume > 0, 'Closed ceramic surfaces face outward');
}
for (const mesh of [body, lid, named('teapot-round-lid-knob'), spout])
  closedManifold(mesh.geometry);

// A real cross-section passes through four interfaces rather than a thin surface.
let restore = temporarilyDoubleSided(body);
ray.set(new THREE.Vector3(0, 0.14, 1), new THREE.Vector3(0, 0, -1));
const walls = uniqueHits(body);
assert.equal(walls.length, 4, 'Two opaque walls enclose a cavity');
for (const [outer, inner] of [
  [walls[0], walls[1]],
  [walls[3], walls[2]],
]) {
  const thickness = outer.point.distanceTo(inner.point);
  assert(
    thickness >= 0.0085 && thickness <= 0.0095,
    'Actual wall thickness stays near 9 mm',
  );
}
ray.set(new THREE.Vector3(0, 0.25, 0), new THREE.Vector3(0, -1, 0));
assert(
  Math.abs(uniqueHits(body)[0].point.y - 0.02) < 1e-6,
  'Open neck reaches the recessed inner floor',
);

// Every short segment of the pouring centerline passes through the body port unobstructed.
const sections = spout.userData.sections;
for (let i = 0; i < 16; i++) {
  const start = new THREE.Vector3(...sections[i].center);
  const end = new THREE.Vector3(...sections[i + 1].center);
  const segment = end.clone().sub(start);
  ray.set(start, segment.clone().normalize());
  ray.far = segment.length();
  assert.equal(
    ray.intersectObject(body).length,
    0,
    'Spout tunnel must physically connect to the cavity',
  );
}
ray.far = Infinity;
restore();

const last = sections[sections.length - 1];
const mouth = new THREE.Vector3(...last.center);
const tangent = new THREE.Vector3(...last.tangent);
const normal = new THREE.Vector3(-tangent.y, tangent.x, 0);
assert(
  tangent.y > 0.9 && tangent.x > 0,
  'Pouring opening points upward and outward',
);
assert(last.outer - last.inner > 0.004, 'The mouth retains a ceramic wall');
restore = temporarilyDoubleSided(spout);
ray.set(
  mouth.clone().addScaledVector(tangent, 0.001),
  tangent.clone().negate(),
);
ray.far = 0.025;
assert.equal(
  ray.intersectObject(spout).length,
  0,
  'No disk caps the open mouth',
);
ray.far = Infinity;
ray.set(
  mouth.clone().addScaledVector(tangent, -0.002).addScaledVector(normal, 0.1),
  normal.clone().negate(),
);
const tubeWalls = uniqueHits(spout);
assert.equal(
  tubeWalls.length,
  4,
  'Tube contains inner and outer walls on both sides',
);
assert(
  tubeWalls[0].point.distanceTo(tubeWalls[1].point) > 0.0039,
  'Raycast verifies actual mouth wall thickness',
);

const positions = spout.geometry.getAttribute('position');
for (let row = 0; row < sections.length; row++) {
  const center = new THREE.Vector3(...sections[row].center);
  for (let j = 0; j < 64; j++) {
    const outer = new THREE.Vector3().fromBufferAttribute(
      positions,
      row * 2 * 64 + j,
    );
    const inner = new THREE.Vector3().fromBufferAttribute(
      positions,
      (row * 2 + 1) * 64 + j,
    );
    assert(Math.abs(outer.distanceTo(center) - sections[row].outer) < 1e-6);
    assert(Math.abs(inner.distanceTo(center) - sections[row].inner) < 1e-6);
    assert(
      outer.distanceTo(inner) > 0.0041,
      'The curved tube has thickness along its entire length',
    );
  }
  if (row > 0) {
    const previous = new THREE.Vector3(...sections[row - 1].tangent);
    assert(
      previous.dot(new THREE.Vector3(...sections[row].tangent)) > 0.965,
      'Spout has a continuous smooth bend',
    );
  }
}
restore();

// The lid skirt enters the opening, while the overhanging flange leaves an actual seam.
restore = temporarilyDoubleSided(body);
const restoreLid = temporarilyDoubleSided(lid);
ray.set(new THREE.Vector3(0.07, 0.4, 0), new THREE.Vector3(0, -1, 0));
const rimHit = uniqueHits(body)[0];
const lidHits = uniqueHits(lid);
const lidUnderside = lidHits[lidHits.length - 1];
const seam = lidUnderside.point.y - rimHit.point.y;
assert(
  seam > 0.002 && seam < 0.004,
  'Visible lid seam is an actual geometric gap',
);
const lidBounds = new THREE.Box3().setFromObject(lid);
assert(lidBounds.min.y < 0.232, 'The locating skirt sinks below the neck lip');
ray.set(new THREE.Vector3(0.065, 0.235, 0.1), new THREE.Vector3(0, 0, -1));
assert(
  ray.intersectObject(body).length > 0 && ray.intersectObject(lid).length > 0,
  'Lid skirt meets the annular body seat',
);
restore();
restoreLid();

// The finger opening is clear and every exposed grip end is buried in a wall pad.
ray.set(new THREE.Vector3(-0.185, 0.134, 0.2), new THREE.Vector3(0, 0, -1));
assert.equal(
  ray.intersectObjects(teapot.children).length,
  0,
  'The handle has an open finger gap',
);
for (const label of ['upper', 'lower']) {
  const joint = named(`teapot-${label}-handle-joint`);
  const anchor = new THREE.Vector3(...handle.userData[`${label}Anchor`]);
  const grip = handle.geometry.getAttribute('position');
  const start = label === 'upper' ? 0 : grip.count - 17;
  for (let i = start; i < start + 17; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(grip, i);
    handle.localToWorld(p);
    joint.worldToLocal(p);
    assert(
      p.length() < 1,
      'Uncapped grip ends lie entirely inside the solid joining pad',
    );
  }
  restore = temporarilyDoubleSided(body);
  ray.set(new THREE.Vector3(-1, anchor.y, 0), new THREE.Vector3(1, 0, 0));
  const outsideWall = uniqueHits(body)[0].point.x;
  const jointBounds = new THREE.Box3().setFromObject(joint);
  assert(
    jointBounds.min.x < outsideWall && jointBounds.max.x > outsideWall,
    'Both handle pads physically overlap the ceramic wall',
  );
  restore();
}

const bounds = new THREE.Box3().setFromObject(teapot);
assert(
  Math.abs(bounds.min.y) < 1e-8,
  'Foot ring contacts the tray at local y=0',
);
assert(
  Math.abs(bounds.max.y - 0.3) < 1e-6,
  'Teapot keeps its established 30 cm scale',
);
assert(
  bounds.min.x > -0.25 && bounds.max.x < 0.28,
  'Spout and grip remain in the established footprint',
);
assert(
  Math.abs(new THREE.Box3().setFromObject(body).max.z - 0.145) < 0.001,
  'Body retains its established radius',
);
assert(teapot.userData.radialSegments >= 64);
let triangles = 0;
let draws = 0;
teapot.traverse(object => {
  if (!object.isMesh) return;
  assert(object.name && object.userData.part, 'Every mesh is inspectable');
  assert.equal(
    object.material.side,
    THREE.FrontSide,
    'Opaque closed surfaces render front faces',
  );
  assert.equal(object.material.transparent, false);
  assert(!object.material.transmission, 'No costly glass transmission');
  const normals = object.geometry.getAttribute('normal');
  for (let i = 0; i < normals.count; i++) {
    const normal = new THREE.Vector3().fromBufferAttribute(normals, i);
    assert(normal.toArray().every(Number.isFinite), 'Normals are finite');
    assert(
      normal.lengthSq() > 0.9 && normal.lengthSq() < 1.1,
      'Normals remain normalized',
    );
  }
  triangles +=
    (object.geometry.index?.count ??
      object.geometry.getAttribute('position').count) / 3;
  draws += Array.isArray(object.material) ? object.geometry.groups.length : 1;
});
assert(
  triangles <= 30000 && draws <= 10,
  'Teapot respects its mesh and draw budget',
);
assert.equal(triangles, teapot.userData.triangleCount);
assert.equal(draws, teapot.userData.meshCount);
console.log(
  JSON.stringify(
    { ok: true, triangles, draws, seam, bounds: teapot.userData.bounds },
    null,
    2,
  ),
);
