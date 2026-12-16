const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const source = 'src/lib/scene/home/ArcMemoryDesk.ts';
  const current = load(source).createArcMemoryDesk();
  const wood = current.children.filter(mesh => mesh.isMesh && mesh.material.name === 'home-waxed-wood');
  assert.equal(wood.length, 3, '保留桌板与两种实木合批');
  assert.equal(new Set(wood.map(mesh => mesh.name)).size, wood.length, '同一共享材质类型的构件仍有独立身份');
  const frame = current.getObjectByName('arc-desk-walnut-joinery');
  assert(frame?.isMesh, '已有承托节点可被实际审计与场景查询稳定定位');
  const oak = current.getObjectByName('arc-desk-warm-oak-frame');
  assert(oak?.isMesh && oak !== frame, '浅木柜体与深木承托不会被同名查询混淆');
  assert.notEqual(oak.material, frame.material);
  assert.equal(oak.material, current.getObjectByName('arc-continuous-desktop').material, '浅木材质仍跨构件复用');
  if (process.argv[2]) {
    const old = {};
    const rounded = await import('three/examples/jsm/geometries/RoundedBoxGeometry.js');
    const merging = await import('three/examples/jsm/utils/BufferGeometryUtils.js');
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(process.argv[2], 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, { exports: old, require: name => name === 'three' ? THREE :
      name.includes('RoundedBoxGeometry') ? rounded : name.includes('BufferGeometryUtils') ? merging :
        load(path.resolve(path.dirname(source), name + '.ts')) });
    const reference = old.createArcMemoryDesk();
    assert.equal(new Set(reference.children.filter(mesh => mesh.isMesh && mesh.material.name === 'home-waxed-wood')
      .map(mesh => mesh.name)).size, 2, '补充源码确有两个木构件同名');
    const before = [], after = [];
    reference.traverse(mesh => { if (mesh.isMesh) before.push(mesh); });
    current.traverse(mesh => { if (mesh.isMesh) after.push(mesh); });
    assert.equal(after.length, before.length);
    for (let i = 0; i < after.length; i++) {
      const surfaces = value => (Array.isArray(value) ? value : [value]).map(material => ({
        type: material.type, name: material.name, color: material.color?.getHexString(),
        roughness: material.roughness, metalness: material.metalness, transparent: material.transparent,
      }));
      assert.deepEqual(surfaces(after[i].material), surfaces(before[i].material), '保留所有原表面参数');
      if (after[i].material.name === 'home-waxed-wood')
        assert.equal(after[i].material, before[i].material, '共享实木材质不重复创建');
      for (const [name, attribute] of Object.entries(after[i].geometry.attributes))
        assert.deepEqual(Array.from(attribute.array), Array.from(before[i].geometry.attributes[name].array),
          '实体轮廓、法线、印刷、木纹和真实承托逐字节不变');
      assert.deepEqual(after[i].position.toArray(), before[i].position.toArray());
      assert.deepEqual(after[i].quaternion.toArray(), before[i].quaternion.toArray());
      assert.deepEqual(after[i].scale.toArray(), before[i].scale.toArray());
    }
  }
  console.log(JSON.stringify({ ok: true, woodObjects: wood.map(mesh => mesh.name),
    suppliedSourceCompared: !!process.argv[2], addedGeometry: 0, addedMaterial: 0, addedTexture: 0 }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
