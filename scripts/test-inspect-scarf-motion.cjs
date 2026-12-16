const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { InspectScarfMotion } = load('src/lib/scene/InspectScarfMotion.ts');
  const { GiftShowcase } = load('src/lib/scene/GiftShowcase.ts');
  const pale = new THREE.MeshStandardMaterial(), brass = new THREE.MeshStandardMaterial();
  const rack = load('src/lib/scene/props/EntryAccessories.ts').createEntryAccessories(pale, brass);
  const scarf = load('src/lib/scene/gifts/KnittedScarf.ts').createKnittedScarf();
  function hash(root) {
    const value = createHash('sha256');
    root.traverse(object => {
      if (!object.isMesh) return;
      for (const name of ['position', 'normal', 'uv', 'color']) {
        const data = object.geometry.getAttribute(name)?.array;
        if (data) value.update(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
      }
    });
    return value.digest('hex');
  }
  const reports = [];
  for (const source of [rack.getObjectByName('entry-pastel-scarf'), rack.getObjectByName('entry-black-white-scarf'), scarf]) {
    const originalHash = hash(source), detail = source.clone(true);
    const motion = InspectScarfMotion.create(detail);
    assert(motion && motion.geometryCount >= 2);
    const geometryCount = motion.geometryCount;
    const bodyName = source.name === 'knitted-scarf-gift' ? 'scarf-continuous-thick-cloth' : 'continuous-draped-wool-two-ends';
    const original = source.getObjectByName(bodyName), body = detail.getObjectByName(bodyName);
    assert.notEqual(body.geometry, original.geometry);
    assert.equal(body.material, original.material, '柔性副本不复制材质或GPU纹理');
    const rest = new Float32Array(body.geometry.attributes.position.array), version = body.geometry.attributes.position.version;
    for (let frame = 0; frame < 60; frame++) assert.equal(motion.update(1 / 60), false);
    assert.equal(body.geometry.attributes.position.version, version, '静止帧不上传几何');
    motion.rotate(.28, .18);
    for (let frame = 0; frame < 8; frame++) motion.update(1 / 60);
    assert(motion.active, '停止拖动后仍有惯性');
    assert(Math.abs(motion.states[0] - motion.states[4]) > 1e-5, '两端阻尼与频率不同，产生相位滞后');
    let displacement = 0, pinned = 0;
    const p = body.geometry.attributes.position.array, n = body.geometry.attributes.normal.array;
    for (let i = 0; i < p.length; i += 3) {
      const moved = Math.hypot(p[i] - rest[i], p[i + 1] - rest[i + 1], p[i + 2] - rest[i + 2]);
      displacement = Math.max(displacement, moved);
      assert(moved <= motion.maxDisplacement + 1e-6, '摆动幅度受约束');
      if (motion.parts[0].weights[i / 3 * 6] + motion.parts[0].weights[i / 3 * 6 + 1] < 1e-7) {
        assert(moved < 1e-7, '抓持处保持固定'); pinned++;
      }
      for (let axis = 0; axis < 3; axis++) assert(Number.isFinite(p[i + axis]) && Number.isFinite(n[i + axis]));
    }
    assert(displacement > 0.001, `${source.name}实际顶点发生可见形变: ${displacement}`);
    assert(pinned > 0);
    assert.equal(hash(source), originalHash, '原场景围巾始终未改变');
    for (let frame = 0; frame < 360; frame++) motion.update(1 / 60);
    assert(!motion.active, '阻尼明确归零');
    assert.deepEqual(body.geometry.attributes.position.array, rest, '停稳精确恢复原形');
    const quietVersion = body.geometry.attributes.position.version;
    for (let frame = 0; frame < 120; frame++) motion.update(1 / 60);
    assert.equal(body.geometry.attributes.position.version, quietVersion, '停稳重新进入零上传状态');
    motion.rotate(.5, -.3); motion.update(.016); motion.update(0, true);
    assert(!motion.active); assert.deepEqual(body.geometry.attributes.position.array, rest);
    let disposed = 0;
    body.geometry.addEventListener('dispose', () => disposed++);
    motion.dispose(); motion.dispose();
    assert.equal(disposed, 1); assert.equal(body.geometry, original.geometry);
    assert.equal(hash(source), originalHash);
    reports.push({ name: source.name, geometries: geometryCount, displacement, pinned });
  }
  const source = rack.getObjectByName('entry-pastel-scarf'), before = hash(source);
  const showcase = new GiftShowcase();
  assert(showcase.open(source, source.userData.inspectName)); showcase.update(0, true);
  const pivot = showcase.root.children[0], position = showcase.root.position.clone();
  const detail = showcase.root.getObjectByName('continuous-draped-wool-two-ends');
  const rest = new Float32Array(detail.geometry.attributes.position.array);
  showcase.rotate(90, 28); showcase.update(1 / 60);
  assert.notDeepEqual(detail.geometry.attributes.position.array, rest);
  assert(showcase.root.position.equals(position), '形变不改变相机中心的详情旋转轴');
  assert(pivot.rotation.y !== 0, '仍保留完整旋转');
  showcase.close();
  assert.deepEqual(detail.geometry.attributes.position.array, rest, '关闭清零柔性形变');
  showcase.update(0, true); assert(!showcase.active); assert.equal(hash(source), before);
  showcase.dispose();
  assert.equal(InspectScarfMotion.create(new THREE.Group()), null, '仅围巾启用，其他展品没有额外几何');
  console.log(JSON.stringify({ result: '真实围巾网格、惯性相位、原图纹理复用、抓持处、原形/旋转轴、停稳零上传与释放通过', reports }));
})().catch(error => { console.error(error); process.exitCode = 1; });
