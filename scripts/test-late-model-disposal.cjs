const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const watchdog = setTimeout(() => {
  console.error('异步加载夹具未完成，禁止将未结算Promise误报为通过');
  process.exitCode = 1;
}, 10000);

// 从真实模块AST提取完整加载函数，仅替代网络/GLTF解码的完成时刻。
(async () => {
  const { load, THREE } = await createSceneLoader();
  const { disposeObject, isObjectDisposed, surfaceTexture } = load('src/lib/scene/materials.ts');
  function functions(file, names) {
    const source = fs.readFileSync(file, 'utf8');
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    return names.map(name => {
      const node = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
      assert(node, `${name} 来自真实运行源码`);
      return node.getText(ast).replace(/^export /, '');
    }).join('\n');
  }
  const sources = {
    camera: functions('src/lib/scene/home/HomeFurnishings.ts', ['loadCamera', 'restOn', 'markSupported']),
    teddy: functions('src/lib/scene/ImportedGiftAssets.ts', ['loadTeddyBear']),
  };
  function baseline(source) {
    const ast = ts.createSourceFile('loading.ts', source, ts.ScriptTarget.Latest, true);
    const removals = [];
    function visit(node) {
      if (ts.isIfStatement(node) && node.expression.getText(ast).startsWith('isObjectDisposed('))
        removals.push([node.getStart(ast), node.end]);
      else ts.forEachChild(node, visit);
    }
    visit(ast);
    assert(removals.length >= 3, '负例只撤销真实生命周期检查，保留加载与摆放');
    for (const [start, end] of removals.sort((a, b) => b[0] - a[0]))
      source = source.slice(0, start) + source.slice(end);
    return source;
  }
  async function scenario(kind, mode, old = false) {
    const target = new THREE.Group();
    target.shelfSlots = [{}, { id: 'review-slot', position: new THREE.Vector3(0, .5, 0), occupied: false }];
    target.userData.externalModel = { status: 'loading' };
    target.userData.assetReady = false;
    const ancestor = new THREE.Group(); ancestor.add(target);
    const model = new THREE.Group(), geometry = new THREE.BoxGeometry(.2, .3, .18);
    const texture = new THREE.Texture({ width: 4, height: 4 });
    const material = new THREE.MeshStandardMaterial({ map: texture }); material.name = 'fur';
    model.add(new THREE.Mesh(geometry, material), new THREE.Mesh(geometry, material));
    const counts = { geometry: 0, material: 0, texture: 0 };
    geometry.addEventListener('dispose', () => counts.geometry++);
    material.addEventListener('dispose', () => counts.material++);
    texture.addEventListener('dispose', () => counts.texture++);
    let release, importRelease, loaderCalls = 0, completionCounts;
    class Loader { loadAsync() { loaderCalls++; return new Promise(resolve => { release = () => resolve({ scene: model }); }); } }
    const api = {};
    const source = old ? baseline(sources[kind]) : sources[kind];
    vm.runInNewContext(ts.transpileModule(source + `\nexports.run=${kind === 'camera' ? 'loadCamera' : 'loadTeddyBear'};`, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, { THREE, exports: api, GLTFLoader: Loader, disposeObject, isObjectDisposed, surfaceTexture,
      require: name => {
        const module = name.includes('GLTFLoader') ? { GLTFLoader: Loader } :
          { default: { dataURI: 'neutral' }, dataURI: 'neutral' };
        if (mode === 'import' && !importRelease)
          return new Promise(resolve => { importRelease = () => resolve(module); });
        return module;
      } });
    if (mode === 'before') disposeObject(ancestor);
    const operation = api.run(target);
    for (let i = 0; i < 20 && !release; i++) await Promise.resolve();
    if (mode === 'import') {
      assert(importRelease, '动态导入已在真实await阶段暂停');
      disposeObject(ancestor);
      importRelease();
    }
    if (mode === 'before' || mode === 'import') {
      await operation; assert.equal(loaderCalls, 0, '已销毁目标不再启动解码');
      assert.equal(target.children.length, 0);
      disposeObject(model); // 未交给加载器的中性测试资源仍由夹具持有。
    } else {
      assert(release, '真实加载已到GLTF解码屏障');
      if (mode === 'late') disposeObject(ancestor);
      release(); await operation;
      completionCounts = { ...counts };
      if (mode === 'late' && !old) {
        assert.equal(target.children.length, 0, '晚到模型不能挂回已销毁祖先');
        assert.deepEqual(counts, { geometry: 1, material: 1, texture: 1 }, '共享晚到资源各释放一次');
        assert(isObjectDisposed(model));
        if (kind === 'camera') {
          assert.equal(target.userData.externalModel.status, 'cancelled');
          assert.equal(target.shelfSlots[1].occupied, false);
        } else {
          assert.equal(target.userData.assetCancelled, true);
          assert.equal(target.userData.assetReady, false);
        }
      } else {
        assert(target.children.includes(model), '正常加载与真实旧行为均执行原装配');
        assert.deepEqual(counts, { geometry: 0, material: 0, texture: 0 }, '挂载前不释放活动资源');
        if (mode === 'success') {
          assert(!isObjectDisposed(target));
          if (kind === 'camera') assert.equal(target.userData.externalModel.status, 'loaded');
          else assert.equal(target.userData.assetReady, true);
        }
        disposeObject(model);
      }
    }
    assert.deepEqual(counts, { geometry: 1, material: 1, texture: 1 });
    return { kind, mode, old, loaderCalls, attached: target.children.includes(model), completionCounts, finalCounts: counts };
  }
  const root = new THREE.Group(), nested = new THREE.Group(); root.add(nested);
  disposeObject(root);
  assert(isObjectDisposed(root) && isObjectDisposed(nested), '真实祖先释放标记完整后代');
  assert(!isObjectDisposed(nested.clone()), '新克隆不继承旧实例生命周期');
  const rows = [];
  for (const kind of ['camera', 'teddy']) {
    rows.push(await scenario(kind, 'late', true), await scenario(kind, 'late'),
      await scenario(kind, 'before'), await scenario(kind, 'import'), await scenario(kind, 'success'));
  }
  console.log(JSON.stringify({ rows, scope: '真实加载函数、祖先销毁与资源所有权；中性GLTF夹具不修改用户模型' }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => clearTimeout(watchdog));
