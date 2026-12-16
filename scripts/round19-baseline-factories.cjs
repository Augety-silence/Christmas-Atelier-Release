const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

/** 仅供历史候选专项；在新loader第一次读取chalet以前加载B__完整工厂。 */
function loadRound19BaselineChalet(load) {
  const manifest = JSON.parse(fs.readFileSync('docs/exploration/round19-baseline-factories.json', 'utf8'));
  const fixtures = new Map(manifest.files.map(entry => {
    const source = fs.readFileSync(entry.fixture, 'utf8');
    if (crypto.createHash('sha256').update(source).digest('hex') !== entry.sha256)
      throw new Error('第十九轮接入前完整工厂fixture SHA不一致：' + entry.fixture);
    return [path.resolve(entry.source), source];
  }));
  const read = fs.readFileSync;
  try {
    fs.readFileSync = function(file, ...args) {
      const fixture = fixtures.get(path.resolve(String(file)));
      return fixture === undefined ? read.call(this, file, ...args) : fixture;
    };
    return load('src/lib/scene/chalet.ts');
  } finally { fs.readFileSync = read; }
}

module.exports = { loadRound19BaselineChalet };
