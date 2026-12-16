const assert=require('node:assert/strict');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {createSceneLoader}=require('./scene-test-loader.cjs');
(async()=>{
  const {load,THREE}=await createSceneLoader();
  const {createEntryAccessories}=load('src/lib/scene/props/EntryAccessories.ts');
  const rack=createEntryAccessories(new THREE.MeshStandardMaterial(),new THREE.MeshStandardMaterial());
  const items=rack.children.filter(o=>o.userData.accessory);
  assert.equal(items.length,5,'五件用户指定冬日配饰');
  assert.equal(rack.userData.newLights,0);
  const bounds=items.map(o=>new THREE.Box3().setFromObject(o));
  for(let i=0;i<bounds.length;i++) {
    assert(bounds[i].min.x>1.25&&bounds[i].max.x<4,'玄关物件远离中央门口与右墙');
    assert(bounds[i].max.z<5.405,'全部衣物保持墙前净空');
    for(let j=i+1;j<bounds.length;j++)assert(!bounds[i].intersectsBox(bounds[j]),'相邻物件包围盒不互穿');
  }
  const textures=new Set(),geometries=new Set(),materials=new Set();let meshes=0,triangles=0,transparentMeshes=0;
  rack.traverse(o=>{if(o.isLight)throw new Error('不得新增灯');if(o.isMesh){meshes++;
    geometries.add(o.geometry);
    triangles+=(o.geometry.index?.count??o.geometry.getAttribute('position').count)/3;
    for(const m of Array.isArray(o.material)?o.material:[o.material]){materials.add(m);if(m.transparent)transparentMeshes++;
      for(const v of Object.values(m))if(v?.isTexture)textures.add(v);}
    const p=o.geometry.getAttribute('position');for(let i=0;i<p.count;i++)assert(Number.isFinite(p.getX(i))&&Number.isFinite(p.getY(i))&&Number.isFinite(p.getZ(i)));}
  });
  for(const item of items.slice(0,3)) {
    const contact=item.localToWorld(new THREE.Vector3(...item.userData.hookContactLocal));
    const target=rack.localToWorld(new THREE.Vector3(item.position.x,-.041,0));
    assert(contact.distanceTo(target)<.000001,'完整世界矩阵下挂带穿过同一钩端');
    const band=item.getObjectByName('crown-internal-hanging-loop');
    const positions=band.geometry.getAttribute('position');let distance=Infinity;
    for(let i=0;i<positions.count;i++){const p=band.localToWorld(new THREE.Vector3().fromBufferAttribute(positions,i));distance=Math.min(distance,p.distanceTo(target));}
    assert(distance<.018,'挂带围住钩端截面，不悬空');
  }
  for(const item of items.slice(3)) {
    const body=item.getObjectByName('continuous-draped-wool-two-ends'),p=body.geometry.getAttribute('position');let distance=Infinity;
    for(let i=0;i<p.count;i++){const w=body.localToWorld(new THREE.Vector3().fromBufferAttribute(p,i));
      const d=Math.hypot(Math.hypot(w.x-item.userData.hookX,w.y-2.06)-.045,w.z-5.24);distance=Math.min(distance,d);}
    assert(distance>=.014,'围巾连续上折面绕过金属钩，至少2mm净空');
  }
  const shell=items[0].getObjectByName('soft-open-crown-with-3mm-cloth');assert(shell);
  const hatUV=shell.geometry.getAttribute('uv');let maxU=0;for(let i=0;i<hatUV.count;i++)maxU=Math.max(maxU,hatUV.getX(i));assert(maxU>8&&maxU<11,'24cm成人帽冠按真实周长重复8cm纤维');
  assert(items[1].getObjectByName('curved-fabric-bill-with-thickness'));
  const jacquard=items[4].getObjectByName('continuous-draped-wool-two-ends').material;
  assert(jacquard.bumpMap.repeat.y>20&&jacquard.bumpMap.repeat.x>2,'黑白图案与微纹分开贴图尺度');
  assert.equal(jacquard.map.repeat.y,1,'黑白完整图案不跟随纤维repeat');
  assert(items[1].getObjectByName('white-interlocked-ny-embroidery'));
  assert(items[2].getObjectByName('small-side-metal-tab'));
  const beretShell=items[2].getObjectByName('soft-open-crown-with-3mm-cloth');beretShell.geometry.computeBoundingBox();
  assert(beretShell.geometry.boundingBox.max.y<=.16,'贝雷软帽冠低而平，避免鼓高厨师帽轮廓');
  const ny=items[1].getObjectByName('white-interlocked-ny-embroidery');ny.geometry.computeBoundingBox();
  const nySize=ny.geometry.boundingBox.getSize(new THREE.Vector3());assert(nySize.x/nySize.y>.85&&nySize.x/nySize.y<1.25,'NY贴片接近参考照片中方形刺绣比例');
  for(const item of items.slice(3))assert(item.getObjectByName('continuous-draped-wool-two-ends'));
  for(const item of items) {
    assert.equal(item.userData.inspectable,true,'五件都允许拿起观察');
    assert.equal(item.userData.inspectFullRotation,true,'支持完整360度观察');
    assert.equal(item.userData.shellClosed,true,'帽壳和围巾均封闭厚边');
    assert(item.userData.inspectName,'详情有实物名称');
  }
  for(const item of items.slice(0,3)) {
    assert(item.getObjectByName('crown-inner-soft-lining'),'帽内衬有独立暗色织物');
    assert(item.getObjectByName('crown-internal-sweatband'),'内缘有汗带');
    assert(item.userData.crownWidth>=.24&&item.userData.crownWidth<.27,'成人帽宽合理');
  }
  // 以实际顶点焊接统计薄壳边，不把DoubleSide或标志位当作闭合证据。
  function closedShell(objects,label) {
    const edges=new Map();
    for(const o of objects) {
      const p=o.geometry.getAttribute('position'),idx=o.geometry.index;
      const key=i=>[p.getX(i),p.getY(i),p.getZ(i)].map(x=>Math.round(x*1e6)).join(',');
      const vertex=i=>idx?idx.getX(i):i;
      for(let i=0;i<(idx?.count??p.count);i+=3) {
        const ids=[key(vertex(i)),key(vertex(i+1)),key(vertex(i+2))];
        if(new Set(ids).size<3)continue;
        for(let j=0;j<3;j++){const edge=[ids[j],ids[(j+1)%3]].sort().join('|');edges.set(edge,(edges.get(edge)||0)+1);}
      }
    }
    assert([...edges.values()].every(n=>n===2),`${label}真实薄壳无开放边界`);
  }
  for(const item of items.slice(0,3))closedShell([item.getObjectByName('soft-open-crown-with-3mm-cloth'),item.getObjectByName('crown-inner-soft-lining')],'帽冠');
  for(const item of items.slice(1,3))closedShell([item.getObjectByName('curved-fabric-bill-with-thickness')],'帽檐');
  for(const item of items.slice(1,3)) {
    const p=item.getObjectByName('curved-fabric-bill-with-thickness').geometry.getAttribute('position');
    for(const endpoint of [0,40])for(let row=1;row<=16;row++) {
      const a=new THREE.Vector3().fromBufferAttribute(p,endpoint),b=new THREE.Vector3().fromBufferAttribute(p,row*41+endpoint);
      assert(a.distanceTo(b)<1e-7,'帽檐两侧完整收敛根点，不能产生直角垂片');
    }
  }
  for(const item of items.slice(3))closedShell([item.getObjectByName('continuous-draped-wool-two-ends')],'围巾');
  for(const item of items.slice(3)) {
    const body=item.getObjectByName('continuous-draped-wool-two-ends');
    assert.equal(body.material.side,THREE.FrontSide,'闭合围巾外法线绘制，避免双面薄壳重复覆盖');
    assert.equal(body.material.transparent,false,'不依赖透明排序绘制不透明羊毛');
    assert.equal(body.material.depthWrite,true,'不透明围巾写入深度');
    const p=body.geometry.getAttribute('position'),n=body.geometry.getAttribute('normal');
    const sheetCount=19*81;
    for(const row of [0,20,40,60,80]) {
      const i=row*19+9;
      const front=new THREE.Vector3().fromBufferAttribute(p,i),back=new THREE.Vector3().fromBufferAttribute(p,sheetCount+i);
      const normal=new THREE.Vector3().fromBufferAttribute(n,i);
      assert(Math.abs(front.distanceTo(back)-.0034)<1e-7,'整条薄壳均有3.4mm实体厚度');
      assert(front.clone().sub(back).dot(normal)>.0033,'厚度沿布面法线，折返顶端不共面');
      assert(normal.dot(new THREE.Vector3().fromBufferAttribute(n,sheetCount+i))<-.95,'两侧外法线相反');
    }
    assert(n.getY(40*19+9)>.95,'U形顶端的外法线向上，不再沿Z挤成共面两张面');
    const edges=new Map(),idx=body.geometry.index;
    const key=i=>[p.getX(i),p.getY(i),p.getZ(i)].map(x=>Math.round(x*1e6)).join(',');
    for(let i=0;i<idx.count;i+=3) {
      const ids=[key(idx.getX(i)),key(idx.getX(i+1)),key(idx.getX(i+2))];
      if(new Set(ids).size<3)continue;
      for(let j=0;j<3;j++) {
        const a=ids[j],b=ids[(j+1)%3],edge=[a,b].sort().join('|');
        const counts=edges.get(edge)||[0,0];counts[a<b?0:1]++;edges.set(edge,counts);
      }
    }
    assert([...edges.values()].every(counts=>counts[0]===1&&counts[1]===1),'围巾闭壳所有公共边方向相反，360度外表面连续');
    for(const attribute of ['position','normal','uv','color']) {
      const values=body.geometry.getAttribute(attribute).array;
      assert([...values].every(Number.isFinite),`围巾${attribute}不含NaN或Infinity`);
    }
  }
  let continuousScarfEdges=0;
  for(const item of items.slice(3)) {
    const body=item.getObjectByName('continuous-draped-wool-two-ends');
    const p=body.geometry.attributes.position,uv=body.geometry.attributes.uv,color=body.geometry.attributes.color;
    const key=i=>[p.getX(i),p.getY(i),p.getZ(i)].map(value=>value.toFixed(6)).join(',');
    const reference=new Map();
    for(let i=0;i<19*81*2;i++)reference.set(key(i),[uv.getX(i),uv.getY(i),color.getX(i),color.getY(i),color.getZ(i)]);
    for(let i=19*81*2;i<p.count;i++) {
      const face=reference.get(key(i));if(!face)continue;
      const edge=[uv.getX(i),uv.getY(i),color.getX(i),color.getY(i),color.getZ(i)];
      assert(edge.every((value,axis)=>Math.abs(value-face[axis])<1e-6),
        `${item.name}封边与布面同一物理位置保持相同图案UV和配色，不能在厚度上重铺整条围巾`);
      continuousScarfEdges++;
    }
  }
  assert(continuousScarfEdges>500,'检查两条实际围巾的侧边和端边，而非单个标签');
  closedShell([items[1].getObjectByName('mlb-authentic-curved-bill-label'),items[1].getObjectByName('mlb-bill-label-thin-backing')],'MLB贴标');
  assert(items[1].userData.crownHeight<.15,'棒球帽冠低于15cm');
  const baseballShell=items[1].getObjectByName('soft-open-crown-with-3mm-cloth');
  assert(baseballShell.material.roughness>=.95&&baseballShell.material.specularIntensity<=.4,'棉帽保持粗糙散射，避免塑料高光');
  const rear=baseballShell.geometry.getAttribute('position');
  for(let j=1;j<=26;j++)assert(rear.getY(j*65+32)<=rear.getY((j-1)*65+32),'后开口中心曲面单调，不允许底排回折');
  assert(rear.getY(26*65+32)>.04&&rear.getY(26*65+32)<.05,'后调节开口仍约4.5cm');
  assert(items[1].userData.billLength>=.07&&items[1].userData.billLength<=.10,'棒球帽檐前伸7至10cm');
  assert(items[1].getObjectByName('rear-adjustment-fabric-strap'));
  assert(items[1].getObjectByName('rear-adjustment-metal-buckle'));
  assert(items[1].getObjectByName('six-embroidered-ventilation-eyelets'));
  const fs=require('node:fs');
  for(const name of ['ny-reference-embroidery.png','bird-reference-embroidery.png','yankees-reference-embroidery.png','black-white-reference-jacquard.jpg','wine-cotton-reference-relief.png','mlb-reference-bill-label.jpg'])
    assert(fs.statSync(`src/assets/accessories/${name}`).size>1000,'引用用户实物纹理且有实际像素');
  const baselineRoot=process.env.CHRISTMAS_SUPPLEMENT_ROOT||
    '/tmp/christmas-workspace-supplement/Christmas-Memorial-Atelier-1.5.6-workspace-supplement';
  const baselineFile=path.join(baselineRoot,'src/lib/scene/props/EntryAccessories.ts');
  const fingerprint=(root,allowScarfRestshape=false)=>{
    const hash=createHash('sha256');
    root.traverse(object=>{
      hash.update(JSON.stringify([object.name,object.position.toArray(),object.quaternion.toArray(),object.scale.toArray(),object.castShadow,object.receiveShadow]));
      if(!object.isMesh)return;
      let scarf=false;
      for(let parent=object;parent;parent=parent.parent)
        if(parent.name==='entry-pastel-scarf'||parent.name==='entry-black-white-scarf')scarf=true;
      const attributes=allowScarfRestshape&&scarf ? [object.geometry.index,object.instanceMatrix] :
        [object.geometry.attributes.position,object.geometry.attributes.normal,object.geometry.index,object.instanceMatrix];
      for(const attribute of attributes)
        if(attribute)hash.update(Buffer.from(attribute.array.buffer,attribute.array.byteOffset,attribute.array.byteLength));
    });return hash.digest('hex');
  };
  let supplementUnchangedOutsideScarfRestshape=false;
  if(fs.existsSync(baselineFile)) {
    const original=load(baselineFile).createEntryAccessories(new THREE.MeshStandardMaterial(),new THREE.MeshStandardMaterial());
    assert.equal(fingerprint(rack,true),fingerprint(original,true),
      '除授权围巾静态形态的顶点/法线外，补充包全部索引/姿态/阴影、帽冠/帽檐/钩挂实体保持');
    for(const name of ['entry-pastel-scarf','entry-black-white-scarf']) {
      const body=rack.getObjectByName(name).getObjectByName('continuous-draped-wool-two-ends');
      const oldBody=original.getObjectByName(name).getObjectByName('continuous-draped-wool-two-ends');
      for(const name of ['uv','color']) {
        const attribute=body.geometry.attributes[name],oldAttribute=oldBody.geometry.attributes[name];
        assert.deepEqual(attribute.array.slice(0,19*81*2*attribute.itemSize),
          oldAttribute.array.slice(0,19*81*2*oldAttribute.itemSize),'围巾两层布面图案UV与配色保持补充包');
      }
    }
    const oldGeometry=new Set(),oldMaterial=new Set(),oldTexture=new Set();let oldMeshes=0,oldTriangles=0,oldTransparent=0;
    original.traverse(o=>{if(!o.isMesh)return;oldMeshes++;oldGeometry.add(o.geometry);
      oldTriangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;
      for(const m of Array.isArray(o.material)?o.material:[o.material]){oldMaterial.add(m);if(m.transparent)oldTransparent++;
        for(const value of Object.values(m))if(value?.isTexture)oldTexture.add(value);}});
    assert.deepEqual([meshes,triangles,geometries.size,materials.size,textures.size,transparentMeshes],
      [oldMeshes,oldTriangles,oldGeometry.size,oldMaterial.size,oldTexture.size,oldTransparent],
      '相对补充包不增加几何/材质/贴图/透明层预算');
    supplementUnchangedOutsideScarfRestshape=true;
  }
  assert(items[1].getObjectByName('white-interlocked-ny-embroidery').material.map.name.includes('user-reference'),'NY来自实物图，不是程序折线');
  const mlbLabel=items[1].getObjectByName('mlb-authentic-curved-bill-label');
  assert(mlbLabel.material.map.name.includes('mlb-user-reference'),'帽檐MLB贴标直接来自用户照片');
  assert.equal(items[1].userData.billLabelThickness,.00045,'贴标为0.45mm薄层');
  assert(items[1].getObjectByName('bill-concentric-stitched-rows'),'保留原帽檐缝线');
  assert(meshes<=39&&triangles<90000&&textures.size<=11,'精细内衬、实物棉纹及独立小标预算受控');
  console.log(JSON.stringify({ok:true,items:items.length,meshes,triangles,textures:textures.size,
    geometries:geometries.size,materials:materials.size,transparentMeshes,
    continuousScarfEdges,supplementUnchangedOutsideScarfRestshape,bounds:bounds.map(b=>[b.min.toArray(),b.max.toArray()])},null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});
