const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
const THREE = require('three');

const source = fs.readFileSync(
  path.join(__dirname, '../src/lib/scene/props/Candle.ts'),
  'utf8',
);
const exportsObject = {};
const code = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
vm.runInNewContext(code, { exports: exportsObject, require });
const candle = exportsObject.createCandle();
const { root } = candle;
const named = name => {
  const object = root.getObjectByName(name);
  assert(object, `${name} exists`);
  return object;
};
const wax = named('candle-wax');
const holder = named('candle-holder');
const flame = named('candle-flame');
const pivot = named('candle-flame-pivot');
const wick = named('candle-wick');
const ember = named('candle-wick-ember');
const boundsOf = object => {
  root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(object);
};
const close = (a, b, tolerance = 1e-6) =>
  assert(Math.abs(a - b) < tolerance, `${a} ~= ${b}`);

function closedSurface(geometry) {
  const edges = new Map();
  const index = geometry.getIndex();
  const positions = geometry.getAttribute('position');
  assert(index);
  let volume = 0;
  for (let i = 0; i < index.count; i += 3) {
    const triangle = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const a = new THREE.Vector3().fromBufferAttribute(positions, triangle[0]);
    const b = new THREE.Vector3().fromBufferAttribute(positions, triangle[1]);
    const c = new THREE.Vector3().fromBufferAttribute(positions, triangle[2]);
    assert(
      b.clone().sub(a).cross(c.clone().sub(a)).length() > 1e-12,
      'no collapsed faces',
    );
    volume += a.dot(b.clone().cross(c)) / 6;
    for (let edge = 0; edge < 3; edge++) {
      const x = triangle[edge];
      const y = triangle[(edge + 1) % 3];
      const key = x < y ? `${x}:${y}` : `${y}:${x}`;
      const value = edges.get(key) ?? { count: 0, winding: 0 };
      value.count++;
      value.winding += x < y ? 1 : -1;
      edges.set(key, value);
    }
  }
  for (const edge of edges.values()) {
    assert.equal(
      edge.count,
      2,
      'closed manifold with no open circumference seam',
    );
    assert.equal(
      edge.winding,
      0,
      'adjacent faces use consistent outward winding',
    );
  }
  assert(volume > 0, 'outward-facing positive volume');
}
for (const mesh of [wax, holder, named('candle-wax-tears'), flame])
  closedSurface(mesh.geometry);

const waxBounds = boundsOf(wax);
const holderBounds = boundsOf(holder);
close(holderBounds.min.y, 0);
const seatRay = new THREE.Raycaster(
  new THREE.Vector3(0, 0.04, 0),
  new THREE.Vector3(0, -1, 0),
);
const waxBottomRay = new THREE.Raycaster(
  new THREE.Vector3(0, 0, 0),
  new THREE.Vector3(0, 1, 0),
);
const seatContact = seatRay.intersectObject(holder)[0];
const waxContact = waxBottomRay.intersectObject(wax)[0];
assert(
  seatContact && waxContact,
  'closed surfaces can be raycast from either side of the seat',
);
close(seatContact.point.y, waxContact.point.y);
assert(
  holderBounds.max.y > waxBounds.min.y,
  'raised holder lip surrounds the wax foot',
);
assert(
  waxBounds.max.y - waxBounds.min.y > 0.15 &&
    waxBounds.max.y - waxBounds.min.y < 0.154,
);
assert(
  waxBounds.max.x - waxBounds.min.x > 0.128 &&
    waxBounds.max.x - waxBounds.min.x < 0.133,
);
const waxPositions = wax.geometry.getAttribute('position');
const ringRadius = (ring, i) =>
  Math.hypot(
    waxPositions.getX(ring * 64 + i),
    waxPositions.getZ(ring * 64 + i),
  );
for (let i = 0; i < 64; i++) {
  assert(
    ringRadius(7, i) - ringRadius(9, i) > 0.017,
    'rounded lip has real radial thickness',
  );
  assert(
    waxPositions.getY(7 * 64 + i) - waxPositions.getY(11 * 64 + i) > 0.018,
    'melted pool is recessed',
  );
  assert(
    waxPositions.getY(11 * 64 + i) - waxBounds.min.y > 0.13,
    'pool retains solid wax beneath',
  );
}
const rimHeights = Array.from({ length: 64 }, (_, i) =>
  waxPositions.getY(7 * 64 + i),
);
assert(
  Math.max(...rimHeights) - Math.min(...rimHeights) > 0.002,
  'soft irregular melted rim',
);
assert.equal(waxPositions.count, 13 * 64 + 2);
assert(
  wax.material[1].roughness < wax.material[0].roughness,
  'pool catches a small glossy reflection',
);

