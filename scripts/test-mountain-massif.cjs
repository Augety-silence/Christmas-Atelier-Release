const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const crypto=require('node:crypto');
const {createSceneLoader}=require('./scene-test-loader.cjs');
(async()=>{
  const {load,THREE}=await createSceneLoader(),world=load('src/lib/scene/landscape.ts').createLandscape();
  const sourcePath='src/lib/scene/exterior/MountainMassif.ts',source=fs.readFileSync(sourcePath,'utf8');
  assert(source.includes('[27, 23.4, 29]'),'仅连续拓宽中层主峰0.4米');
  assert(!fs.readFileSync('src/lib/scene/landscape.ts','utf8').includes('refineMountainMassif'),'候选尚未挂生产');
  const sourceSha=crypto.createHash('sha256').update(source).digest('hex');
  const candidate=load(sourcePath),negativeExports={},noise=await import('three/examples/jsm/math/ImprovedNoise.js');
  vm.runInNewContext(ts.transpileModule(source.replace('[27, 23.4, 29]','[27, 23, 29]'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
    {exports:negativeExports,require:name=>name==='three'?THREE:noise});
  const hash=array=>crypto.createHash('sha256').update(Buffer.from(array.buffer,array.byteOffset,array.byteLength)).digest('hex');
  const original=world.root.getObjectByName('winter-layered-mountain-ridges');
  assert.equal(original.children.length,3);
  const maxStep=(p,row)=>{
    let maximum=0,witness=null;for(let col=1;col<101;col++){
      const a=row*101+col-1,b=a+1,step=Math.abs(p.getY(b)-p.getY(a));
      if(step>maximum){maximum=step;witness={row,col,x:[p.getX(a),p.getX(b)],y:[p.getY(a),p.getY(b)]};}}
    return{maximum,witness};};
  const summary=array=>{const sorted=[...array].sort((a,b)=>a-b);return{min:sorted[0],max:sorted.at(-1),mean:array.reduce((s,x)=>s+x,0)/array.length};};
  const descriptors=[],geometries=[];let totalTriangles=0;
  for(let layer=0;layer<3;layer++){
    const mesh=original.children[layer],base=mesh.geometry,geometry=base.clone(),before=base.clone();
    const baseXZ=Array.from(base.attributes.position.array).filter((_,i)=>i%3!==1);
    const baseUvHash=hash(base.attributes.uv.array),baseIndexHash=hash(base.index.array);
    negativeExports.refineMountainMassif(before,layer);candidate.refineMountainMassif(geometry,layer);
    const p=geometry.attributes.position,n=geometry.attributes.normal,color=geometry.attributes.color,bp=before.attributes.position;
    assert.equal(p.count,2626);assert.equal(geometry.index.count,15000);totalTriangles+=geometry.index.count/3;
    assert.deepEqual(Array.from(p.array).filter((_,i)=>i%3!==1),baseXZ,'全部XZ及拓扑保持');
    assert.equal(hash(geometry.attributes.uv.array),baseUvHash,'原UV逐字节保持');assert.equal(hash(geometry.index.array),baseIndexHash,'原index逐字节保持');
    assert(!mesh.material.map&&!mesh.material.bumpMap&&!mesh.material.roughnessMap,'复用原无贴图顶点色山材质');
    assert.equal(mesh.material.vertexColors,true);assert.equal(mesh.material.transparent,false);assert.equal(mesh.material.roughness,1);
    const heights=[],deltas=[],normalAngles=[],colorDeltas=[];let changed=0,normalError=0,minArea=Infinity;
    for(let i=0;i<p.count;i++){
      const point=new THREE.Vector3().fromBufferAttribute(p,i),normal=new THREE.Vector3().fromBufferAttribute(n,i);
      assert([...point.toArray(),...normal.toArray(),color.getX(i),color.getY(i),color.getZ(i)].every(Number.isFinite));
      normalError=Math.max(normalError,Math.abs(normal.length()-1));assert(normalError<1e-5);assert(normal.y>0,'原高度场没有翻转法线');
      heights.push(point.y);const delta=point.y-bp.getY(i);deltas.push(delta);if(delta!==0)changed++;
      assert(delta>=0,'加宽解析主峰只缓和坡度，不削平原峰');
      const oldNormal=new THREE.Vector3().fromBufferAttribute(before.attributes.normal,i);
      normalAngles.push(THREE.MathUtils.radToDeg(oldNormal.angleTo(normal)));
      colorDeltas.push(Math.max(Math.abs(color.getX(i)-before.attributes.color.getX(i)),Math.abs(color.getY(i)-before.attributes.color.getY(i)),Math.abs(color.getZ(i)-before.attributes.color.getZ(i))));
      if(i<101||i>=25*101)assert.equal(point.y,-2,'两端山体基底不变');
    }
    for(let i=0;i<geometry.index.count;i+=3){
      const q=[0,1,2].map(j=>new THREE.Vector3().fromBufferAttribute(p,geometry.index.getX(i+j)));
      const area=q[1].clone().sub(q[0]).cross(q[2].clone().sub(q[0])).length()/2;assert(area>0);minArea=Math.min(minArea,area);
    }
    const crest=maxStep(p,12),oldCrest=maxStep(bp,12),all=Array.from({length:26},(_,row)=>maxStep(p,row));
    const allMaximum=Math.max(...all.map(x=>x.maximum)),oldAll=Math.max(...Array.from({length:26},(_,row)=>maxStep(bp,row).maximum));
    assert(crest.maximum<2.4&&allMaximum<2.4,'全部三层及全部26行相邻X步差严格小于2.4米');
    const crestHeights=Array.from({length:101},(_,col)=>p.getY(12*101+col));
    const secondDifference=attr=>Math.max(...Array.from({length:99},(_,i)=>{
      const a=12*101+i;return Math.abs(attr.getY(a)-2*attr.getY(a+1)+attr.getY(a+2));}));
    const second=secondDifference(p),oldSecond=secondDifference(bp);let maxDeltaGradient=0;
    for(let i=0;i<p.count;i++)for(const j of [i+1,i+101])if(j<p.count&&(j===i+101||Math.floor(j/101)===Math.floor(i/101))){
      const length=Math.hypot(p.getX(i)-p.getX(j),p.getZ(i)-p.getZ(j));
      maxDeltaGradient=Math.max(maxDeltaGradient,Math.abs(deltas[i]-deltas[j])/length);
    }
    const plateauPairs=crestHeights.slice(1).filter((y,i)=>y===crestHeights[i]).length;assert.equal(plateauPairs,0,'山脊无机械截高的水平平台');
    const localPeaks=crestHeights.map((y,i)=>({x:p.getX(12*101+i),y,i})).filter(q=>q.i>0&&q.i<100&&q.y>crestHeights[q.i-1]&&q.y>=crestHeights[q.i+1]);
    assert(localPeaks.length>=3,'保留独立宽峰和自然侧脊');
    if(layer!==1){for(const key of ['position','normal','color'])assert.equal(hash(geometry.attributes[key].array),hash(before.attributes[key].array),'近远两层候选逐字节不变');assert.equal(changed,0);}
    else{assert(oldCrest.maximum>2.4&&oldAll>2.4,'原中层2.41679/2.42447真实负例保留');
      assert(Math.max(...deltas)<.3,'加宽幅度保持局部且不大幅抬山');
      assert(maxDeltaGradient<.1,'局部位移变化小于每米10厘米，避免单点削平');
      assert(second<oldSecond,'真实crest二阶高度差降低，保留连续宽峰而不加剧折角');}
    geometry.computeBoundingBox();geometry.computeBoundingSphere();
    const worldBox=geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
    assert(worldBox.max.z<-23,'全部候选山体仍位于人物北界之外');
    const maxHeight=Math.max(...heights),oldMax=Math.max(...Array.from({length:bp.count},(_,i)=>bp.getY(i)));
    descriptors.push({layer,name:mesh.name,vertices:p.count,triangles:geometry.index.count/3,oldCrest,crest,oldAllRowsMaximum:oldAll,allRowsMaximum:allMaximum,
      maxHeight,oldMaxHeight:oldMax,heightDelta:summary(deltas),changedVertices:changed,normalError,normalAngleDelta:summary(normalAngles),colorDelta:summary(colorDeltas),
      plateauPairs,localPeaks,crestSecondDifference:second,oldCrestSecondDifference:oldSecond,maxDeltaGradient,
      minimumTriangleArea:minArea,worldBounds:{min:worldBox.min.toArray(),max:worldBox.max.toArray()},
      uvHash:baseUvHash,indexHash:baseIndexHash,positionHash:hash(p.array),normalHash:hash(n.array),colorHash:hash(color.array)});
    geometries.push({layer,min:Math.min(...heights),max:maxHeight,maxCrestStep:crest.maximum,maxAllRowsStep:allMaximum,normalError,
      sourceSha256:sourceSha,parameters:{width:220,height:50,widthSegments:100,heightSegments:25},
      position:Array.from(p.array),normal:Array.from(n.array),color:Array.from(color.array),uv:Array.from(geometry.attributes.uv.array),index:Array.from(geometry.index.array)});
  }
  assert.equal(totalTriangles,15000);assert(descriptors[1].maxHeight>descriptors[0].maxHeight+3&&descriptors[2].maxHeight>descriptors[1].maxHeight+3,'原三层宏观高度分离保持');
  const exportedPath='/tmp/aime-agent-shared-dir/atelier-massif-geometries.json';fs.mkdirSync('/tmp/aime-agent-shared-dir',{recursive:true});
  const exported=JSON.stringify(geometries);fs.writeFileSync(exportedPath,exported);
  const roundTrip=JSON.parse(fs.readFileSync(exportedPath,'utf8'));
  for(let layer=0;layer<3;layer++)for(const key of ['position','normal','color','uv'])assert.equal(hash(new Float32Array(roundTrip[layer][key])),hash(new Float32Array(geometries[layer][key])),'完整浮点导出逐字节往返');
  for(let layer=0;layer<3;layer++)assert.equal(hash(new Uint16Array(roundTrip[layer].index)),hash(new Uint16Array(geometries[layer].index)),
    '全部15000索引完整Uint16导出逐字节往返');
  const exportSha=crypto.createHash('sha256').update(exported).digest('hex');
  const report={ok:true,candidateOnly:true,productionMounted:false,visualProbeBuild:'engine-C8BN7Q4I',
    change:{layer:1,peakCenter:27,height:29,oldWidth:23,newWidth:23.4,method:'只连续拓宽解析峰函数，峰位与峰高不变，不截高或钳制相邻点'},
    layers:descriptors,budget:{meshes:3,vertices:7878,triangles:totalTriangles,addedVertices:0,addedTriangles:0,addedTextures:0,addedMaterials:0,addedDraws:0,
      comparison:'相同可见性下替换原三层几何；若从隐藏变为显示仍需原3次绘制，此候选不改变可见性'},
    preserved:{topology:true,uv:true,index:true,nearAndFarLayersBytewise:true,groundBase:true,northernWalkBoundary:true},
    sourceSha256:sourceSha,export:{path:exportedPath,bytes:Buffer.byteLength(exported),sha256:exportSha,completeAttributes:['position','normal','color','uv','index'],roundTripBytewise:true},
    browser:false,gpuVisualVerified:false};
  fs.writeFileSync('docs/exploration/mountain-massif-qa.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
