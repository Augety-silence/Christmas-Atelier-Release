const fs = require('node:fs'), crypto = require('node:crypto'), esbuild = require('esbuild');
(async () => {
  const module = 'src/lib/scene/exterior/ChaletSnowRimCandidate.ts', bundle = 'dist/qa-chalet-snow-rim.js';
  await esbuild.build({ entryPoints: [module], outfile: bundle, bundle: true, format: 'esm', platform: 'browser',
    target: 'es2022', minify: true, legalComments: 'none' });
  const sha = path => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
  const report = { module, moduleSha256: sha(module), bundle, bundleSha256: sha(bundle),
    geometryReport: 'docs/exploration/chalet-snow-rim-geometry.json', geometryReportSha256: sha('docs/exploration/chalet-snow-rim-geometry.json'),
    productionMounted: false, previousDecision: 'docs/exploration/chalet-snow-volume-independent-visual.json',
    compare: '/tmp/aime-agent-shared-dir/atelier-chalet-snow-rim-compare.js',
    scope: '纯临时候选，原mesh.geometry可恢复交换；4镜位8图补充上雪面斜俯视与侧面交带。不是动态性能证据。',
    risks: ['真实前尖点仅余8.44mm雪覆盖，视觉须确认没有木顶穿出或过薄。', '局部倒角会减少尖边，不等于自然堆积；以实图决定是否采用。', '重建dist后需重新生成临时ESM，既有候选图不能替代新build验收。'] };
  fs.writeFileSync('docs/exploration/chalet-snow-rim-candidate-plan.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