const metadata = root.userData.canonicalSize;
assert.equal(metadata.radialSegments, 64);
const wickBounds = boundsOf(wick);
const flameBounds = boundsOf(flame);
assert(
  wickBounds.min.y < metadata.poolY && wickBounds.max.y > metadata.flameBase,
  'wick emerges from pool into flame',
);
assert(
  flameBounds.min.y < ember.position.y && ember.position.y < flameBounds.max.y,
  'ember connects to the fire',
);
assert(
  ember.position.distanceTo(
    new THREE.Vector3(pivot.position.x, ember.position.y, pivot.position.z),
  ) < 0.001,
  'wick and flame aligned',
);
assert(flameBounds.max.x - flameBounds.min.x < 0.024, 'small slender flame');
assert(flameBounds.max.y - flameBounds.min.y > 0.06);
assert.equal(
  pivot.children.length,
  1,
  'one continuous surface, no crossed flame planes or opaque core overlay',
);
assert.equal(
  flame.material.side,
  THREE.FrontSide,
  'back surfaces cannot stack through the flame',
);
assert.equal(flame.material.depthWrite, false);
assert.equal(flame.material.transparent, true);
assert(!flame.material.uniforms.time, 'shader has no animation clock');
const flamePositions = flame.geometry.getAttribute('position');
for (let ring = 0; ring < 28; ring++) {
  for (let i = 0; i < 64; i++) {
    const a = new THREE.Vector3().fromBufferAttribute(
      flamePositions,
      ring * 64 + i,
    );
    const b = new THREE.Vector3().fromBufferAttribute(
      flamePositions,
      (ring + 1) * 64 + i,
    );
    assert(a.distanceTo(b) < 0.0032, 'flame rings change smoothly');
  }
}
const tip = new THREE.Vector3().fromBufferAttribute(
  flamePositions,
  flamePositions.count - 1,
);
for (let i = 0; i < 64; i++) {
  const ringTip = new THREE.Vector3().fromBufferAttribute(
    flamePositions,
    28 * 64 + i,
  );
  assert(
    tip.distanceTo(ringTip) < 0.0001,
    'tip cap follows curved centre without a flat closing spur',
  );
}

let objects = 0;
let meshes = 0;
let lights = 0;
let triangles = 0;
let vertices = 0;
let draws = 0;
root.traverse(object => {
  objects++;
  if (object.isLight) lights++;
  if (!object.isMesh) return;
  meshes++;
  triangles +=
    (object.geometry.getIndex()?.count ??
      object.geometry.getAttribute('position').count) / 3;
  vertices += object.geometry.getAttribute('position').count;
  draws += Array.isArray(object.material) ? object.geometry.groups.length : 1;
});
assert.equal(lights, 0, 'no added point lights');
assert(meshes <= 6 && objects <= 9 && draws <= 8, 'small object/draw budget');
assert(vertices < 5500 && triangles < 10500, 'bounded geometry');
const originalGeometry = flame.geometry;
const originalPositions = flamePositions.array;
let lastScale = 1;
for (let sample = 0; sample < 60 * 30; sample++) {
  candle.update(sample / 60);
  assert(Math.abs(pivot.scale.y - 1) <= 0.01601, 'gentle breathing only');
  assert(
    Math.abs(pivot.scale.y - lastScale) < 0.0007,
    'no large frame-to-frame flash',
  );
  assert(Math.abs(pivot.rotation.z) <= 0.01201, 'slight lean');
  assert(
    flame.material.uniforms.glow.value > 0.988 &&
      flame.material.uniforms.glow.value < 1.012,
  );
  lastScale = pivot.scale.y;
}
assert.equal(
  flame.geometry,
  originalGeometry,
  'animation never rebuilds geometry',
);
assert.equal(flame.geometry.getAttribute('position').array, originalPositions);
candle.update(7, true);
close(pivot.scale.y, 1);
close(pivot.rotation.z, 0);
close(flame.material.uniforms.glow.value, 1);
candle.update(117, true);
close(pivot.scale.y, 1);
close(pivot.rotation.z, 0);
candle.setBurning(false);
assert.equal(pivot.visible, false);
assert.equal(ember.visible, false);
assert.equal(wick.visible, true, 'charred wick remains when extinguished');
assert.equal(wax.material[0].emissiveIntensity, 0);
assert.equal(wax.material[1].emissiveIntensity, 0);
candle.update(33);
assert.equal(pivot.visible, false);
candle.setBurning(true);
assert.equal(pivot.visible, true);
assert.equal(ember.visible, true);
candle.update(Number.NaN);
assert(Number.isFinite(pivot.scale.y));
const unlit = exportsObject.createCandle({
  name: 'lantern-candle',
  holder: 'ceramic',
  burning: false,
});
assert.equal(unlit.root.name, 'lantern-candle');
assert.equal(unlit.root.getObjectByName('candle-flame-pivot').visible, false);
assert.equal(unlit.root.getObjectByName('candle-holder').material.metalness, 0);

candle.update(0, true);
const bounds = boundsOf(root);
console.log(
  JSON.stringify(
    {
      passed:
        'Closed wax / recessed pool / contact / continuous flame / CPU breathing / reduced motion / burning / budgets',
      objects,
      meshes,
      draws,
      vertices,
      triangles,
      bounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
    },
    null,
    2,
  ),
);
