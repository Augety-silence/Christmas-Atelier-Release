const assert = require('node:assert/strict');
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const {createSceneLoader} = require('./scene-test-loader.cjs');
(async () => {
  const {load, THREE} = await createSceneLoader();
  const {createSchopenhauerBook, setSchopenhauerBookOpen, setSchopenhauerBookSpread,
    SCHOPENHAUER_PASSAGE} = load('src/lib/scene/props/SchopenhauerBook.ts');
  const book = createSchopenhauerBook();
  book.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(book, true);
  assert(Math.abs(bounds.min.y) < 1e-6, '书底从y=0落在支撑面');
  assert(book.userData.isbn === '9787539975146');
  assert(book.userData.backCoverVerified === false, '未获取封底不能冒充真实书影');
  assert(book.userData.schopenhauerBook && book.userData.inspectFullRotation,
    '叔本华书有统一阅读标记并支持360度检查');
  assert.equal(book.userData.spreadCount,2,'用户全文排成两组完整双页');
  assert.equal(SCHOPENHAUER_PASSAGE.title,'Counsels and Maxims — Arthur Schopenhauer');
  const normalize = value => value.trim().replace(/\s+/g,' ');
  assert.equal(normalize(SCHOPENHAUER_PASSAGE.pages.join('\n')),
    normalize(SCHOPENHAUER_PASSAGE.passage),'用户正文全文逐字序保留，没有截断或重复');
  assert.equal(createHash('sha256').update(`${SCHOPENHAUER_PASSAGE.title}\n${SCHOPENHAUER_PASSAGE.passage}`)
    .digest('hex'),'ad56b876b170928519981a66e640a77fb9f5fc59864f27d048e8a191ccff65bd',
    '标题、措辞、标点与用户原文完全相符');
  const originalAngle = book.getObjectByName('schopenhauer-front-hinge').rotation.z;
  const clone = book.clone(true);
  const verifyReadingContrast = object => {
    for(const name of ['schopenhauer-left-reading-page','schopenhauer-right-reading-page']) {
      const material=object.getObjectByName(name).material;
      assert(material.isMeshBasicMaterial && material.toneMapped===false,
        '正文印刷面保持源图对比，不被详情照明和色调映射洗白');
      assert.equal(material.color.getHex(),0xffffff,'白色材质保持原纸色与墨色');
      assert.equal(material.map.colorSpace,THREE.SRGBColorSpace,'阅读纹理按sRGB呈现');
      assert(material.opacity===1 && material.transparent===false,'阅读页不与背景混合');
    }
  };
  verifyReadingContrast(book);
  for(const name of ['schopenhauer-real-front-print','schopenhauer-front-board',
    'schopenhauer-bound-page-block'])
    assert([book.getObjectByName(name).material].flat().every(material=>material.isMeshStandardMaterial),
      '封面、封板和纸芯继续保留物理材质');
  setSchopenhauerBookOpen(clone, 1);
  clone.updateMatrixWorld(true);
  assert(book.getObjectByName('schopenhauer-front-hinge').rotation.z === originalAngle,
    '详情翻页只修改克隆，场景书保持闭合');
  const page = clone.getObjectByName('schopenhauer-right-reading-page');
  const spineBounds = new THREE.Box3().setFromObject(clone.getObjectByName('schopenhauer-rounded-cloth-spine'));
  const pageBounds = new THREE.Box3().setFromObject(page);
  assert(spineBounds.max.x <= -.158/2+1e-7,'布书脊位于封板外侧，不侵入右页');
  assert(spineBounds.max.y < pageBounds.min.y,'布书脊顶部低于阅读页，不从书缝顶出');
  assert.equal(clone.getObjectByName('schopenhauer-front-board').material[1].name,
    'schopenhauer-endpaper','前封板内面使用独立米色衬纸');
  const borderHit = new THREE.Raycaster(new THREE.Vector3(-.2355,.5,0),new THREE.Vector3(0,-1,0))
    .intersectObject(clone,true)[0];
  assert(borderHit.object.name==='schopenhauer-front-board' && borderHit.face.materialIndex===1 &&
    !borderHit.object.material[borderHit.face.materialIndex].map,
    '打开后的内封面边缘不会把外侧布色/封面印刷翻到阅读面');
  assert.equal(borderHit.object.geometry.groups.length,2,'封板只绘制外封和内衬两组');
  assert.equal(new THREE.Raycaster(new THREE.Vector3(-.078,.5,0),new THREE.Vector3(0,-1,0))
    .intersectObject(clone,true)[0].object.name,'schopenhauer-inner-binding-liner',
    '阅读书缝首先命中实体衬桥');
  const ray = new THREE.Raycaster(new THREE.Vector3(0.025, .5, 0.02), new THREE.Vector3(0, -1, 0));
  const topHit = ray.intersectObject(clone, true)[0];
  assert(topHit.object === page, '翻开后从上方首先命中用户正文右页，未被页芯遮住');
  for(const [x,name] of [[0.025,'schopenhauer-right-reading-page'],[-.17,'schopenhauer-left-reading-page']]) {
    const face = clone.getObjectByName(name);
    assert.equal(new THREE.Raycaster(new THREE.Vector3(x,.5,0),new THREE.Vector3(0,-1,0))
      .intersectObject(clone,true)[0].object,face,'两页均完整露在纸芯/封板表面');
    const normal = new THREE.Vector3().fromBufferAttribute(face.geometry.attributes.normal,0)
      .transformDirection(face.matrixWorld);
    assert(normal.y>.99,'完整展开后左右页正面均朝上');
    const p=face.geometry.attributes.position,uv=face.geometry.attributes.uv;
    let tl,tr,bl;
    for(let i=0;i<p.count;i++) {
      const v=new THREE.Vector3().fromBufferAttribute(p,i).applyMatrix4(face.matrixWorld);
      if(uv.getX(i)===0&&uv.getY(i)===1)tl=v;
      if(uv.getX(i)===1&&uv.getY(i)===1)tr=v;
      if(uv.getX(i)===0&&uv.getY(i)===0)bl=v;
    }
    assert(tr.x>tl.x&&tl.z<bl.z,'左右页均不镜像、不倒置');
  }
  const firstMaterial = clone.getObjectByName('schopenhauer-left-reading-page').material;
  const normalized = new THREE.Group();
  normalized.userData = {...clone.userData};
  normalized.add(clone);
  setSchopenhauerBookSpread(normalized,1);
  verifyReadingContrast(normalized);
  assert.equal(clone.getObjectByName('schopenhauer-left-reading-page').userData.pageIndex,2);
  assert.equal(clone.getObjectByName('schopenhauer-right-reading-page').userData.pageIndex,3);
  assert.equal(book.getObjectByName('schopenhauer-left-reading-page').userData.pageIndex,0,
    '传入归一化详情组也只改克隆，场景实体不换页');
  setSchopenhauerBookSpread(normalized,0);
  assert.equal(clone.getObjectByName('schopenhauer-left-reading-page').material,firstMaterial,
    '来回换双页复用相同材质/纹理');
  const declared = book.userData.inspectBounds;
  const openBounds = new THREE.Box3().setFromObject(clone, true);
  assert(Math.abs(declared.min[0] - openBounds.min.x) < 1e-7);
  assert(declared.min[0] < bounds.min.x - 0.14, '取景包含完整左侧展开封面');
  let meshes = 0, vertices = 0;
  clone.traverse(o=>{if(o.isMesh){meshes++;vertices+=o.geometry.attributes.position.count;}});
  assert(meshes <= 14 && vertices < 9000, '单本书几何预算保持紧凑');
  let bytes = 0;
  for(const f of fs.readdirSync('src/assets/books/schopenhauer')) bytes += fs.statSync('src/assets/books/schopenhauer/'+f).size;
  assert(bytes < 550000, '完整四页阅读纹理与封面总量低于550KB');
  assert(!fs.existsSync('src/assets/books/schopenhauer/copyright-page.webp')&&
    !fs.existsSync('src/assets/books/schopenhauer/excerpt-page.webp'),'删除不再引用的旧版权页与短摘录');
  console.log(`PASS 叔本华书：用户全文/2组双页可见、克隆独立、全开取景、${meshes} meshes、${vertices} vertices、${bytes} bytes`);
})().catch(e=>{console.error(e);process.exitCode=1;});
