const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const room = load('src/lib/scene/interior.ts').createInterior({
    loadAssets: false,
  });
  const basement = load('src/lib/scene/Basement.ts').createBasement();
  const bounds = object => new THREE.Box3().setFromObject(object);
  room.root.updateMatrixWorld(true);
  const prop = name => {
    const object = room.root.getObjectByName(name);
    assert(object, `${name} 已实际接入场景`);
    return object;
  };
  for (const [name, support] of [
    ['snacks-plate', 0.38],
    ['table-candle', 0.38],
    ['snow-globe', 0.8525],
    ['flower-vase', 0.8525],
    ['sideboard-album', 0.8525],
    ['window-plant', 0.033],
  ]) {
    assert(
      Math.abs(bounds(prop(name)).min.y - support) < 0.0001,
      `${name} 接触实际承托面`,
    );
  }
  const tableProps = [
    'snacks-plate',
    'table-candle',
    'table-album',
  ];
  for (let i = 0; i < tableProps.length; i++) {
    for (let j = i + 1; j < tableProps.length; j++) {
      assert(
        !bounds(prop(tableProps[i])).intersectsBox(bounds(prop(tableProps[j]))),
        `${tableProps[i]} 与 ${tableProps[j]} 不穿插`,
      );
    }
  }
  const cabinet = bounds(prop('memory-sideboard'));
  const ornaments = ['sideboard-album', 'snow-globe', 'flower-vase'];
  for (const name of ornaments) {
    const b = bounds(prop(name));
    assert(
      b.min.x >= cabinet.min.x && b.max.x <= cabinet.max.x,
      `${name} 在柜面左右范围内`,
    );
    assert(
      b.min.z >= cabinet.min.z && b.max.z <= cabinet.max.z,
      `${name} 不伸出柜面前后`,
    );
  }
  for (let i = 0; i < ornaments.length; i++) {
    for (let j = i + 1; j < ornaments.length; j++) {
      assert(
        !bounds(prop(ornaments[i])).intersectsBox(bounds(prop(ornaments[j]))),
        '柜上陈列各有间距',
      );
    }
  }
  const clock = bounds(prop('wall-clock'));
  assert(
    Math.abs(clock.max.x - 5.92) < 0.00001 && clock.min.x > 5.8,
    '墙钟背面接墙、正面朝室内',
  );
  for (const [root, seatY, expected] of [
    [prop('sofa'), 0.483, 2],
    [basement.root.getObjectByName('basement-reading-sofa'), 0.58, 1],
  ]) {
    root.updateWorldMatrix(true, true);
    const cushions = root.children.filter(o =>
      root.name === 'sofa'
        ? o.userData.throwPillow
        : o.userData.textile === 'cushion',
    );
    assert.equal(cushions.length, expected);
    for (const cushion of cushions) {
      const b = new THREE.Box3().setFromObject(cushion, true);
      assert(
        Math.abs(b.min.y - seatY) < 0.0001,
        '抱枕实际顶点接触座面，排除旋转包围盒空角',
      );
    }
  }
  const flame = prop('table-candle').getObjectByName('candle-flame-pivot');
  const ember = prop('table-candle').getObjectByName('candle-wick-ember');
  const count = root => {
    let triangles = 0;
    let meshes = 0;
    root.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      meshes++;
      triangles +=
        ((object.geometry.index?.count ??
          object.geometry.attributes.position.count) /
          3) *
        (object.isInstancedMesh ? object.count : 1);
      for (const value of object.geometry.attributes.position.array)
        assert(Number.isFinite(value), '顶点数值有限');
    });
    return { meshes, triangles };
  };
  const { batchStaticGeometry } = load('src/lib/scene/renderBudget.ts');
  const results = [];
  for (const [root, triangleBudget, drawBudget] of [
    [room.root, 950000, 320],
    [basement.root, 350000, 150],
  ]) {
    const before = count(root);
    batchStaticGeometry(root);
    const after = count(root);
    assert.equal(after.triangles, before.triangles, '合批保留所有细化几何');
    assert(
      after.triangles <= triangleBudget && after.meshes <= drawBudget,
      '两层场景的几何与网格提交预算受控',
    );
    results.push({ before, after });
  }
  assert(flame.parent && ember.parent, '动态火苗与炭芯合批后保留实际对象');
  room.update(2);
  assert(Number.isFinite(flame.scale.y), '合批后 CPU 烛火更新正常');
  const coloredBatches = [];
  room.root.traverse(object => {
    if (object.geometry?.attributes.color) coloredBatches.push(object);
  });
  assert(coloredBatches.length >= 8, '陶釉、布料、书本的顶点配色保留');
  console.log(
    JSON.stringify(
      {
        placement: '点心、柜面、墙钟与穿模检查通过',
        batching: results,
        dynamic: 'CPU 烛火与顶点颜色保留',
      },
      null,
      2,
    ),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
