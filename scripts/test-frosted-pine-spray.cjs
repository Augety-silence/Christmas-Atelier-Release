const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

process.chdir(path.resolve(__dirname, '..'));
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
// 接入前真实绘制调用的完整摘要，包含每条线、颜色、alpha、线宽和调用顺序；不依赖Git。
const baseline = {
  falseDraw: '620b19bd926192c4e09912bf8e6f8afcb2abb02280a73aa340b6bf738c355011',
  trueDraw: '5ed58055d88d4a4a21a0db3f1bf8b278aa7a610a27968326b4ecea3f0d8ed4a3',
  firGeometry: '1596152e13c4c282cc4600cb2b1fd9c1803f841747a2ffb2c185cdaf70b5cc81',
  firMaterial: '52abb0dd6652b40fe22f31e135a3624fb2a2465f29ce06b3e10ed9102affadeb',
};

function contextRecorder() {
  const calls = [], strokes = [], values = {};
  let currentPath = [];
  const ctx = new Proxy(values, {
    get(target, name) {
      if (name in target) return target[name];
      return (...args) => {
        calls.push([name, ...args]);
        if (name === 'beginPath') currentPath = [];
        if (['moveTo', 'lineTo', 'quadraticCurveTo'].includes(name)) currentPath.push([name, ...args]);
        if (name === 'stroke') strokes.push({ path: currentPath.slice(), width: values.lineWidth,
          color: values.strokeStyle, cap: values.lineCap });
      };
    },
    set(target, name, value) { target[name] = value; calls.push(['set', name, value]); return true; },
  });
  return { ctx, calls, strokes };
}

