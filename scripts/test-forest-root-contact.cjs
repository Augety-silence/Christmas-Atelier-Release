const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
process.chdir(path.resolve(__dirname, '..'));

const bytes = attribute => Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength);
const hash = value => crypto.createHash('sha256').update(value).digest('hex');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createForestRootContact } = load('src/lib/scene/exterior/ForestRootContact.ts');
  const text = fs.readFileSync('src/lib/scene/landscape.ts', 'utf8');
  const ast = ts.createSourceFile('landscape.ts', text, ts.ScriptTarget.Latest, true);
  const fn = name => ast.statements.find(s => ts.isFunctionDeclaration(s) && s.name?.text === name);
  const transpile = text => ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const { ImprovedNoise } = await import('three/examples/jsm/math/ImprovedNoise.js');
  const terrainHeight = Function('THREE', 'noise', transpile(fn('terrainHeight').getText(ast))
    + '\nreturn terrainHeight;')(THREE, new ImprovedNoise());
  const geometry = new THREE.PlaneGeometry(180, 180, 160, 160); geometry.rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) position.setY(i, terrainHeight(position.getX(i), position.getZ(i)));
  geometry.computeVertexNormals();
  const creation = fn('createLandscape');
  const groundDecl = creation.body.statements.find(s => ts.isVariableStatement(s)
    && s.declarationList.declarations.some(d => d.name.getText(ast) === 'groundHeight'));
  const groundHeight = Function('THREE', 'positions', transpile(groundDecl.getText(ast))
    + '\nreturn groundHeight;')(THREE, position);
  const ground = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()); ground.userData.cameraObstacle = false;
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(.055, .14, 5.55, 32), new THREE.MeshBasicMaterial(), 58);
  const forest = new THREE.InstancedMesh(load('src/lib/scene/foliage.ts').firGeometry(), new THREE.MeshBasicMaterial(), 58);
  const homes = load('src/lib/scene/exterior/Neighbourhood.ts').NEIGHBOUR_HOMES;
  const loop = creation.body.statements.find(s => ts.isForStatement(s) && /i < 58/.test(s.getText(ast)));
  Function('THREE', 'rand', 'dummy', 'forest', 'trunks', 'terrainHeight', 'NEIGHBOUR_HOMES', transpile(loop.getText(ast)))
    (THREE, load('src/lib/scene/materials.ts').randomSource(11839), new THREE.Object3D(), forest, trunks, terrainHeight, homes);
  const clear = Function('THREE', 'NEIGHBOUR_HOMES', transpile(fn('clearWestTrail').getText(ast))
    + '\nreturn clearWestTrail;')(THREE, homes);
  const exploration = load('src/lib/scene/exterior/ExplorationWorld.ts').createExplorationWorld(
    groundHeight, new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial());
  clear(forest, trunks, exploration.root, groundHeight);
  const root = new THREE.Group(); root.add(ground, forest, trunks);
  const before = { position: hash(bytes(position)), normal: hash(bytes(geometry.attributes.normal)),
    uv: hash(bytes(geometry.attributes.uv)), index: hash(bytes(geometry.index)),
    trunks: hash(bytes(trunks.instanceMatrix)), forest: hash(bytes(forest.instanceMatrix)),
    snowVersion: ground.material.version, snowHook: ground.material.onBeforeCompile };
  const collision = load('src/lib/scene/CameraCollision.ts').cameraObstacleBoxes;
  const boxes = collision(root).map(b => [b.min.toArray(), b.max.toArray()]);
  const contact = createForestRootContact(trunks, ground), state = contact.userData.forestRootContact;
  assert.equal(contact.parent, null, '纯模块不自动挂场景'); root.add(contact);
  assert.deepEqual({ position: hash(bytes(position)), normal: hash(bytes(geometry.attributes.normal)),
    uv: hash(bytes(geometry.attributes.uv)), index: hash(bytes(geometry.index)),
    trunks: hash(bytes(trunks.instanceMatrix)), forest: hash(bytes(forest.instanceMatrix)),
    snowVersion: ground.material.version, snowHook: ground.material.onBeforeCompile }, before);
  assert.deepEqual(collision(root).map(b => [b.min.toArray(), b.max.toArray()]), boxes, '补丁不改变原碰撞');
  assert.equal(state.roots.length, 58); assert.equal(state.skippedOutsideReceiver, 0);
  assert.equal(state.triangles, 446); assert.equal(state.draws, 1); assert.equal(contact.geometry.groups.length, 0);
  assert.equal(contact.geometry.index, null); assert.equal(contact.geometry.attributes.position.count, 1338);
  assert.equal(bytes(contact.geometry.attributes.position).length + bytes(contact.geometry.attributes.uv).length, 26760);
  assert(!Object.values(contact.material).some(value => value?.isTexture));
  assert(!contact.castShadow && !contact.receiveShadow && !contact.userData.cameraObstacle);
  assert(contact.material.transparent && !contact.material.depthWrite && contact.material.side === THREE.FrontSide);
  const ray = new THREE.Raycaster(new THREE.Vector3(-23.4233, 10, 11.7571), new THREE.Vector3(0, -1, 0));
  assert.equal(ray.intersectObject(contact).length, 0, '视觉补丁不截获交互射线');
  const p = contact.geometry.attributes.position, uv = contact.geometry.attributes.uv;
  let maxError = 0, offset = 0;
  for (const r of state.roots) {
    assert(Math.abs(r.receiverY - groundHeight(r.base[0], r.base[2])) < 1e-12);
    for (let triangle = 0; triangle < r.triangles; triangle++, offset += 3) {
      const vertices = Array.from({ length: 3 }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, offset + i));
      const center = vertices.reduce((sum, v) => sum.add(v), new THREE.Vector3()).multiplyScalar(1 / 3);
      maxError = Math.max(maxError, Math.abs(center.y - groundHeight(center.x, center.z) - state.lift));
      assert(new THREE.Vector3().subVectors(vertices[1], vertices[0]).cross(
        new THREE.Vector3().subVectors(vertices[2], vertices[0])).y > 0, '全部补丁面朝上');
      for (let i = 0; i < 3; i++) {
        assert(Math.abs((uv.getX(offset + i) - .5) * r.radius * 2 + r.base[0] - vertices[i].x) < 2e-6);
        assert(Math.abs((.5 - uv.getY(offset + i)) * r.radius * 2 + r.base[2] - vertices[i].z) < 2e-6);
      }
    }
  }
  assert.equal(offset, p.count); assert(maxError < 3e-7, '446片贴合实际原三角面');
  for (const [index, x, z] of [[16, -20.37398910522461, 7.547340393066406], [36, -23.423320770263672, 11.757131576538086],
    [31, -15.268914222717285, -.4005168378353119]]) {
    const r = state.roots[index]; assert.equal(r.instance, index);
    assert(Math.abs(r.base[0] - x) < 1e-7 && Math.abs(r.base[2] - z) < 1e-7, '真实镜位树根参数');
  }
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader };
  contact.material.onBeforeCompile(shader, {});
  assert(shader.vertexShader.includes('vRootContactUv = uv;'));
  for (const chunk of ['fog_fragment', 'tonemapping_fragment', 'colorspace_fragment'])
    assert(shader.fragmentShader.includes('#include <' + chunk + '>'), '保留Three色彩与雾处理');
  const expression = shader.fragmentShader.match(/diffuseColor.a \*= ([^;]+);/)[1];
  const mask = Function('rootContactRadius', 'smoothstep', 'return ' + expression);
  const weight = r => mask(r, (a, b, x) => THREE.MathUtils.smoothstep(x, a, b));
  let last = 1;
  for (let i = 0; i <= 120; i++) { const value = weight(i / 100); assert(value >= 0 && value <= last); last = value; }
  assert.equal(weight(0), 1); assert.equal(weight(1), 0); assert.equal(weight(Math.SQRT2), 0, '圆外及方角透明');
  const positionHash = hash(bytes(p));
  for (let repetition = 0; repetition < 2; repetition++) for (const enabled of [false, true]) {
    state.setEnabled(enabled); assert.equal(state.enabled, enabled);
    assert.equal(contact.material.opacity * weight(0), enabled ? .14 : 0);
    assert.equal(contact.material.opacity * weight(1), 0);
    assert.equal(hash(bytes(p)), positionHash); assert.equal(state.draws, 1);
  }

  // 起伏跨格案例：水平圆盘会浮起/埋入；原三角面裁剪应保留折线地形。
  const small = new THREE.PlaneGeometry(2, 2, 2, 2); small.rotateX(-Math.PI / 2);
  const sp = small.attributes.position; for (let i = 0; i < sp.count; i++) sp.setY(i, sp.getX(i) * sp.getZ(i) * .35);
  const smallGround = new THREE.Mesh(small, new THREE.MeshBasicMaterial());
  const smallTrunks = new THREE.InstancedMesh(trunks.geometry, new THREE.MeshBasicMaterial(), 1);
  smallTrunks.setMatrixAt(0, new THREE.Matrix4().makeTranslation(.12, 2.8, .2));
  const group = new THREE.Group(); group.position.set(4, -1, 2); group.rotation.y = .43; group.scale.setScalar(1.3);
  smallGround.position.set(-.5, .25, 1.2); smallGround.rotation.y = -.2; smallGround.updateMatrix();
  smallTrunks.matrixAutoUpdate = false; smallTrunks.matrix.copy(smallGround.matrix); group.add(smallGround, smallTrunks);
  const fitted = createForestRootContact(smallTrunks, smallGround); group.add(fitted); group.updateWorldMatrix(true, true);
  assert.deepEqual(fitted.matrixWorld.toArray(), smallGround.matrixWorld.toArray(), '使用正确接收面变换而非重复世界变换');
  const fp = fitted.geometry.attributes.position;
  const independentHeight = (x, z) => {
    const index = small.index;
    for (let i = 0; i < index.count; i += 3) {
      const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const vertices = ids.map(id => new THREE.Vector3().fromBufferAttribute(sp, id));
      const [a, b, c] = vertices, det = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / det;
      const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / det;
      if (u >= -1e-8 && v >= -1e-8 && u + v <= 1 + 1e-8) return u * a.y + v * b.y + (1 - u - v) * c.y;
    }
    throw new Error('专项采样离开接收地形');
  };
  let flatNegativeError = 0, fittedError = 0;
  const r = fitted.userData.forestRootContact.roots[0], centerHeight = independentHeight(r.base[0], r.base[2]);
  for (let i = 0; i < fp.count; i += 3) {
    const center = new THREE.Vector3(); for (let j = 0; j < 3; j++) center.add(new THREE.Vector3().fromBufferAttribute(fp, i + j));
    center.multiplyScalar(1 / 3);
    fittedError = Math.max(fittedError, Math.abs(center.y - independentHeight(center.x, center.z) - .002));
    flatNegativeError = Math.max(flatNegativeError, Math.abs(centerHeight - independentHeight(center.x, center.z)));
  }
  assert(fittedError < 1e-7 && flatNegativeError > .01, '真实折面负例拒绝悬空水平阴影');
  const outside = new THREE.InstancedMesh(trunks.geometry, new THREE.MeshBasicMaterial(), 1);
  outside.setMatrixAt(0, new THREE.Matrix4().makeTranslation(5, 2.775, 5));
  const empty = createForestRootContact(outside, smallGround);
  assert.equal(empty.userData.forestRootContact.skippedOutsideReceiver, 1);
  assert.equal(empty.geometry.attributes.position.count, 0); assert.equal(empty.userData.forestRootContact.draws, 0);
  const disposed = { geometry: 0, material: 0 };
  contact.geometry.addEventListener('dispose', () => disposed.geometry++);
  contact.material.addEventListener('dispose', () => disposed.material++);
  load('src/lib/scene/materials.ts').disposeObject(contact); assert.deepEqual(disposed, { geometry: 1, material: 1 });
  console.log(JSON.stringify({ ok: true, moduleNotAttachedAutomatically: true, trueLandscapeRoots: state.roots.length,
    triangles: state.triangles, draws: state.draws, addedTextures: 0, addedLights: 0, bufferBytes: 26760,
    unchangedTerrainAndTreeMatrices: true, unchangedCollisions: boxes.length, maxFloat32GroundErrorMeters: maxError,
    realRootCases: [16, 36, 31], preservedFogAndToneMapping: true, repeatedABSameGeometry: true,
    transformedReceiverCorrect: true, fittedKinkErrorMeters: fittedError, flatDiskNegativeErrorMeters: flatNegativeError,
    independentResourceDisposal: true, gpuCompilePixelsVisualAndPerformance: '未接入场景；待主负责人整合验收' }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
