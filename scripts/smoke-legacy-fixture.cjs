const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

/** 仅为历史候选专项加载精确的接入前工厂，不写回运行源码。 */
function loadLegacySmokeChalet(load) {
  const target = path.resolve('src/lib/scene/chalet.ts');
  const fixture = fs.readFileSync('scripts/fixtures/chalet-before-smoke-transport.ts', 'utf8');
  const manifest = JSON.parse(fs.readFileSync('docs/exploration/smoke-production-baseline-fixture.json', 'utf8'));
  if (crypto.createHash('sha256').update(fixture).digest('hex') !== manifest.sha256)
    throw new Error('烟团接入前工厂夹具 SHA 不一致。');
  const read = fs.readFileSync;
  try {
    fs.readFileSync = function(filename, ...args) {
      return path.resolve(String(filename)) === target ? fixture : read.call(this, filename, ...args);
    };
    return load('src/lib/scene/chalet.ts');
  } finally { fs.readFileSync = read; }
}

module.exports = { loadLegacySmokeChalet };
