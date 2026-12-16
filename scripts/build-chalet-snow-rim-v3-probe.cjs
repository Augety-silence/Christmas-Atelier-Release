const fs = require('node:fs'), crypto = require('node:crypto'), esbuild = require('esbuild');
(async () => {
  const module = 'src/lib/scene/exterior/ChaletSnowRimCandidate.ts';
  const bundle = 'dist/qa-chalet-snow-rim-v3.js';
  const compare = '/tmp/aime-agent-shared-dir/atelier-chalet-snow-rim-v3-compare.js';
  const sourceProbe = 'scripts/qa-chalet-snow-rim-v3-compare.js';
  const sha = path => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
  const geometryReport = 'docs/exploration/chalet-snow-rim-v3-geometry.json';
  const geometry = JSON.parse(fs.readFileSync(geometryReport, 'utf8'));
  if (!geometry.ok || geometry.moduleSha256 !== sha(module)
      || geometry.stats.topologyVersion !== 3 || geometry.closedEdges.v3.badEdges !== 0)
    throw new Error('v3构建要求最新模块通过原闭合标准的几何报告。');
  if (!fs.readFileSync(sourceProbe, 'utf8').includes(sha(module)))
    throw new Error('v3探针的模块指纹与当前模块不一致。');
  await esbuild.build({ entryPoints: [module], outfile: bundle, bundle: true,
    format: 'esm', platform: 'browser', target: 'es2022', minify: true, legalComments: 'none' });
  fs.copyFileSync(sourceProbe, compare);
  const report = { topologyVersion: 3, module, moduleSha256: sha(module), bundle,
    bundleSha256: sha(bundle), geometryReport, geometryReportSha256: sha(geometryReport),
    sourceProbe, compare, probeSha256: sha(compare), productionMounted: false,
    previousDecision: 'docs/exploration/chalet-snow-rim-v2-independent-visual.json',
    fixed: { poses: 4, pictures: 8, width: 1470, height: 695, fov: 43, time: 11.4, allRenderSceneHigh: true },
    measured: { candidateTriangles: 1972, addedTriangles: 1668, badEdges: 0,
      timberClearanceMeters: geometry.timberClearance, maxV2HeightDeltaMeters: geometry.maxV2HeightDelta },
    scope: '独立v3临时候选：保留v2的削圆与法线公式，只补齐共边拓扑；原geometry可恢复交换；4镜位8图验收新构建。',
    limits: ['20.209mm木顶净空来自几何采样，仍需实图确认遮挡与积雪观感。',
      '同步提交统计与静态JPEG不能说明GPU计时或动态FPS。',
      'v2实图保持原名，不能替代v3同构建原生A/B验收。'] };
  fs.writeFileSync('docs/exploration/chalet-snow-rim-v3-candidate-plan.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
