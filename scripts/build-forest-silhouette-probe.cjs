const fs = require('node:fs'), esbuild = require('esbuild'), crypto = require('node:crypto');
const sha = path => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
(async () => {
  const module = 'src/lib/scene/exterior/ForestSilhouetteCandidate.ts', cpuPath = 'docs/exploration/forest-silhouette-cpu.json';
  const cpu = JSON.parse(fs.readFileSync(cpuPath, 'utf8'));
  if (!cpu.ok || cpu.moduleSha256 !== sha(module) || cpu.stats.netAddedTriangles !== 7424 || cpu.stats.netAddedTriangles > 8000
      || cpu.stats.newDraws > 2 || cpu.stats.newTextures !== 0 || !cpu.collisionsIdentical || cpu.collisionBoxes !== 682
      || !cpu.geometry.all98SourceBottomVerticesPreserved || !cpu.geometry.all58CrownBoundsContainBranches
      || !cpu.geometry.sourceAttributesMaterialsTexturesAndMatricesUnchanged || !cpu.lifecycle.every(item => item.restored))
    throw new Error('构建要求当前树形候选预算、原冠/底圈/矩阵、682碰撞和恢复专项通过。');
  const bundle = 'dist/qa-forest-silhouette.js', compare = '/tmp/aime-agent-shared-dir/atelier-forest-silhouette-compare.js';
  await esbuild.build({ entryPoints: [module], outfile: bundle, bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, legalComments: 'none' });
  const templatePath = 'scripts/qa-forest-leader-crown-v1-compare.js'; let probe = fs.readFileSync(templatePath, 'utf8');
  for (const required of ['mesh = candidate.mesh', 'old.source.geometry === old.geometry && old.source.material === old.material', 'forest.remove(mesh); candidate.dispose();'])
    if (!probe.includes(required)) throw new Error('四镜位冻结模板结构变化，需重审后生成。');
  probe = probe.replaceAll('createForestLeaderCrownCandidate', 'createForestSilhouetteCandidate')
    .replaceAll('/qa-forest-leader-crown-v1.js', '/qa-forest-silhouette.js').replaceAll('forest-leader-crown-v1-', 'forest-silhouette-')
    .replaceAll('forestLeaderCrownCandidate', 'forestSilhouetteCandidate').replaceAll('atelierForestLeaderCrownV1Report', 'atelierForestSilhouetteReport')
    .replace('mesh = candidate.mesh', 'mesh = candidate.branches')
    .replaceAll('near-leader14', 'near-stem14').replaceAll('near-leader36', 'near-stem36').replace('.set(0, 5.35, 0)', '.set(0, 3.7, 0)')
    .replace('old.source.geometry === old.geometry && old.source.material === old.material', `(old.source === trunks
      ? [old.geometry, candidate.stemGeometry].includes(old.source.geometry) : old.source.geometry === old.geometry) && (old.source === trunks
      ? [old.material, candidate.stemMaterial].includes(old.source.material) : old.source.material === old.material)`)
    .replaceAll('old.source.geometry.attributes', 'old.geometry.attributes').replaceAll('old.source.geometry.index', 'old.geometry.index')
    .replaceAll('old.source.material.map', 'old.material.map').replaceAll('old.source.material.version', 'old.material.version')
    .replace('const render = () => {', `const setVariant = enabled => { mesh.visible = enabled;
    trunks.geometry = enabled ? candidate.stemGeometry : originals[1].geometry;
    trunks.material = enabled ? candidate.stemMaterial : originals[1].material; };
  const render = () => {`)
    .replaceAll('mesh.visible = enabled;', 'setVariant(enabled);')
    .replace('const setVariant = enabled => { setVariant(enabled);', 'const setVariant = enabled => { mesh.visible = enabled;')
    .replace("if (mesh.parent !== forest && mesh.parent) throw new Error('顶梢已被第三方重挂，保留其更改');", '')
    .replace('forest.remove(mesh); candidate.dispose();', `const failures = [];
      if (trunks.geometry === candidate.stemGeometry || trunks.geometry === originals[1].geometry) trunks.geometry = originals[1].geometry;
      else failures.push('第三方替换树干geometry');
      if (trunks.material === candidate.stemMaterial || trunks.material === originals[1].material) trunks.material = originals[1].material;
      else failures.push('第三方替换树皮material');
      if (mesh.parent && mesh.parent !== forest) failures.push('第三方重挂短枝'); else forest.remove(mesh);
      if (failures.length) throw new Error(failures.join(';'));
      candidate.dispose();`)
    .replace('report.restored = report.sourcesRestored', 'report.restored = trunks.geometry === originals[1].geometry && trunks.material === originals[1].material && report.sourcesRestored')
    .replace('pair.addedTriangles <= 2784', 'pair.addedTriangles <= 7424')
    .replace(/scope: '同一原生场景四对八图[^']*'/, "scope: '同一原生场景四对八图：原58树冠/根/矩阵保持；切换同128tri曲细干、克隆树皮颜色与1批真实疏枝针叶。1新增draw/净新增7424tri，0新纹理；两版预热并renderScene(true)。正常总览和近14/36判断是否可辨、是否过亮/过细；投影或CPU预算不代表视觉改善，提交不是FPS/GPU计时。'")
    .replaceAll('__MODULE_SHA__', sha(module));
  fs.mkdirSync('/tmp/aime-agent-shared-dir', { recursive: true }); fs.writeFileSync(compare, probe);
  const manifest = { module, moduleSha256: sha(module), bundle, bundleSha256: sha(bundle), compare, probeSha256: sha(compare),
    templatePath, templateSha256: sha(templatePath), productionMounted: false, netAddedTriangles: 7424, newDraws: 1, newTextures: 0,
    fixed: { width: 1470, height: 695, fov: 43, time: 11.4, pictures: 8, poses: ['overview', 'creek', 'near-stem14', 'near-stem36'],
      nearTargetLocalHeight: 3.7, allRenderSceneHigh: true, warmupFrames: 3, bothVariantsPrewarm: true },
    global: 'window.atelierForestSilhouetteReport', moduleApi: ['createForestSilhouetteCandidate(forest,trunks)', 'installForestSilhouetteCandidate(forest,trunks)'] };
  cpu.build = manifest; fs.writeFileSync(cpuPath, JSON.stringify(cpu, null, 2) + '\n'); console.log(JSON.stringify(manifest, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
