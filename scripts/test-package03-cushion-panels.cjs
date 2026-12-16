const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const current = load('src/lib/scene/props/Textiles.ts');
  let baseline;
  if (process.argv[2]) {
    baseline = {};
    const parametric = await import('three/examples/jsm/geometries/ParametricGeometry.js');
    const merging = await import('three/examples/jsm/utils/BufferGeometryUtils.js');
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(process.argv[2], 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, { exports: baseline, require: name => name === 'three' ? THREE :
      name.includes('ParametricGeometry') ? parametric : name.includes('BufferGeometryUtils') ? merging :
        load('src/lib/scene/materials.ts') });
  }
  const specs = [
    { width: .49, height: .42, depth: .15, orientation: 'vertical', softness: .17, materialStyle: 'velvet' },
    { width: 1.55, height: .68, depth: .34, orientation: 'vertical', softness: .12 },
    { width: 3.48, height: .31, depth: 1.46, orientation: 'horizontal' },
    { width: 1.065, height: .21, depth: 1.22, orientation: 'horizontal', indentationMeters: .004, softness: .06 },
  ];
  const reports = [];
  for (const spec of specs) {
    const root = current.createCushion(spec), body = root.getObjectByName('cushion-soft-body');
    const g = body.geometry, p = g.attributes.position, uv = g.attributes.uv, index = g.index;
    const originalIds = g.userData.cushionWeldIds;
    assert.equal(p.count, 1611, '只为UV边界增加137顶点');
    assert.equal(index.count / 3, 2944, '原连续实体三角形数量不变');
    assert.equal(root.children.length, 2, '保留一个软体与一个滚边，不增加提交');
    const old = baseline?.createCushion(spec).getObjectByName('cushion-soft-body');
    if (old) {
      assert.equal(body.material, old.material, '复用相同静态织物');
      assert.equal(index.count, old.geometry.index.count);
      for (let i = 0; i < index.count; i++) {
        const nextId = index.getX(i), oldId = old.geometry.index.getX(i);
        for (const name of ['position', 'normal', 'color']) {
          const next = g.attributes[name], previous = old.geometry.attributes[name];
          for (let axis = 0; axis < next.itemSize; axis++)
            assert.equal(next.array[nextId * next.itemSize + axis], previous.array[oldId * next.itemSize + axis],
              '相同三角顺序的实际顶点、初始法线与颜色逐项不变');
        }
      }
    }
    let verticalEdges = 0, maxVerticalErrorMeters = 0, maxPerimeterStretch = 0;
    let baselineMinThicknessRatio = Infinity;
    const point = id => new THREE.Vector3().fromBufferAttribute(p, id);
    for (let i = 0; i < index.count; i += 3) {
      const triangle = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const rows = triangle.map(id => Math.floor((originalIds[id] - 1) / 64) + 1);
      if (Math.min(...rows) < 8 || Math.max(...rows) > 16) continue;
      for (let corner = 0; corner < 3; corner++) {
        const a = triangle[corner], b = triangle[(corner + 1) % 3];
        const ai = originalIds[a], bi = originalIds[b];
        const physical = point(a).distanceTo(point(b));
        const mapped = Math.hypot(uv.getX(a) - uv.getX(b), uv.getY(a) - uv.getY(b)) * .08;
        if (Math.abs(ai - bi) === 64) {
          maxVerticalErrorMeters = Math.max(maxVerticalErrorMeters, Math.abs(mapped - physical)); verticalEdges++;
          if (old) {
            const before = old.geometry.attributes.uv;
            baselineMinThicknessRatio = Math.min(baselineMinThicknessRatio,
              Math.hypot(before.getX(ai) - before.getX(bi), before.getY(ai) - before.getY(bi)) * .08 / physical);
          }
        } else if (rows[corner] === rows[(corner + 1) % 3]) {
          maxPerimeterStretch = Math.max(maxPerimeterStretch, mapped / physical);
          assert(mapped / physical >= .90 && mapped / physical <= 1.25,
            '侧带全UV向量的周向尺度受控，不能只查U分量而漏掉剪切');
        }
      }
    }
    assert(verticalEdges >= 1000 && maxVerticalErrorMeters < 1e-6, '全厚侧带的实际UV向量保持8cm尺度');
    if (old) assert(baselineMinThicknessRatio < .5, '真实旧源码存在厚向纤维压缩');
    // 模拟承托切平：UV复制顶点应继续共享面积法线。
    const deformed = g.clone();
    const dp = deformed.attributes.position;
    for (let i = 0; i < dp.count; i++) dp.setY(i, Math.max(dp.getY(i), -.08));
    current.updateCushionNormals(deformed);
    const normals = deformed.attributes.normal;
    if (old) {
      const reference = old.geometry.clone(), rp = reference.attributes.position;
      for (let i = 0; i < rp.count; i++) rp.setY(i, Math.max(rp.getY(i), -.08));
      reference.computeVertexNormals();
      const previous = reference.attributes.normal;
      for (let i = 0; i < dp.count; i++) {
        const actual = new THREE.Vector3().fromBufferAttribute(normals, i);
        const expected = new THREE.Vector3().fromBufferAttribute(previous, originalIds[i]);
        assert(actual.distanceTo(expected) < 1e-6, '面积法线与原闭合实体的标准法线一致');
      }
      reference.dispose();
    }
    for (let i = 1474; i < dp.count; i++) for (let axis = 0; axis < 3; axis++)
      assert.equal(normals.array[i * 3 + axis], normals.array[originalIds[i] * 3 + axis], '承托变形后UV缝不会产生硬法线');
    deformed.dispose();
    reports.push({ spec, originalVertices: 1474, vertices: p.count, triangles: index.count / 3,
      verticalEdges, maxVerticalErrorMeters, maxPerimeterStretch,
      baselineMinThicknessRatio: old ? baselineMinThicknessRatio : null });
  }
  const fingerprint = root => {
    const hash = crypto.createHash('sha256');
    root.traverse(mesh => {
      if (!mesh.isMesh) return;
      for (const attribute of Object.values(mesh.geometry.attributes).concat(mesh.geometry.index))
        if (attribute) hash.update(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));
    });
    return hash.digest('hex');
  };
  if (baseline) assert.equal(fingerprint(current.createBlanket()), fingerprint(baseline.createBlanket()),
    '床毯曲面、厚度、纹理与拓扑逐字节保持');
  console.log(JSON.stringify({ ok: true, suppliedSourceCompared: !!baseline, addedTextures: 0,
    blanketUnchanged: baseline ? true : null, reports }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
