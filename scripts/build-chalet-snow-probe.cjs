const fs = require('node:fs');
const crypto = require('node:crypto');
const esbuild = require('esbuild');
(async () => {
  const source = 'src/lib/scene/exterior/ChaletSnowVolume.ts';
  const outfile = 'dist/qa-chalet-snow-volume.js';
  await esbuild.build({ entryPoints: [source], outfile, bundle: true, format: 'esm', platform: 'browser',
    target: 'es2022', minify: true, legalComments: 'none' });
  const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const result = { module: source, moduleSha256: sha(source), bundle: outfile, bundleSha256: sha(outfile),
    geometryReport: 'docs/exploration/chalet-snow-volume-geometry.json', productionMounted: false,
    scope: '独立临时纯ESM，生成几何后由同一原生场景固定镜位A/B暂时替换mesh.geometry；不写chalet/world。' };
  fs.writeFileSync('docs/exploration/chalet-snow-volume-candidate-plan.json', JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
