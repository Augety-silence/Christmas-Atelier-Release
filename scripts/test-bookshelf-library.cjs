const fs = require('node:fs');
const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const library = load('src/lib/scene/props/BookshelfBook.ts');
  const required = new Map([
    ['傲慢与偏见', '简·奥斯汀'], ['理智与情感', '简·奥斯汀'], ['基督山伯爵', '大仲马'],
    ['人生哲思录', '周国平'], ['菜根谭', '洪应明'], ['刘擎西方现代思想讲义', '刘擎'],
    ['沉思录', '马可·奥勒留'],
  ]);
  assert.equal(library.BOOKSHELF_CATALOG.length, 40);
  assert.equal(new Set(library.BOOKSHELF_CATALOG.map(book => book.title)).size, 40, '40种真实书目不靠重复封面填充');
  for (const [title, author] of required)
    assert.equal(library.BOOKSHELF_CATALOG.find(book => book.title === title)?.author, author);
  const bytes = fs.readFileSync(new URL(library.BOOKSHELF_ATLAS));
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
  const kind = bytes.toString('ascii', 12, 16);
  const width = kind === 'VP8X' ? bytes.readUIntLE(24, 3) + 1 : bytes.readUInt16LE(26) & 0x3fff;
  const height = kind === 'VP8X' ? bytes.readUIntLE(27, 3) + 1 : bytes.readUInt16LE(28) & 0x3fff;
  assert.deepEqual([width, height], [2048, 1600]);
  assert(bytes.length < 350000, '完整书目只加载一张小图集');
  const room = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false });
  await room.readyPromise;
  const basement = load('src/lib/scene/Basement.ts').createBasement();
  room.root.updateWorldMatrix(true, true); basement.root.updateWorldMatrix(true, true);
  const groups = [
    [room.root.getObjectByName('bookshelf'), 28],
    [basement.root.getObjectByName('basement-reading-shelf'), 40],
    [basement.root.getObjectByName('basement-low-library'), 7],
  ];
  const materials = new Set(), maps = new Set(), allBooks = [];
  const stats = [];
  const localBox = (book, shelf) => {
    const p = book.geometry.attributes.position;
    const matrix = shelf.matrixWorld.clone().invert().multiply(book.matrixWorld);
    const bounds = new THREE.Box3();
    for (let i = 0; i < p.count; i++) bounds.expandByPoint(
      new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(matrix));
    return bounds;
  };
  for (const [shelf, count] of groups) {
    assert(shelf);
    const books = shelf.children.filter(book => book.userData.printedWork);
    assert.equal(books.length, count);
    const boxes = new Map();
    for (const book of books) {
      assert(book.isMesh && book.children.length === 0, '每本封板、页层、曲脊及印刷维持单网格');
      const { width, depth, height } = book.userData.dimensions;
      assert(width >= 0.032 && width <= 0.070 && depth >= 0.19 && depth <= 0.24 && height <= 0.36,
        '书籍使用真实薄厚、板面尺度');
      const bounds = localBox(book, shelf);
      assert(Math.abs(bounds.min.y - book.userData.supportY) < 0.00001, '实际书底贴层板或下一本书');
      assert(bounds.min.z > -0.165 && bounds.max.z < 0.28, '书板不穿背板或层板前沿');
      if (shelf.name === 'basement-reading-shelf') {
        assert(bounds.min.x > -0.83 + 0.003 && bounds.max.x < 0.83 - 0.003,
          '实际书板与1.84米东架左右侧板均有净空');
      }
      if (shelf.name === 'basement-low-library') {
        assert(bounds.min.x > -0.735 + 0.003 && bounds.max.x < -0.1725 - 0.003,
          '西低架竖书与左侧板及中隔板均有真实净空');
        assert(bounds.min.z > -0.1725 + 0.003 && bounds.max.z < 0.20 - 0.003,
          '西低架竖书按0.4米深真实内腔避背板及前沿');
      }
      materials.add(book.material); maps.add(book.material.map); boxes.set(book, bounds); allBooks.push(book);
      const positions = book.geometry.attributes.position, uv = book.geometry.attributes.uv;
      assert.equal(uv.count, positions.count, '合批后纸面和印刷的UV完整');
      for (const value of positions.array) assert(Number.isFinite(value));
    }
    if (shelf.name === 'basement-reading-shelf') {
      const shelfBounds = new THREE.Box3();
      for (const child of shelf.children.filter(child => child.isMesh && !child.userData.printedWork))
        shelfBounds.union(localBox(child, shelf));
      assert(Math.abs(shelfBounds.max.x - shelfBounds.min.x - 1.84) < 0.00002,
        '阅读架保持紧凑的1.84米本体');
      for (const book of books.filter(book => Math.abs(book.rotation.z) > 1)) {
        const bounds = boxes.get(book);
        const supportedBy = books.find(candidate => candidate !== book &&
          Math.abs(boxes.get(candidate).max.y - bounds.min.y) < 0.00001 &&
          Math.min(boxes.get(candidate).max.x, bounds.max.x) - Math.max(boxes.get(candidate).min.x, bounds.min.x) > 0.25 &&
          Math.min(boxes.get(candidate).max.z, bounds.max.z) - Math.max(boxes.get(candidate).min.z, bounds.min.z) > 0.17);
        const boardY = [0.1525, 0.7025, 1.2525, 1.8025].find(y => Math.abs(y - bounds.min.y) < 0.00001);
        assert(supportedBy || boardY !== undefined, '横书真实底面受层板或前一本封板充分承托');
      }
      for (let row = 0; row < 4; row++) {
        const rowBooks = books.slice(row * 10, row * 10 + 10);
        const uprightMax = Math.max(...rowBooks.slice(0, 7).map(book => boxes.get(book).max.x));
        const horizontalMin = Math.min(...rowBooks.slice(7).map(book => boxes.get(book).min.x));
        assert(horizontalMin - uprightMax < 0.20, '竖书与横书聚拢，消除重复半架空洞');
      }
    }
    if (shelf.name === 'basement-low-library') {
      const shelfBounds = new THREE.Box3();
      for (const child of shelf.children.filter(child => child.isMesh && !child.userData.dimensions))
        shelfBounds.union(localBox(child, shelf));
      assert(Math.abs(shelfBounds.max.x - shelfBounds.min.x - 1.6) < 0.00002,
        '西低架保留1.6米紧凑本体');
      assert.equal(books.filter(book => Math.abs(boxes.get(book).min.y - 0.5475) < 0.00001).length, 4,
        '四本在左上层');
      assert.equal(books.filter(book => Math.abs(boxes.get(book).min.y - 0.0875) < 0.00001).length, 3,
        '三本在左下层');
      const flat = shelf.children.filter(book => book.userData.libraryFlat);
      assert.equal(flat.length, 2, '保留两本原横放书');
      const flatBounds = flat.map(book => localBox(book, shelf));
      for (let i = 0; i < flat.length; i++) {
        const bounds = flatBounds[i];
        assert(bounds.min.x > -0.1275 + 0.003 && bounds.max.x < 0.735 - 0.003,
          '横书封板不越中隔板及右侧板');
        assert(bounds.min.z > -0.1725 + 0.003 && bounds.max.z < 0.20 - 0.003,
          '横书封板不越背板与层板前沿');
        assert(Math.abs(bounds.min.y - flat[i].userData.supportY) < 0.00001,
          '两本横书均按实际封板底面承托');
      }
      assert(Math.abs(flatBounds[0].min.y - 0.5475) < 0.00001 &&
        Math.abs(flatBounds[1].min.y - flatBounds[0].max.y) < 0.00001,
        '原两本横书分别由上层板和下方封板真实支撑');
    }
    for (let i = 0; i < books.length; i++) for (let j = i + 1; j < books.length; j++) {
      const a = boxes.get(books[i]), b = boxes.get(books[j]);
      const overlap = new THREE.Vector3(Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x),
        Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y),
        Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z));
      assert(Math.min(overlap.x, overlap.y, overlap.z) < 0.0002,
        `竖书与横书均无实体相互穿透 ${shelf.name}: ${i}/${j} ${JSON.stringify(overlap)}`);
    }
    stats.push({ shelf: shelf.name, count, horizontal: books.filter(book => Math.abs(book.rotation.z) > 1).length });
  }
  assert.equal(materials.size, 1, '75本共享一个材质');
  assert.equal(maps.size, 1, '75本共享一个图集纹理');
  const texture = [...maps][0], version = texture.version;
  for (const time of [2, 3, 4, 5]) { room.update(time); basement.update(time); }
  assert.equal(texture.version, version, '静止书籍不逐帧重绘或上传');
  assert(room.root.getObjectByName('table-album'), '原桌上相册保留');
  assert(basement.root.getObjectByName('bedside-philosophy-book'), '原叔本华床头书保留');
  console.log(JSON.stringify({ result: '75本真实书目、单网格印刷、共享纹理与支撑通过',
    texture: { width, height, bytes: bytes.length }, stats }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
