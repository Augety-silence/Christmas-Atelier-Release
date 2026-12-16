const fs = require('node:fs'), crypto = require('node:crypto'), esbuild = require('esbuild');
const sha = path => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
(async () => {
  const module = 'src/lib/scene/exterior/ChaletSnowJunctionCandidate.ts';
  const geometryReport = 'docs/exploration/chalet-snow-junction-candidate-geometry.json';
  const geometry = JSON.parse(fs.readFileSync(geometryReport, 'utf8'));
  if (!geometry.ok || geometry.moduleSha256 !== sha(module) || geometry.stats.sourceTriangles !== 8882
      || geometry.stats.addedTriangles > 1500 || geometry.stats.badEdges !== 0 || geometry.maximumRayError >= .004
      || geometry.minimumActualWoodClearance <= .025 || !geometry.sharedSourceEdgeChainsIdentical
      || !geometry.restoresAfterFailure || !geometry.preservesThirdPartyGeometry || geometry.rejectionBadEdges <= 0)
    throw new Error('构建要求当前候选闭合、共边链、4mm高度误差、木顶覆盖和失败恢复专项通过，并保留去重失败。');
  const bundle = 'dist/qa-chalet-snow-junction.js', compare = '/tmp/aime-agent-shared-dir/atelier-chalet-snow-junction-compare.js';
  await esbuild.build({ entryPoints: [module], outfile: bundle, bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, legalComments: 'none' });
  // 复用已验的原生四镜位状态冻结流程，在新临时入口中替换为当前8882tri候选。
  const templatePath = 'scripts/qa-chalet-snow-deposition-v2-compare.js';
  let probe = fs.readFileSync(templatePath, 'utf8');
  const required = ['!roof.geometry.userData.chaletSnowRimCandidate', '|| roof.geometry.userData.chaletSnowDepositionCandidate',
    'roof.geometry = originalGeometry; candidate.geometry.dispose();', 'window.atelierChaletSnowDepositionV2CandidateReport'];
  if (!required.every(text => probe.includes(text))) throw new Error('四镜位探针模板结构变化，需要明确重审，不能静默改写。');
  probe = probe.replace('!roof.geometry.userData.chaletSnowRimCandidate', '!roof.geometry.userData.chaletSnowDepositionCandidate')
    .replace('|| roof.geometry.userData.chaletSnowDepositionCandidate', '|| roof.geometry.userData.chaletSnowJunctionCandidate')
    .replaceAll('createChaletSnowDepositionCandidate', 'createChaletSnowJunctionCandidate')
    .replaceAll('/qa-chalet-snow-deposition-v2.js', '/qa-chalet-snow-junction.js')
    .replaceAll('chalet-snow-deposition-v2-', 'chalet-snow-junction-')
    .replaceAll('1972', '8882').replace('candidate.stats.candidateVersion !== 2', 'candidate.stats.candidateVersion !== 1')
    .replace('candidateVersion: 2', 'candidateVersion: 1')
    .replaceAll('verified-v3-joined-snow-roof-required', 'current-8882-joined-snow-required')
    .replaceAll('closed-v3-deposition-candidate-required', 'closed-local-junction-candidate-required')
    .replace('window.atelierChaletSnowDepositionV2CandidateReport', 'window.atelierChaletSnowJunctionCandidateReport')
    .replace('atmosphereSnowCenter: s.atmosphere.center,', 'atmosphereSnowCenter: { ...s.atmosphere.center },')
    .replace('debug: s.renderer.debug.onShaderError,', 'shadowNeedsUpdate: s.renderer.shadowMap.needsUpdate, debug: s.renderer.debug.onShaderError,')
    .replace('const candidate = createChaletSnowJunctionCandidate(originalGeometry);', `const snapshot = Object.fromEntries(Object.entries(originalGeometry.attributes).map(([key, attribute]) => [key,
      { attribute, version: attribute.version, values: Array.from(attribute.array) }]));
  const sourcesUnchanged = () => Object.entries(snapshot).every(([key, old]) => originalGeometry.attributes[key] === old.attribute
    && old.attribute.version === old.version && old.attribute.array.every((value, i) => Object.is(value, old.values[i])));
  const candidate = createChaletSnowJunctionCandidate(originalGeometry);`)
    .replace('sameMaterial: roof.material === roofMaterial,', 'sourceAttributesUnchanged: sourcesUnchanged(), sameMaterial: roof.material === roofMaterial,')
    .replace("'sameMaterial', 'sameFlags']", "'sameMaterial', 'sameFlags', 'sourceAttributesUnchanged']")
    .replace('roof.geometry = originalGeometry; candidate.geometry.dispose();', `if (roof.geometry === candidate.geometry || roof.geometry === originalGeometry) roof.geometry = originalGeometry;
    else report.candidateRestoreFailure = '交接探针期间第三方替换geometry，保留其更改';
    candidate.geometry.dispose();`)
    .replace('report.restored = roof.geometry === originalGeometry', 's.renderer.shadowMap.needsUpdate = previous.shadowNeedsUpdate;\n      report.restored = sourcesUnchanged() && !report.candidateRestoreFailure && roof.geometry === originalGeometry')
    .replace(/scope: '同一原生v3场景[^']*'/, "scope: '同一原生8882tri场景、四对八图、固定chalet/时间/像素/FOV，仅交换雪盖geometry。局部C2外包络与15mm外上缘圆顺；底面、远面、木顶遮挡和中央空气保持。保留原共面内面，不宣称去重；两版均renderScene(true)。同步提交不是GPU计时或FPS。'")
    .replaceAll('__MODULE_SHA__', sha(module));
  fs.mkdirSync('/tmp/aime-agent-shared-dir', { recursive: true }); fs.writeFileSync(compare, probe);
  const rejectedPath = 'docs/exploration/chalet-snow-junction-candidate-dedup-rejected.json', rejected = JSON.parse(fs.readFileSync(rejectedPath, 'utf8'));
  const report = { candidateVersion: 1, module, moduleSha256: sha(module), bundle, bundleSha256: sha(bundle),
    geometryReport, geometryReportSha256: sha(geometryReport), compare, probeSha256: sha(compare), templatePath, templateSha256: sha(templatePath),
    productionMounted: false, baselineTriangles: 8882, candidateTriangles: geometry.stats.candidateTriangles, addedTriangles: geometry.stats.addedTriangles,
    rejectedDedup: { path: rejectedPath, badEdges: rejected.badEdges, changedSourceFaces: rejected.changedSourceFaces.length },
    firstRayFailure: 'docs/exploration/chalet-snow-junction-candidate-first-ray-failed.json',
    fixed: { width: 1470, height: 695, fov: 43, time: 11.4, pictures: 8, poses: ['overview', 'roof-approach', 'roof-oblique', 'porch-side'], allRenderSceneHigh: true },
    measured: { ...geometry.stats, maximumRayError: geometry.maximumRayError, minimumActualWoodClearance: geometry.minimumActualWoodClearance,
      bottomFaces: geometry.bottomFaces, untouchedFaces: geometry.untouchedFaces, checkedSharedSourceEdges: geometry.checkedSharedSourceEdges },
    limits: ['未默认接入；保留原重叠内面，不能宣称消除共面重叠或阴影成因。',
      '局部网格和解析高度证明形态变化；是否减弱原楔片/是否出现新暗折由同构建八图审阅。',
      '0draw/texture/material增量不代表GPU零成本；同步提交不是GPU计时或FPS。'] };
  fs.writeFileSync('docs/exploration/chalet-snow-junction-candidate-plan.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
