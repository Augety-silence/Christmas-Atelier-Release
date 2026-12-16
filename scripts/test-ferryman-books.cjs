const assert = require('node:assert/strict');
const fs = require('node:fs');
const {createSceneLoader} = require('./scene-test-loader.cjs');
const normalize = text => text.trim().replace(/\s+/g, ' ');

(async () => {
  const {load, THREE} = await createSceneLoader();
  const {createFerrymanBook, setFerrymanBookOpen, setFerrymanBookSpread, FERRYMAN_PASSAGES} =
    load('src/lib/scene/props/FerrymanBooks.ts');
  for (const volume of [1, 2, 3]) {
    const book = createFerrymanBook(volume);
    book.updateMatrixWorld(true);
    const closed = new THREE.Box3().setFromObject(book, true);
    assert(Math.abs(closed.min.y) < 1e-6, '书底从y=0落在桌面/下层封面');
    assert(book.userData.inspectFullRotation && book.userData.inspectAction === 'book-open');
    assert.equal(normalize(FERRYMAN_PASSAGES[volume].pages.join('\n')),
      normalize(FERRYMAN_PASSAGES[volume].passage), '用户全文完整分页，没有截断或重复');
    assert.equal(book.userData.spreadCount * 2, FERRYMAN_PASSAGES[volume].pages.length);
    const clone = book.clone(true);
    const verifyReadingContrast = object => {
      for(const name of ['ferryman-left-reading-page','ferryman-right-reading-page']) {
        const material = object.getObjectByName(name).material;
        assert(material.isMeshBasicMaterial && material.toneMapped === false,
          '只有阅读印刷面绕过详情照明和色调映射，保留细字对比');
        assert.equal(material.color.getHex(),0xffffff,'白色材质不修改静态源图墨色/纸色');
        assert.equal(material.map.colorSpace,THREE.SRGBColorSpace,'印刷纹理按sRGB呈现');
        assert(material.opacity===1 && material.transparent===false,
          '阅读页完全不透明，不以背景混合洗淡墨色');
      }
    };
    verifyReadingContrast(book);
    assert(book.getObjectByName('ferryman-attachment-cover').material.isMeshStandardMaterial,
      '封面继续使用物理材质');
    assert(book.getObjectByName('ferryman-front-board').material.every(mat=>mat.isMeshStandardMaterial),
      '封板各面继续使用物理材质');
    assert(book.getObjectByName('ferryman-bound-page-block').material.every(mat=>mat.isMeshStandardMaterial),
      '纸芯继续使用物理材质');
    setFerrymanBookOpen(clone, 1);
    clone.updateMatrixWorld(true);
    const open = new THREE.Box3().setFromObject(clone, true);
    assert(open.min.x < closed.min.x - 0.16, '封面完全展开，两页取景完整');
    assert(Math.abs(open.min.x-book.userData.inspectBounds.min[0])<1e-6);
    assert.equal(book.userData.bookOpen, 0, '详情克隆独立于原场景');
    const frontBoard = clone.getObjectByName('ferryman-front-board');
    assert.equal(frontBoard.material[1].name,'ferryman-cream-paper',
      '前封板内面独立米色衬纸，不沿用外封色');
    const backBoard = clone.getObjectByName('ferryman-back-cover-plain');
    assert.equal(backBoard.material[1].name,'ferryman-cream-paper',
      '后封板内面独立米色衬纸');
    const insideBorder = new THREE.Raycaster(new THREE.Vector3(-.2565,.5,0),new THREE.Vector3(0,-1,0))
      .intersectObject(clone,true)[0];
    assert(insideBorder.object===frontBoard && insideBorder.face.materialIndex===1 &&
      !frontBoard.material[insideBorder.face.materialIndex].map,
      '打开后的页外边框命中无外封印刷的米色内封面，而非金色外封');
    assert.equal(frontBoard.geometry.groups.length,2,'内外封板材质合为两次绘制');
    assert.equal(backBoard.geometry.groups.length,2,'后封板材质合为两次绘制');
    const binding = clone.getObjectByName('ferryman-inner-binding-liner');
    const spineBounds = new THREE.Box3().setFromObject(clone.getObjectByName('ferryman-reference-spine'));
    const rightBounds = new THREE.Box3().setFromObject(clone.getObjectByName('ferryman-right-reading-page'));
    assert(spineBounds.max.x <= -.172/2+1e-7, '印刷书脊位于封板外侧，不侵入右页');
    assert(spineBounds.max.y < rightBounds.min.y, '印刷书脊低于右页，不从页面内部顶出');
    const seamHits = new THREE.Raycaster(new THREE.Vector3(-.085,.5,0),new THREE.Vector3(0,-1,0))
      .intersectObject(clone,true);
    assert(seamHits.length&&seamHits[0].object===binding,'书缝顶部首先是实体米色衬纸，不是彩色外书脊');
    for (const [x, name] of [[0.02,'ferryman-right-reading-page'],[-0.18,'ferryman-left-reading-page']]) {
      const hits = new THREE.Raycaster(new THREE.Vector3(x,.5,0), new THREE.Vector3(0,-1,0))
        .intersectObject(clone, true);
      assert(hits.length && hits[0].object.name === name, '真实印刷面露出，页芯和封板没有挡住正文');
      const normal = new THREE.Vector3().fromBufferAttribute(
        hits[0].object.geometry.attributes.normal,0).transformDirection(hits[0].object.matrixWorld);
      assert(normal.y > .99, '两页正面向上，无背面渲染假象');
      const face = hits[0].object;
      const positions = face.geometry.attributes.position;
      const uvs = face.geometry.attributes.uv;
      let topLeft, topRight, bottomLeft;
      for(let vertex=0;vertex<positions.count;vertex++) {
        const point = new THREE.Vector3().fromBufferAttribute(positions,vertex)
          .applyMatrix4(face.matrixWorld);
        if(uvs.getX(vertex)===0 && uvs.getY(vertex)===1)topLeft=point;
        if(uvs.getX(vertex)===1 && uvs.getY(vertex)===1)topRight=point;
        if(uvs.getX(vertex)===0 && uvs.getY(vertex)===0)bottomLeft=point;
      }
      assert(topRight.x>topLeft.x,'左右页的字行均由西向东，不镜像');
      assert(topLeft.z<bottomLeft.z,'左右页标题均朝北，不倒置');
    }
    const first = clone.getObjectByName('ferryman-left-reading-page').material;
    setFerrymanBookSpread(clone, 1);
    verifyReadingContrast(clone);
    assert.equal(clone.getObjectByName('ferryman-left-reading-page').userData.pageIndex,2);
    assert.equal(clone.getObjectByName('ferryman-right-reading-page').userData.pageIndex,3);
    assert.notEqual(first,clone.getObjectByName('ferryman-left-reading-page').material);
    assert.equal(book.getObjectByName('ferryman-left-reading-page').userData.pageIndex,0);
    setFerrymanBookSpread(clone, 0);
    assert.equal(first,clone.getObjectByName('ferryman-left-reading-page').material,
      '来回翻页复用已生成材质与纹理');
    const duplicate = createFerrymanBook(volume);
    assert.equal(book.getObjectByName('ferryman-attachment-cover').material,
      duplicate.getObjectByName('ferryman-attachment-cover').material, '封面共享材质');
    let meshes = 0, vertices = 0;
    book.traverse(o => {
      if(!o.isMesh)return;
      meshes++; vertices += o.geometry.attributes.position.count;
      for(const attribute of ['position','normal','uv'])
        for(const value of o.geometry.attributes[attribute].array)
          assert(Number.isFinite(value), '所有实体顶点/法线/UV为有限值');
    });
    assert(meshes <= 8 && vertices < 6000, '精细封板和书脊保持预算');
    const spine = book.getObjectByName('ferryman-reference-spine');
    const middle = 16;
    assert(spine.geometry.attributes.normal.getX(middle)<-.99, '书脊外弧法线朝外');
    console.log(`PASS 摆渡人${volume}: ${book.userData.spreadCount}完整双页 / ${meshes} meshes / ${vertices} vertices`);
  }
  const {createArcMemoryDesk} = load('src/lib/scene/home/ArcMemoryDesk.ts');
  const desk = createArcMemoryDesk({paper:new THREE.Texture(),screen:new THREE.Texture()});
  desk.updateMatrixWorld(true);
  assert.equal(desk.children.filter(o=>o.userData.ferrymanVolume).length,3,
    '三册已接入真实长弧书桌，而非旧备用桌');
  const books = desk.children.filter(o=>o.userData.ferrymanVolume)
    .sort((a,b)=>a.userData.ferrymanVolume-b.userData.ferrymanVolume);
  const desktop = desk.getObjectByName('arc-continuous-desktop');
  const bookBounds = books.map(book => new THREE.Box3().setFromObject(book,true));
  for(let i=0;i<3;i++) {
    const book = books[i], bounds = bookBounds[i];
    assert(Math.abs(bounds.min.y-.78)<1e-6,'三册分别贴住桌面，不叠放或悬空');
    assert.equal(book.userData.supportSurface.name,'arc-desktop','每册由桌面直接承托');
    assert(book.position.x < -1.3 && book.position.z > .02,'三册仍在长弧书桌左翼');
    assert(book.userData.roomFocus.id === `ferryman-${i+1}`,
      '每册有独立观察位置，点击不被父级书桌焦点吞掉');
    for (const x of [bounds.min.x,bounds.max.x]) for (const z of [bounds.min.z,bounds.max.z]) {
      const hits = new THREE.Raycaster(new THREE.Vector3(x,2,z),new THREE.Vector3(0,-1,0))
        .intersectObject(desktop);
      assert(hits.length && Math.abs(hits[0].point.y-.78)<1e-6,
        `摆渡人${i+1}全部外缘投影有真实桌面，没有伸出弧边`);
    }
    for (let j=0;j<i;j++) {
      const other=bookBounds[j];
      assert(bounds.max.x<other.min.x || bounds.min.x>other.max.x ||
        bounds.max.z<other.min.z || bounds.min.z>other.max.z,
        '三册平面轮廓互不重叠，各自封面完整可见');
    }
    for (const name of ['arc-desk-mac-laptop','arc-desk-adjustable-lamp','large-study-monitor'])
      assert(!bounds.intersectsBox(new THREE.Box3().setFromObject(desk.getObjectByName(name),true)),
        `摆渡人${i+1}与${name}不穿模`);
    const hit = new THREE.Raycaster(
      new THREE.Vector3(bounds.getCenter(new THREE.Vector3()).x,2,bounds.getCenter(new THREE.Vector3()).z),
      new THREE.Vector3(0,-1,0)).intersectObjects(books,true)[0];
    let owner=hit?.object;
    while(owner && !owner.userData.ferrymanVolume)owner=owner.parent;
    assert.equal(owner,book,'每册封面都能独立命中点击');
  }
  // 接入房间及改变书桌摆位后，观察目标仍随各册真实位置更新。
  desk.position.set(2.1,.033,-2.6);desk.rotation.y=.07;desk.updateMatrixWorld(true);
  for (const book of books) {
    const expected=book.localToWorld(new THREE.Vector3(0,book.userData.dimensions.height/2,0));
    assert(book.userData.roomFocus.target.distanceTo(expected)<1e-8,
      '每册观察目标来自真实世界位置，不沿用原书堆中心');
  }
  assert(books[0].userData.roomFocus.target.distanceTo(books[1].userData.roomFocus.target)>.2 &&
    books[1].userData.roomFocus.target.distanceTo(books[2].userData.roomFocus.target)>.2,
    '三册观察目标彼此分开');
  assert.equal(desk.children.filter(o=>o.name.startsWith('arc-desk-book--0.59-')).length,0,
    '用户指定的右侧两本素色旧书已删除实体');
  assert.equal(desk.children.filter(o=>o.userData.book).length,3,
    '真实桌面仅保留指定的摆渡人三册');
  const bytes = fs.readdirSync('src/assets/books/ferryman').reduce((sum,name)=>
    sum+fs.statSync(`src/assets/books/ferryman/${name}`).size,0);
  assert(bytes<1500000,'附件封面/书脊/全文分页资源总量低于1.5MB');
  console.log(`PASS 左翼三册错落平铺、独立观察目标与素材预算 ${bytes} bytes`);
})().catch(error=>{console.error(error);process.exitCode=1;});
