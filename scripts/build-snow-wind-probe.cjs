const fs = require('node:fs'), crypto = require('node:crypto'), esbuild = require('esbuild');
(async () => {
  const module = 'src/lib/scene/exterior/SnowWindField.ts', bundle = 'dist/qa-snow-wind-field.js';
  await esbuild.build({ entryPoints: [module], outfile: bundle, bundle: true, format: 'esm', platform: 'browser',
    target: 'es2022', minify: true, legalComments: 'none' });
  const sha = path => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
  const result = { module, moduleSha256: sha(module), bundle, bundleSha256: sha(bundle), productionMounted: false,
    scope: '原生运行场景的临时ESM，0/3/8/16秒每时间两版，共8图；逐版恢复原外景雪shader与全部取景/时间状态。' };
  fs.writeFileSync('docs/exploration/snow-wind-field-candidate-plan.json', JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
