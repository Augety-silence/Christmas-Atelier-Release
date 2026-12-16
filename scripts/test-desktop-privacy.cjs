const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');

// 固定已人工直开复核的脱敏像素，阻止误换回清晰截图或带元数据的文件。
const asset = fs.readFileSync('src/assets/desk/study-desktop-blurred.png');
assert.equal(crypto.createHash('sha256').update(asset).digest('hex'),
  'e2ea11043dffae2879b21572b6c616aacc7bc26f59766094c419faad15927298');
assert.equal(asset.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
for (let offset = 8; offset < asset.length;) {
  const length = asset.readUInt32BE(offset);
  const type = asset.toString('ascii', offset + 4, offset + 8);
  assert(['IHDR', 'IDAT', 'IEND'].includes(type), `PNG 不含元数据块：${type}`);
  if (type === 'IHDR') {
    assert.equal(asset.readUInt32BE(offset + 8), 1470);
    assert.equal(asset.readUInt32BE(offset + 12), 871);
  }
  offset += length + 12;
}
assert(!fs.existsSync('src/assets/desk/study-desktop.png'), '清晰源图片已从工程删除');
for (const file of ['src/lib/scene/engine.ts', 'src/components/ExamViewer.tsx']) {
  const source = fs.readFileSync(file, 'utf8');
  assert(source.includes('study-desktop-blurred.png'), `${file} 使用脱敏源图`);
  assert(!source.includes('/study-desktop.png'), `${file} 不引用旧图`);
}
assert(!fs.readFileSync('src/lib/scene/home/DeskExam.ts', 'utf8').includes('ctx.filter'),
  '电脑纹理不依赖画布滤镜');
console.log('电脑源图片固定脱敏像素、无元数据、无清晰源文件、展示入口检查通过。');
