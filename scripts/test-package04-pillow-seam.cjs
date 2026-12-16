const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const current = load('src/lib/scene/basement/Bedding.ts');
  let baseline;
  if (process.argv[2]) {
    baseline = {};
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(process.argv[2], 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, { exports: baseline, require: name => name === 'three' ? THREE : load('src/lib/scene/materials.ts') });
  }
  const report = [];
  for (const left of [true, false]) {
    const pillow = current.createBedPillow(left), seam = pillow.getObjectByName('cushion-piped-seam');
    const g = seam.geometry, path = g.parameters.path, p = g.attributes.position, uv = g.attributes.uv;
    const closureGap = path.getPoint(0).distanceTo(path.getPoint(1));
    assert(closureGap < 1e-9, '闭合枕头缝必须在参数端点返回同一布角，不能多走一条虚构边');
    const radial = g.parameters.radialSegments, columns = radial + 1;
    const center = row => {
      const point = new THREE.Vector3();
      for (let i = 0; i < radial; i++) point.add(new THREE.Vector3().fromBufferAttribute(p, row * columns + i));
      return point.divideScalar(radial);
    };
    let maxUVErrorMeters = 0, actualLength = 0;
    for (let row = 1; row <= g.parameters.tubularSegments; row++) {
      const physical = center(row).distanceTo(center(row - 1)); actualLength += physical;
      const mapped = (uv.getX(row * columns) - uv.getX((row - 1) * columns)) * .08;
      maxUVErrorMeters = Math.max(maxUVErrorMeters, Math.abs(mapped - physical));
      assert(physical > .005 && physical < .025, '真实缝边没有为错误端点挤出的细碎段或长跳段');
    }
    assert(maxUVErrorMeters < 1e-6, '布缝纤维按实际管线展开，不能只匹配曲线总长');
    let baselineGap;
    if (baseline) {
      const previous = baseline.createBedPillow(left), oldBody = previous.getObjectByName('cushion-soft-body').geometry;
      const body = pillow.getObjectByName('cushion-soft-body').geometry;
      for (const name of Object.keys(body.attributes))
        assert.deepEqual(Array.from(body.attributes[name].array), Array.from(oldBody.attributes[name].array),
          '枕头填充、压痕、细褶、AO和纹理保持用户认可主体');
      assert.deepEqual(Array.from(body.index.array), Array.from(oldBody.index.array));
      const oldSeam = previous.getObjectByName('cushion-piped-seam');
      baselineGap = oldSeam.geometry.parameters.path.getPoint(0).distanceTo(oldSeam.geometry.parameters.path.getPoint(1));
      assert(baselineGap > .5, '补充包源码中确有另一布角的闭合错误');
      assert.equal(g.attributes.position.count, oldSeam.geometry.attributes.position.count);
      assert.equal(g.index.count, oldSeam.geometry.index.count);
      assert.equal(seam.material, oldSeam.material, '不增加独立材质、贴图或实时灯');
    }
    report.push({ left, baselineGap, closureGap, actualLength, maxUVErrorMeters,
      vertices: p.count, triangles: g.index.count / 3 });
  }
  console.log(JSON.stringify({ ok: true, suppliedSourceCompared: !!baseline, report }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
