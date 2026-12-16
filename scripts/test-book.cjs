const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createBook } = load('src/lib/scene/props/Book.ts');
  const sizes = [
    { width: 0.069, height: 0.28, depth: 0.23, color: '#8e494e' },
    { width: 0.069, height: 0.34, depth: 0.23, color: '#637562' },
    { width: 0.17, height: 0.42, depth: 0.31, color: '#807291' },
    { width: 0.045, height: 0.24, depth: 0.17, color: '#c7ab7d' },
    { width: 0.045, height: 0.42, depth: 0.3, color: '#514950' },
  ];
  const books = sizes.map(createBook);
  for (let i = 0; i < books.length; i++) {
    const book = books[i];
    const size = sizes[i];
    assert(
      book.isMesh && !Array.isArray(book.material),
      '整本书仅一个绘制提交',
    );
    assert.equal(book.userData.spineAxis, '+z', '圆书脊朝向书柜正面');
    assert.equal(
      book.material,
      books[0].material,
      '封皮与纸页共享材质，批量书籍可继续合批',
    );
    assert(book.material.vertexColors && !book.material.flatShading);
    const g = book.geometry;
    const p = g.getAttribute('position');
    const normal = g.getAttribute('normal');
    const color = g.getAttribute('color');
    assert.equal(p.count, normal.count);
    assert.equal(p.count, color.count);
    assert(p.count / 3 <= 2500, '每本书控制在2500个三角形内');
    const box = new THREE.Box3().setFromObject(book);
    assert(Math.abs(box.min.y) < 1e-8, '书底真实落在根坐标的支撑面');
    assert(Math.abs(box.max.y - size.height) < 2e-7);
    assert(Math.abs(box.min.x + size.width / 2) < 2e-7);
    assert(Math.abs(box.max.x - size.width / 2) < 2e-7);
    assert(Math.abs(box.min.z + size.depth / 2) < 2e-7);
    assert(
      box.max.z <= size.depth / 2 + 0.00051,
      '压印只有半毫米厚度，不改变摆放范围',
    );
    const edges = new Map();
    let signedVolume = 0;
    const colors = new Set();
    let paperVertices = 0;
    let foreedgeRelief = 0;
    const positions = new Set();
    for (let j = 0; j < p.count; j++) {
      assert(
        [
          p.getX(j),
          p.getY(j),
          p.getZ(j),
          normal.getX(j),
          normal.getY(j),
          normal.getZ(j),
        ].every(Number.isFinite),
      );
      const length = new THREE.Vector3()
        .fromBufferAttribute(normal, j)
        .length();
      assert(Math.abs(length - 1) < 2e-5, '所有法线有限且归一');
      colors.add(
        [color.getX(j), color.getY(j), color.getZ(j)]
          .map(v => v.toFixed(3))
          .join(','),
      );
      if (
        color.getX(j) > color.getZ(j) &&
        color.getX(j) > 0.5 &&
        p.getY(j) > 0.004 &&
        p.getY(j) < size.height - 0.004 &&
        Math.abs(p.getX(j)) <
          size.width / 2 - book.userData.coverThickness * 0.6
      ) {
        paperVertices++;
        if (p.getZ(j) < -size.depth / 2 + 0.0042)
          positions.add(p.getZ(j).toFixed(7));
      }
    }
    foreedgeRelief = positions.size;
    assert(colors.size >= 4, '封皮、纸页、层缝、烫金均具有独立色彩');
    assert(
      paperVertices > 100 && foreedgeRelief >= 2,
      '纸页有真实薄退台而非仅一白色方块',
    );
    for (let j = 0; j < p.count; j += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(p, j);
      const b = new THREE.Vector3().fromBufferAttribute(p, j + 1);
      const c = new THREE.Vector3().fromBufferAttribute(p, j + 2);
      const cross = b.clone().sub(a).cross(c.clone().sub(a));
      assert(cross.length() > 1e-14, '无退化三角形');
      signedVolume += a.dot(b.clone().cross(c)) / 6;
      const vertices = [a, b, c].map(v =>
        [v.x, v.y, v.z].map(n => Math.round(n * 1e7)).join(','),
      );
      for (let k = 0; k < 3; k++) {
        const from = vertices[k];
        const to = vertices[(k + 1) % 3];
        const key = from < to ? `${from}|${to}` : `${to}|${from}`;
        const item = edges.get(key) ?? { count: 0, direction: 0 };
        item.count++;
        item.direction += from < to ? 1 : -1;
        edges.set(key, item);
      }
    }
    assert(
      signedVolume > size.width * size.height * size.depth * 0.75,
      '纸页与封皮均为向外闭合的真实体积',
    );
    assert(
      [...edges.values()].every(
        edge => edge.count === 2 && edge.direction === 0,
      ),
      '每个独立实体封闭且面朝向一致',
    );
    const spineRay = new THREE.Raycaster(
      new THREE.Vector3(0, size.height * 0.4, size.depth / 2 + 0.03),
      new THREE.Vector3(0, 0, -1),
    );
    const sideRay = new THREE.Raycaster(
      new THREE.Vector3(size.width, size.height * 0.4, size.depth / 2 - 0.005),
      new THREE.Vector3(-1, 0, 0),
    );
    const frontHit = spineRay.intersectObject(book)[0];
    const sideHit = sideRay.intersectObject(book)[0];
    assert(frontHit && sideHit, '正面与侧面书脊可见且无缺面');
    assert(frontHit.point.z > sideHit.point.z, '书脊正面为连续凸弧');
    assert(book.userData.spineSegments >= 48);
    // 薄轴沿 Z 旋转为水平相册，重新贴合台面后有完整封皮厚度。
    const album = book.clone();
    album.rotation.z = -Math.PI / 2;
    album.updateMatrixWorld(true);
    const albumBox = new THREE.Box3().setFromObject(album);
    album.position.y -= albumBox.min.y;
    album.updateMatrixWorld(true);
    assert(Math.abs(new THREE.Box3().setFromObject(album).min.y) < 1e-8);
  }
  for (const size of [
    { width: NaN, height: 0.3, depth: 0.2 },
    { width: 0, height: 0.3, depth: 0.2 },
  ])
    assert.throws(() => createBook(size), /尺寸/);
  const totals = books.map(
    book => book.geometry.getAttribute('position').count / 3,
  );
  console.log(
    `书籍封皮/圆脊/真实层缝/封闭法线/贴合支撑/共享材质通过；每书 ${Math.max(...totals)} 三角、1 draw。`,
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
