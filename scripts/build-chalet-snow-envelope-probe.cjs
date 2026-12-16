const fs = require('node:fs'), crypto = require('node:crypto'), assert = require('node:assert/strict'), esbuild = require('esbuild');
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
(async () => {
  const modulePath = 'src/lib/scene/exterior/ChaletSnowJunctionEnvelopeCandidate.ts';
  const reportPath = 'docs/exploration/chalet-snow-envelope-cpu.json';
  const report = JSON.parse(fs.readFileSync(reportPath));
  assert(report.ok && report.readyForNativeEightImages && report.moduleSha256 === sha(modulePath));
  assert(report.stats.sourceTriangles === 8882 && report.stats.addedTriangles <= 3000 && report.stats.maxLift <= .14);
  assert(report.stats.badEdges === 0 && report.geometryAudit.allSharedSourceEdgeChainsIdentical);
  assert(report.geometryAudit.sourceBottomCoordinatesExactlyPreserved && report.geometryAudit.candidateDegenerateFaces === 0);
  assert(report.coverage.minimumWoodClearance > .025 && report.ownership.restoreAfterFailure && report.ownership.thirdPartyGeometryPreserved);
  const bundle = 'dist/qa-chalet-snow-envelope.js';
  await esbuild.build({ entryPoints: [modulePath], outfile: bundle, bundle: true, format: 'esm',
    platform: 'browser', target: 'es2022', minify: true, legalComments: 'none' });
  const templatePath = 'scripts/qa-chalet-snow-deposition-v2-compare.js';
  let probe = fs.readFileSync(templatePath, 'utf8');
  for (const text of ['!roof.geometry.userData.chaletSnowRimCandidate', '|| roof.geometry.userData.chaletSnowDepositionCandidate',
    'roof.geometry = originalGeometry; candidate.geometry.dispose();', 'window.atelierChaletSnowDepositionV2CandidateReport']) assert(probe.includes(text));
  probe = probe.replace('!roof.geometry.userData.chaletSnowRimCandidate', '!roof.geometry.userData.chaletSnowDepositionCandidate')
    .replace('|| roof.geometry.userData.chaletSnowDepositionCandidate', '|| roof.geometry.userData.chaletSnowJunctionEnvelopeCandidate')
    .replaceAll('createChaletSnowDepositionCandidate', 'createChaletSnowJunctionEnvelopeCandidate')
    .replaceAll('/qa-chalet-snow-deposition-v2.js', '/qa-chalet-snow-envelope.js')
    .replaceAll('chalet-snow-deposition-v2-', 'chalet-snow-envelope-')
    .replaceAll('1972', '8882').replace('candidate.stats.candidateVersion !== 2', 'candidate.stats.candidateVersion !== 1')
    .replace('candidateVersion: 2', 'candidateVersion: 1')
    .replaceAll('verified-v3-joined-snow-roof-required', 'current-8882-joined-snow-required')
    .replaceAll('closed-v3-deposition-candidate-required', 'closed-raised-envelope-candidate-required')
    .replace('window.atelierChaletSnowDepositionV2CandidateReport', 'window.atelierChaletSnowEnvelopeCandidateReport')
    .replace('atmosphereSnowCenter: s.atmosphere.center,', 'atmosphereSnowCenter: { ...s.atmosphere.center },')
    .replace('debug: s.renderer.debug.onShaderError,', 'shadowNeedsUpdate: s.renderer.shadowMap.needsUpdate, debug: s.renderer.debug.onShaderError,')
    .replace('const candidate = createChaletSnowJunctionEnvelopeCandidate(originalGeometry);', `const snapshot = Object.fromEntries(Object.entries(originalGeometry.attributes).map(([key, attribute]) => [key,
      { attribute, version: attribute.version, values: Array.from(attribute.array) }]));
  const sourcesUnchanged = () => Object.entries(snapshot).every(([key, old]) => originalGeometry.attributes[key] === old.attribute
    && old.attribute.version === old.version && old.attribute.array.every((value, i) => Object.is(value, old.values[i])));
  const candidate = createChaletSnowJunctionEnvelopeCandidate(originalGeometry);`)
    .replace('sameMaterial: roof.material === roofMaterial,', 'sourceAttributesUnchanged: sourcesUnchanged(), sameMaterial: roof.material === roofMaterial,')
    .replace("'sameMaterial', 'sameFlags']", "'sameMaterial', 'sameFlags', 'sourceAttributesUnchanged']")
    .replace('roof.geometry = originalGeometry; candidate.geometry.dispose();', `if (roof.geometry === candidate.geometry || roof.geometry === originalGeometry) roof.geometry = originalGeometry;
    else report.candidateRestoreFailure = '强抬坡探针期间第三方替换geometry，保留其更改';
    candidate.geometry.dispose();`)
    .replace('report.restored = roof.geometry === originalGeometry', 's.renderer.shadowMap.needsUpdate = previous.shadowNeedsUpdate;\n      report.restored = sourcesUnchanged() && !report.candidateRestoreFailure && roof.geometry === originalGeometry')
    .replace(/scope: '同一原生v3场景[^']*'/, "scope: '同一原生8882tri场景四对八图，只交换geometry；抬相邻主坡包覆外侧硬面，最大140mm抬升/3000tri实验。底面、木侧覆盖与中央空气保持，原内部封面保留，未保证严格布尔联合。图像决定鼓包/新折痕与实际凸片收益；不是FPS。'")
    .replaceAll('__MODULE_SHA__', sha(modulePath));
  const compare = '/tmp/aime-agent-shared-dir/atelier-chalet-snow-envelope-compare.js';
  fs.mkdirSync('/tmp/aime-agent-shared-dir', { recursive: true }); fs.writeFileSync(compare, probe);
  // 只编译表达式校验；不执行浏览器或修改已登录会话。
  new Function(probe.replace("await import('/qa-chalet-snow-envelope.js?module=" + sha(modulePath) + "')", 'await Promise.resolve({})'));
  report.nativeEntry = { module: modulePath, moduleSha256: sha(modulePath), bundle, bundleSha256: sha(bundle),
    compare, probeSha256: sha(compare), templatePath, templateSha256: sha(templatePath),
    windowReport: 'atelierChaletSnowEnvelopeCandidateReport', url: '/qa-chalet-snow-envelope.js?module=' + sha(modulePath),
    fixed: { poses: ['overview', 'roof-approach', 'roof-oblique', 'porch-side'], pictures: 8, pixels: [1470, 695], fov: 43, time: 11.4, allRenderSceneHigh: true },
    probeSyntaxValid: true, browserExecutedByThisTask: false,
    limits: ['CPU通过不等于八图已改善；原8877硬侧面几何被抬坡包住，原6602/6766/6768顶楔仍保留。',
      '本入口只做native同构建A/B，不挂默认、不调灯光或相机绕过目标。'] };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ path: reportPath, ok: true, nativeEntry: report.nativeEntry }));
})().catch(error => { console.error(error); process.exitCode = 1; });
