const fs = require('node:fs'), crypto = require('node:crypto'), esbuild = require('esbuild');
(async () => {
  const module = 'src/lib/scene/StaticNeedleBatchCandidate.ts', bundle = 'dist/qa-static-needle-batch.js';
  await esbuild.build({ entryPoints: [module], outfile: bundle, bundle: true, format: 'esm', platform: 'browser',
    target: 'es2022', minify: true, legalComments: 'none' });
  const sha = path => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
  const plan = { module, moduleSha256: sha(module), bundle, bundleSha256: sha(bundle), productionMounted: false,
    install: "const {installStaticNeedleBatchCandidate}=await import('/qa-static-needle-batch.js'); const candidate=installStaticNeedleBatchCandidate(window.atelierExploreScene.tree,window.atelierExploreScene.scene)",
    stats: 'candidate.stats(window.atelierExploreScene.renderer)', dispose: 'candidate.dispose()',
    scope: '原cap4全部实例静态烘入两份indexed BufferGeometry，保留每根4tri、位置/法线/颜色/UV、材质视觉与散开透明度；原tree引用隐藏保留；Scene列表收集前同步复制材质。',
    limit: '纯CPU几何/恢复专项通过，不代表当前Cg软件normal rAF或原生视觉。候选使用原composer baseline路径测量；旧hide-needles变体只隐藏原实例引用，不隐藏新增batch，不能用于候选裁剪。' };
  fs.writeFileSync('docs/exploration/static-needle-batch-candidate-plan.json', JSON.stringify(plan, null, 2) + '\n');
  console.log(JSON.stringify(plan));
})().catch(error => { console.error(error); process.exitCode = 1; });
