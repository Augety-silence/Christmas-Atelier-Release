const fs = require('node:fs'), crypto = require('node:crypto'), esbuild = require('esbuild');
(async () => {
  const module = 'src/lib/scene/exterior/SmokeWispsCandidate.ts', bundle = 'dist/qa-smoke-wisps.js';
  await esbuild.build({ entryPoints: [module], outfile: bundle, bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, legalComments: 'none' });
  const sha = path => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
  const plan = { module, moduleSha256: sha(module), bundle, bundleSha256: sha(bundle), productionMounted: false,
    script: '/tmp/aime-agent-shared-dir/atelier-smoke-wisps-static.js',
    entry: 'window.atelierSmokeWispsProbe.compare({times:[3,8]})',
    scope: '当前默认出生积分烟团为基线；静态共享128RGBA烟缕纹理与绝对时间非等比scale/rotation候选。原9Sprite/材质/位置/opacity/燃烧开关保留，world原入口每次调用一次。',
    limits: '纯Node验证通过，原生浏览器实图由负责人串行执行；无生产接入、无FPS或GPU计时结论。' };
  fs.writeFileSync('docs/exploration/smoke-wisps-candidate-plan.json', JSON.stringify(plan, null, 2) + '\n'); console.log(JSON.stringify(plan));
})().catch(error => { console.error(error); process.exitCode = 1; });
