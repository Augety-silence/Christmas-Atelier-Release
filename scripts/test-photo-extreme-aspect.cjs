const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const THREE = require('three');

(async () => {
  const rows = [];
  for (const [width, height, expectedTexture, expectedFull] of [
    [1, 4096, [1, 768], [1, 1600]],
    [4096, 1, [768, 1], [1600, 1]],
    [1, 1, [1, 1], [1, 1]],
    [1470, 871, [768, 455], [1470, 871]],
    [4000, 3000, [768, 576], [1600, 1200]],
  ]) for (const fit of ['contain', 'cover']) for (const staticSource of [false, true]) {
    const canvases = [], encodes = [], draws = [];
    let closed = 0;
    const exports = {};
    vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/memories.ts', 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, {
      exports, require: name => name === 'three' ? THREE : {},
      createImageBitmap: async () => ({ width, height, close() { closed++; } }),
      document: { createElement() {
        const canvas = { width: 0, height: 0,
          getContext: () => ({ drawImage(...args) { draws.push(args); } }),
          toDataURL(type, quality) { encodes.push({ type, quality });
            return this.width && this.height ? 'data:image/jpeg;base64,nonempty' : 'data:,'; },
        };
        canvases.push(canvas); return canvas;
      } },
    });
    const manager = new exports.TreeMemories([]);
    const result = await manager.texture({ type: 'image/png', size: 1024 }, fit,
      staticSource ? '/assets/original-narrow.png' : undefined);
    assert.deepEqual([result.texture.image.width, result.texture.image.height],
      fit === 'contain' ? expectedTexture : [512, 640], '纹理保留有效非零尺寸及原缩放预算');
    assert.equal(result.aspect, width / height, '原照片比例元数据保持');
    assert.equal(closed, 1, '每张解码位图仍恰好关闭一次');
    assert.equal(draws.length, staticSource ? 1 : 2);
    if (staticSource) {
      assert.equal(result.src, '/assets/original-narrow.png');
      assert.equal(canvases.length, 1); assert.equal(encodes.length, 0);
    } else {
      assert.deepEqual([canvases[1].width, canvases[1].height], expectedFull);
      assert.notEqual(result.src, 'data:,', '合法极窄图片不可保存为空data URL');
      assert.deepEqual(encodes, [{ type: 'image/jpeg', quality: .9 }]);
    }
    let releases = 0;
    result.texture.addEventListener('dispose', () => releases++); result.texture.dispose();
    assert.equal(releases, 1); assert.equal(manager.photos().length, 0);
    rows.push({ width, height, fit, staticSource,
      texture: [result.texture.image.width, result.texture.image.height], closed });
  }
  console.log(JSON.stringify({ passed: true, cases: rows.length, rows,
    scope: '真实texture方法与Canvas替身；非实际GPU或视觉比例断言' }));
})().catch(error => { console.error(error); process.exitCode = 1; });
