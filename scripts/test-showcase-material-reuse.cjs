const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { GiftShowcase } = load('src/lib/scene/GiftShowcase.ts');
  const shared = new THREE.MeshStandardMaterial({ color: '#bd8867' });
  const glass = new THREE.MeshStandardMaterial({
    color: '#e8f0ec',
    opacity: 0.4,
    transparent: true,
    depthWrite: false,
  });
  const geometry = new THREE.BoxGeometry(0.3, 0.4, 0.2);
  const source = new THREE.Group();
  for (let index = 0; index < 3; index++) {
    const piece = new THREE.Mesh(
      geometry,
      index === 2 ? [shared, glass, shared] : shared,
    );
    piece.name = `piece-${index}`;
    piece.position.x = (index - 1) * 0.4;
    source.add(piece);
  }
  const showcase = new GiftShowcase();
  let sourceDisposals = 0;
  let geometryDisposals = 0;
  shared.addEventListener('dispose', () => sourceDisposals++);
  glass.addEventListener('dispose', () => sourceDisposals++);
  geometry.addEventListener('dispose', () => geometryDisposals++);
  for (let iteration = 0; iteration < 3; iteration++) {
    assert(showcase.open(source, '共享材质纪念物'));
    const first = showcase.root.getObjectByName('piece-0').material;
    const second = showcase.root.getObjectByName('piece-1').material;
    const array = showcase.root.getObjectByName('piece-2').material;
    assert.notEqual(first, shared, '详情淡入拥有独立材质');
    assert.equal(first, second, '各部件继续复用同一源材质的详情副本');
    assert.equal(array[0], first, '材质数组与普通网格保留共享关系');
    assert.equal(array[2], first, '材质数组的重复槽位不重复克隆');
    assert.notEqual(array[1], glass, '透明材质仍独立于原模型');
    assert.equal(new Set([first, second, ...array]).size, 2);
    showcase.update(0.08);
    assert(first.opacity > 0 && first.opacity < 1, '共享详情材质一起淡入');
    assert.equal(shared.opacity, 1, '淡入不改变展柜原材质');
    assert.equal(shared.transparent, false);
    assert.equal(glass.opacity, 0.4);
    showcase.update(0, true);
    assert.equal(first.opacity, 1);
    assert.equal(first.transparent, false);
    assert.equal(array[1].opacity, 0.4, '保留玻璃原有透明度');
    assert.equal(array[1].transparent, true);
    assert.equal(array[1].depthWrite, false);
    let detailDisposals = 0;
    first.addEventListener('dispose', () => detailDisposals++);
    array[1].addEventListener('dispose', () => detailDisposals++);
    showcase.close();
    showcase.update(0, true);
    assert.equal(detailDisposals, 2, '每份独立详情材质在关闭时只释放一次');
    assert.equal(sourceDisposals, 0, '反复开关不释放原模型材质');
    assert.equal(geometryDisposals, 0, '共享几何持续有效');
  }
  showcase.dispose();
  console.log('详情材质共享、透明度隔离、反复开关及独立资源释放通过。');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
