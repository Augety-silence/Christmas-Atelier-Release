const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const extras = await import('three/examples/jsm/utils/BufferGeometryUtils.js');
  const current = load('src/lib/scene/props/BookshelfBook.ts');
  const baseline = {};
  let previous;
  try { previous = execFileSync('git', ['show', 'HEAD:src/lib/scene/props/BookshelfBook.ts'], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  })
    .replaceAll('import.meta.url', JSON.stringify(require('node:url').pathToFileURL(
      require('node:path').resolve('src/lib/scene/props/BookshelfBook.ts')).href));
  } catch { /* 无Git源码包使用40书目已核验的印刷和几何基线。 */ }
  if (previous) vm.runInNewContext(ts.transpileModule(previous, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText, {
    exports: baseline, URL, document: { createElement: () => ({
      getContext: () => ({ fillRect() {} }), width: 1, height: 1,
    }) },
    require(name) {
      if (name === 'three') return THREE;
      if (name.includes('BufferGeometryUtils')) return extras;
      if (name.endsWith('.json')) {
        const data = JSON.parse(fs.readFileSync('src/lib/scene/props/BookshelfCatalog.json', 'utf8'));
        return { ...data, default: data };
      }
      return load(name === './Book' ? 'src/lib/scene/props/Book.ts' : 'src/lib/scene/materials.ts');
    },
  });
  const materials = new Set(), maps = new Set(), sources = new Set();
  const fingerprint = crypto.createHash('sha256');
  let triangles = 0;
  for (let index = 0; index < 40; index++) {
    const book = current.createBookshelfBook(index), old = previous ? baseline.createBookshelfBook(index) : null;
    assert(book.isMesh && !book.children.length && !Array.isArray(book.material));
    fingerprint.update(JSON.stringify(book.userData));
    for (const attr of ['position', 'normal', 'color', 'uv']) {
      const attribute = book.geometry.getAttribute(attr);
      fingerprint.update(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));
      if (old) assert.deepEqual(attribute.array, old.geometry.getAttribute(attr).array,
        `书目${index}的轮廓、法线、纸色及原印刷UV保持`);
    }
    if (book.geometry.index) {
      const attribute = book.geometry.index;
      fingerprint.update(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));
    }
    if (old) assert.equal(JSON.stringify(book.userData), JSON.stringify(old.userData), '书目与原装订信息完整保持');
    const material = book.material, uv = book.geometry.getAttribute('uv1');
    assert.equal(material.map.channel, 0, '原印刷图集使用原UV');
    assert.equal(material.bumpMap.channel, 1, '织纹独立于印刷图集');
    assert.equal(material.roughnessMap, material.bumpMap, 'R凹凸与G粗糙度复用同一静态图');
    assert.equal(material.bumpMap.colorSpace, THREE.NoColorSpace);
    assert.equal(material.map.colorSpace, THREE.SRGBColorSpace);
    assert.equal(material.bumpScale, .00006, '薄书衣保持60微米纤维幅度');
    assert.equal(uv.count, book.geometry.getAttribute('position').count);
    assert([...uv.array].every(Number.isFinite));
    const base = uv.count - 204;
    for (let i = 0; i < base; i++) {
      assert.equal(uv.getX(i), .5); assert.equal(uv.getY(i), .5);
    }
    const { height, depth } = book.userData.dimensions;
    const horizontal = [], vertical = [];
    for (let i = base; i < base + 12; i++) { horizontal.push(uv.getX(i)); vertical.push(uv.getY(i)); }
    assert(Math.abs((Math.max(...horizontal) - Math.min(...horizontal)) * .08 - depth) < 2e-8,
      '封面横向织纹按真实8cm密度铺设');
    assert(Math.abs((Math.max(...vertical) - Math.min(...vertical)) * .08 - (height - .002)) < 3e-8,
      '封面纵向织纹按真实8cm密度铺设');
    const p = book.geometry.getAttribute('position'), bottom = new Map();
    for (let i = base + 12; i < uv.count; i++)
      if (Math.abs(p.getY(i) - .001) < 1e-7) bottom.set(uv.getX(i), [p.getX(i), p.getZ(i)]);
    const points = [...bottom.entries()].sort(([a], [b]) => a - b);
    let length = 0;
    for (let i = 1; i < points.length; i++)
      length += Math.hypot(points[i][1][0] - points[i - 1][1][0], points[i][1][1] - points[i - 1][1][1]);
    assert.equal(points.length, 33);
    assert(Math.abs((points.at(-1)[0] - points[0][0]) * .08 - length) < 4e-8,
      '圆脊织纹按实际外贴皮逐段弧长展开');
    materials.add(material);
    for (const map of [material.map, material.bumpMap]) { maps.add(map); sources.add(map.source); }
    triangles += uv.count / 3;
  }
  const options = { width: .05, height: .30, depth: .20, color: '#627661' };
  assert.equal(fingerprint.digest('hex'), '32531eb3bb76fe9007d6e51c2a7a837183bb740dbcdd4a8b419773f512d12d50',
    '无Git时仍逐字节核对原版40书目的几何、纸色、装订数据和原印刷UV');
  const first = current.createBookshelfBook(0, options), last = current.createBookshelfBook(39, options);
  assert.deepEqual(first.geometry.getAttribute('uv1').array, last.geometry.getAttribute('uv1').array,
    '不同图集格子的同尺寸书衣有完全相同的物理织纹');
  assert.notDeepEqual(first.geometry.getAttribute('uv').array, last.geometry.getAttribute('uv').array,
    '40书目仍独立保留原封面印刷');
  const linen = load('src/lib/scene/materials.ts').textileSurface('#ffffff', 'linen').bumpMap;
  assert.notEqual(first.material.bumpMap, linen, '书衣坐标通道不串改家具共享织物');
  assert.equal(first.material.bumpMap.source, linen.source, '坐标变体复用原256平方图源');
  assert.equal(linen.channel, 0);
  const version = first.material.bumpMap.version;
  for (let i = 0; i < 120; i++) current.createBookshelfBook(i % 40);
  assert.equal(first.material.bumpMap.version, version, '重复建书不重画或重复标记微图上传');
  assert.equal(materials.size, 1); assert.equal(maps.size, 2); assert.equal(sources.size, 2);
  console.log(JSON.stringify({ result: '40书目印刷不变、物理织纹与静态共享通过',
    meshes: 40, materials: materials.size, maps: maps.size, triangles,
    microSurface: '原256²线性亚麻图源，共享一份uv1坐标变体' }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
