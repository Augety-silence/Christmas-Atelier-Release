const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript');
const { execFileSync } = require('node:child_process');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const module = load('src/lib/scene/exterior/NeighbourSplitFirewood.ts');
  const log = module.splitFirewoodGeometry(), p = log.attributes.position;
  const edges = new Map();
  const vertex = i => new THREE.Vector3().fromBufferAttribute(p, i);
  const key = i => vertex(i).toArray().map(x => x.toFixed(6)).join(',');
  for (let i = 0; i < p.count; i += 3) {
    const a = vertex(i), b = vertex(i + 1), c = vertex(i + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    const centre = a.clone().add(b).add(c).divideScalar(3).sub(new THREE.Vector3(0, -.037 / 3, 0));
    assert(n.length() > 1e-6 && n.dot(centre) > 0, '每个面非退化、朝外');
    for (let side = 0; side < 3; side++) {
      const edge = [key(i + side), key(i + (side + 1) % 3)].sort().join('|');
      edges.set(edge, (edges.get(edge) || 0) + 1);
    }
  }
  assert([...edges.values()].every(n => n === 2), '切面和外皮形成闭合劈柴');
  assert.equal(p.count / 3, 12);
  const old = {};
  const file = 'src/lib/scene/exterior/NeighbourCraft.ts';
  vm.runInNewContext(ts.transpileModule(execFileSync('git', ['show', '7806751:' + file], { encoding: 'utf8' }),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { exports: old, require: name => { assert.equal(name, 'three'); return THREE; } });
  const world = load('src/lib/scene/landscape.ts').createLandscape(); world.root.updateMatrixWorld(true);
  const houses = [1, 2, 3].map(n => world.root.getObjectByName('neighbour-house-' + n));
  let supportContacts = 0, snowContacts = 0, unchangedVertices = 0, shiftedPlanterVertices = 0, maximumDifference = 0;
  for (const [index, house] of houses.entries()) {
    const mesh = house.getObjectByName('neighbour-timber-details'), current = mesh.geometry;
    assert(!mesh.isInstancedMesh && !mesh.castShadow && !current.groups.length);
    const oldRoot = new THREE.Group(), box = new THREE.BoxGeometry(1, 1, 1);
    const material = house.getObjectByName('timber-house').material;
    old.addNeighbourCraft(oldRoot, index, box, Object.fromEntries(['timber','trim','seam','metal','pine','snow','window'].map(k => [k,material])));
    const previous = oldRoot.getObjectByName('neighbour-timber-details'), matrix = new THREE.Matrix4();
    let offset = 0, oldLogs = 0, replacedShutters = 0, preservedParts = 0;
    for (let i = 0; i < previous.count; i++) {
      previous.getMatrixAt(i, matrix);
      const scale = new THREE.Vector3().setFromMatrixScale(matrix);
      if (Math.abs(scale.x - .19) < 1e-6 && Math.abs(scale.y - .074) < 1e-6 && Math.abs(scale.z - .23) < 1e-6) { oldLogs++; continue; }
      if (Math.abs(scale.x - .22) < 1e-6 && Math.abs(scale.y - 1.02) < 1e-6 && Math.abs(scale.z - .055) < 1e-6) { replacedShutters++; continue; }
      const geometry = box.toNonIndexed().applyMatrix4(matrix);
      const planterPart = Math.abs(scale.x - .94) < 1e-6 && [ .035, .17 ].some(y=>Math.abs(scale.y-y)<1e-6) ||
        Math.abs(scale.x - .035) < 1e-6 && Math.abs(scale.y - .17) < 1e-6 && Math.abs(scale.z - .235) < 1e-6;
      if(planterPart) { geometry.translate(0,0,.075); shiftedPlanterVertices += geometry.attributes.position.count; }
      const centre = new THREE.Vector3().setFromMatrixPosition(matrix);
      if (planterPart) centre.z += .075;
      const matches = mesh.userData.originalTimberParts.map((part,n) => ({part,n})).filter(({part}) =>
        new THREE.Vector3(...part.position).distanceTo(centre) < 1e-6 && new THREE.Vector3(...part.size).distanceTo(scale) < 1e-6);
      assert.equal(matches.length, 1, '每个未改动木构仍能独立匹配真实合批位置');
      offset = matches[0].n * 36; preservedParts++;
      for (let n = 0; n < geometry.attributes.position.count; n++) {
        const difference = new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, n)
          .distanceTo(new THREE.Vector3().fromBufferAttribute(current.attributes.position, offset + n));
        assert(difference < 1e-6, '原木构件顶点保持相同位置');
        maximumDifference = Math.max(maximumDifference, difference); if(!planterPart)unchangedVertices++;
        assert.equal(current.attributes.neighbourLogEnd.getX(offset + n), 0);
        for (const axis of ['getX','getY']) assert.equal(current.attributes.uv[axis](offset + n), geometry.attributes.uv[axis](n));
      }
      geometry.dispose();
    }
    assert.equal(oldLogs, 9); assert.equal(replacedShutters, index === 1 ? 0 : 2);
    assert.equal(preservedParts + replacedShutters + oldLogs, previous.count);
    offset = mesh.userData.baseVertexCount;
    const centres = mesh.userData.splitLogCentres;
    assert.equal(centres.length, 9);
    const probes = centres.map(centre => {
      const m = new THREE.Mesh(log, new THREE.MeshBasicMaterial());
      m.matrixAutoUpdate = false;
      m.matrix.makeTranslation(...centre).premultiply(house.matrixWorld); m.updateMatrixWorld(true); return m;
    });
    const ray = new THREE.Raycaster();
    for (let i = 0; i < centres.length; i++) {
      for (let n = 0; n < p.count; n++) {
        const q = vertex(n).add(new THREE.Vector3(...centres[i]));
        assert(q.distanceTo(new THREE.Vector3().fromBufferAttribute(current.attributes.position, offset + i * p.count + n)) < 1e-6,
          '承托夹具与实际合批劈柴使用同一形状');
      }
      const centre = centres[i];
      if (i < 4) {
        const point = house.localToWorld(new THREE.Vector3(centre[0], centre[1] - .037, centre[2]));
        ray.set(point.clone().add(new THREE.Vector3(0,.002,0)), new THREE.Vector3(0,-1,0));
        const hit = ray.intersectObject(mesh)[0];
        assert(hit && Math.abs(hit.point.y - point.y) < 1e-6, '底层劈柴真实落在原托盘'); supportContacts++;
      } else for (const side of [-1, 1]) {
        const point = house.localToWorld(new THREE.Vector3(centre[0] + side * .095, centre[1] - .037, centre[2]));
        ray.set(point.clone().add(new THREE.Vector3(0,.002,0)), new THREE.Vector3(0,-1,0));
        const lower = probes.filter((_, n) => centres[n][1] < centre[1] - .01);
        const hit = ray.intersectObjects(lower)[0];
        assert(hit && Math.abs(hit.point.y - point.y) < 1e-6, '上层两个边缘都由下层斜面承托'); supportContacts++;
      }
    }
    const snow = house.getObjectByName('neighbour-snow-details'), m = new THREE.Matrix4();
    let cap;
    for (let i = 0; i < snow.count; i++) { snow.getMatrixAt(i,m); if (Math.abs(m.elements[0] - .5) < 1e-6 && Math.abs(m.elements[5] - .022) < 1e-6) cap = m.clone(); }
    assert(cap);
    for (const centre of centres.slice(7)) {
      assert(Math.abs(cap.elements[13] - .011 - centre[1] - .037) < 1e-6, '薄雪落在顶层柴尖'); snowContacts++;
    }
    const shader = { vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} };
    mesh.material.onBeforeCompile(shader, {});
    assert(shader.fragmentShader.includes('fwidth(logPhase)') && shader.fragmentShader.includes('vNeighbourLogEnd'));
    assert.equal(mesh.material.map, material.map);
  }
  assert.equal(supportContacts, 42); assert.equal(snowContacts, 6);
  console.log(JSON.stringify({ houses: 3, splitLogs: 27, logTriangles: 324, oldLogTriangles: 324,
    supportContacts, snowContacts, unchangedVertices, shiftedPlanterVertices, maximumDifference, addedDraws: 0, addedTextures: 0, addedLights: 0 }));
})().catch(error => { console.error(error); process.exitCode = 1; });
