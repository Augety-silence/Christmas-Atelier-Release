const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

// 使用真实 add/remove/资源释放；中性纹理与可控解码屏障复现同时上传。
(async () => {
  const { load, THREE } = await createSceneLoader();
  const file = path.resolve('src/lib/scene/memories.ts');
  const source = fs.readFileSync(file, 'utf8');
  const guard = "    // 解码期间其他上传也可能完成；提交前重新检查实际容量。\n    if (this.items.size >= 64) {\n      texture.dispose();\n      throw new Error('已收录 64 张照片');\n    }\n";
  assert.equal(source.split(guard).length - 1, 1, '仅撤销提交前容量检查形成真实旧行为负例');
  const baseline = {};
  vm.runInNewContext(ts.transpileModule(source.replace(guard, ''), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: baseline, require: name => name === 'three' ? THREE :
    load(path.resolve(path.dirname(file), `${name}.ts`)) });
  async function scenario(Type, mode) {
    const memories = new Type([{ end: new THREE.Vector3(0, 3, 0), angle: 0 }]);
    const gates = [], disposed = new Map();
    let decoded = 0;
    memories.texture = async file => {
      if (file.name.startsWith('pending')) await new Promise(resolve => gates.push(resolve));
      decoded++;
      const texture = new THREE.Texture({ width: 4, height: 4 });
      disposed.set(file.name, 0);
      texture.addEventListener('dispose', () => disposed.set(file.name, disposed.get(file.name) + 1));
      return { texture, aspect: 1, src: '/neutral.png' };
    };
    for (let i = 0; i < 63; i++) await memories.add({ name: `seed-${i}` });
    const before = memories.photos().map(photo => photo.record.id);
    const operations = [memories.add({ name: 'pending-a' }), memories.add({ name: 'pending-b' })];
    assert.equal(gates.length, 2, '两项真实操作都在解码阶段暂停');
    if (mode === 'remove') memories.remove(before[0]);
    if (mode === 'dispose') memories.dispose();
    gates.reverse().forEach(resolve => resolve());
    const results = await Promise.allSettled(operations);
    const count = memories.photos().length;
    const rejected = results.filter(result => result.status === 'rejected').map(result => result.reason.message);
    if (mode === 'bounded') {
      assert.equal(count, 64);
      assert.equal(rejected.length, 1);
      assert.match(rejected[0], /64/);
      assert.equal(disposed.get('pending-a'), 1, '被拒绝纹理恰好释放');
      assert.equal(disposed.get('pending-b'), 0, '成功纹理仍由照片持有');
      assert.deepEqual(memories.photos().slice(0, 63).map(photo => photo.record.id), before, '原照片顺序与标识保留');
      const previousDecoded = decoded;
      await assert.rejects(memories.add({ name: 'full' }), /64/);
      assert.equal(decoded, previousDecoded, '满容量不再解码额外照片');
    } else if (mode === 'remove') {
      assert.equal(count, 64); assert.equal(rejected.length, 0, '解码期间移除照片后允许两项占用空位');
    } else if (mode === 'dispose') {
      assert.equal(count, 0); assert.equal(rejected.length, 2);
      assert(rejected.every(message => /关闭/.test(message)));
    } else {
      assert.equal(count, 65); assert.equal(rejected.length, 0, '旧行为确实突破容量');
    }
    memories.dispose();
    assert([...disposed.values()].every(value => value === 1), '所有成功或拒绝纹理最终恰好释放一次');
    return { mode, count, rejected, decoded, releasedExactlyOnce: true };
  }
  const { TreeMemories } = load(file);
  const rows = [await scenario(baseline.TreeMemories, 'baseline'),
    await scenario(TreeMemories, 'bounded'), await scenario(TreeMemories, 'remove'),
    await scenario(TreeMemories, 'dispose')];
  console.log(JSON.stringify({ rows, scope: '真实提交容量与纹理所有权；不修改用户照片' }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
