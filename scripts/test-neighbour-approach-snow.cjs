const fs=require('node:fs');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {createSceneLoader}=require('./scene-test-loader.cjs');
(async()=>{
  const {load,THREE}=await createSceneLoader(),world=load('src/lib/scene/landscape.ts').createLandscape();
  const trail=world.root.getObjectByName('neighbour-snow-footpath'),main=world.root.getObjectByName('exploration-two-bank-walking-trails');
  const material=trail.material,p=trail.geometry.attributes.position;
  const hash=a=>crypto.createHash('sha256').update(Buffer.from(a.buffer,a.byteOffset,a.byteLength)).digest('hex');
  const snapshot=()=>({near:Object.fromEntries(Object.entries(trail.geometry.attributes).filter(([k])=>k!=='neighbourApproachGrounding').map(([k,a])=>[k,hash(a.array)])),
    index:hash(trail.geometry.index.array),main:Object.fromEntries(Object.entries(main.geometry.attributes).map(([k,a])=>[k,hash(a.array)])),
    mainIndex:hash(main.geometry.index.array),walk:JSON.stringify(world.walkObstacles),boxes:JSON.stringify(load('src/lib/scene/CameraCollision.ts').cameraObstacleBoxes(world.root).map(b=>[...b.min.toArray(),...b.max.toArray()]))});
  const before=snapshot(),map=material.map,bump=material.bumpMap,rough=material.roughnessMap;
  const oldHook=material.onBeforeCompile,oldKey=material.customProgramCacheKey.call(material);
  let calls=0,rendererSeen;
  material.onBeforeCompile=function(shader,renderer){assert.equal(this,material);calls++;rendererSeen=renderer;oldHook.call(this,shader,renderer);};
  const shader=()=>({uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader});
  const renderer={},oldShader=shader();material.onBeforeCompile.call(material,oldShader,renderer);
  const {applyNeighbourApproachSnow}=load('src/lib/scene/exterior/NeighbourApproachSnow.ts');
  const state=applyNeighbourApproachSnow(trail,main),attribute=trail.geometry.getAttribute('neighbourApproachGrounding');
  const candidateShader=shader();material.onBeforeCompile.call(material,candidateShader,renderer);
  assert.equal(calls,2);assert.equal(rendererSeen,renderer);
  assert.equal(applyNeighbourApproachSnow(trail,main),state,'重复调用保持同一状态与hook');
  assert.equal(attribute.count,130);assert.equal(attribute.itemSize,3);assert.equal(attribute.array.byteLength,1560);
  for(let i=0;i<attribute.count;i++){assert(attribute.getX(i)>=0&&attribute.getX(i)<=state.join);
    assert(Math.abs(attribute.getY(i))<=2&&attribute.getZ(i)>=.1&&attribute.getZ(i)<=1);}
  assert.deepEqual(snapshot(),before,'候选不得改变position/normal/UV/index/原cross/主路/人物或相机碰撞');
  assert.equal(material.map,map);assert.equal(material.bumpMap,bump);assert.equal(material.roughnessMap,rough);
  assert.equal(material.transparent,false);assert.equal(material.customProgramCacheKey.call(material),oldKey+':neighbour-approach-snow-v1');
  const unique=(text,token)=>assert.equal(text.split(token).length-1,1,token+'必须只注入一次');
  unique(candidateShader.vertexShader,'attribute vec3 neighbourApproachGrounding;');
  unique(candidateShader.fragmentShader,'uniform float neighbourApproachEnabled;');
  unique(candidateShader.fragmentShader,'float neighbourMainCompaction = smoothstep');
  assert(candidateShader.fragmentShader.includes('vLandscapeMicroUv')&&candidateShader.fragmentShader.includes('neighbourWorldMapUv'));
  assert(candidateShader.fragmentShader.includes('neighbourFront > 0.0')&&candidateShader.fragmentShader.includes('neighbourApproachEnabled, 0.0, 1.0'));
  assert.equal((candidateShader.fragmentShader.match(/texture2D\(/g)||[]).length,(oldShader.fragmentShader.match(/texture2D\(/g)||[]).length,'复用原世界雪色采样，不加texture2D');
  assert.equal(candidateShader.uniforms.neighbourApproachEnabled,state.enabled);
  assert.equal(candidateShader.uniforms.neighbourApproachCenterColor.value,material.color);
  const smooth=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t);};
  const mix=(a,b,t)=>a*(1-t)+b*t;
  const noise=(x,z)=>.015*Math.sin(x*2.3+z*1.7)*Math.sin(z*3.1-x*.9);
  const C=(across,width,x,z)=>smooth(.02,.14,width-Math.abs(across)+noise(x,z));
  const vertex=(a,i)=>new THREE.Vector3().fromBufferAttribute(a,i);
  const bary=(x,z,q)=>{const[a,b,c]=q,d=(b.z-c.z)*(a.x-c.x)+(c.x-b.x)*(a.z-c.z);
    const u=((b.z-c.z)*(x-c.x)+(c.x-b.x)*(z-c.z))/d,v=((c.z-a.z)*(x-c.x)+(a.x-c.x)*(z-c.z))/d;return[u,v,1-u-v];};
  const mainTriangles=[];for(let offset=3072;offset<main.geometry.index.count;offset+=3){
    const ids=[0,1,2].map(j=>main.geometry.index.getX(offset+j));mainTriangles.push({id:offset/3,ids,q:ids.map(i=>vertex(main.geometry.attributes.position,i))});}
  const realMain=(q)=>{const triangle=mainTriangles.find(t=>bary(q.x,q.z,t.q).every(w=>w>=-1e-7&&w<=1+1e-7));if(!triangle)return null;
    const w=bary(q.x,q.z,triangle.q),cross=main.geometry.attributes.snowTrailCross;
    const across=w.reduce((s,k,i)=>s+k*cross.getX(triangle.ids[i]),0),width=w.reduce((s,k,i)=>s+k*cross.getY(triangle.ids[i]),0);
    return{triangle:triangle.id,across,width,C:C(across,width,q.x,q.z)};};
  const interpolate=(ids,w,component)=>w.reduce((s,k,i)=>s+k*attribute.getComponent(ids[i],component),0);
  const legacyShade=(oldC,oldCenter,snow,oldRough,snowRough,snowBump)=>({C:oldC,color:oldCenter.map((x,i)=>mix(snow[i],x,oldC)),rough:mix(snowRough,oldRough,oldC),bump:snowBump*(1-oldC)});
  const shade=(s,across,width,oldC,oldCenter,worldTex,snowColor,oldRough,snowRough,snowBump,enabled,x,z,
    mainCore=candidateShader.uniforms.neighbourApproachMainCoreColor.value.toArray())=>{
    const front=Math.min(1,Math.max(0,enabled))*(1-smooth(state.join-2,state.join,s)),entry=smooth(0,.75,s);
    const mainC=C(across,width,x,z);let compact=oldC,center=oldCenter,centerRough=oldRough;
    if(front>0){compact=mix(oldC,mix(mainC,oldC*.7,entry),front);
      center=oldCenter.map((v,i)=>mix(v,mix(mainCore[i],material.color.toArray()[i]*worldTex[i],entry),front));
      centerRough=mix(oldRough,main.material.roughness,front*(1-entry));}
    const snow=snowColor.map((v,i)=>v*worldTex[i]);
    return{C:compact,color:center.map((v,i)=>mix(snow[i],v,compact)),rough:mix(snowRough,centerRough,compact),
      bump:snowBump*(1-compact+front*compact*.25),front,entry,mainC};
  };
  const cap=[],projection=[],negative=[],nonWhiteTexel=[.37,.59,.83],mainCore=main.material.color.toArray();
  for(let i=0;i<=64;i++){
    const t=i/64,q=vertex(p,0).lerp(vertex(p,1),t),real=realMain(q),w=[1-t,t],ids=[0,1];assert(real,'完整首行必须位于原主路');
    const s=interpolate(ids,w,0),across=interpolate(ids,w,1),width=interpolate(ids,w,2),oldC=C((2*t-1)*.34,.34,q.x,q.z);
    const projected=C(across,width,q.x,q.z),result=shade(s,across,width,oldC,[.5,.6,.7],nonWhiteTexel,world.snowMaterial.color.toArray(),1,.98,.004,1,q.x,q.z);
    assert.equal(real.C,1);assert.equal(projected,1);assert.equal(result.C,1,'首行两侧也继承旧路核心，不能出现裸雪白边');
    assert.equal(result.bump,.001);assert.equal(result.rough,.98);
    assert.deepEqual(result.color,mainCore,'主路core在map前保存，非白texel不得再乘到路头颜色');
    cap.push({fraction:t,real:real.C,projected,candidate:result.C,oldNear:oldC,color:result.color,colorError:0});
  }
  const nearIds=[0,2,1],q=nearIds.map(i=>vertex(p,i));
  for(let a=0;a<=20;a++)for(let b=0;b<=20-a;b++){
    const w=[a/20,b/20,1-(a+b)/20],point=new THREE.Vector3();w.forEach((v,i)=>point.addScaledVector(q[i],v));const real=realMain(point);if(!real)continue;
    const s=interpolate(nearIds,w,0),across=interpolate(nearIds,w,1),width=interpolate(nearIds,w,2),projected=C(across,width,point.x,point.z);
    projection.push({s,real:real.C,projected,error:Math.abs(real.C-projected),
      inheritedError:Math.abs(real.C-projected)*(1-smooth(0,.75,s)),point:point.toArray()});
    // 错误候选先把顶点权重1/0插值，仍位于真实核心的边缘会提前变白。
    const preSmoothed=w.reduce((sum,k,i)=>sum+k*(realMain(q[i])?.C??0),0);
    if(real.C===1&&projected===1&&preSmoothed<.9)negative.push({s,real:real.C,projected,wrongCpuCompaction:preSmoothed,point:point.toArray()});
  }
  assert(negative.length>0,'必须有CPU先smoothstep再插值造成白边的真实负例');
  assert(cap.some(x=>x.oldNear===0&&x.candidate===1),'保留原近邻边缘权重会在首行白边，必须复现负例');
  let disabled=0,tail=0,maxDisabledDifference=0,enabledDifference=0,disabledNegative=null;
  for(const theme of ['chalet','forest','sunset','aurora','alpine','moonlight']){
    world.setWorld(theme);const snow=world.snowMaterial.color.toArray();
    for(let row=0;row<65;row++)for(const fraction of [0,.25,.5,.75,1]){
      const ids=[row*2,row*2+1],w=[1-fraction,fraction],point=vertex(p,ids[0]).lerp(vertex(p,ids[1]),fraction),s=interpolate(ids,w,0),
        across=interpolate(ids,w,1),width=interpolate(ids,w,2),half=Math.hypot(p.getX(ids[0])-p.getX(ids[1]),p.getZ(ids[0])-p.getZ(ids[1]))/2,
        oldC=C((2*fraction-1)*half,half,point.x,point.z),tex=[.9,.95,.92],oldCenter=material.color.toArray().map((v,i)=>v*[.82,.86,.88][i]),snowTex=snow.map((v,i)=>v*tex[i]);
      const baseline=legacyShade(oldC,oldCenter,snowTex,material.roughness,world.snowMaterial.roughness,world.snowMaterial.bumpScale);
      const off=shade(s,across,width,oldC,oldCenter,tex,snow,material.roughness,world.snowMaterial.roughness,world.snowMaterial.bumpScale,0,point.x,point.z);
      for(const key of ['C','rough','bump'])assert.equal(off[key],baseline[key]);assert.deepEqual(off.color,baseline.color);disabled++;
      const on=shade(s,across,width,oldC,oldCenter,tex,snow,material.roughness,world.snowMaterial.roughness,world.snowMaterial.bumpScale,1,point.x,point.z);
      assert(on.C>=0&&on.C<=1&&on.bump>=0&&on.bump<=world.snowMaterial.bumpScale);
      if(row>=16){assert.equal(on.front,0);for(const key of ['C','rough','bump'])assert.equal(on[key],baseline[key]);assert.deepEqual(on.color,baseline.color);tail++;}
      else {const difference=Math.max(...on.color.map((v,i)=>Math.abs(v-baseline.color[i])));
        if(difference>enabledDifference){enabledDifference=difference;disabledNegative={theme,row,fraction,difference,baselineColor:baseline.color,withoutEnabledGuard:on.color};}}
    }
  }
  assert(enabledDifference>.02,'启用候选必须实际改变首段，不能无效开关');
  state.setEnabled(false);assert.equal(candidateShader.uniforms.neighbourApproachEnabled.value,0);state.setEnabled(true);
  const mainHook=main.material.onBeforeCompile,marker='vec3 snowTrailCenterDiffuse = diffuseColor.rgb;',factor=[.8,.9,.7];
  main.material.onBeforeCompile=function(sh,r){assert.equal(this,main.material);mainHook.call(this,sh,r);
    sh.fragmentShader=sh.fragmentShader.replace(marker,'diffuseColor.rgb *= vec3(0.8, 0.9, 0.7);\n'+marker);};
  const coloredShader=shader();material.onBeforeCompile.call(material,coloredShader,renderer);
  const coloredCore=coloredShader.uniforms.neighbourApproachMainCoreColor.value.toArray(),expectedCore=mainCore.map((v,i)=>v*factor[i]);
  assert.deepEqual(coloredCore,expectedCore,'解析真实主路map前RGB常量变色');
  const changedCap=shade(0,attribute.getY(0),attribute.getZ(0),0,[.5,.6,.7],nonWhiteTexel,
    world.snowMaterial.color.toArray(),1,.98,.004,1,p.getX(0),p.getZ(0),coloredCore);
  assert.deepEqual(changedCap.color,expectedCore);
  const commentPrefix='// diffuseColor.rgb = vec3(0.0); if (false) { diffuseColor.rgb = vec3(0.0); }\n'
    +'/* diffuseColor.rgb *= vec3(0.0);\nvec3 snowTrailCenterDiffuse = diffuseColor.rgb;\nif (false) { diffuseColor.rgb = vec3(0.0); } */\n';
  main.material.onBeforeCompile=function(sh,r){mainHook.call(this,sh,r);
    sh.fragmentShader=sh.fragmentShader.replace(marker,commentPrefix+marker);};
  const commentedShader=shader();material.onBeforeCompile.call(material,commentedShader,renderer);
  assert.deepEqual(commentedShader.uniforms.neighbourApproachMainCoreColor.value.toArray(),mainCore,
    'GLSL行/块注释中的RGB操作、控制流及重复core标记必须忽略');
  const controlFlowNegative=[];
  for(const prefix of ['if (false) { diffuseColor.rgb = vec3(0.0); }',
    'for (int i = 0; i < 0; i++) { diffuseColor.rgb *= vec3(0.0); }',
    'while (false) { diffuseColor.rgb = vec3(0.0); }',
    'switch (0) { case 1: diffuseColor.rgb = vec3(0.0); break; }']){
    main.material.onBeforeCompile=function(sh,r){mainHook.call(this,sh,r);sh.fragmentShader=sh.fragmentShader.replace(marker,prefix+'\n'+marker);};
    assert.throws(()=>material.onBeforeCompile.call(material,shader(),renderer),/前置控制流不受支持/,
      '不执行的控制流也必须明确拒绝，不能伪造常量RGB支持');controlFlowNegative.push({prefix,rejected:true});
  }
  main.material.onBeforeCompile=function(sh,r){mainHook.call(this,sh,r);
    sh.fragmentShader=sh.fragmentShader.replace(marker,'diffuseColor.rgb = pow(diffuseColor.rgb, vec3(0.9));\n'+marker);};
  assert.throws(()=>material.onBeforeCompile.call(material,shader(),renderer),/只支持常量vec3/,'未支持的主路core变色不得悄悄继承错误颜色');
  main.material.onBeforeCompile=mainHook;
  const fakeMaterial=material.clone(),fakeGeometry=trail.geometry.clone(),fake=new THREE.Mesh(fakeGeometry,fakeMaterial);
  fakeMaterial.onBeforeCompile=function(sh,r){oldHook.call(material,sh,r);sh.fragmentShader=sh.fragmentShader.replace('vec3 neighbourSnowDiffuse','vec3 renamedSnowDiffuse');};
  const fakeHook=fakeMaterial.onBeforeCompile,fakeKey=fakeMaterial.customProgramCacheKey;
  applyNeighbourApproachSnow(fake,main);assert.throws(()=>fakeMaterial.onBeforeCompile.call(fakeMaterial,shader(),renderer),/唯一匹配/,'上一hook变更必须明确报错，不能漏改');
  if(fakeKey===THREE.Material.prototype.customProgramCacheKey)assert.equal(fakeMaterial.customProgramCacheKey.call(fakeMaterial),fakeHook.toString()+':neighbour-approach-snow-v1');
  const other=new THREE.Mesh(trail.geometry,material);assert.throws(()=>applyNeighbourApproachSnow(other,main),/另一组道路/);
  const report={ok:true,candidateOnly:true,productionMounted:false,
    moduleSha256:crypto.createHash('sha256').update(fs.readFileSync('src/lib/scene/exterior/NeighbourApproachSnow.ts')).digest('hex'),
    disabled:{samples:disabled,maxDifference:maxDisabledDifference,numericJsEquivalent:true,gpuBitwiseVerified:false},
    tail:{samples:tail,fromRow:16,parameterAndNumericJsEquivalent:true},cap:{samples:cap.length,allOriginalCoreOne:true,allCandidateEdgeOne:true,samplesData:cap},
    projection:{samples:projection.length,maxError:Math.max(...projection.map(x=>x.error)),maxInheritedError:Math.max(...projection.map(x=>x.inheritedError)),samplesData:projection},
    negative:{preSmoothedWhiteEdges:negative,nearEdgeWithoutInheritance:{oldNearAtLeft:cap[0].oldNear,originalMain:cap[0].real},wrongPreviousHookThrows:true,
      disabledGuardOmitted:disabledNegative,wrongCoreMultipliedByTexel:{texel:nonWhiteTexel,expected:mainCore,wrong:mainCore.map((v,i)=>v*nonWhiteTexel[i]),
        maxColorError:Math.max(...mainCore.map((v,i)=>Math.abs(v-v*nonWhiteTexel[i])))}},
    colorInheritance:{mainCoreBeforeMap:true,nonWhiteTexel,capError:0,mainCore,
      preHookConstantRgb:{factor,expectedCore,actualCore:coloredCore,colorError:0},unsupportedExpressionsThrow:true,
      commentsIgnored:{lineAndBlock:true,duplicateCoreMarkerIgnored:true,actualCore:commentedShader.uniforms.neighbourApproachMainCoreColor.value.toArray(),colorError:0},
      controlFlowNegative,
      supportedScope:'限定只读取uniforms/vertexShader/fragmentShader的当前标准主路hook；忽略GLSL注释，只接受无if/for/while/switch的map前常量vec3赋值/乘/加，不宣称兼容任意hook'},
    geometry:{vertices:130,triangles:128,allExistingAttributesUnchanged:true,uvIndexAndOriginalCrossUnchanged:true,cameraAndWalkBoxesUnchanged:true},
    state:{join:state.join,entry:state.entry,restore:state.restore,mainTriangle:state.mainTriangle,across:state.across,width:state.width},
    cost:{attributeBytes:attribute.array.byteLength,newTextures:0,newTexture2DCalls:0,newGeometry:0,newLights:0,newDraws:0,newMaterials:0,varyingFloats:3},
    shader:{previousHookThisAndRendererPreserved:true,cacheKeyExtended:true,patchesUnique:true,worldMicroAndWorldMapUvPreserved:true,
      sourceHash:crypto.createHash('sha256').update(candidateShader.vertexShader+candidateShader.fragmentShader).digest('hex'),gpuCompiled:false},
    center:{fullFrontCompaction:.7,contrastReduced:.3,compactedBumpRatio:.25,resultingFullFrontBump:.0019,oldNearBump:0,capMatchesMainBump:.001},
    references:{baselineAttributes:before.near,baselineIndex:before.index},limitations:'只验证真实几何投影、JS数值与实际上一hook源码组合；首行准确继承旧路核心，首0.75m单面仿射延拓有误差，按继承衰减后最大权重误差见maxInheritedError。尚未挂生产、GPU编译或同镜位A/B，不能宣称视觉收益。'};
  fs.writeFileSync('docs/exploration/neighbour-approach-snow-qa.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({ok:true,disabled:report.disabled,tail:report.tail,projection:{samples:projection.length,maxError:report.projection.maxError},
    cap:{samples:cap.length,allCandidateEdgeOne:true},negativeExamples:negative.length,cost:report.cost,shader:report.shader,state:report.state},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
