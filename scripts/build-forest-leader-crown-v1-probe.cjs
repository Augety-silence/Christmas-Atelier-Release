const fs = require('node:fs'), crypto = require('node:crypto'), esbuild = require('esbuild');
(async () => {
  const module = 'src/lib/scene/exterior/ForestLeaderCrownCandidate.ts';
  const bundle = 'dist/qa-forest-leader-crown-v1.js';
  const compare = '/tmp/aime-agent-shared-dir/atelier-forest-leader-crown-v1-compare.js';
  const sourceProbe = 'scripts/qa-forest-leader-crown-v1-compare.js';
  const sha = path => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
  const geometryReport = 'docs/exploration/forest-leader-crown-v1-geometry.json';
  const geometry = JSON.parse(fs.readFileSync(geometryReport, 'utf8'));
  if (!geometry.ok || geometry.moduleSha256 !== sha(module) || geometry.stats.totalTriangles !== 2784
      || geometry.stats.totalTriangles > 3000 || geometry.stats.addedDraws !== 1 || geometry.stats.addedTextures !== 1
      || geometry.stats.addedMaterials !== 1 || geometry.stats.addedLights !== 0 || geometry.stats.perFrameUploads !== 0
      || !geometry.all58SourceBoundsPreserved || !geometry.originalAttributesMatricesMaterialsTexturesUnchanged
      || !geometry.preservesThirdPartyReparenting || !geometry.exceptionAndIdempotentRestore
      || geometry.foliageOcclusion.samples !== 216 || geometry.foliageOcclusion.candidateCovered < 108)
    throw new Error('构建要求当前顶梢的资源预算、58棵原范围、原资源不变、恢复与alpha支持遮挡专项通过。');
  await esbuild.build({ entryPoints: [module], outfile: bundle, bundle: true,
    format: 'esm', platform: 'browser', target: 'es2022', minify: true, legalComments: 'none' });
  fs.mkdirSync('/tmp/aime-agent-shared-dir', { recursive: true });
  fs.writeFileSync(compare, fs.readFileSync(sourceProbe, 'utf8').replaceAll('__MODULE_SHA__', sha(module)));
  const report = { candidateVersion: 1, module, moduleSha256: sha(module), bundle, bundleSha256: sha(bundle),
    geometryReport, geometryReportSha256: sha(geometryReport), sourceProbe, compare, probeSha256: sha(compare),
    productionMounted: false, baseline: '原58棵376tri松冠与5.55m树干，原实例、材质、纹理与碰撞保持。',
    firstFailure: 'docs/exploration/forest-leader-crown-first-occlusion.json',
    firstFixture: 'docs/exploration/fixtures/forest-leader-crown-first.ts',
    firstFixtureSha256: sha('docs/exploration/fixtures/forest-leader-crown-first.ts'),
    fixed: { poses: ['overview', 'creek', 'near-leader14', 'near-leader36'], pictures: 8, width: 1470, height: 695,
      fov: 43, time: 11.4, allRenderSceneHigh: true, warmupFrames: 3, bothVariantsPrewarm: true },
    measured: { totalTriangles: 2784, addedDraws: 1, addedMaterials: 1, addedTextures: 1,
      texturePixels: [256, 128], textureBaseRgbaBytes: 131072, addedLights: 0, perFrameUploads: 0,
      minimumGroundClearanceMeters: geometry.minimumGroundClearance,
      originalCovered: geometry.foliageOcclusion.originalCovered, candidateCovered: geometry.foliageOcclusion.candidateCovered,
      alphaSupportSamples: geometry.foliageOcclusion.samples },
    scope: '六束位于干顶外缘的收尖短松梢、三带不等向短枝；原58实例范围内仅附加一个Mesh。临时A/B保留两版常驻资源，四镜位全部高细节、同时间和像素。',
    limits: ['真实三角/UV距离与内缩矢量笔画仅证明alpha支持覆盖；不计Canvas抗锯齿、mip、照明与实际像素可见度。',
      '近远实图是否更自然、是否产生卡片或格栅感，仍需同构建浏览器审阅。',
      '纹理预热后两版常驻相同不代表新增0；同步提交不是GPU耗时或FPS。',
      '未挂默认，首轮轴心卡片失败证据保持。'] };
  fs.writeFileSync('docs/exploration/forest-leader-crown-v1-candidate-plan.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
