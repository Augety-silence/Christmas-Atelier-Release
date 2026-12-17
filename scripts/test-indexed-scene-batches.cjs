const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const current = load('src/lib/scene/renderBudget.ts').batchStaticGeometry;
  const merge = await import('three/examples/jsm/utils/BufferGeometryUtils.js');
  const previous = {};
  if (process.argv[2]) vm.runInNewContext(ts.transpileModule(fs.readFileSync(process.argv[2], 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText, {exports: previous, require: name => name === 'three' ? THREE : merge});
  const sample = root => {
    let meshes = 0, triangles = 0, vertices = 0, bytes = 0; const geos = new Set();
    root.traverse(o => {
      if (!o.isMesh) return; meshes++;
      triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1);
      if (geos.has(o.geometry)) return; geos.add(o.geometry);
      vertices += o.geometry.attributes.position.count;
      bytes += o.geometry.index?.array.byteLength ?? 0;
      for (const a of Object.values(o.geometry.attributes)) bytes += a.array.byteLength;
    });
    return {meshes, triangles, vertices, uniqueGeometryBytes: bytes};
  };
  const roots = [load('src/lib/scene/landscape.ts').createLandscape().root,
    load('src/lib/scene/interior.ts').createInterior({loadAssets:false}).root,
    load('src/lib/scene/Basement.ts').createBasement(undefined,false).root];
  const reports = [];
  for (const root of roots) {
    const old = root.clone(true), candidate = root.clone(true);
    const before = sample(root), b = current(candidate);
    let a;
    if (process.argv[2]) a = previous.batchStaticGeometry(old);
    else {
      a = current(old);
      old.traverse(object => {
        if (object.isMesh && object.name === 'static-detail-batch' && object.geometry.index)
          object.geometry = object.geometry.toNonIndexed();
      });
    }
    const baseline = sample(old), after = sample(candidate);
    assert.equal(after.triangles, before.triangles, root.name + '全场景三角形不变');
    assert(after.uniqueGeometryBytes <= baseline.uniqueGeometryBytes, root.name + '保留索引降低合批内存');
    const oldBox = new THREE.Box3().setFromObject(old,true), newBox = new THREE.Box3().setFromObject(candidate,true);
    assert(oldBox.min.distanceTo(newBox.min) < 1e-5 && oldBox.max.distanceTo(newBox.max)<1e-5);
    reports.push({name:root.name, before, baseline, after, eligible:{before:a.before, baseline:a.after, after:b.after},
      savedGeometryBytes:baseline.uniqueGeometryBytes-after.uniqueGeometryBytes});
  }
  assert(reports.reduce((sum,r)=>sum+r.savedGeometryBytes,0)>100000, '实场景合批须有明显缓冲减少');
  const fixture = new THREE.Group(), material = new THREE.MeshBasicMaterial();
  const a = new THREE.Mesh(new THREE.BoxGeometry(),material), b=a.clone(), c=a.clone(), d=a.clone();
  b.position.x=2;c.layers.set(1);d.geometry=d.geometry.clone();d.geometry.setDrawRange(0,6);fixture.add(a,b,c,d);
  const stats=current(fixture);
  assert.equal(stats.after,2); assert.equal(fixture.children.length,3);
  assert.equal(c.parent,fixture);assert.equal(d.parent,fixture);assert.equal(fixture.children.find(o=>o.name==='static-detail-batch').geometry.index.count,72);
  console.log(JSON.stringify({ok:true,reports,baselineSourceCompared:!!process.argv[2],note:'默认比较同批次展开顶点缓冲；可传入旧renderBudget源码实测版本对比。场景全几何含隐藏模型，不含GPU驱动、阴影及后处理，不等于帧率'},null,2));
})().catch(error=>{console.error(error);process.exitCode=1});
