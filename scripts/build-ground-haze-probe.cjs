const fs = require('node:fs'), crypto = require('node:crypto'), esbuild = require('esbuild');
(async () => {
  const module = 'src/lib/scene/exterior/GroundHazeCandidate.ts', bundle = 'dist/qa-ground-haze.js';
  await esbuild.build({ entryPoints: [module], outfile: bundle, bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, legalComments: 'none' });
  const sha = path => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
  const plan = { module, moduleSha256: sha(module), bundle, bundleSha256: sha(bundle), productionMounted: false,
    scope: '纯world Standard高度积分薄雾候选，仅由主代理串行临时安装做同场景实图，树/照片/室内根必须作为protectedRoots传入；原fog保留，未知hook跳过。',
    limits: '已通过Node积分/源码/工厂hook测试，不代表WebGL视觉或性能验收。' };
  fs.writeFileSync('docs/exploration/ground-haze-candidate-plan.json', JSON.stringify(plan, null, 2) + '\n'); console.log(JSON.stringify(plan));
})().catch(error => { console.error(error); process.exitCode = 1; });