(async () => {
  const { load, THREE } = await createSceneLoader();
  const source = fs.readFileSync('src/lib/scene/foliage.ts', 'utf8');
  const ast = ts.createSourceFile('foliage.ts', source, ts.ScriptTarget.Latest, true);
  for (const name of ['firGeometry', 'firMaterial']) {
    const fn = ast.statements.find(s => ts.isFunctionDeclaration(s) && s.name?.text === name);
    assert.equal(hash(fn.getText(ast)), baseline[name], `${name}原函数保持`);
  }
  const helpers = load('src/lib/scene/exterior/FrostedPineSpray.ts');
  function fixture() {
    const exports = {}, createdTextures = [], canvases = [], records = [];
    class TrackedTexture extends THREE.CanvasTexture {
      constructor(canvas) { super(canvas); createdTextures.push(this); }
    }
    vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    } }).outputText, { exports, document: { createElement() {
      const record = contextRecorder(), canvas = { width: 0, height: 0, getContext: () => record.ctx };
      canvases.push(canvas); records.push(record); return canvas;
    } }, require(name) {
      if (name === 'three') return { ...THREE, CanvasTexture: TrackedTexture };
      if (name === './materials') return load('src/lib/scene/materials.ts');
      if (name === './exterior/FrostedPineSpray') return helpers;
      return {};
    } });
    return { api: exports, createdTextures, canvases, records };
  }
  const f = fixture(), plain = f.api.pineSprayTexture(false), plainRecord = f.records[0];
  assert.equal(hash(JSON.stringify(plainRecord.calls)), baseline.falseDraw, '主树完整绘制及alpha不变');
  const plainImage = plain.image, plainVersion = plain.version;
  const texture = f.api.pineSprayTexture(true), record = f.records[1];
  const candidateCalls = record.calls.slice(), candidateHash = hash(JSON.stringify(candidateCalls));
  assert.notEqual(candidateHash, baseline.trueDraw, '候选真实绘制发生改变');
  assert.equal(f.createdTextures.length, 2, '主树和霜松各仅初始化一张纹理');
  assert.equal(f.canvases.length, 2);
  assert.equal(f.api.pineSprayTexture(false), plain); assert.equal(f.api.pineSprayTexture(true), texture);
  assert.equal(f.canvases.length, 2, '缓存命中不重建画布');
  assert(texture instanceof THREE.CanvasTexture && texture.isCanvasTexture);
  assert.equal(texture.image, f.canvases[1]); assert.equal(texture.image.width, 1024);
  assert.equal(texture.image.height, 512);
  for (const key of ['colorSpace', 'anisotropy', 'wrapS', 'wrapT', 'minFilter', 'magFilter',
    'format', 'type', 'generateMipmaps', 'flipY', 'premultiplyAlpha']) assert.equal(texture[key], plain[key]);
  const material = f.api.firMaterial();
  assert.equal(material.map, texture, '真实景观材质复用霜松缓存纹理');
  assert.equal(material.alphaTest, .36); assert.equal(material.side, THREE.DoubleSide);
  assert(!material.transparent && material.opacity === 1 && material.depthWrite);
  assert.equal(f.createdTextures.length, 2, '材质工厂不新增纹理');

  assert.equal(record.strokes.length, 2727);
  const needleLengths = [], twigStarts = []; let frostNeedles = 0;
  for (let i = 0; i < record.strokes.length; i++) {
    const stroke = record.strokes[i]; assert.equal(stroke.cap, 'round');
    for (const command of stroke.path) for (let p = 1; p < command.length; p += 2) {
      const x = command[p], y = command[p + 1]; assert(Number.isFinite(x) && Number.isFinite(y));
      assert(x - stroke.width / 2 >= 0 && x + stroke.width / 2 < 1024, '画布边缘无线段裁断');
      assert(y - stroke.width / 2 >= 0 && y + stroke.width / 2 < 512, '上下保留透明包络');
    }
    if (i === 0) continue;
    const [start, end] = stroke.path;
    assert.equal(start[0], 'moveTo'); assert.equal(end[0], 'lineTo'); assert.equal(stroke.path.length, 2);
    if ((i - 1) % 47 === 0) {
      twigStarts.push(start[1]);
      // 主枝的真实Bezier：x=30+920t+50t²，y=256-20t(1-t)。
      const t = (-920 + Math.sqrt(920 * 920 + 200 * (start[1] - 30))) / 100;
      assert(Math.abs(start[2] - (256 - 20 * t * (1 - t))) < 1, '支枝连接主枝而不悬空');
      assert.equal(stroke.width, 2);
    } else {
      const length = Math.hypot(end[1] - start[1], end[2] - start[2]); needleLengths.push(length);
      assert(length > 10 && length <= 41.000001, '保留细针长度且避免长杆');
      assert(stroke.width >= 1.1 && stroke.width <= 2.2);
      const frost = /^rgba\(224,237,229,([\d.]+)\)$/.exec(stroke.color);
      if (frost) { assert(Number(frost[1]) >= .75 && Number(frost[1]) <= 1); frostNeedles++; }
      else assert(/^rgb\([\d.]+,[\d.]+,[\d.]+\)$/.test(stroke.color));
    }
  }
  assert.equal(twigStarts.length, 58); assert.equal(needleLengths.length, 2668);
  assert(frostNeedles / needleLengths.length > .25 && frostNeedles / needleLengths.length < .5,
    '细针保留绿色主体和局部薄霜色，未全部改为白色');
  const centers = Array.from({ length: 29 }, (_, i) => (twigStarts[i * 2] + twigStarts[i * 2 + 1]) / 2);
  const gaps = centers.slice(1).map((x, i) => x - centers[i]), mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  const gapStd = Math.sqrt(gaps.reduce((v, x) => v + (x - mean) ** 2, 0) / gaps.length);
  assert(gapStd > 5 && Math.min(...gaps) > 8, '实际绘制支枝打散原32px周期且顺序连续');

  const control = texture.userData.frostedPineSpray, image = texture.image;
  for (let repetition = 0; repetition < 2; repetition++) for (const variant of ['original', 'candidate']) {
    record.calls.length = 0; const version = texture.version; control.paint(variant);
    assert.deepEqual(record.calls[0], ['clearRect', 0, 0, 1024, 512]);
    assert.equal(hash(JSON.stringify(record.calls.slice(1))), variant === 'original' ? baseline.trueDraw : candidateHash,
      '同一纹理A/B完整绘制可重复');
    assert.equal(control.variant, variant); assert.equal(texture.image, image);
    assert.equal(texture.version, version + 1); assert.equal(f.canvases.length, 2);
    assert.equal(f.createdTextures.length, 2); assert.equal(f.api.pineSprayTexture(true), texture);
    assert.equal(plain.image, plainImage); assert.equal(plain.version, plainVersion);
    assert.equal(hash(JSON.stringify(plainRecord.calls)), baseline.falseDraw);
  }
  assert.throws(() => control.paint('unknown')); assert.equal(control.variant, 'candidate');
  const reverse = fixture(); reverse.api.pineSprayTexture(true); reverse.api.pineSprayTexture(false);
  assert.equal(hash(JSON.stringify(reverse.records[0].calls)), candidateHash, '初始化顺序不消耗霜松种子');
  assert.equal(hash(JSON.stringify(reverse.records[1].calls)), baseline.falseDraw, '初始化顺序不消耗主树种子');
  console.log(JSON.stringify({ ok: true, standaloneWithoutGit: true, oldFalseExactDrawing: true,
    oldTrueExactReplay: true, unchangedGeometryAndMaterialSource: true, sameCanvasTextureAcrossRepeatedAB: true,
    cacheAndInitializationOrderStable: true, initialTextureCountForPlainAndFrosted: 2, canvas: [1024, 512],
    twigs: twigStarts.length, needles: needleLengths.length, minNeedleLength: Math.min(...needleLengths),
    maxNeedleLength: Math.max(...needleLengths), actualBranchGapStdPixels: gapStd, frostNeedles,
    addedMeshMaterialGeometryAndTexture: 0, gpuPixelsVisualAndPerformance: '待主负责人本机同构建A/B与独立QA' }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
