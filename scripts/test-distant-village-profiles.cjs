const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const village = load('src/lib/scene/exterior/DistantVillage.ts').createDistantVillage(() => 0);
  const body = village.getObjectByName('distant-village-solid-houses');
  const windows = village.getObjectByName('distant-village-warm-windows');
  const rise = body.geometry.getAttribute('villageRoofRise');
  const shapes = new Map(), matrix = new THREE.Matrix4(), position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion(), scale = new THREE.Vector3();
  const shader = { vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader, uniforms: {} };
  body.material.onBeforeCompile(shader, {});
  assert(shader.vertexShader.includes('transformed.y = 0.66 + (transformed.y - 0.66) * villageRoofRise'));
  const transforms = [], profiles = new Map();
  for (let i = 0; i < body.count; i++) {
    body.getMatrixAt(i, matrix); transforms.push(matrix.clone()); matrix.decompose(position, quaternion, scale);
    const value = rise.getX(i), name = `${value.toFixed(2)}:${(scale.z / scale.x).toFixed(2)}`;
    profiles.set(name, (profiles.get(name) || 0) + 1);
    if (shapes.has(value)) continue;
    // 依据真实实例属性变换实体顶点，检查GPU抬升后的接触与边界。
    const geometry = body.geometry.clone(), p = geometry.attributes.position;
    for (let j = 0; j < p.count; j++) if (p.getY(j) > .6) p.setY(j, .66 + (p.getY(j) - .66) * value);
    geometry.computeVertexNormals(); geometry.computeBoundingBox();
    const colors = geometry.attributes.color, bounds = geometry.boundingBox;
    assert(bounds.max.y <= body.geometry.boundingSphere.center.y + body.geometry.boundingSphere.radius + 1e-6, '最高烟囱计入GPU实例剔除边界');
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); mesh.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(); let samples = 0;
    for (const x of [-.5, -.375, -.25, -.125, 0, .125, .25, .375, .5]) for (const z of [-.49, 0, .49]) {
      ray.set(new THREE.Vector3(x, 2, z), new THREE.Vector3(0, -1, 0));
      const hits = ray.intersectObject(mesh);
      const roofLimit = .66 + .44 * value;
      const snow = hits.find(hit => colors.getY(hit.face.a) > .4 && hit.point.y < roofLimit && hit.face.normal.y < -.1);
      const wood = hits.find(hit => colors.getY(hit.face.a) < .4 && hit.point.y > .65 && hit.point.y < roofLimit && hit.face.normal.y > .1);
      assert(snow && wood); assert(Math.abs(snow.point.y - wood.point.y) < 1e-6, '三种斜顶的实体雪底与木山墙保持接触'); samples++;
    }
    shapes.set(value, { mesh, samples });
  }
  assert.equal(profiles.size, 3); assert(Array.from(profiles.values()).every(count => count === 14));
  const inverses = transforms.map(m => m.clone().invert()), windowMatrix = new THREE.Matrix4(); let backed = 0;
  for (let i = 0; i < windows.count; i++) {
    windows.getMatrixAt(i, windowMatrix); position.setFromMatrixPosition(windowMatrix);
    const owner = inverses.findIndex(inverse => {
      const p = position.clone().applyMatrix4(inverse);
      return p.y > .1 && p.y < .9 && Math.abs(p.x) < .503 && Math.abs(p.z) < .503 && Math.min(Math.abs(Math.abs(p.x) - .502), Math.abs(p.z - .502)) < 1e-5;
    });
    assert(owner >= 0);
    const probe = shapes.get(rise.getX(owner)).mesh;
    probe.matrixAutoUpdate = false; probe.matrix.copy(transforms[owner]); probe.updateMatrixWorld(true);
    const normal = new THREE.Vector3(0, 0, 1).transformDirection(windowMatrix), ray = new THREE.Raycaster();
    for (const [x, y] of [[0, 0], [-.5, -.5], [-.5, .5], [.5, -.5], [.5, .5]]) {
      const point = new THREE.Vector3(x, y, 0).applyMatrix4(windowMatrix);
      ray.set(point.clone().addScaledVector(normal, .15), normal.clone().negate());
      const hit = ray.intersectObject(probe).find(hit => probe.geometry.attributes.villageWindowJoinery.getX(hit.face.a) === 0);
      assert(hit && hit.distance > .152 && hit.distance < .165, '抬升后的阁楼窗四角仍有真实山墙承托'); backed++;
    }
  }
  assert.equal(village.children.length, 3);
  console.log(JSON.stringify({ profiles: Object.fromEntries(profiles), roofContactSamples: Array.from(shapes.values()).reduce((sum, shape) => sum + shape.samples, 0), backedWindowSamples: backed, batches: 3, addedTriangles: 0 }));
})().catch(error => { console.error(error); process.exitCode = 1; });
