const fs = require('node:fs');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader(), world = load('src/lib/scene/landscape.ts').createLandscape();
  const trail = world.root.getObjectByName('neighbour-snow-footpath');
  const main = world.root.getObjectByName('exploration-two-bank-walking-trails');
  const ground = world.root.getObjectByName('landscape-snow-ground');
  const p = trail.geometry.attributes.position, n = trail.geometry.attributes.normal;
  const hash = array => crypto.createHash('sha256').update(Buffer.from(array.buffer,array.byteOffset,array.byteLength)).digest('hex');
  const fingerprint = () => ({ attributes:Object.fromEntries(Object.entries(trail.geometry.attributes).map(([k,a])=>[k,hash(a.array)])),
    index:hash(trail.geometry.index.array), main:Object.fromEntries(Object.entries(main.geometry.attributes).map(([k,a])=>[k,hash(a.array)])),
    mainIndex:hash(main.geometry.index.array), walk:crypto.createHash('sha256').update(JSON.stringify(world.walkObstacles)).digest('hex'),
    collision:crypto.createHash('sha256').update(JSON.stringify(load('src/lib/scene/CameraCollision.ts').cameraObstacleBoxes(world.root)
      .map(b=>[...b.min.toArray(),...b.max.toArray()]))).digest('hex') });
  const before = fingerprint();
  const v = (attr,index) => new THREE.Vector3().fromBufferAttribute(attr,index);
  const triangles = (mesh, first = 0, count = mesh.geometry.index.count-first) => {
    const position=mesh.geometry.attributes.position, index=mesh.geometry.index;
    return Array.from({length:count/3},(_,i)=>{
      const ids=[0,1,2].map(j=>index.getX(first+i*3+j)), points=ids.map(id=>v(position,id));
      const normal=points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])).normalize();
      if(normal.y<0)normal.negate();
      return { id:first/3+i,ids,points,normal,minX:Math.min(...points.map(p=>p.x)),maxX:Math.max(...points.map(p=>p.x)),
        minZ:Math.min(...points.map(p=>p.z)),maxZ:Math.max(...points.map(p=>p.z)) };
    });
  };
  const roadTriangles=triangles(trail), mainTriangles=triangles(main,3072,1536);
  const bary=(x,z,t)=>{
    const [a,b,c]=t.points, d=(b.z-c.z)*(a.x-c.x)+(c.x-b.x)*(a.z-c.z);
    const u=((b.z-c.z)*(x-c.x)+(c.x-b.x)*(z-c.z))/d;
    const q=((c.z-a.z)*(x-c.x)+(a.x-c.x)*(z-c.z))/d; return [u,q,1-u-q];
  };
  const inside=(weights)=>weights.every(x=>x>=-1e-7&&x<=1+1e-7);
  const at=(x,z,t)=>{const weights=bary(x,z,t);return weights.reduce((s,w,i)=>s+w*t.points[i].y,0);};
  const surface=(x,z)=>mainTriangles.find(t=>x>=t.minX-1e-7&&x<=t.maxX+1e-7&&z>=t.minZ-1e-7&&z<=t.maxZ+1e-7&&inside(bary(x,z,t)));
  const terrainNormal=(x,z)=>{
    const col=THREE.MathUtils.clamp((x+90)/1.125,0,159.999999), row=THREE.MathUtils.clamp((z+90)/1.125,0,159.999999);
    const cx=Math.floor(col),rz=Math.floor(row),u=col-cx,w=row-rz,a=rz*161+cx,b=a+161,d=a+1,e=b+1;
    const ids=u+w<=1?[a,b,d]:[b,e,d],q=ids.map(id=>v(ground.geometry.attributes.position,id));
    const normal=q[1].clone().sub(q[0]).cross(q[2].clone().sub(q[0])).normalize();if(normal.y<0)normal.negate();return normal;
  };
  const angle=(a,b)=>THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(a.dot(b),-1,1)));
  const summary=(numbers)=>{
    const sorted=[...numbers].sort((a,b)=>a-b);return {count:numbers.length,min:sorted[0],mean:numbers.reduce((s,x)=>s+x,0)/numbers.length,
      p50:sorted[Math.floor(sorted.length*.5)],p95:sorted[Math.min(sorted.length-1,Math.floor(sorted.length*.95))],max:sorted.at(-1)};
  };
  const rowData=[];let distance=0,previous;
  for(let row=0;row<65;row++){
    const a=v(p,row*2),b=v(p,row*2+1),center=a.clone().add(b).multiplyScalar(.5);
    const segment=previous?Math.hypot(center.x-previous.x,center.z-previous.z):0;distance+=segment;
    rowData.push({row,center:center.toArray(),width:Math.hypot(a.x-b.x,a.z-b.z),segment,distance,
      leftGap:a.y-world.groundHeight(a.x,a.z),rightGap:b.y-world.groundHeight(b.x,b.z),
      normalAngleLeft:angle(v(n,row*2),terrainNormal(a.x,a.z)),normalAngleRight:angle(v(n,row*2+1),terrainNormal(b.x,b.z))});previous=center;
  }
  const frontGaps=[],tailGaps=[],frontNormal=[],tailNormal=[];let worstGap=null,worstAngle=null;
  for(const triangle of roadTriangles)for(let a=0;a<=6;a++)for(let b=0;b<=6-a;b++){
    const weights=[a/6,b/6,1-(a+b)/6],point=new THREE.Vector3();weights.forEach((w,i)=>point.addScaledVector(triangle.points[i],w));
    const gap=point.y-world.groundHeight(point.x,point.z),faceAngle=angle(triangle.normal,terrainNormal(point.x,point.z));
    (triangle.id<32?frontGaps:tailGaps).push(gap);(triangle.id<32?frontNormal:tailNormal).push(faceAngle);
    if(!worstGap||Math.abs(gap-.027)>Math.abs(worstGap.gap-.027))worstGap={triangle:triangle.id,point:point.toArray(),gap};
    if(!worstAngle||faceAngle>worstAngle.angle)worstAngle={triangle:triangle.id,point:point.toArray(),angle:faceAngle};
  }
  const cross=(a,b,c)=>(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
  const clip=(polygon,triangle)=>{
    let result=polygon.map(p=>({x:p.x,z:p.z}));const t=triangle.points,sign=Math.sign(cross(t[0],t[1],t[2]));
    for(let edge=0;edge<3;edge++){
      const a=t[edge],b=t[(edge+1)%3],input=result;result=[];
      for(let i=0;i<input.length;i++){
        const q=input[i],r=input[(i+1)%input.length],dq=sign*cross(a,b,q),dr=sign*cross(a,b,r),iq=dq>=-1e-9,ir=dr>=-1e-9;
        if(iq)result.push(q);if(iq!==ir){const u=dq/(dq-dr);result.push({x:q.x+(r.x-q.x)*u,z:q.z+(r.z-q.z)*u});}
      }
      if(!result.length)break;
    }return result;
  };
  const area=poly=>Math.abs(poly.reduce((s,q,i)=>{const r=poly[(i+1)%poly.length];return s+q.x*r.z-r.x*q.z;},0))*.5;
  const intersections=[],overlapGaps=[];
  for(const a of roadTriangles.slice(0,32))for(const b of mainTriangles){
    if(a.maxX<b.minX||a.minX>b.maxX||a.maxZ<b.minZ||a.minZ>b.maxZ)continue;
    const polygon=clip(a.points,b),overlap=polygon.length>=3?area(polygon):0;if(overlap<1e-8)continue;
    const centroid={x:polygon.reduce((s,q)=>s+q.x,0)/polygon.length,z:polygon.reduce((s,q)=>s+q.z,0)/polygon.length};
    const gaps=[...polygon,centroid].map(q=>at(q.x,q.z,a)-at(q.x,q.z,b));overlapGaps.push(...gaps);
    intersections.push({nearTriangle:a.id,mainTriangle:b.id,area:overlap,gap:summary(gaps),normalAngle:angle(a.normal,b.normal),centroid});
  }
  const smooth=(low,high,x)=>{const t=THREE.MathUtils.clamp((x-low)/(high-low),0,1);return t*t*(3-2*t);};
  const compaction=(across,width,x,z)=>smooth(.02,.14,width-Math.abs(across)+.015*Math.sin(x*2.3+z*1.7)*Math.sin(z*3.1-x*.9));
  const mainCompaction=(x,z)=>{
    const triangle=surface(x,z);if(!triangle)return {covered:false,value:0};
    const weights=bary(x,z,triangle),crossAttr=main.geometry.attributes.snowTrailCross;
    const across=weights.reduce((s,w,i)=>s+w*crossAttr.getX(triangle.ids[i]),0),width=weights.reduce((s,w,i)=>s+w*crossAttr.getY(triangle.ids[i]),0);
    return {covered:true,value:compaction(across,width,x,z),across,width,height:at(x,z,triangle),triangle:triangle.id};
  };
  const capSamples=[];const left=v(p,0),right=v(p,1);
  for(let i=0;i<=32;i++){
    const q=left.clone().lerp(right,i/32),m=mainCompaction(q.x,q.z);
    capSamples.push({fraction:i/32,point:q.toArray(),main:m,nearGapToMain:m.covered?q.y-m.height:null});
  }
  const joinDistance=rowData[16].distance,joinUniform=Math.fround(joinDistance),candidateAttribute=[],candidateSamples=[];
  for(const row of rowData)for(const side of [-1,1]){
    const vertex=v(p,row.row*2+(side===-1?0:1));candidateAttribute.push(row.distance,mainCompaction(vertex.x,vertex.z).value);
  }
  for(const meters of [0,.2,.4,.75,1.5,4,joinDistance-2,joinDistance-1,joinDistance,joinDistance+1]){
    const front=1-smooth(joinUniform-2,joinUniform,Math.fround(meters)),entry=smooth(0,.75,Math.fround(meters));
    // 模拟中心Cold=1；路头用实际原主路C=1覆盖，原后段front=0。
    const peak=THREE.MathUtils.lerp(1,THREE.MathUtils.lerp(1,.7,entry),front);
    const centerBumpRatio=(1-peak)+front*peak*.25;
    candidateSamples.push({meters,front,entry,centerCompaction:peak,centerBumpRatio,
      centerBumpMeters:world.snowMaterial.bumpScale*centerBumpRatio});
  }
  const floatAttribute=new Float32Array(candidateAttribute);
  const changedRows=rowData.filter(row=>1-smooth(joinUniform-2,joinUniform,floatAttribute[row.row*4])>0).map(row=>row.row);
  assert(changedRows.every(row=>row<16),'候选在原row16之前完全恢复，后段材质权重保持');
  assert.deepEqual(fingerprint(),before,'只读探针必须保持道路/纹理属性、索引、人物/相机碰撞');
  const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
  trail.material.onBeforeCompile(shader,{});
  const patchA='vec3 neighbourSnowDiffuse = neighbourSnowColor * texture2D(neighbourSnowMap, neighbourWorldMapUv).rgb;';
  const patchB='roughnessFactor = mix(neighbourSnowSurfaceRoughness, roughness, neighbourCompaction);';
  const patchC='dHdxy_fwd() * (1.0 - neighbourCompaction)';
  for(const patch of [patchA,patchB,patchC])assert.equal(shader.fragmentShader.split(patch).length-1,1,'实际hook每个候选替换位必须唯一');
  const candidateFragment=`varying vec2 vNeighbourApproachGrounding;\nuniform vec3 neighbourApproachCenterColor;\nuniform float neighbourApproachMainRoughness;\nuniform float neighbourApproachJoin;\n`
    +shader.fragmentShader.replace(patchA,`vec3 neighbourSnowTexel = texture2D(neighbourSnowMap, neighbourWorldMapUv).rgb;
vec3 neighbourSnowDiffuse = neighbourSnowColor * neighbourSnowTexel;
float neighbourFront = 1.0 - smoothstep(neighbourApproachJoin - 2.0, neighbourApproachJoin, vNeighbourApproachGrounding.x);
float neighbourEntry = smoothstep(0.0, 0.75, vNeighbourApproachGrounding.x);
if (neighbourFront > 0.0) {
  neighbourCenterDiffuse = mix(neighbourCenterDiffuse, neighbourApproachCenterColor * neighbourSnowTexel, neighbourFront);
  neighbourCompaction = mix(neighbourCompaction, mix(vNeighbourApproachGrounding.y, neighbourCompaction * 0.7, neighbourEntry), neighbourFront);
}`).replace(patchB,`float neighbourCenterRoughness = mix(roughness, neighbourApproachMainRoughness, neighbourFront * (1.0 - neighbourEntry));
roughnessFactor = mix(neighbourSnowSurfaceRoughness, neighbourCenterRoughness, neighbourCompaction);`)
      .replace(patchC,'dHdxy_fwd() * (1.0 - neighbourCompaction + neighbourFront * neighbourCompaction * 0.25)');
  assert.equal((candidateFragment.match(/texture2D\(/g)||[]).length,(shader.fragmentShader.match(/texture2D\(/g)||[]).length);
  assert(candidateFragment.includes('vLandscapeMicroUv')&&candidateFragment.includes('if (neighbourFront > 0.0)'));
  const colorTrail=trail.material.color.clone(),colorSnow=world.snowMaterial.color.clone();
  const luminance=c=>.2126*c.r+.7152*c.g+.0722*c.b;
  const report={ok:true,readOnly:true,productionSourcesModified:false,scene:'Bm0第十轮生产布局',
    evidence:['neighbour-approach-overview-after.jpg','neighbour-approach-fork-after.jpg','neighbour-approach-opening-after.jpg'],
    geometry:{vertices:p.count,triangles:roadTriangles.length,nearOffset:.027,mainCabinOffset:.012,
      front:{gaps:summary(frontGaps),faceNormalAngles:summary(frontNormal)},tail:{gaps:summary(tailGaps),faceNormalAngles:summary(tailNormal)},
      worstGap,worstAngle,widths:summary(rowData.map(row=>row.width)),frontSegments:summary(rowData.slice(1,17).map(row=>row.segment)),
      rowData,frontLengthChord:joinDistance},
    seam:{intersectionCount:intersections.length,overlapArea:intersections.reduce((s,x)=>s+x.area,0),heightGaps:summary(overlapGaps),
      normalAngles:summary(intersections.map(x=>x.normalAngle)),intersections,capSamples,
      capCoveredSamples:capSamples.filter(x=>x.main.covered).length,capMainCompaction:summary(capSamples.filter(x=>x.main.covered).map(x=>x.main.value))},
    material:{trailColorLinear:colorTrail.toArray(),snowColorLinear:colorSnow.toArray(),relativeCenterLuminance:luminance(colorTrail)/luminance(colorSnow),
      centerBumpNow:0,snowBump:world.snowMaterial.bumpScale,mainCenterBump:.001,trailRoughness:trail.material.roughness,snowRoughness:world.snowMaterial.roughness,
      flatCoreWidthAtStart:rowData[0].width-.28,mapRepeat:trail.material.map.repeat.toArray(),snowMapRepeat:world.snowMaterial.map.repeat.toArray(),
      worldMicroCyclesPerMeter:24/180,worldMicroTexturePeriodMeters:180/24,legacyUvPreserved:true,
      legacyCenterColorMapAcrossCyclesPerMeter:12/rowData[0].width,
      legacyCenterColorMapAlongCyclesPerMeter:(18/64*12)/rowData[1].segment,
      actualShaderHasWorldMicroUv:shader.fragmentShader.includes('vLandscapeMicroUv'),actualShaderCenterBumpZero:shader.fragmentShader.includes('1.0 - neighbourCompaction')},
    candidate:{kind:'仅首段材质接缝与压实层次，保持全部几何/碰撞/后段/UV',
      newAttribute:{name:'neighbourApproachGrounding',components:2,values:'原路中心累计XZ米数、原主路在该顶点的真实压实权重',byteCost:candidateAttribute.length*4},
      existingTextureReadsReused:true,newTextureReads:0,newTextures:0,newGeometry:0,newLights:0,newDraws:0,transparentStateUnchanged:true,
      startMeters:.75,restoreOriginalBeforeMeters:joinDistance,float32JoinUniform:joinUniform,restoreLengthMeters:2,frontCenterContrastMultiplier:.7,frontCompactedBumpRatio:.25,
      changedRows,candidateSamples,newAttributeHash:hash(floatAttribute),
      operations:'新增2float attribute/varying、中心色vec3/原主路粗糙度float/交接距离float uniform；复用已有世界雪色采样，首段中心统一到已存在的米制色图；路头继承真实原主路压实权重、粗糙度，.75米渐入；首段对比降30%，压实分量保留25%雪凹凸；末2米恢复原权重',
      colorOnlyEstimate:{originalCenterLuminanceRatio:luminance(colorTrail)/luminance(colorSnow),candidateCenterLuminanceRatio:.3+.7*luminance(colorTrail)/luminance(colorSnow),
        assumption:'固定同一纹理texel，估计仅材质色差；不包括照明/曝光/纹理滤波'},
      shaderTextProbe:{threeActualHookPatchesUnique:true,worldMicroUvPreserved:true,additionalTexture2DCalls:0,
        addedFragmentFunctions:'2 smoothstep、颜色/压实/粗糙度mix、凹凸标量混合；未测GPU耗时',fragment: candidateFragment},
      invariants:'row16及以后mask=0，position/normal/index/UV/neighbourTrailCross和人物/相机盒哈希完全保持',
      gpuVisualValidation:false,limitations:'这里只验证几何采样与数值权重；尚未编译候选GPU或做同镜位A/B，不能据此宣称视觉收益。'},
    hashesUnchanged:before};
  const qaPath='docs/exploration/neighbour-approach-snow-qa.json';
  if(fs.existsSync(qaPath)){
    const qa=JSON.parse(fs.readFileSync(qaPath,'utf8'));
    const moduleHash=crypto.createHash('sha256').update(fs.readFileSync('src/lib/scene/exterior/NeighbourApproachSnow.ts')).digest('hex');
    if(qa.moduleSha256===moduleHash){
      report.initialCandidate=report.candidate;
      delete report.initialCandidate.shaderTextProbe.fragment;
      report.initialCandidate.status='被真实颜色顺序与边缘投影专项修正';
      report.candidate={module:'src/lib/scene/exterior/NeighbourApproachSnow.ts',test:'scripts/test-neighbour-approach-snow.cjs',qa:qaPath,
        moduleSha256:moduleHash,productionMounted:false,cost:qa.cost,state:qa.state,disabled:qa.disabled,tail:qa.tail,
        cap:{samples:qa.cap.samples,allCandidateEdgeOne:true,colorError:qa.colorInheritance.capError},
        colorInheritance:qa.colorInheritance,projection:{samples:qa.projection.samples,maxError:qa.projection.maxError,maxInheritedError:qa.projection.maxInheritedError},
        invariants:qa.geometry,shader:qa.shader,limitations:qa.limitations};
    }
  }
  fs.writeFileSync('docs/exploration/neighbour-trail-grounding-feasibility.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({ok:report.ok,front:report.geometry.front,seam:{area:report.seam.overlapArea,gaps:report.seam.heightGaps,
    normalAngles:report.seam.normalAngles,capCovered:report.seam.capCoveredSamples,capCompaction:report.seam.capMainCompaction},material:report.material,candidate:report.candidate},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
