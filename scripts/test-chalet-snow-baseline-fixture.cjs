const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const { createChaletSnowBaselineFixture, fixtureInfo } = require('./chalet-snow-baseline-fixture.cjs');

(async () => {
  const { THREE } = await createSceneLoader();
  const geometry = createChaletSnowBaselineFixture(THREE);
  const negativeZeroNormals = Array.from(geometry.attributes.normal.array).filter(value => Object.is(value, -0)).length;
  assert(negativeZeroNormals > 0, 'fixture必须保留原Float32 normal的负零');
  geometry.dispose();
  const cases = [];
  for (const productionVersion of [304, 3]) {
    for (const script of ['scripts/test-chalet-snow-volume.cjs',
      'scripts/test-chalet-snow-rim-candidate.cjs', 'scripts/test-chalet-snow-rim-v3-probe.cjs']) {
      const reports = [], errors = [], fakeProcess = { exitCode: 0 };
      const absolute = path.resolve(script), nativeRequire = createRequire(absolute);
      await vm.runInNewContext(fs.readFileSync(absolute, 'utf8'), {
        require(name) {
          if (name === 'node:fs') return { ...fs, writeFileSync(file, content) {
            reports.push({ file, report: JSON.parse(String(content)) });
          } };
          if (name !== './scene-test-loader.cjs') return nativeRequire(name);
          return { createSceneLoader: async () => {
            const { load, THREE } = await createSceneLoader();
            return { THREE, load(file) {
              const api = load(file);
              if (file !== 'src/lib/scene/chalet.ts') return api;
              return { ...api, createChalet() {
                const chalet = api.createChalet(), snow = chalet.root.getObjectByName('chalet-roof-snow');
                const previous = snow.geometry, source = createChaletSnowBaselineFixture(THREE);
                snow.geometry = productionVersion === 304 ? source
                  : load('src/lib/scene/exterior/ChaletSnowRimCandidate.ts').createChaletSnowRimCandidate(source).geometry;
                if (productionVersion === 3) source.dispose();
                previous.dispose();
                return chalet;
              } };
            } };
          } };
        },
        Buffer, console: { log() {}, error(value) { errors.push(String(value)); } }, process: fakeProcess,
      }, { filename: absolute });
      assert.equal(fakeProcess.exitCode, 0, errors.join('\n'));
      assert.equal(errors.length, 0);
      assert.equal(reports.length, 1);
      const report = reports[0].report;
      assert.equal(report.ok, true);
      assert.equal(report.originalFixture.sha256, fixtureInfo.sha256);
      if (report.stats) {
        assert.equal(report.stats.sourceTriangles, 304, '旧source304断言始终由固定fixture运行');
        assert.equal(report.productionMounted, productionVersion === 3);
      }
      if (script.includes('rim-candidate')) {
        assert.equal(report.closedEdges.original.badEdges, 0);
        assert.equal(report.closedEdges.v2.badEdges, 120);
        assert.equal(report.closedEdges.v3.badEdges, 0);
        assert.equal(report.originalFullRoofScript.exitCode, 0);
      }
      if (script.includes('v3-probe')) assert(report.cases.every(item => item.productionGeometryRestored && item.productionDisposed === 0));
      cases.push({ productionVersion, script, ok: true, originalAssertionsPreserved: true,
        sourceTriangles: report.stats?.sourceTriangles ?? 304,
        candidateTriangles: report.stats?.candidateTriangles ?? 1972 });
    }
  }
  const report = { ok: true, fixture: fixtureInfo, negativeZeroNormals, cases,
    scope: '原304与模拟默认v3分别完整执行旧volume/rim断言及v3探针恢复QA；固定基线与生产geometry隔离，未修改生产代码，也未替代真实浏览器验收。' };
  fs.writeFileSync('docs/exploration/chalet-joined-snow-304-fixture-qa.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
