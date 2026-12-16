const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createLucreceNecklaceDisplay, LUCRECE_SPEC } = load('src/lib/scene/props/LucreceNecklace.ts');
  const display = createLucreceNecklaceDisplay();
  const necklace = display.getObjectByName('lucrece-necklace');
  const stand = display.getObjectByName('lucrece-velvet-bust');
  const bust = display.getObjectByName('lucrece-soft-neck-bust');
  const pearlMesh = necklace.getObjectByName('lucrece-50-glass-pearls');
  const hardware = necklace.getObjectByName('lucrece-pin-bails-bezels-clasp-extension');
  assert.equal(display.children.length, 2);
  assert.equal(necklace.parent, display);
  assert.equal(stand.parent, display);
  assert.equal(stand.userData.inspectHidden, true);
  assert.equal(necklace.userData.inspectable, true);
  assert.equal(necklace.userData.inspectFullRotation, true);
  assert.equal(LUCRECE_SPEC.pearlCount, 50);
  assert.equal(pearlMesh.count, 50);
  pearlMesh.geometry.computeBoundingBox();
  assert.ok(Math.abs(pearlMesh.geometry.boundingBox.getSize(new THREE.Vector3()).x - .006) < 1e-7);
  assert.ok(Math.abs(hardware.userData.pinLocalBounds[1] - hardware.userData.pinLocalBounds[0] - .0215) < 1e-8);
  assert.equal(hardware.userData.pinAngleDegrees, 25);
  assert.equal(hardware.userData.extensionLinks, 12);
  const spring = new THREE.Vector3(...hardware.userData.pinSpring);
  const bail = new THREE.Vector3(...hardware.userData.bailTop);
  const orbOrigin = new THREE.Vector3(...necklace.userData.orbOrigin);
  assert.ok(Math.abs(spring.x - bail.x) < 1e-8, '吊坠从左弹簧下方悬挂');
  assert.ok(Math.abs(bail.x - orbOrigin.x) < 1e-8, '吊坠保持重力竖直');
  assert.ok(bail.y < spring.y && orbOrigin.y < bail.y);
  const centers = pearlMesh.userData.centers.map(p => new THREE.Vector3(...p));
  let minSpacing = Infinity, maxSpacing = 0;
  for (let side = 0; side < 2; side++) for (let i = 0; i < 24; i++) {
    const d = centers[side * 25 + i].distanceTo(centers[side * 25 + i + 1]);
    minSpacing = Math.min(minSpacing, d); maxSpacing = Math.max(maxSpacing, d);
    assert.ok(d >= .006 - .00005 && d < .00685, `珠间距离异常 ${d}`);
  }
  display.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(display);
  assert.ok(Math.abs(bounds.min.y) < 1e-7, '台座落地');
  assert.ok(bounds.getSize(new THREE.Vector3()).y < .24, '展柜净高');
  const orb = necklace.getObjectByName('lucrece-orb-18x17.5mm');
  const orbSize = new THREE.Box3().setFromObject(orb).getSize(new THREE.Vector3());
  assert.ok(Math.abs(orbSize.x - .018) < .0005, '土星环18mm宽');
  assert.equal(LUCRECE_SPEC.orbHeight,.0175,'品牌官方Pendant高保留为参考');
  assert.ok(orbSize.y>.0155&&orbSize.y<.0167,'可见body按短颈参考构造，不强拉长到17.5mm');
  const orbStones=necklace.getObjectByName('lucrece-faceted-cz-stones');
  const instance=new THREE.Matrix4(),point=new THREE.Vector3();let globeTop=-Infinity;
  orbStones.userData.stones.forEach((stone,i)=>{
    if(!stone.category.startsWith('globe'))return;orbStones.getMatrixAt(i,instance);
    for(let vertex=0;vertex<orbStones.geometry.attributes.position.count;vertex++){
      point.fromBufferAttribute(orbStones.geometry.attributes.position,vertex).applyMatrix4(instance);globeTop=Math.max(globeTop,point.y);
    }
  });
  const crossGeometry=necklace.getObjectByName('lucrece-four-arm-maltese-cross');crossGeometry.geometry.computeBoundingBox();
  const visibleNeckGap=crossGeometry.position.y+crossGeometry.geometry.boundingBox.min.y-globeTop;
  assert.ok(visibleNeckGap>.0005&&visibleNeckGap<.0011,'十字与球体采用短镶石连接颈');
  const crossWorldTop=orbOrigin.y+crossGeometry.position.y+crossGeometry.geometry.boundingBox.max.y;
  assert.ok(Math.abs(crossWorldTop-(bail.y-.00255))<.0001,'修短颈后十字顶仍接原吊环');
  // 直接对实体前视轮廓射线检测，防止退化为四边连成的矩形。
  const cross = necklace.getObjectByName('lucrece-four-arm-maltese-cross');
  assert.ok(cross && cross.isMesh, '马耳他十字独立实体');
  const crossRay = new THREE.Raycaster();
  function crossHit(x,y) {
    const origin = cross.localToWorld(new THREE.Vector3(x,y,.004));
    crossRay.set(origin,new THREE.Vector3(0,0,-1));
    return crossRay.intersectObject(cross,false).length>0;
  }
  assert.ok(crossHit(0,0),'十字中央连贯');
  for(const [x,y] of [[0,.0025],[.0025,0],[0,-.0025],[-.0025,0]]) assert.ok(crossHit(x,y),'十字四臂外扩');
  for(const [x,y] of [[.0023,.0023],[-.0023,.0023],[.0023,-.0023],[-.0023,-.0023]]) assert.ok(!crossHit(x,y),'四个斜向缺口必须真实镂空');
  const guard = necklace.getObjectByName('lucrece-flat-pave-c-safety-guard');
  assert.ok(guard && guard.isMesh,'安全帽必须是独立宽扁实体');
  guard.geometry.computeBoundingBox();
  const guardSize=guard.geometry.boundingBox.getSize(new THREE.Vector3());
  assert.ok(guardSize.z < .001 && guardSize.y > .006,'安全帽薄厚比例');
  assert.ok(guard.userData.stoneCount >= 28,'上下双排微石');
  function guardHit(x,y) {
    const origin=guard.localToWorld(new THREE.Vector3(x,y,.004));
    crossRay.set(origin,new THREE.Vector3(0,0,-1));
    return crossRay.intersectObject(guard,false).length>0;
  }
  assert.ok(guardHit(.0044,.0027)&&guardHit(.0044,-.0027)&&guardHit(.009,0),'C形上下臂与右弧实体');
  assert.ok(!guardHit(.005,0),'C形嘴部真镂空');
  assert.ok(necklace.getObjectByName('lucrece-lobster-clasp-gate'),'背扣有实际闩门');
  assert.ok(necklace.getObjectByName('lucrece-lobster-clasp-trigger'),'背扣有实际触发杆');

  const positions = bust.geometry.attributes.position;
  const bustUv = bust.geometry.attributes.uv;
  let bustMeridianLength = 0, bustUvSamples = 0;
  for (let row = 0; row <= 32; row++) {
    const point = new THREE.Vector3().fromBufferAttribute(positions, row * 41);
    if (row) bustMeridianLength += point.distanceTo(new THREE.Vector3().fromBufferAttribute(positions, (row - 1) * 41));
    for (const column of [0, 10, 20, 30, 40]) {
      const i = row * 41 + column;
      assert(Math.abs(bustUv.getY(i) * .08 - bustMeridianLength) < 2e-8,
        '台座绒纹按真实前侧母线弧长展开，不随曲线参数拉伸');
      assert.equal(bustUv.getX(i), column / 40 * 5, '保留横向整数圈与闭合接缝相位');
      bustUvSamples++;
    }
  }
  const baselineRoot = process.env.CHRISTMAS_SUPPLEMENT_ROOT ||
    '/tmp/christmas-workspace-supplement/Christmas-Memorial-Atelier-1.5.6-workspace-supplement';
  const baselineFile = path.join(baselineRoot, 'src/lib/scene/props/LucreceNecklace.ts');
  const fingerprint = root => {
    const hash = crypto.createHash('sha256');
    root.traverse(object => {
      hash.update(JSON.stringify([object.name, object.position.toArray(), object.quaternion.toArray(), object.scale.toArray()]));
      if (!object.isMesh) return;
      for (const attribute of [object.geometry.attributes.position, object.geometry.attributes.normal,
        object.geometry.index, object.instanceMatrix]) if (attribute)
        hash.update(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));
    });
    return hash.digest('hex');
  };
  const resourceSummary = root => {
    const geometry = new Set(), material = new Set(), texture = new Set();
    let meshes = 0, transparentMeshes = 0, realtimeLights = 0, triangles = 0;
    root.traverse(object => {
      if (object.isLight) realtimeLights++;
      if (!object.isMesh) return;
      meshes++; geometry.add(object.geometry);
      triangles += (object.geometry.index?.count || object.geometry.attributes.position.count) / 3 * (object.count || 1);
      for (const m of Array.isArray(object.material) ? object.material : [object.material]) {
        material.add(m); if (m.transparent) transparentMeshes++;
        for (const value of Object.values(m)) if (value?.isTexture) texture.add(value);
      }
    });
    return { geometry: geometry.size, material: material.size, texture: texture.size,
      meshes, triangles, transparentMeshes, realtimeLights };
  };
  const resources = resourceSummary(display);
  let supplementGeometryUnchanged = false;
  if (fs.existsSync(baselineFile)) {
    const original = load(baselineFile).createLucreceNecklaceDisplay();
    assert.equal(fingerprint(display), fingerprint(original), '补充包50珠、石冠、爪、后扣与台座实体几何保持');
    assert.deepEqual(resources, resourceSummary(original), '补充包材质/贴图/几何/透明层/灯光预算保持');
    supplementGeometryUnchanged = true;
  }
  const index = bust.geometry.index;
  const triangles = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(positions,index.getX(i)); b.fromBufferAttribute(positions,index.getX(i+1)); c.fromBufferAttribute(positions,index.getX(i+2));
    const tri = new THREE.Triangle(a.clone(),b.clone(),c.clone()); triangles.push(tri);
    const centroid = tri.getMidpoint(new THREE.Vector3()), normal = tri.getNormal(new THREE.Vector3());
    if (i < 40 * 32 * 6) assert.ok(normal.dot(new THREE.Vector3(centroid.x,0,centroid.z)) > 0, '台座侧面外向');
    else assert.ok(normal.y * (centroid.y > .1 ? 1 : -1) > .99, '台座封盖外向');
  }
  const closest = new THREE.Vector3();
  function surfaceDistance(p) {
    let distance = Infinity;
    for (const tri of triangles) distance = Math.min(distance,tri.closestPointToPoint(p,closest).distanceTo(p));
    return distance;
  }
  let minContact = Infinity, maxContact = 0;
  for (const p of centers) {
    const distance = surfaceDistance(p);
    minContact = Math.min(minContact,distance); maxContact = Math.max(maxContact,distance);
    assert.ok(distance >= .00296 && distance < .0036, `珍珠未真实承托 ${distance}`);
  }
  for (const p of hardware.userData.extensionPoints.map(p=>new THREE.Vector3(...p))) {
    assert.ok(surfaceDistance(p) > .001, '后延长链不得穿入绒面');
    assert.ok(p.z < 0, '后链真实在背面');
  }
  let meshes = 0, trianglesCount = 0;
  display.traverse(o => {
    assert.ok(!o.isLight, '模型复用场景光源');
    if (!o.isMesh) return;
    meshes++;
    for (const attribute of Object.values(o.geometry.attributes)) {
      for (const value of attribute.array) assert.ok(Number.isFinite(value), '顶点/法线/UV必须有限');
    }
    trianglesCount += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1);
    if (o.isInstancedMesh) for (const value of o.instanceMatrix.array) assert.ok(Number.isFinite(value));
    assert.ok(!o.material.transparent && !(o.material.transmission > 0), '无透明排序或全屏折射pass');
  });
  assert.ok(meshes <= 12 && trianglesCount < 60000, `本轮近景授权预算 ${meshes} meshes / ${trianglesCount} triangles`);
  const stoneMesh=necklace.getObjectByName('lucrece-faceted-cz-stones');
  const stoneRecords=stoneMesh.userData.stones;
  const counts=Object.fromEntries(['globe-main','globe-fill','ring-top','ring-edge','cross','neck'].map(category=>[category,stoneRecords.filter(s=>s.category===category).length]));
  assert.equal(counts['globe-main'],77);assert.ok(counts['globe-fill']>=30);
  assert.equal(counts['ring-top'],48);assert.equal(counts['ring-edge'],56);
  assert.equal(counts.cross,17);assert.equal(counts.neck,3);
  const coverage=orb.userData.globeCrownFootprint/(4*Math.PI*orb.userData.globeRadius**2);
  assert.ok(coverage>.7 && coverage<.9,'球体大小主石与填石覆盖度');
  assert.equal(stoneMesh.geometry.attributes.color,undefined,'移除人为固定明暗色，切面由实际反射产生层次');
  assert.equal(stoneMesh.material.vertexColors,false);
  assert.equal(stoneMesh.material.color.getHexString(),'e5eaf1');
  assert.equal(stoneMesh.material.metalness,.85);assert.equal(stoneMesh.material.roughness,.05);
  assert.equal(stoneMesh.material.ior,2.15);assert.equal(stoneMesh.material.opacity,1);
  assert.equal(stoneMesh.material.transparent,false);assert.equal(stoneMesh.material.transmission,0);
  const facetNormals=stoneMesh.geometry.attributes.normal;
  const directions=new Set();
  for(let i=0;i<facetNormals.count;i++)directions.add([facetNormals.getX(i),facetNormals.getY(i),facetNormals.getZ(i)].map(x=>x.toFixed(4)).join(':'));
  assert.ok(directions.size>=20,'保留真实切面独立法线');
  const minimumGaps={};
  for(const category of ['globe','globe-main','ring-top','ring-edge','cross']){
    const records=stoneRecords.filter(s=>category==='globe'?s.category.startsWith(category):s.category===category);let gap=Infinity;
    for(let i=0;i<records.length;i++)for(let j=i+1;j<records.length;j++){
      const d=new THREE.Vector3(...records[i].point).distanceTo(new THREE.Vector3(...records[j].point));
      gap=Math.min(gap,d-records[i].radius-records[j].radius);
    }
    assert.ok(gap>0,`${category}相邻石冠不得重叠`);minimumGaps[category]=gap;
  }
  for(const stone of stoneRecords.filter(s=>s.category==='cross')){
    for(let i=0;i<12;i++){
      const a=i/12*Math.PI*2;
      assert.ok(crossHit(stone.point[0]+Math.cos(a)*stone.radius*.95,stone.point[1]-crossGeometry.position.y+Math.sin(a)*stone.radius*.95),'十字微石保留在真实四臂之内');
    }
  }
  let minimumEmbedding=Infinity,maximumRootPenetration=0,minimumRootPenetration=Infinity;
  const actualHardwareVertices=new Map();
  const rootKey=v=>v.toArray().map(x=>Math.round(x*1e6)).join(':');
  for(let i=0;i<hardware.geometry.attributes.position.count;i++){
    const v=new THREE.Vector3().fromBufferAttribute(hardware.geometry.attributes.position,i),key=rootKey(v);
    if(!actualHardwareVertices.has(key))actualHardwareVertices.set(key,[]);actualHardwareVertices.get(key).push(v);
  }
  let maximumRootVertexMismatch=0;
  for(const stone of stoneRecords){
    const p=new THREE.Vector3(...stone.point),bed=new THREE.Vector3(...stone.stoneBed),n=new THREE.Vector3(...stone.normal);
    const height=p.clone().sub(bed).dot(n);
    assert.ok(height>=0&&height<stone.radius*.5,'腰棱合理高于石床');
    const embedding=stone.pavilionDepth-height;minimumEmbedding=Math.min(minimumEmbedding,embedding);
    assert.ok(embedding>0,'亭部实际埋入金属石床');
    assert.equal(stone.claws.length,3);
    for(const claw of stone.claws){
      const root=new THREE.Vector3(...claw.root),top=new THREE.Vector3(...claw.top);
      assert.ok(root.distanceTo(top)>.00002,'微爪具有真实根至冠缘长度');
      let penetration;
      if(stone.category.startsWith('globe'))penetration=orb.userData.globeRadius-root.distanceTo(new THREE.Vector3(0,-.00415,0));
      else if(stone.category==='neck')penetration=.00067-Math.sqrt(root.x*root.x+root.z*root.z);
      else penetration=-root.clone().sub(bed).dot(n);
      maximumRootPenetration=Math.max(maximumRootPenetration,penetration);minimumRootPenetration=Math.min(minimumRootPenetration,penetration);
      assert.ok(penetration>.00003&&penetration<.000045,'微爪根部实体进入石床');
      assert.equal(claw.rootVertices.length,3);
      for(const vertex of claw.rootVertices){
        const actual=hardware.worldToLocal(stoneMesh.localToWorld(new THREE.Vector3(...vertex)));
        const cell=actual.toArray().map(x=>Math.round(x*1e6));let mismatch=Infinity;
        for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
          const vertices=actualHardwareVertices.get([cell[0]+x,cell[1]+y,cell[2]+z].join(':'))||[];
          for(const candidate of vertices)mismatch=Math.min(mismatch,candidate.distanceTo(actual));
        }
        maximumRootVertexMismatch=Math.max(maximumRootVertexMismatch,mismatch);
        assert.ok(mismatch<1e-8,'微爪根面记录必须匹配实际合批顶点');
      }
    }
  }
  const clone = necklace.clone(true);
  assert.equal(clone.getObjectByName('lucrece-velvet-bust'), undefined, '详情独立取出项链');
  const original = necklace.matrix.toArray();
  for (let i = 0; i < 8; i++) { clone.rotation.set(.2,i*Math.PI/4,0); clone.updateMatrixWorld(true); }
  assert.deepEqual(necklace.matrix.toArray(),original,'360详情不改变柜内源模型');
  const lengthAudit = necklace.userData.chainAudit;
  const trackedLength = lengthAudit.pearlStrands + lengthAudit.backChain + lengthAudit.extensionLength + lengthAudit.pinLength;
  assert.ok(Math.abs(trackedLength - .44) < .016, `主要链段应接近44cm：${trackedLength}`);
  console.log(JSON.stringify({ result:'PASS', meshes, triangles:trianglesCount, pearlSpacing:[minSpacing,maxSpacing], pearlToVelvet:[minContact,maxContact], orb:orbSize.toArray(), guardThickness:guardSize.z,guardStoneCount:guard.userData.stoneCount,trackedLength,
    stones:counts,globeCrownCoverage:coverage,minimumGaps,minimumEmbedding,rootPenetration:[minimumRootPenetration,maximumRootPenetration],maximumRootVertexMismatch,visibleNeckGap,officialPendantHeight:LUCRECE_SPEC.orbHeight,modeledBodyHeight:orbSize.y,
    bustMeridianLength,bustUvSamples,supplementGeometryUnchanged,resources },null,2));
})().catch(error => { console.error(error); process.exitCode=1; });
