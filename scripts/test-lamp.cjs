const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createLamp } = load('src/lib/scene/props/Lamp.ts');
  const cases = [
    { kind: 'table' },
    { kind: 'floor' },
    { kind: 'pendant' },
    { kind: 'table', height: 1.02, radius: 0.36 },
    { kind: 'pendant', height: 1.51, radius: 0.46 },
    { kind: 'table', height: 0.43, radius: 0.18 },
  ];
  const counts = [];
  for (const options of cases) {
    const root = createLamp(options);
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(root);
    const total = root.userData.totalHeight;
    assert(
      Math.abs(bounds.max.y - bounds.min.y - total) < 1e-6,
      '灯具实际总高',
    );
    const pendant = options.kind === 'pendant';
    assert(
      Math.abs(pendant ? bounds.max.y : bounds.min.y) < 1e-7,
      '实际支撑平面为 y=0',
    );
    const shade = root.getObjectByName('lamp-shade');
    const bulb = root.getObjectByName('lamp-bulb');
    const fittings = root.getObjectByName('lamp-fittings');
    const binding = root.getObjectByName('lamp-shade-binding');
    assert(shade && bulb && fittings && binding, '四类构件完整');
    assert.equal(fittings.userData.supportKind, pendant ? 'canopy' : 'base');
    const shadeBounds = new THREE.Box3().setFromObject(shade);
    const bulbBounds = new THREE.Box3().setFromObject(bulb);
    assert(
      bulbBounds.min.y > shadeBounds.min.y &&
        bulbBounds.max.y < shadeBounds.max.y,
      '灯泡在灯罩内',
    );
    assert(bulbBounds.max.x < shadeBounds.max.x * 0.58, '灯泡避开灯罩内壁');
    assert(
      root.userData.bulbPosition.distanceTo(bulb.position) < 1e-8,
      '照明定位对应实际灯泡',
    );
    // 在轴线外侧向内射线，先碰外壁，再碰内壁；验证实体空腔而非双面纸片。
    const y = (root.userData.shade.bottom + root.userData.shade.top) / 2;
    const oldSide = shade.material.side;
    shade.material.side = THREE.DoubleSide;
    const ray = new THREE.Raycaster(
      new THREE.Vector3(shadeBounds.max.x + 0.1, y, 0),
      new THREE.Vector3(-1, 0, 0),
    );
    const distances = ray
      .intersectObject(shade)
      .map(hit => hit.distance)
      .sort((a, b) => a - b);
    const unique = distances.filter(
      (d, i) => !i || d - distances[i - 1] > 1e-6,
    );
    assert(unique.length >= 4, '厚灯罩具有两侧真实内外壁');
    assert(
      unique[1] - unique[0] > 0.0045 && unique[1] - unique[0] < 0.009,
      '真实壁厚约6毫米',
    );
    shade.material.side = oldSide;
    assert.equal(shade.geometry.parameters.segments, 64, '圆周足够细分');
    const points = shade.geometry.parameters.points;
    assert(
      points[0].distanceTo(points.at(-1)) < 1e-8,
      '上下口连接内外壁形成闭合壁体',
    );
    const fittingsBounds = new THREE.Box3().setFromObject(fittings);
    assert(
      fittingsBounds.max.y >= root.userData.shade.top - 0.004,
      '灯架连接灯罩上沿',
    );
    assert(
      fittingsBounds.min.y < bulbBounds.max.y &&
        fittingsBounds.max.y > bulbBounds.min.y,
      '灯座与灯泡连接',
    );
    assert(
      new THREE.Box3().setFromObject(binding).intersectsBox(shadeBounds),
      '织物缝边贴合灯罩',
    );
    let meshes = 0;
    let triangles = 0;
    root.traverse(object => {
      assert(!object.isLight, '新模型不增加光源');
      if (!object.isMesh) return;
      meshes++;
      const p = object.geometry.getAttribute('position');
      assert(object.geometry.getAttribute('normal'), '所有表面保留法线');
      for (let i = 0; i < p.count; i++)
        assert(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i)));
      triangles += (object.geometry.index?.count ?? p.count) / 3;
    });
    assert(meshes <= 5 && triangles <= 12000, '预算受控');
    counts.push({
      ...options,
      meshes,
      triangles,
      min: bounds.min.toArray(),
      max: bounds.max.toArray(),
    });
  }
  const a = createLamp({ kind: 'table' });
  const b = createLamp({ kind: 'floor' });
  for (const name of [
    'lamp-shade',
    'lamp-fittings',
    'lamp-shade-binding',
    'lamp-bulb',
  ])
    assert.equal(
      a.getObjectByName(name).material,
      b.getObjectByName(name).material,
      '跨灯具共享材质',
    );
  console.log(
    JSON.stringify(
      {
        result: '灯具结构、支撑、厚壁、连接、光源定位与预算通过',
        cases: counts,
      },
      null,
      2,
    ),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
