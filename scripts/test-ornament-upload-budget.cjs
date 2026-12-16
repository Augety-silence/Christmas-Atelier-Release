const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const tree = load('src/lib/scene/tree.ts').createTree(false);
  const { OrnamentInstances } = load('src/lib/scene/OrnamentInstances.ts');
  const first = tree.ornaments[0].object;
  const part = first.children[0];
  const instances = new OrnamentInstances(tree.root, tree.ornaments);
  const batches = tree.root.children.filter(
    object => object.name === 'animated-ornament-batch',
  );
  assert.equal(instances.originalDraws, 285);
  assert.equal(batches.length, 5);
  const versions = () => batches.map(mesh => mesh.instanceMatrix.version);
  const initial = versions();

  for (let frame = 0; frame < 600; frame++) {
    assert.equal(instances.update(false), false);
  }
  assert.deepEqual(versions(), initial, '静止十秒不重复提交实例矩阵');

  first.position.copy(tree.ornaments[0].away);
  first.rotation.y += 0.4;
  assert.equal(instances.update(true), true);
  assert.deepEqual(
    versions(),
    initial.map(version => version + 1),
    '散落位置和旋转仍更新全部批次',
  );

  const batch = batches.find(
    mesh => mesh.geometry === part.geometry && mesh.material === part.material,
  );
  const actual = new THREE.Matrix4();
  const expected = new THREE.Matrix4();
  const checkTransform = () => {
    first.updateMatrix();
    part.updateMatrix();
    expected.multiplyMatrices(first.matrix, part.matrix);
    batch.getMatrixAt(0, actual);
    expected.elements.forEach((value, index) => {
      assert(Math.abs(value - actual.elements[index]) < 1e-6);
    });
  };
  checkTransform();

  tree.root.visible = false;
  const hidden = versions();
  for (let frame = 0; frame < 240; frame++) {
    first.position.lerp(tree.ornaments[0].home, 0.25);
    assert.equal(instances.update(true), false);
  }
  first.position.copy(tree.ornaments[0].home);
  assert.equal(instances.update(true), false);
  assert.deepEqual(versions(), hidden, '屋内树隐藏期间不重算或提交矩阵');

  tree.root.visible = true;
  assert.equal(
    instances.update(false),
    true,
    '返回室外时补传已在屋内完成的收拢动画',
  );
  checkTransform();
  assert.deepEqual(versions(), hidden.map(version => version + 1));
  const restored = versions();
  assert.equal(instances.update(false), false);
  assert.deepEqual(versions(), restored, '补传后重新进入静止状态');

  first.position.x += 0.1;
  assert.equal(instances.update(), true, '旧调用与初始构造保持兼容');
  checkTransform();
  assert.equal(batch.material, part.material, '预设仍共享原有主题材质');

  console.log(JSON.stringify({
    ornaments: tree.ornaments.length,
    batches: batches.length,
    staticFrames: 600,
    repeatedBatchUploadsBefore: batches.length * 600,
    repeatedBatchUploadsAfter: 0,
    avoidedInstanceMatrixWrites: instances.originalDraws * 600,
    hiddenFrames: 241,
    restoredFinalTransform: true,
    dynamicAndLegacyCalls: true,
  }));
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
