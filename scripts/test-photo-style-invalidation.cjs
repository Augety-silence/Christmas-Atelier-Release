const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const ts = require('typescript'), crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const memoryFile = 'src/lib/scene/memories.ts', wallFile = 'src/lib/scene/PhotoWall.ts';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const plain = value => JSON.parse(JSON.stringify(value));
// 修复前 setStyle 的逐字原文；只替换此方法，其余仍使用实际工厂/add/replace/随机四挂照。
const baselineStyle = `setStyle(style: SceneSettings['frame']) {
    this.style = style;
    for (const item of this.items.values()) {
      const material = item.frame.material;
      material.color.set(
        style === 'gold' ? '#c1a261' : style === 'wood' ? '#c0a486' : '#f0eee3',
      );
      material.metalness = style === 'gold' ? 0.8 : 0;
      material.roughness = style === 'gold' ? 0.24 : 0.8;
      material.map = style === 'wood' ? item.woodMap : null;
      material.needsUpdate = true;
      item.image.scale.setScalar(style === 'polaroid' ? 0.94 : 1);
      item.image.position.y = item.frame.position.y + (style === 'polaroid' ? 0.025 : 0);
    }
  }`;
function webpSize(file) {
  const data = fs.readFileSync(file);
  assert.equal(data.toString('ascii', 8, 12), 'WEBP');
  for (let offset = 12; offset + 8 <= data.length;) {
    const kind = data.toString('ascii', offset, offset + 4), length = data.readUInt32LE(offset + 4), start = offset + 8;
    if (kind === 'VP8X') return { width: data.readUIntLE(start + 4, 3) + 1, height: data.readUIntLE(start + 7, 3) + 1 };
    if (kind === 'VP8 ') return { width: data.readUInt16LE(start + 6) & 0x3fff, height: data.readUInt16LE(start + 8) & 0x3fff };
    if (kind === 'VP8L') { const bits = data.readUInt32LE(start + 1); return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }; }
    offset = start + length + (length % 2);
  }
  throw new Error(`WebP尺寸读取失败:${file}`);
}
function sourceMethod(source) {
  const parsed = ts.createSourceFile(memoryFile, source, ts.ScriptTarget.Latest, true);
  const klass = parsed.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'TreeMemories');
  return klass.members.find(node => node.name?.getText(parsed) === 'setStyle').getText(parsed);
}
async function realFactory(source, load, THREE, photos) {
  let seed = 20261215;
  const math = Object.create(Math); math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const document = { createElement() {
    const canvas = { width: 0, height: 0, toDataURL: () => `data:image/jpeg,${canvas.name}` };
    canvas.getContext = () => ({ drawImage(bitmap, ...rectangle) { canvas.name = bitmap.name; canvas.rectangle = rectangle; } });
    return canvas;
  } };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { exports, document, Math: math, createImageBitmap: async file => ({ ...file, close() {} }),
      require: name => name === 'three' ? THREE : load('src/lib/scene/materials.ts') });
  const branches = Array.from({ length: 120 }, (_, i) => {
    const y = 1.1 + Math.floor(i / 12) * .43, angle = i % 12 * Math.PI / 6, radius = (6 - y) * .36;
    return { angle, end: new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius) };
  });
  const memories = new exports.TreeMemories(branches);
  for (const photo of photos) await memories.add(photo, false, undefined, 'contain', `/assets/${photo.name}`);
  return memories;
}
const versions = memory => Array.from(memory.items.values(), item => item.frame.material.version);
const growth = (memory, before) => versions(memory).reduce((sum, version, index) => sum + version - before[index], 0);
const visible = memory => memory.root.children.filter(object => object.visible).map(object => object.userData.memoryId).sort();
function visualSnapshot(memory) {
  return plain(Array.from(memory.items.values(), item => ({ id: item.record.id, name: item.record.name,
    record: item.record, visible: item.object.visible, objectPosition: item.object.position.toArray(),
    objectQuaternion: item.object.quaternion.toArray(), color: item.frame.material.color.toArray(),
    metalness: item.frame.material.metalness, roughness: item.frame.material.roughness,
    woodMap: item.frame.material.map === item.woodMap, mapPresent: !!item.frame.material.map,
    frameParameters: item.frame.geometry.parameters, framePosition: item.frame.position.toArray(),
    imageParameters: item.image.geometry.parameters, imageScale: item.image.scale.toArray(),
    imagePosition: item.image.position.toArray(), imageSize: [item.image.material.map.image.width, item.image.material.map.image.height],
    imageSource: item.image.material.map.image.name, emissiveMapShared: item.image.material.emissiveMap === item.image.material.map,
  })));
}
(async () => {
  const { load, THREE } = await createSceneLoader(), source = fs.readFileSync(memoryFile, 'utf8');
  const method = sourceMethod(source), baselineSource = source.replace(method, baselineStyle);
  assert.equal(sourceMethod(baselineSource), baselineStyle);
  const photos = Array.from({ length: 50 }, (_, index) => {
    const name = `photo-${String(index + 1).padStart(2, '0')}.webp`;
    return { name, type: 'image/webp', size: 100, ...webpSize(`src/assets/memories/couple/${name}`) };
  });
  if (process.argv.includes('--baseline-only')) {
    assert.equal(method, baselineStyle, 'baseline-only必须在修改前运行实际源码');
    const memory = await realFactory(source, load, THREE, photos), rows = [];
    for (const style of ['wood', 'gold', 'polaroid']) {
      memory.setStyle(style); const before = versions(memory);
      for (let i = 0; i < 20; i++) memory.setStyle(style);
      rows.push({ style, objects: 50, repetitions: 20, totalMaterialVersionGrowth: growth(memory, before) });
    }
    console.log(JSON.stringify({ actualSourceSha256: hash(source), baselineStyleSha256: hash(baselineStyle), rows })); memory.dispose(); return;
  }
  const baseline = await realFactory(baselineSource, load, THREE, photos), after = await realFactory(source, load, THREE, photos);
  assert.deepEqual(visualSnapshot(after), visualSnapshot(baseline), '真实50照片初始状态逐项保持');
  const repetitionRows = [];
  for (const style of ['wood', 'gold', 'polaroid']) {
    baseline.setStyle(style); after.setStyle(style);
    assert.deepEqual(visualSnapshot(after), visualSnapshot(baseline), `${style}最终视觉属性保持`);
    const baselineVersions = versions(baseline), afterVersions = versions(after);
    for (let repeat = 0; repeat < 20; repeat++) { baseline.setStyle(style); after.setStyle(style); }
    assert.equal(growth(baseline, baselineVersions), 1000); assert.equal(growth(after, afterVersions), 0);
    assert.deepEqual(visualSnapshot(after), visualSnapshot(baseline));
    repetitionRows.push({ style, objects: 50, repetitions: 20, baselineTotalMaterialVersionGrowth: 1000, afterTotalMaterialVersionGrowth: 0 });
  }
  const transitions = [];
  for (const [from, to, expectedGrowth] of [['wood', 'gold', 50], ['gold', 'polaroid', 0], ['polaroid', 'gold', 0], ['gold', 'wood', 50], ['wood', 'polaroid', 50], ['polaroid', 'wood', 50]]) {
    baseline.setStyle(from); after.setStyle(from); const before = versions(after);
    baseline.setStyle(to); after.setStyle(to); assert.equal(growth(after, before), expectedGrowth);
    assert.deepEqual(visualSnapshot(after), visualSnapshot(baseline)); transitions.push({ from, to, totalVersionGrowth: growth(after, before) });
  }
  const additionsAndReplacements = [];
  for (const style of ['wood', 'gold', 'polaroid']) {
    baseline.setStyle(style); after.setStyle(style); const before = versions(after);
    const photo = { name: `added-${style}.webp`, type: 'image/webp', size: 100, width: style === 'gold' ? 1440 : 640, height: style === 'gold' ? 800 : 960 };
    const baselineRecord = await baseline.add(photo, false, undefined, 'contain', `/assets/${photo.name}`);
    const record = await after.add(photo, false, undefined, 'contain', `/assets/${photo.name}`);
    assert.equal(record.id, baselineRecord.id);
    assert.equal(versions(after).slice(0, before.length).reduce((sum, value, index) => sum + value - before[index], 0), 0,
      '新增照片不让原有材料重复失效');
    assert.deepEqual(visualSnapshot(after), visualSnapshot(baseline), '既有style下新增照片同步且原照片保持');
    const item = after.items.get(record.id), version = item.frame.material.version;
    const replacement = { name: `replacement-${style}.webp`, type: 'image/webp', size: 100, width: 1200, height: 600 };
    const oldTexture = item.image.material.map; let disposed = 0; oldTexture.addEventListener('dispose', () => disposed++);
    await baseline.replace(record.id, replacement); await after.replace(record.id, replacement);
    assert.equal(disposed, 1); assert.equal(item.frame.material.version, version); assert.equal(item.image.material.emissiveMap, item.image.material.map);
    assert.deepEqual(visualSnapshot(after), visualSnapshot(baseline), '替换照片的比例、相框几何及style保持');
    const replaceVersions = versions(after); after.setStyle(style); assert.equal(growth(after, replaceVersions), 0);
    assert.deepEqual(visualSnapshot(after), visualSnapshot(baseline));
    additionsAndReplacements.push({ style, addedId: record.id, existingMaterialsVersionGrowth: 0, replacementFrameVersionGrowth: 0,
      oldImageTextureDisposedExactlyOnce: true, styleSynchronized: true });
    baseline.remove(record.id); after.remove(record.id);
  }
  const selections = [];
  for (let trial = 0; trial < 8; trial++) {
    baseline.randomizeTreePhotos(); after.randomizeTreePhotos(); assert.deepEqual(visible(after), visible(baseline));
    assert.equal(visible(after).length, 4); assert.equal(after.photos().length, 50); selections.push(visible(after));
  }
  assert(new Set(selections.flat()).size > 4); assert.deepEqual(visualSnapshot(after), visualSnapshot(baseline));
  const wall = new (load(wallFile).PhotoWall)(); wall.setPhotos(after.photos()); const trim = wall.trim;
  const initialTrimVersion = trim.version, wallMap = trim.map, collage = wall.root.getObjectByName('polaroid-collage');
  const wallRows = [];
  for (const style of ['wood', 'gold', 'polaroid']) {
    for (let repeat = 0; repeat < 20; repeat++) wall.setStyle(style);
    assert.equal(trim.version, initialTrimVersion); assert.equal(trim.map, wallMap);
    const expected = { wood: '#d8c3a0', gold: '#d6b980', polaroid: '#f0e4d0' }[style];
    assert(trim.color.equals(new THREE.Color(expected))); assert.equal(trim.metalness, style === 'gold' ? .55 : 0);
    assert.equal(trim.roughness, .85); assert.equal(wall.root.getObjectByName('polaroid-collage'), collage);
    assert.equal(wall.root.userData.memoryCount, 50); wallRows.push({ style, repetitions: 20, materialVersionGrowth: 0 });
  }
  const versionMechanism = fs.readFileSync('node_modules/three/src/materials/Material.js', 'utf8');
  const rendererMechanism = fs.readFileSync('node_modules/three/src/renderers/WebGLRenderer.js', 'utf8');
  const uniformMechanism = fs.readFileSync('node_modules/three/src/renderers/webgl/WebGLMaterials.js', 'utf8');
  const programMechanism = fs.readFileSync('node_modules/three/src/renderers/webgl/WebGLPrograms.js', 'utf8');
  assert.equal(THREE.REVISION, '170'); assert(versionMechanism.includes('if ( value === true ) this.version ++;'));
  assert(rendererMechanism.includes('material.version === materialProperties.__version'));
  assert(uniformMechanism.includes('uniforms.metalness.value = material.metalness;'));
  assert(uniformMechanism.includes('uniforms.roughness.value = material.roughness;'));
  assert(programMechanism.includes('const HAS_MAP = !! material.map;'));
  const report = { ok: true, revision: THREE.REVISION, productionFilesChanged: [memoryFile], photoWallFile: wallFile,
    photoWallChanged: false, sourceSha256: hash(source), photoWallSourceSha256: hash(fs.readFileSync(wallFile)),
    baselineSourceSha256: hash(baselineSource), baselineStyleSha256: hash(baselineStyle), baselineFixtureScope: '冻结修复前setStyle逐字原文，仅替换该方法；add/replace/50实际WebP资源/纹理/材质/随机四挂照来自真实工厂。DOM解码与画布为显式CPU替身。',
    actualPhotos: 50, repetitionRows, transitions, additionsAndReplacements, randomizedFourSelections: selections,
    colorMetalnessRoughnessMapScaleAndPositionPreserved: true, allFiftyPhotosPreserved: true,
    photoWall: { file: wallFile, changeNeeded: false, reason: 'setStyle只更新颜色和metalness；同一wood map保持，没有原needsUpdate失效。', rows: wallRows },
    mechanism: { material: 'three r170 Material.needsUpdate=true每次递增version。WebGLRenderer发现version不一致会进入program-change路径；可能复用缓存，不能等同每次重新编译。',
      style: '颜色、metalness、roughness走现有材质uniform更新。正常style转换只有wood与非wood之间切换map有无，需要shader变体失效；gold与polaroid的map均为null。按每item的实际map引用变化设置needsUpdate，避免同style同对象重复失效，并允许新item和其它map变体变化同步。',
      sourceReferences: ['node_modules/three/src/materials/Material.js:530', 'node_modules/three/src/renderers/WebGLRenderer.js:1839',
        'node_modules/three/src/renderers/webgl/WebGLMaterials.js:370', 'node_modules/three/src/renderers/webgl/WebGLPrograms.js:116'] },
    limitations: '证明材料version及实际对象最终状态，不宣称native GPU毫秒或FPS提升；未构建或部署默认产物。' };
  fs.writeFileSync('docs/exploration/photo-style-invalidation.json', JSON.stringify(report, null, 2) + '\n');
  baseline.dispose(); after.dispose();
  console.log(JSON.stringify({ ok: report.ok, revision: report.revision, repetitionRows, transitions,
    additionsAndReplacements, photoWall: report.photoWall, scope: report.limitations }));
})().catch(error => { console.error(error); process.exitCode = 1; });
