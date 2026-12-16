const assert = require('node:assert/strict');
const {createSceneLoader} = require('./scene-test-loader.cjs');
(async () => {
  const {load, THREE} = await createSceneLoader();
  const {GiftShowcase} = load('src/lib/scene/GiftShowcase.ts');
  const {createFerrymanBook} = load('src/lib/scene/props/FerrymanBooks.ts');
  for (const volume of [1, 2, 3]) {
    const source = createFerrymanBook(volume);
    const showcase = new GiftShowcase();
    assert(showcase.open(source, `摆渡人${volume}`));
    showcase.update(1, true);
    assert(showcase.toggleDetail());
    showcase.update(1, true);
    assert.equal(showcase.root.getObjectByName('ferryman-front-hinge').rotation.z, Math.PI);
    assert(showcase.turnBookSpread(1));
    assert.equal(showcase.bookReading.index, 1);
    const page = showcase.root.getObjectByName('ferryman-left-reading-page');
    const original = source.getObjectByName('ferryman-left-reading-page');
    assert.equal(page.userData.pageIndex, 2);
    assert.equal(original.userData.pageIndex, 0);
    assert.notEqual(page.material, original.material);
    assert(showcase.materials.has(page.material), '翻页材质仍纳入独立淡入及释放管理');
    let disposed = 0;
    original.material.addEventListener('dispose', () => disposed++);
    showcase.rotate(180, 420);
    assert(Math.abs(showcase.pivot.rotation.x) > 1.1, '竖向旋转可看到书背和内侧');
    for (let i = 0; i < 16; i++) {
      showcase.rotate(55, 75);
      for (const x of [showcase.unitBounds.min.x, showcase.unitBounds.max.x])
        for (const y of [showcase.unitBounds.min.y, showcase.unitBounds.max.y])
          for (const z of [showcase.unitBounds.min.z, showcase.unitBounds.max.z]) {
            const p = new THREE.Vector3(x,y,z).applyEuler(showcase.pivot.rotation)
              .multiplyScalar(showcase.fitScale).add(showcase.root.position).project(showcase.camera);
            assert(Math.abs(p.x) <= .731 && Math.abs(p.y) <= .731 && p.z < 1,
              '全角度默认取景不裁切');
          }
    }
    showcase.close(); showcase.update(1,true);
    assert.equal(disposed, 0, '关闭详情不释放场景原材质');
  }
  const {createSchopenhauerBook} = load('src/lib/scene/props/SchopenhauerBook.ts');
  const philosophy = createSchopenhauerBook();
  const reading = new GiftShowcase();
  assert(reading.open(philosophy, philosophy.userData.inspectName)); reading.update(1, true);
  assert.equal(reading.bookReading.count, 2);
  assert(reading.toggleDetail()); reading.update(1, true);
  assert(reading.turnBookSpread(1));
  assert.deepEqual([reading.root.getObjectByName('schopenhauer-left-reading-page').userData.pageIndex,
    reading.root.getObjectByName('schopenhauer-right-reading-page').userData.pageIndex], [2, 3]);
  assert.equal(philosophy.getObjectByName('schopenhauer-left-reading-page').userData.pageIndex, 0);
  assert(reading.materials.has(reading.root.getObjectByName('schopenhauer-left-reading-page').material));
  assert(!reading.turnBookSpread(1), '最后一组双页不可越界');
  assert(reading.turnBookSpread(-1));
  reading.close(); reading.update(1, true);
  const {createEntryAccessories} = load('src/lib/scene/props/EntryAccessories.ts');
  const rack = createEntryAccessories(new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial());
  for (const item of rack.children.filter(o=>o.userData.inspectable)) {
    const showcase = new GiftShowcase();
    assert(showcase.open(item,item.userData.inspectName)); showcase.update(1,true);
    assert(!showcase.root.getObjectByName('crown-internal-hanging-loop'), '拿起时隐藏挂钩专用挂带');
    showcase.rotate(50,500);
    assert(Math.abs(showcase.pivot.rotation.x)>1.1);
    assert(showcase.fitScale>0 && Number.isFinite(showcase.root.position.x));
    showcase.close(); showcase.update(1,true);
  }
  console.log('三册真实双页、源资源隔离、完整360度取景、五件配饰拿起检查通过。');
})().catch(error=>{console.error(error);process.exitCode=1;});
