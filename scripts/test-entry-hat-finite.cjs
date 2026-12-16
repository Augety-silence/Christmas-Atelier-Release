const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const rack = load('src/lib/scene/props/EntryAccessories.ts')
    .createEntryAccessories(new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial());
  const reports = [];
  for (const name of ['entry-fleece-hat', 'entry-baseball-hat', 'entry-beret-hat']) {
    const hat = rack.getObjectByName(name);
    assert(hat && hat.userData.inspectable && hat.userData.inspectFullRotation);
    let testedNormals = 0;
    hat.traverse(object => {
      if (!object.isMesh) return;
      const normals = object.geometry.getAttribute('normal');
      for (let i = 0; i < normals.count; i++) {
        const length = Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i));
        assert(Number.isFinite(length) && length > .99 && length < 1.01,
          `${name}/${object.name}可见帽面不能含零法线或非有限法线`);
        testedNormals++;
      }
    });
    const brim = hat.getObjectByName('curved-fabric-bill-with-thickness');
    if (brim) {
      const position = brim.geometry.getAttribute('position'), normals = brim.geometry.getAttribute('normal');
      const index = brim.geometry.index;
      // 两片完全收敛的左右“侧面”共102个顶点已移除，仍保留原上下表面、外缘、根部实体封边。
      assert.equal(position.count, 1640);
      assert.equal(index.count / 3, 2816, '零面积左右面及上下收敛边共192个面不再送入光栅化');
      assert(brim.material.bumpMap && brim.material.bumpScale > 0, '织物微表面仍启用');
      const a = new THREE.Vector3(), b = a.clone(), c = a.clone();
      for (let i = 0; i < index.count; i += 3) {
        a.fromBufferAttribute(position, index.getX(i));
        b.fromBufferAttribute(position, index.getX(i + 1));
        c.fromBufferAttribute(position, index.getX(i + 2));
        assert(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-24, '帽檐索引不含零面积三角形');
      }
      for (const layer of [0, 697]) for (const endpoint of [0, 40]) {
        a.fromBufferAttribute(position, layer + endpoint);
        for (let row = 0; row <= 16; row++) {
          const i = layer + row * 41 + endpoint;
          b.fromBufferAttribute(position, i);
          assert(a.distanceTo(b) < 1e-7, '极限法线修复不移动原帽檐两端');
          assert(Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i)) > .99);
        }
      }
      reports.push({ name, testedNormals, vertices: position.count, triangles: index.count / 3 });
    } else reports.push({ name, testedNormals });
  }
  console.log(JSON.stringify({ result: '三帽可见法线、帽檐退化面去除、原收敛轮廓及织物材质通过', reports }));
})().catch(error => { console.error(error); process.exitCode = 1; });
