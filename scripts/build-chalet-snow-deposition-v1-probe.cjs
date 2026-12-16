const fs = require('node:fs'), crypto = require('node:crypto'), esbuild = require('esbuild');
(async () => {
  const module = 'docs/exploration/fixtures/chalet-snow-deposition-v1.ts';
  const bundle = 'dist/qa-chalet-snow-deposition-v1.js';
  const compare = '/tmp/aime-agent-shared-dir/atelier-chalet-snow-deposition-v1-compare.js';
  const sourceProbe = 'scripts/qa-chalet-snow-deposition-v1-compare.js';
  const sha = path => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
  const geometryReport = 'docs/exploration/chalet-snow-deposition-v1-geometry.json';
  const geometry = JSON.parse(fs.readFileSync(geometryReport, 'utf8'));
  if (!geometry.ok || geometry.moduleSha256 !== sha(module) || geometry.stats.badEdges !== 0
      || geometry.stats.sourceTriangles !== 1972 || geometry.maxSurfaceError >= .012)
    throw new Error('构建要求最新候选的闭合、保护带和12mm实际高度误差专项通过。');
  await esbuild.build({ entryPoints: [module], outfile: bundle, bundle: true,
    format: 'esm', platform: 'browser', target: 'es2022', minify: true, legalComments: 'none' });
  fs.writeFileSync(compare, fs.readFileSync(sourceProbe, 'utf8').replaceAll('__MODULE_SHA__', sha(module)));
  const report = { candidateVersion: 1, module, moduleSha256: sha(module), bundle,
    bundleSha256: sha(bundle), geometryReport, geometryReportSha256: sha(geometryReport),
    sourceProbe, compare, probeSha256: sha(compare), productionMounted: false,
    baseline: '已验且默认采用的1972tri v3；原304 fixture及v3源码均保持。',
    previousStatic: 'docs/exploration/chalet-snow-rim-v3-static.json',
    fixed: { poses: 4, pictures: 8, width: 1470, height: 695, fov: 43, time: 11.4, allRenderSceneHigh: true },
    measured: { candidateTriangles: geometry.stats.candidateTriangles, addedTriangles: geometry.stats.addedTriangles,
      triangleBudget: geometry.stats.triangleBudget, badEdges: 0, maxLiftMeters: geometry.stats.maxLift,
      timberClearanceMeters: geometry.timberClearance, maxSurfaceErrorMeters: geometry.maxSurfaceError },
    scope: '共享共边细分及连续风积体积；非周期宽雪枕与沉降、肩部积雪缓和屋脊；临时交换v3的geometry，同构建四镜位八图验收。',
    limits: ['几何证明起伏与边界保护，雪枕观感、规模和可信度由本机实图判定。',
      '保持材质与draw/texture不代表GPU零成本；同步提交统计不构成GPU计时或动态FPS。',
      '不挂默认；旧v3与被拒绝的均匀增厚实图不能替代本候选八图验收。'] };
  fs.writeFileSync('docs/exploration/chalet-snow-deposition-v1-fixture-candidate-plan.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
