const fs = require('node:fs'), crypto = require('node:crypto'), esbuild = require('esbuild');
(async () => {
  const module = 'src/lib/scene/exterior/SnowFootprintContactCandidate.ts', bundle = 'dist/qa-snow-footprint-contact.js';
  await esbuild.build({entryPoints:[module],outfile:bundle,bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,legalComments:'none'});
  const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const report = {module,moduleSha256:sha(module),bundle,bundleSha256:sha(bundle),productionMounted:false,
    scope:'v4透明雪印贴合原地表及两条真实不透明雪路；36小geometry/0新增draw、tri、texture/1clone，实际三角相交极值检查3mm净空。原Object3D矩阵/XZ/UV/index保持，路边悬空待实图。仅构建QA ESM，不挂生产。'};
  console.log(JSON.stringify(report));
})().catch(e=>{console.error(e);process.exitCode=1;});
