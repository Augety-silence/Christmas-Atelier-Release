const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createWorld } = load('src/lib/scene/world.ts');
  const { createInterior } = load('src/lib/scene/interior.ts');
  const { createTree } = load('src/lib/scene/tree.ts');
  const { OrnamentInstances } = load('src/lib/scene/OrnamentInstances.ts');
  const { batchStaticGeometry } = load('src/lib/scene/renderBudget.ts');
  function count(root) {
    let meshes = 0;
    let triangles = 0;
    root.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      meshes++;
      const geometry = object.geometry;
      triangles +=
        ((geometry.index
          ? geometry.index.count
          : geometry.attributes.position.count) /
          3) *
        (object instanceof THREE.InstancedMesh ? object.count : 1);
    });
    return { meshes, triangles };
  }
  const world = createWorld();
  const interior = createInterior();
  const tree = createTree(false);
  const before = {
    exterior: count(world.root),
    interior: count(interior.root),
    tree: count(tree.root),
  };
  const groups = [world.root, interior.root].map(batchStaticGeometry);
  const ornaments = new OrnamentInstances(tree.root, tree.ornaments);
  const after = {
    exterior: count(world.root),
    interior: count(interior.root),
    tree: count(tree.root),
  };
  for (const name of Object.keys(before))
    assert.equal(
      after[name].triangles,
      before[name].triangles,
      `${name} 合批后必须保留模型三角形`,
    );
  assert.equal(ornaments.originalDraws, 285);
  assert.equal(ornaments.batchedDraws, 5);
  assert(groups.every(result => result.after < result.before));
  console.log(
    JSON.stringify(
      {
        before,
        after,
        staticEligible: groups.map(result => ({
          before: result.before,
          after: result.after,
        })),
        ornaments: {
          before: ornaments.originalDraws,
          after: ornaments.batchedDraws,
        },
        note: '网格数是几何提交估计，包含隐藏网格；不含阴影、后处理，不能代替硬件 FPS 或 GPU 耗时。',
      },
      null,
      2,
    ),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
