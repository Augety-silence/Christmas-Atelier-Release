const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const file = path.resolve('src/lib/scene/home/ImportedFurniture.ts');
const bytes = attribute => attribute && Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength);

(async () => {
  const { load, THREE } = await createSceneLoader();
  const furniture = load(file), actual = furniture.createModernOttoman(false);
  const source = fs.readFileSync(file, 'utf8');
  const call = '  fitSoftTopperContact(ottoman, cushion, model);';
  assert.equal(source.split(call).length - 1, 1);
  // 唯一负例只撤销真实承托调用；保留本轮尺寸、全部模型、材料及布体工厂。
  const negativeLoader = await createSceneLoader(), originalRead = fs.readFileSync;
  let unfit;
  try {
    fs.readFileSync = function (name, ...args) {
      return path.resolve(String(name)) === file ? source.replace(call, '') : originalRead.call(this, name, ...args);
    };
    unfit = negativeLoader.load(file).createModernOttoman(false);
  } finally { fs.readFileSync = originalRead; }
  const meshes = root => { const result = []; root.traverse(o => { if (o.isMesh) result.push(o); }); return result; };
  const geometryHash = root => {
    const hash = crypto.createHash('sha256');
    for (const mesh of meshes(root)) {
      hash.update(mesh.name + JSON.stringify([mesh.position.toArray(), mesh.quaternion.toArray(), mesh.scale.toArray()]));
      for (const attribute of [...Object.values(mesh.geometry.attributes), mesh.geometry.index]) if (attribute) hash.update(bytes(attribute));
    }
    return hash.digest('hex');
  };
  assert.equal(geometryHash(actual.getObjectByName('imported-furniture-model')),
    geometryHash(unfit.getObjectByName('imported-furniture-model')), '完整原皮凳位置/法线/UV/索引保持');
  const actualPad = actual.getObjectByName('ottoman-cream-soft-topper'), beforePad = unfit.getObjectByName('ottoman-cream-soft-topper');
  assert.deepEqual(Array.from(actualPad.userData.dimensions), [.53, .10, .35]);
  const parts = meshes(actualPad), originals = meshes(beforePad);
  assert.equal(parts.length, originals.length, '不增加软垫网格或绘制');
  for (let j = 0; j < parts.length; j++) {
    const a = parts[j], b = originals[j];
    assert.deepEqual(bytes(a.geometry.index), bytes(b.geometry.index), '完整闭合拓扑保持');
    assert.deepEqual(bytes(a.geometry.attributes.uv), bytes(b.geometry.attributes.uv), '原织纹和滚边UV保持');
    assert.deepEqual(bytes(a.geometry.attributes.color), bytes(b.geometry.attributes.color));
    const p = a.geometry.attributes.position, q = b.geometry.attributes.position;
    assert.equal(p.count, q.count);
    for (let i = 0; i < p.count; i++) {
      assert.equal(p.getX(i), q.getX(i)); assert.equal(p.getZ(i), q.getZ(i));
      assert(Number.isFinite(p.getY(i)));
    }
  }
  const measure = root => {
    root.updateWorldMatrix(true, true);
    const model = root.getObjectByName('imported-furniture-model'), pad = root.getObjectByName('ottoman-cream-soft-topper');
    const body = pad.getObjectByName('cushion-soft-body'), bounds = new THREE.Box3().setFromObject(pad, true);
    const ray = new THREE.Raycaster(); let minimum = Infinity, maximum = -Infinity, sampled = 0, outsideCorners = 0;
    for (let ix = 0; ix < 25; ix++) for (let iz = 0; iz < 16; iz++) {
      const x = -.24 + ix * .02, z = -.15 + iz * .02;
      ray.set(new THREE.Vector3(x, 1, z), new THREE.Vector3(0, -1, 0));
      const support = ray.intersectObject(model, true)[0];
      assert(support, '所有样本的原皮面存在');
      ray.set(new THREE.Vector3(x, bounds.min.y - .1, z), new THREE.Vector3(0, 1, 0));
      const bottom = ray.intersectObject(body, false)[0];
      if (!bottom) {
        assert(Math.abs(x) > .239 && Math.abs(z) > .149, '只能略过软垫轮廓外的四角');
        outsideCorners++; continue;
      }
      const gap = bottom.point.y - support.point.y;
      minimum = Math.min(minimum, gap); maximum = Math.max(maximum, gap); sampled++;
    }
    assert.equal(sampled, 396); assert.equal(outsideCorners, 4);
    return { minimum, maximum, sampled, outsideCorners };
  };
  const contact = root => { const result = measure(root); assert(result.minimum >= 0 && result.maximum <= .003, '软垫真实底面保持0至3mm承托间隙'); return result; };
  const after = contact(actual), before = measure(unfit);
  assert(before.maximum > .03);
  assert.throws(() => contact(unfit), { code: 'ERR_ASSERTION' }, '同一接触检查拒绝只按最高点放置的软垫');
  const second = furniture.createModernOttoman(false);
  assert.deepEqual(contact(second), after, '共享皮凳模板不串改首件软垫');
  for (let i = 0; i < parts.length; i++) {
    const clone = meshes(second.getObjectByName('ottoman-cream-soft-topper'))[i];
    assert.notEqual(parts[i].geometry, clone.geometry, '每件软垫有独立接触形态');
    assert.equal(parts[i].material, clone.material, '继续复用原织物材料');
  }
  assert(actualPad.userData.softTopperContact.perFrameBufferUploads === 0);
  const stats = root => ({ meshes: meshes(root).length,
    triangles: meshes(root).reduce((n, m) => n + (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3, 0) });
  assert.deepEqual(stats(actual), stats(unfit));
  console.log(JSON.stringify({ ok: true, before, after, stats: stats(actual), originalLeatherGeometryPreserved: true,
    allUVAndIndicesPreserved: true, negativeControlRejected: true, independentToppersSharedMaterials: true,
    scope: '几何射线与资源预算；新外观仍需同镜位线上复核。' }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
