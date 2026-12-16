const fs = require('node:fs'), crypto = require('node:crypto'), esbuild = require('esbuild');
(async () => {
  const module = 'src/lib/scene/exterior/SnowShutterCandidate.ts', bundle = 'dist/qa-snow-shutter.js';
  await esbuild.build({ entryPoints: [module], outfile: bundle, bundle: true, format: 'esm',
    platform: 'browser', target: 'es2022', minify: true, legalComments: 'none' });
  const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const report = { module, bundle, moduleSha256: sha(module), bundleSha256: sha(bundle), productionMounted: false,
    scope: '现有绝对时间雪轨迹的1/90秒曝光三点卷积候选，0新增纹理/几何/draw；需要真实近远对照。' };
  fs.writeFileSync('docs/exploration/snow-shutter-candidate-plan.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
})().catch(error => { console.error(error); process.exitCode = 1; });
