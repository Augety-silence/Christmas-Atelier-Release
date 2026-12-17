const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const compile = source => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const source = fs.readFileSync('src/lib/scene/engine.ts', 'utf8');
const parsed = ts.createSourceFile('engine.ts', source, ts.ScriptTarget.Latest, true);
const scene = parsed.statements.find(n => ts.isClassDeclaration(n) && n.name.text === 'ChristmasScene');
const methods = scene.members.filter(n => ['addPhoto', 'syncPhotoWall', 'randomizeTreePhotos'].includes(n.name?.getText(parsed)));
const exportsProbe = {};
vm.runInNewContext(compile(`export class Probe { ${methods.map(n => n.getText(parsed)).join('\n')} }`), { exports: exportsProbe });

(async () => {
  for (const failed of [null, 'photo-07.webp']) {
    const exported = {};
    vm.runInNewContext(compile(fs.readFileSync('src/lib/scene/examples.ts', 'utf8')), {
      exports: exported,
      require: url => ({ default: url }),
      AbortController, setTimeout, clearTimeout, setInterval, clearInterval,
      File: class { constructor(bytes, name, options) { this.name = name; this.type = options.type; } },
      fetch: async url => ({ ok: !url.endsWith(failed || '__never__'), blob: async () => ({}) }),
    });
    const records = [], accepted = [], rebuilds = [];
    let randomized = 0;
    const probe = new exportsProbe.Probe();
    probe.memories = {
      add: async (file, example, placement, fit, sourceURL) => {
        assert(sourceURL?.endsWith(file.name), "静态照片透传原WebPURL");
        assert.equal(fit, 'contain', '全部附件使用原生比例');
        const record = { id: file.name }; records.push(record); return record;
      },
      photos: () => records.slice(),
      randomizeTreePhotos: () => randomized++,
    };
    probe.interior = { wall: { setPhotos: photos => rebuilds.push(photos.length) } };
    await exported.loadExampleMemories(probe, record => accepted.push(record), () => true);
    const count = failed ? 49 : 50;
    assert.equal(records.length, count, '单张加载失败时其余照片仍完整加入');
    assert.deepEqual(accepted, records, '加载顺序与附件顺序一致');
    assert.deepEqual(rebuilds, [count], '整批加载只生成一次照片墙');
    assert.equal(randomized, 1, '完成后只随机选取一次树上照片');
    probe.memories.add = async file => {const record = {id: file.name}; records.push(record); return record;};
    await probe.addPhoto({ name: 'extra.webp' }, false, 'contain');
    assert.deepEqual(rebuilds, [count, count + 1], '单张新增仍立即刷新照片墙');
  }
  console.log('50张批量加载仅重建一次展板，顺序、原生比例、单图失败与单张新增检查通过。');
})().catch(error => { console.error(error); process.exitCode = 1; });
