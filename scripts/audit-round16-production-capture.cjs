const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const sha = path => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
const arraySha = array => crypto.createHash('sha256').update(Buffer.from(array.buffer, array.byteOffset, array.byteLength)).digest('hex');

(async () => {
  const buildPath = 'docs/exploration/round16-source-build.json';
  const capturePath = 'docs/exploration/round16-production-static.json';
  const build = JSON.parse(fs.readFileSync(buildPath, 'utf8'));
  const capture = JSON.parse(fs.readFileSync(capturePath, 'utf8'));
  assert.equal(build.buildExit, 0); assert(capture.ok && capture.restored && capture.hidden);
  assert.equal(capture.build.length, 1); assert(capture.build[0].endsWith('/assets/' + build.build));
  assert.equal(sha('dist/assets/' + build.build), build.bundleSha256);
  for (const [file, hash] of Object.entries(build.sourceHashes)) assert.equal(sha(file), hash);
  const { load } = await createSceneLoader();
  const chalet = load('src/lib/scene/chalet.ts').createChalet();
  const roof = chalet.root.getObjectByName('chalet-roof-snow').geometry;
  assert.equal(capture.roof.positionHash, arraySha(roof.attributes.position.array));
  assert.equal(capture.roof.normalHash, arraySha(roof.attributes.normal.array));
  assert.equal(capture.roof.triangles, 1972); assert.equal(capture.roof.topologyVersion, 3);
  assert.equal(capture.photos, 50); assert.equal(capture.shaderErrors.length, 0);
  const sample = load('src/lib/scene/exterior/SmokeWindTrajectory.ts').sampleSmokeWindTrajectory;
  const wind = load('src/lib/scene/cpuAtmosphere.ts').atmosphereAt;
  let maximumSmokeError = 0, maximumLegacyDifference = 0;
  const pictures = capture.pictures.map(picture => {
    assert.equal(picture.puffs.length, 9);
    picture.puffs.forEach((puff, index) => {
      const expected = sample(picture.time, index, -1.7);
      const error = Math.max(Math.abs(puff.position[0] - expected.x), Math.abs(puff.position[1] - expected.y),
        Math.abs(puff.position[2] - expected.z), Math.abs(puff.scale[0] - expected.scale), Math.abs(puff.opacity - expected.opacity));
      maximumSmokeError = Math.max(maximumSmokeError, error); assert(error < 1e-12);
      assert(puff.scale.every(value => value === puff.scale[0]));
      const phase = (picture.time * .15 + index / 9) % 1, field = wind(picture.time);
      const legacyX = -1.7 + field.windX * phase * 3 + Math.sin(phase * 2 + index) * .08;
      const legacyZ = -.7 + phase * (.2 + field.windZ * 3);
      maximumLegacyDifference = Math.max(maximumLegacyDifference, Math.hypot(puff.position[0] - legacyX, puff.position[2] - legacyZ));
    });
    const path = 'docs/exploration/' + picture.file;
    assert(fs.statSync(path).size > 10000);
    return { name: picture.name, file: picture.file, sha256: sha(path), triangles: picture.triangles, calls: picture.calls };
  });
  assert(maximumLegacyDifference > .30, '实际新烟团不是未接入的旧瞬时公式');
  assert(capture.burningOffImmediate && capture.burningOffAcrossSeek && capture.burningOnImmediate);
  const report = {
    ok: true, build: build.build, bundleSha256: build.bundleSha256, sourceHashes: build.sourceHashes,
    evidenceHashes: { build: sha(buildPath), capture: sha(capturePath) },
    actualRoofArraysMatchCurrentFactory: true, roof: capture.roof, actualSmokeMatchesCurrentSource: true,
    maximumSmokeError, maximumLegacyDifference, smokeSamples: pictures.length * 9, pictures,
    minifiedNameProbe: { field: 'smokeFactoryDirectSample', observed: capture.smokeFactoryDirectSample,
      interpretation: '字符串检索sample受到生产压缩重命名影响，不能判断实际接入；本审以63团实际坐标/包络与新源码匹配及旧公式负例为准。' },
    phases: '实际默认工厂采样次数另由独立smoke-production-independent验证，63点非回收导数亦在该报告。',
    limits: '本机M5后台固定画面、数组及源码契约；没有前台FPS、连续烟视频或整体画质大幅提升结论。',
  };
  fs.writeFileSync('docs/exploration/round16-production-capture-audit.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
})().catch(error => { console.error(error); process.exitCode = 1; });
