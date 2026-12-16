const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
const {load,THREE}=await createSceneLoader();
const cup=load('src/lib/scene/props/CoffeeCup.ts').createCoffeeCup();
cup.updateMatrixWorld(true);
const shell = cup.getObjectByName('cup-thick-ceramic-shell');
const liquid = cup.getObjectByName('cup-coffee-meniscus');
const handle = cup.getObjectByName('cup-curved-grip');
assert(
  shell && liquid && handle,
  'Inspectable shell, coffee and handle must exist',
);

// Every shell edge belongs to exactly two triangles: no holes, unjoined seams or thin sheets.
const vertices = shell.geometry.getAttribute('position');
const index = shell.geometry.index;
const edges = new Map();
const a = new THREE.Vector3();
const b = new THREE.Vector3();
const c = new THREE.Vector3();
for (let i = 0; i < index.count; i += 3) {
  const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
  a.fromBufferAttribute(vertices, ids[0]);
  b.fromBufferAttribute(vertices, ids[1]);
  c.fromBufferAttribute(vertices, ids[2]);
  assert(
    b.sub(a).cross(c.sub(a)).lengthSq() > 1e-20,
    'No zero-area pole triangles',
  );
  for (let j = 0; j < 3; j++) {
    const u = ids[j];
    const v = ids[(j + 1) % 3];
    const key = u < v ? `${u}:${v}` : `${v}:${u}`;
    edges.set(key, (edges.get(key) || 0) + 1);
  }
}
assert(
  [...edges.values()].every(count => count === 2),
  'Ceramic must be a closed manifold',
);

const ray = new THREE.Raycaster();
shell.material.side = THREE.DoubleSide;
ray.set(new THREE.Vector3(0, 0.08, 1), new THREE.Vector3(0, 0, -1));
const hits = ray
  .intersectObject(shell)
  .map(hit => hit.point.z)
  .filter((z, i, all) => i === 0 || Math.abs(z - all[i - 1]) > 1e-6);
assert.equal(
  hits.length,
  4,
  'A cross-section must cross outer/inner walls on both sides',
);
assert(
  hits[0] - hits[1] >= 0.009 && hits[0] - hits[1] <= 0.016,
  'Actual ceramic thickness should be plausible',
);
ray.set(new THREE.Vector3(0, 0.2, 0), new THREE.Vector3(0, -1, 0));
const floorHits = ray.intersectObject(shell);
assert(
  floorHits[0].point.y < 0.025,
  'The cup mouth must remain open to the internal floor',
);
shell.material.side = THREE.FrontSide;
ray.set(new THREE.Vector3(0, 0.2, 0), new THREE.Vector3(0, -1, 0));
assert(
  Math.abs(ray.intersectObject(liquid)[0].point.y - 0.1275) < 0.0001,
  'Coffee must sit inside the mouth',
);
assert(
  cup.userData.headspace >= 0.018,
  'Coffee needs visible room below the rim',
);
const liquidPositions = liquid.geometry.getAttribute('position');
let liquidMin = Infinity;
let liquidMax = -Infinity;
for (let i = 0; i < liquidPositions.count; i++) {
  liquidMin = Math.min(liquidMin, liquidPositions.getY(i));
  liquidMax = Math.max(liquidMax, liquidPositions.getY(i));
}
assert(liquidMax - liquidMin > 0.0025, 'Liquid must have a geometric meniscus');

// A finger can pass through the middle; each tube end overlaps a rounded wall joint.
ray.set(new THREE.Vector3(0.126, 0.081, 0.1), new THREE.Vector3(0, 0, -1));
const ceramicParts = cup.children.filter(
  mesh => mesh !== liquid && mesh.material.type === 'MeshStandardMaterial',
);
assert.equal(
  ray.intersectObjects(ceramicParts).length,
  0,
  'The handle finger hole must stay unobstructed',
);
for (const label of ['upper', 'lower']) {
  const joint = cup.getObjectByName(`cup-${label}-handle-joint`);
  const anchor = new THREE.Vector3(...handle.userData[`${label}Anchor`]);
  assert(
    new THREE.Box3().setFromObject(joint).containsPoint(anchor),
    'Handle tube must meet its joint',
  );
  const gripPositions = handle.geometry.getAttribute('position');
  const start = label === 'upper' ? 0 : gripPositions.count - 13;
  for (let i = start; i < start + 13; i++) {
    const endpoint = new THREE.Vector3().fromBufferAttribute(gripPositions, i);
    handle.localToWorld(endpoint);
    joint.worldToLocal(endpoint);
    assert(
      endpoint.length() < 1,
      'Every uncapped tube endpoint must be buried inside its rounded joint',
    );
  }
  const y = anchor.y;
  ray.set(new THREE.Vector3(0, y, 1), new THREE.Vector3(0, 0, -1));
  const wallRadius = ray.intersectObject(shell)[0].point.z;
  const bounds = new THREE.Box3().setFromObject(joint);
  assert(
    bounds.min.x < wallRadius && bounds.max.x > wallRadius,
    'Joining pad must physically overlap the outside wall',
  );
}

const bounds = new THREE.Box3().setFromObject(cup);
assert(Math.abs(bounds.min.y) < 1e-8, 'Root must sit on its support at y=0');
assert(
  Math.abs(bounds.max.y - 0.15) < 1e-6,
  'Cup height must stay near its established scale',
);
assert(
  bounds.max.x < 0.18 && bounds.min.x > -0.1,
  'Handle and body must fit a bounded footprint',
);
assert(
  cup.userData.radialSegments >= 64,
  'Circular silhouettes need at least 64 angular samples',
);
let triangles = 0;
cup.traverse(object => {
  if (!(object instanceof THREE.Mesh)) return;
  assert(
    object.name && object.userData.part,
    'Each mesh must be named and inspectable',
  );
  assert.equal(
    object.material.side,
    THREE.FrontSide,
    'Closed opaque surfaces should avoid double-sided rendering',
  );
  assert(!object.material.transmission, 'No costly transmission material');
  triangles +=
    (object.geometry.index?.count ??
      object.geometry.getAttribute('position').count) / 3;
});
assert(triangles <= 15000, 'Cup geometry must respect its triangle budget');
assert(
  cup.children.length <= 7,
  'Cup must respect its draw-call budget before scene batching',
);
assert.equal(triangles, cup.userData.triangleCount);
console.log(
  JSON.stringify(
    {
      ok: true,
      triangles,
      meshes: cup.children.length,
      bounds: cup.userData.bounds,
      headspace: cup.userData.headspace,
    },
    null,
    2,
  ),
);

})().catch(error=>{console.error(error);process.exitCode=1;});
