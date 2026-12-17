const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const chalet = load('src/lib/scene/chalet.ts').createChalet();
  const root = chalet.root; root.updateMatrixWorld(true);
  const detail = root.getObjectByName('winter-porch-details');
  const wreath = root.getObjectByName('porch-evergreen-wreath');
  const exteriorWindows = []; root.traverse(object => {
    if (object.isMesh && object.material.name?.startsWith('exterior-') && object.material.emissiveIntensity > 0)
      exteriorWindows.push(object.material);
  });
  assert.equal(exteriorWindows.length, 5, '只有两扇外窗、两盏壁灯及门上玻璃使用分区光色材质');
  const doorGlass = chalet.door.leaf.children.filter(object => object.isMesh &&
    object.material.name === 'exterior-door-warm-window');
  assert.equal(doorGlass.length, 1, '局部降窗光不能替换木门、门饰和金属把手材质');
  for (const glass of exteriorWindows) {
    assert(glass.map && glass.emissiveMap === glass.map, '外窗共用静态薄帘光色图');
    assert(glass.emissiveIntensity <= 0.3 && glass.envMapIntensity <= 0.3 && glass.roughness >= 0.6,
      '外窗局部高光和发光强度受控');
  }
  assert(wreath.parent === chalet.door.leaf, '花环跟随门扇，不能停在门洞或埋进雪檐');
  const wreathBounds = new THREE.Box3().setFromObject(wreath);
  assert(wreathBounds.max.y < 2.65 && wreathBounds.min.y > 1.6, '花环位于垂直门面，与雪檐和门槛留净空');
  assert(wreathBounds.min.x > -0.45 && wreathBounds.max.x < 0.45, '花环不穿门框');
  const meshes = []; root.traverse(o => { if (o.isMesh && o.visible &&
    !(o.material.transparent && o.material.opacity === 0)) meshes.push(o); });
  const visibleRay = new THREE.Raycaster(new THREE.Vector3(0, 2.395, 5.5), new THREE.Vector3(0, 0, -1));
  const visible = visibleRay.intersectObjects(meshes, false)[0];
  assert(visible && (visible.object.name.startsWith('wreath-') || visible.object.parent === wreath),
    '前方射线直接看见花环，不能先被檐雪/木梁遮挡');
  const bows = []; wreath.traverse(o => { if (o.name === 'ribbon-loop' || o.name === 'ribbon-tail') bows.push(o); });
  assert.equal(bows.length, 4);
  for (const bow of bows) {
    const p = bow.geometry.attributes.position;
    assert([...p.array].every(Number.isFinite));
    const index = bow.geometry.index, edges = new Map();
    for (let i = 0; i < index.count; i += 3) for (let j = 0; j < 3; j++) {
      const a = index.getX(i + j), b = index.getX(i + (j + 1) % 3);
      const key = [a, b].sort((x, y) => x - y).join('-'); edges.set(key, (edges.get(key) || 0) + 1);
    }
    assert([...edges.values()].every(count => count === 2), '布结有封闭厚度而非破面硬片');
    assert(bow.material.map && bow.material.bumpMap && bow.material.sheen > 0, '布结保留纤维和柔和绒面');
    assert(bow.material.sheen <= 0.15 && bow.material.sheenColor.r > bow.material.sheenColor.g * 2,
      '酒红布结使用低幅同色绒光，避免米色sheen漂白');
  }
  const bench = detail.getObjectByName('porch-snow-dusted-bench');
  for (const leg of bench.children.filter(o => o.name === 'porch-bench-leg')) {
    assert(Math.abs(new THREE.Box3().setFromObject(leg).min.y - 0.54) < 1e-6,
      '四条凳腿真实落在门廊地板');
  }
  const seat = new THREE.Box3().setFromObject(bench.getObjectByName('porch-bench-seat'));
  const dust = new THREE.Box3().setFromObject(bench.getObjectByName('porch-bench-snow-dust'));
  assert(dust.min.y <= seat.max.y && seat.max.y - dust.min.y < 0.004, '风吹雪与凳面接触');
  const rack = detail.getObjectByName('porch-firewood-rack');
  const rackBase = new THREE.Box3().setFromObject(rack.getObjectByName('firewood-rack-base'));
  assert(Math.abs(rackBase.min.y - 0.54) < 1e-6);
  const logs = rack.getObjectByName('porch-stacked-firewood');
  const cut = rack.getObjectByName('porch-firewood-cut-ends');
  assert.equal(logs.count, 9); assert.equal(cut.count, 18);
  assert.equal(cut.material.map.name, 'porch-log-endgrain');
  const before = wreath.getWorldPosition(new THREE.Vector3());
  chalet.door.setOpen(1); chalet.door.update(1, true); root.updateMatrixWorld(true);
  const after = wreath.getWorldPosition(new THREE.Vector3());
  assert(before.distanceTo(after) > 0.4, '开门后花环确实附着在旋转门扇上');
  assert(!new THREE.Box3().setFromObject(bench).intersectsBox(new THREE.Box3().setFromObject(chalet.door.leaf)),
    '外开门不穿长凳');
  let lights = 0, triangles = 0;
  for (const group of [detail, wreath]) group.traverse(o => {
    if (o.isLight) lights++;
    if (o.isMesh) triangles += (o.geometry.index?.count || o.geometry.attributes.position.count) / 3 * (o.count || 1);
  });
  assert.equal(lights, 0, '外壳细节不增加实时灯');
  let basketTriangles = 0;
  root.getObjectByName('porch-pinecone-basket')?.traverse(o => {
    if (o.isMesh) basketTriangles += (o.geometry.index?.count || o.geometry.attributes.position.count) / 3;
  });
  assert(triangles - basketTriangles < 10000, '原针叶、木柴和布结保持原有细节预算');
  assert(triangles < 13000 && basketTriangles < 5000, '新松果篮和原门廊共用13000三角上限');
  console.log(JSON.stringify({ wreathVisible: visible.object.name, closedRibbons: bows.length,
    logs: logs.count, cutEnds: cut.count, realtimeLights: lights, triangles }));
})().catch(error => { console.error(error); process.exitCode = 1; });
