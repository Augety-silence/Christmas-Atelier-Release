const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const file = 'src/lib/scene/exterior/GroundHazeScatteringCandidate.ts';
  const { installGroundHazeScatteringCandidate: install } = load(file);
  const material = new THREE.MeshStandardMaterial(), geometry = new THREE.BoxGeometry();
  const root = new THREE.Group(); root.add(new THREE.Mesh(geometry, material));
  const hook = material.onBeforeCompile, key = material.customProgramCacheKey;
  const original = { position: geometry.attributes.position.array.slice(), material, map: material.map };
  const stock = () => ({ uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader });
  const color = new THREE.Color('#91a8b8');
  const candidate = install(root, { color, parameters: { density: .018, height: 1.6, nearStart: 6, nearEnd: 20, maxOpacity: .24 } });
  const shader = stock(); material.onBeforeCompile(shader, {});
  assert(shader.fragmentShader.includes('uniform vec3 groundHazeScatterColor;'));
  assert(shader.fragmentShader.includes('mix(gl_FragColor.rgb, groundHazeScatterColor, groundHazeAmount'));
  assert(shader.fragmentShader.includes('#include <fog_fragment>'), '基础fog保留');
  assert.deepEqual(shader.uniforms.groundHazeScatterColor.value.toArray(), color.toArray());
  color.set('#ffffff'); assert.notDeepEqual(shader.uniforms.groundHazeScatterColor.value.toArray(), color.toArray(), '拷贝颜色不随调用方后续修改');
  const liveHook = material.onBeforeCompile, liveKey = material.customProgramCacheKey;
  assert.throws(() => install(root, { color }), /已有/); assert.equal(material.onBeforeCompile, liveHook); assert.equal(material.customProgramCacheKey, liveKey);
  candidate.dispose(); candidate.dispose(); assert.equal(material.onBeforeCompile, hook); assert.equal(material.customProgramCacheKey, key);
  assert.equal(shader.uniforms.groundHazeEnabled.value, 0);
  assert.deepEqual(geometry.attributes.position.array, original.position); assert.equal(material.map, original.map);
  const protection = new THREE.Group(); protection.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
  const guarded = install(root, { color, protectedRoots: [protection] }); assert.equal(guarded.stats().scatteringMaterials, 0); guarded.dispose();
  const thirdParty = install(root, { color }), thirdShader = stock(); material.onBeforeCompile(thirdShader, {});
  const foreign = () => {}, foreignKey = () => 'foreign'; material.onBeforeCompile = foreign; material.customProgramCacheKey = foreignKey;
  thirdParty.dispose(); assert.equal(material.onBeforeCompile, foreign); assert.equal(material.customProgramCacheKey, foreignKey);
  assert.equal(thirdShader.uniforms.groundHazeEnabled.value, 0); material.onBeforeCompile = hook; material.customProgramCacheKey = key;
  const bad = new THREE.Color(); bad.r = NaN; assert.throws(() => install(root, { color: bad }), /有限/);
  material.onBeforeCompile = () => { throw new Error('injected-hook-failure'); };
  const failed = install(root, { color });
  assert.throws(() => { try { material.onBeforeCompile(stock(), {}); } finally { failed.dispose(); } }, /injected/);
  assert.equal(material.onBeforeCompile.toString(), "() => { throw new Error('injected-hook-failure'); }");
  const sha = value => crypto.createHash('sha256').update(fs.readFileSync(value)).digest('hex');
  const report = { ok: true, sourceSha256: sha(file), baseSourceSha256: sha('src/lib/scene/exterior/GroundHazeCandidate.ts'),
    candidateOnly: true, parameters: candidate.parameters, linearColor: candidate.color.toArray(), stats: candidate.stats(),
    originalFogAndGeometryMapPreserved: true, copiedColor: true, overlapRejected: true,
    protectionAndExternalHooksPreserved: true, exceptionFinallyRestored: true,
    scope: '实际Standard shader hook、保护共享材质和恢复契约；不等于WebGL编译、实际画面或性能证据。' };
  fs.writeFileSync('docs/exploration/ground-haze-scattering-qa.json', JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report));
})().catch(error => { console.error(error); process.exitCode = 1; });
