const fs = require('node:fs'), crypto = require('node:crypto'), assert = require('node:assert/strict'), esbuild = require('esbuild');
const sha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
(async () => {
  const modulePath = 'src/lib/scene/exterior/ChaletSnowShellCandidate.ts', reportPath = 'docs/exploration/chalet-snow-shell-cpu.json';
  const report = JSON.parse(fs.readFileSync(reportPath));
  assert(report.ok && report.readyForNativeEightImages && report.moduleSha256 === sha(modulePath));
  assert(report.stats.sourceTriangles === 8882 && report.stats.candidateTriangles <= 15000 && report.stats.badEdges === 0);
  assert(report.geometryAudit.components.length === 1 && report.geometryAudit.badVertexLinks === 0 && report.geometryAudit.duplicateFaces === 0);
  assert(report.selfIntersectionAudit.strictCrossings === 0 && report.selfIntersectionAudit.coplanarAreaOverlaps === 0);
  assert(report.coverage.minimumWoodClearance > .015 && report.ownership.atomicAssignmentFailureRestored && report.ownership.thirdPartyGeometryPreserved);
  const version = report.stats.candidateVersion;
  assert.equal(version, 2);
  assert(report.coverage.allWoodTopMinus1mmInsideSnow && report.eaveOverlap.results[2].coplanarTrianglePairCount === 0);
  const bundle = 'dist/qa-chalet-snow-shell-v2.js';
  await esbuild.build({ entryPoints: [modulePath], outfile: bundle, bundle: true, format: 'esm', platform: 'browser',
    target: 'es2022', minify: true, legalComments: 'none' });
  const templatePath = 'scripts/qa-chalet-snow-deposition-v2-compare.js';
  let probe = fs.readFileSync(templatePath, 'utf8');
  for (const text of ['!roof.geometry.userData.chaletSnowRimCandidate', '|| roof.geometry.userData.chaletSnowDepositionCandidate',
    'roof.geometry = originalGeometry; candidate.geometry.dispose();', 'window.atelierChaletSnowDepositionV2CandidateReport']) assert(probe.includes(text));
  probe = probe.replace('!roof.geometry.userData.chaletSnowRimCandidate', '!roof.geometry.userData.chaletSnowDepositionCandidate')
    .replace('|| roof.geometry.userData.chaletSnowDepositionCandidate', '|| roof.geometry.userData.chaletSnowShellCandidate')
    .replaceAll('createChaletSnowDepositionCandidate', 'createChaletSnowShellCandidate')
    .replaceAll('/qa-chalet-snow-deposition-v2.js', '/qa-chalet-snow-shell-v2.js')
    .replaceAll('chalet-snow-deposition-v2-', 'chalet-snow-shell-v2-')
    .replaceAll('1972', '8882').replace('candidate.stats.candidateVersion !== 2', 'candidate.stats.candidateVersion !== ' + version)
    .replace('candidateVersion: 2', 'candidateVersion: ' + version)
    .replaceAll('verified-v3-joined-snow-roof-required', 'current-8882-joined-snow-required')
    .replaceAll('closed-v3-deposition-candidate-required', 'closed-single-boundary-shell-required')
    .replace('window.atelierChaletSnowDepositionV2CandidateReport', 'window.atelierChaletSnowShellV2CandidateReport')
    .replace('atmosphereSnowCenter: s.atmosphere.center,', 'atmosphereSnowCenter: { ...s.atmosphere.center },')
    .replace('debug: s.renderer.debug.onShaderError,', 'shadowNeedsUpdate: s.renderer.shadowMap.needsUpdate, debug: s.renderer.debug.onShaderError,')
    .replace('const candidate = createChaletSnowShellCandidate(originalGeometry);', `const snapshot = Object.fromEntries(Object.entries(originalGeometry.attributes).map(([key, attribute]) => [key,
      { attribute, version: attribute.version, values: Array.from(attribute.array) }]));
  const originalIndex = originalGeometry.index;
  const indexSnapshot = originalIndex ? { version: originalIndex.version, values: Array.from(originalIndex.array) } : null;
  const sourcesUnchanged = () => Object.entries(snapshot).every(([key, old]) => originalGeometry.attributes[key] === old.attribute
    && old.attribute.version === old.version && old.attribute.array.every((value, i) => Object.is(value, old.values[i])))
    && originalGeometry.index === originalIndex && (!originalIndex || (originalIndex.version === indexSnapshot.version
      && originalIndex.array.every((value, i) => Object.is(value, indexSnapshot.values[i]))));
  const candidate = createChaletSnowShellCandidate(originalGeometry);`)
    .replace('sameMaterial: roof.material === roofMaterial,', 'sourceAttributesUnchanged: sourcesUnchanged(), sameMaterial: roof.material === roofMaterial,')
    .replace("'sameMaterial', 'sameFlags']", "'sameMaterial', 'sameFlags', 'sourceAttributesUnchanged']")
    .replace('roof.geometry = originalGeometry; candidate.geometry.dispose();', `if (roof.geometry === candidate.geometry || roof.geometry === originalGeometry) roof.geometry = originalGeometry;
    else report.candidateRestoreFailure = '完整雪壳探针期间第三方替换geometry，保留其更改';
    candidate.geometry.dispose();`)
    .replace('report.restored = roof.geometry === originalGeometry', 's.renderer.shadowMap.needsUpdate = previous.shadowNeedsUpdate;\n      report.restored = sourcesUnchanged() && !report.candidateRestoreFailure && roof.geometry === originalGeometry')
    .replace(/scope: '同一原生v3场景[^']*'/, "scope: '同一原生8882tri场景四镜位八图，只交换完整雪壳v2geometry。外肩向主檐渐降，实际薄圆外缘；底面在真实木顶下接触，外挑7mm分离共面木侧封面。旧内部面不继承，中央空气保持。13110tri/预算15000，0新draw/material/texture；数学剖面与共面0不能替代厚板感/细条纹的实图判断，不是FPS。'")
    .replaceAll('__MODULE_SHA__', sha(modulePath));
  const compare = '/tmp/aime-agent-shared-dir/atelier-chalet-snow-shell-v2-compare.js';
  fs.mkdirSync('/tmp/aime-agent-shared-dir', { recursive: true }); fs.writeFileSync(compare, probe);
  new Function(probe);
  report.nativeEntry = { module: modulePath, moduleSha256: sha(modulePath), bundle, bundleSha256: sha(bundle), compare,
    probeSha256: sha(compare), templatePath, templateSha256: sha(templatePath),
    windowReport: 'atelierChaletSnowShellV2CandidateReport', url: '/qa-chalet-snow-shell-v2.js?module=' + sha(modulePath),
    fixed: { poses: ['overview', 'roof-approach', 'roof-oblique', 'porch-side'], pictures: 8, pixels: [1470, 695], fov: 43, time: 11.4,
      allRenderSceneHigh: true, sourceTriangles: 8882, candidateTriangles: report.stats.candidateTriangles },
    probeSyntaxValid: true, browserExecutedByThisTask: false,
    limits: ['必须原生同构建A/B；当前只生成入口，未捕八图，不默认安装。',
      '完整雪壳v2有意改变宏观形态；应亲看厚板感是否减轻，旧暗楔有无复发、檐底细条纹和新暗痕。',
      '仅geometry交换，照片、材质、树和灯光参数不由候选修改；同步提交数据不表示FPS。'] };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ path: reportPath, ok: true, nativeEntry: report.nativeEntry }));
})().catch(error => { console.error(error); process.exitCode = 1; });
