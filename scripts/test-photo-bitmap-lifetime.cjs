const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const THREE = require('three');

// 使用真实照片解码方法；DOM替身只注入浏览器可能抛出的绘制/编码异常。
async function scenario(failure, sourceURL, attempts = 1) {
  let decoded = 0, closed = 0, canvasCount = 0;
  const bitmapCloses = [], events = [], exports = {};
  const error = new Error(`injected-${failure}`);
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/memories.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports, require: name => name === 'three' ? THREE : {},
    createImageBitmap: async () => {
      if (failure === 'decode') throw error;
      const id = decoded++; bitmapCloses[id] = 0;
      return { width: 1470, height: 871, close() { closed++; bitmapCloses[id]++; } };
    },
    document: { createElement() {
      const index = ++canvasCount;
      if (failure === 'create') throw error;
      return {
        getContext() {
          if (failure === 'context' || (failure === 'full-context' && index % 2 === 0)) return null;
          return { drawImage() {
            if (failure === 'draw' || (failure === 'full-draw' && index % 2 === 0)) throw error;
          } };
        },
        toDataURL() { if (failure === 'encode') throw error; return 'data:image/jpeg;base64,test'; },
      };
    } },
  });
  const memories = new exports.TreeMemories([]);
  for (let i = 0; i < attempts; i++) {
    const operation = memories.texture({ type: 'image/webp', size: 1000 }, 'contain', sourceURL, {
      begin: stage => events.push(`begin:${stage}`),
      end: stage => events.push(`end:${stage}`),
      fail: stage => events.push(`fail:${stage}`),
    });
    if (failure) await assert.rejects(operation, ['context', 'full-context'].includes(failure) ? /照片读取失败/ : value => value === error);
    else {
      const result = await operation;
      assert.equal(result.aspect, 1470 / 871);
      assert.equal(result.texture.image.width, 768);
      assert.equal(result.src, sourceURL || 'data:image/jpeg;base64,test');
      result.texture.dispose();
    }
  }
  assert.equal(memories.photos().length, 0, '失败解码不得插入未完成照片');
  if (failure === 'decode') assert(events.includes('fail:decode'));
  if (['context', 'create', 'draw'].includes(failure)) assert(events.includes('fail:canvas'));
  return { failure: failure || 'success', staticSource: !!sourceURL, attempts, decoded, closed,
    releasedExactlyOnce: bitmapCloses.every(count => count === 1) };
}

(async () => {
  const rows = [];
  for (const [failure, sourceURL, attempts] of [
    [null, '/assets/photo.webp', 1], [null, undefined, 1], ['decode', undefined, 1],
    ['context', undefined, 1], ['create', undefined, 1], ['draw', '/assets/photo.webp', 50],
    ['full-draw', undefined, 1], ['full-context', undefined, 1], ['encode', undefined, 1],
  ]) rows.push(await scenario(failure, sourceURL, attempts));
  console.log(JSON.stringify({ rows, scope: 'CPU资源所有权与错误恢复；不推断实际GPU内存或FPS。' }, null, 2));
  assert(rows.every(row => row.decoded === row.closed && row.releasedExactlyOnce),
    '每次成功解码的ImageBitmap在成功、画布失败和上传编码失败后均须恰好释放一次');
})().catch(error => { console.error(error); process.exitCode = 1; });
