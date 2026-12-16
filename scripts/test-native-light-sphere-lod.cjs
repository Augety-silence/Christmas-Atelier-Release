const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
process.chdir(path.resolve(__dirname, '..'));
const hash = array => crypto.createHash('sha256').update(Buffer.from(array.buffer, array.byteOffset, array.byteLength)).digest('hex');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const tree = load('src/lib/scene/tree.ts').createTree(false);
  new (load('src/lib/scene/OrnamentInstances.ts').OrnamentInstances)(tree.root, tree.ornaments);
  const { NativeLightSphereLod } = load('src/lib/scene/NativeLightSphereLod.ts');
  const bulbs = tree.bulbs, high = bulbs.geometry;
  const orbs = tree.root.children.filter(mesh => mesh.name === 'animated-ornament-batch' && mesh.castShadow);
  assert.equal(orbs.reduce((sum, mesh) => sum + mesh.count, 0), 95); assert.equal(bulbs.castShadow, false);
  const material = bulbs.material;
  const before = { matrix: hash(bulbs.instanceMatrix.array), attribute: bulbs.instanceMatrix,
    array: bulbs.instanceMatrix.array, version: bulbs.instanceMatrix.version,
    attributes: Object.fromEntries(Object.entries(high.attributes).map(([key,a]) => [key,hash(a.array)])),
    index: hash(high.index.array), orbs: orbs.map(mesh => ({geometry:mesh.geometry, material:mesh.material,
      matrix:hash(mesh.instanceMatrix.array),version:mesh.instanceMatrix.version,castShadow:mesh.castShadow})) };
  const identity = () => {
    assert.equal(bulbs.material,material);assert.equal(bulbs.instanceMatrix,before.attribute);
    assert.equal(bulbs.instanceMatrix.array,before.array);assert.equal(bulbs.instanceMatrix.version,before.version);
    assert.equal(hash(bulbs.instanceMatrix.array),before.matrix);assert.equal(bulbs.castShadow,false);
    assert.equal(hash(high.index.array),before.index);
    assert.deepEqual(Object.fromEntries(Object.entries(high.attributes).map(([key,a])=>[key,hash(a.array)])),before.attributes);
    orbs.forEach((mesh,i)=>{assert.equal(mesh.geometry,before.orbs[i].geometry);assert.equal(mesh.material,before.orbs[i].material);
      assert.equal(mesh.castShadow,before.orbs[i].castShadow);assert.equal(hash(mesh.instanceMatrix.array),before.orbs[i].matrix);
      assert.equal(mesh.instanceMatrix.version,before.orbs[i].version);});
  };
  const lod = new NativeLightSphereLod(bulbs);
  const levels = lod.stats.levels;
  assert.deepEqual(JSON.parse(JSON.stringify(levels.map(level=>level.trianglesEach))),[720,352,216,80]);
  assert(levels[1].sourceErrorMeters < levels[2].sourceErrorMeters && levels[2].sourceErrorMeters < levels[3].sourceErrorMeters);
  const camera = new THREE.PerspectiveCamera(43,1470/695,.1,180);
  const pose = (from,target,fov=43,aspect=1470/695) => {
    camera.position.fromArray(from);camera.fov=fov;camera.aspect=aspect;camera.lookAt(new THREE.Vector3().fromArray(target));
    camera.updateProjectionMatrix();camera.updateWorldMatrix(true,false);
  };
  const positions = [
    ['overview',[1.7,4.6,15.5],[1.3,2.4,-1.2]],
    ['close',[0,3,6],[0,3,0]],
    ['fork',[5.5,2.6,6.9],[9.2,.6,.4]],
    ['34m',[0,3,34],[0,3,0]],
    ['north',[16,1.9,-17.5],[22.5,1.6,-26]],
  ];
  const results=[];
  for(const height of [695,750,1042,1161])for(const[id,from,target]of positions){
    pose(from,target);lod.update(camera,height,true);lod.update(camera,height);
    const stats=lod.stats;identity();
    if(stats.level!=='high')assert(stats.estimatedErrorPixels<=.25);
    if(id==='close'||id==='north')assert.equal(stats.level,'high');
    results.push({id,pixelHeight:height,...stats,levels:stats.levels.map(l=>({id:l.id,estimatedErrorPixels:l.estimatedErrorPixels}))});
  }
  const threshold=(level,target,height)=>{let near=3,far=300;for(let i=0;i<55;i++){
    const distance=(near+far)/2;pose([0,3,distance],[0,3,0]);lod.update(camera,height);
    if(lod.stats.levels[level].estimatedErrorPixels>target)near=distance;else far=distance;
  }return(near+far)/2;};
  // 在真实8×6滞回带中高/低方向不同；更细档并非据固定距离硬切。
  const enter=threshold(3,.249,695),stay=threshold(3,.30,695),exit=threshold(3,.351,695);
  pose([0,3,enter],[0,3,0]);lod.update(camera,695,true);lod.update(camera,695);assert.equal(lod.level,'8x6');
  pose([0,3,stay],[0,3,0]);lod.update(camera,695);assert.equal(lod.level,'8x6');
  const heldLevel=lod.level,release=lod.holdHighDetail(),releaseNested=lod.holdHighDetail();
  assert.equal(bulbs.geometry,high);lod.update(camera,695);assert.equal(lod.level,'high','hold期间update不能降低摄影档位');
  release();release();assert.equal(lod.level,'high');releaseNested();releaseNested();assert.equal(lod.level,heldLevel);
  pose([0,3,exit],[0,3,0]);lod.update(camera,695);assert.notEqual(lod.level,'8x6');
  const finerLevel=lod.level;pose([0,3,stay],[0,3,0]);lod.update(camera,695);assert.equal(lod.level,finerLevel);
  const synchronousCapture=()=>{const end=lod.holdHighDetail();try{
    lod.update(camera,695,true);assert.equal(bulbs.geometry,high);throw new Error('photography-render-failure');
  }finally{end();}};
  assert.throws(synchronousCapture,/photography-render-failure/);assert.equal(lod.level,finerLevel);

  // 独立几何oracle：沿候选真实三角重心方向与原720面逐一射线相交，得到对应高表面点。
  const highTriangles=[];for(let i=0;i<high.index.count;i+=3)highTriangles.push([0,1,2].map(j=>
    new THREE.Vector3().fromBufferAttribute(high.attributes.position,high.index.getX(i+j))));
  const ray=new THREE.Ray(new THREE.Vector3(),new THREE.Vector3()),hit=new THREE.Vector3();
  const point=new THREE.Vector3(),part=new THREE.Vector3();
  const samples=[];
  for(const level of ['16x12','12x10','8x6']){
    // 通过真实class拿到该geometry，之后强制high恢复；不依赖模块内部径向极值算法。
    const selected=lod.levels.find(item=>item.id===level),g=selected.geometry,p=g.attributes.position;
    let maximum=0;
    for(let i=0;i<g.index.count;i+=3){
      point.set(0,0,0);for(let j=0;j<3;j++)point.add(part.fromBufferAttribute(p,g.index.getX(i+j)));point.multiplyScalar(1/3);
      ray.direction.copy(point).normalize();let distance=Infinity;
      for(const[a,b,c]of highTriangles)if(ray.intersectTriangle(a,b,c,false,hit))distance=Math.min(distance,hit.length());
      assert(Number.isFinite(distance));const highPoint=ray.direction.clone().multiplyScalar(distance);
      const error=point.distanceTo(highPoint);maximum=Math.max(maximum,error);
      assert(error<=selected.sourceError,'独立源三角射线oracle必须落入真实几何界');
      samples.push({level,lowPoint:point.clone(),highPoint});
    }
    selected.sampledRadialError=maximum;
  }
  let maxProjectionToBoundRatio=0,projectedSamples=0;
  const instance=new THREE.Matrix4(),worldMatrix=new THREE.Matrix4();
  for(const height of [695,1042])for(const[id,from,target]of positions.filter(p=>p[0]!=='north')){
    pose(from,target);lod.update(camera,height,true);lod.update(camera,height);bulbs.updateWorldMatrix(true,false);
    for(let i=0;i<240;i+=12){bulbs.getMatrixAt(i,instance);worldMatrix.multiplyMatrices(bulbs.matrixWorld,instance);
      for(const sample of samples){
        const lowPoint=sample.lowPoint.clone().applyMatrix4(worldMatrix).project(camera);
        const highPoint=sample.highPoint.clone().applyMatrix4(worldMatrix).project(camera);
        const error=Math.hypot((lowPoint.x-highPoint.x)*height*camera.aspect/2,(lowPoint.y-highPoint.y)*height/2);
        const bound=lod.stats.levels.find(item=>item.id===sample.level).estimatedErrorPixels;
        if(Number.isFinite(bound)){assert(error<=bound+1e-8,id+'投影oracle突破界');
          maxProjectionToBoundRatio=Math.max(maxProjectionToBoundRatio,error/bound);projectedSamples++;}
      }
    }
  }
  // 新原生负例：投影开关/自定义vertex hook/非静态实例强制完整高档。
  pose([0,3,50],[0,3,0]);lod.update(camera,695);assert(lod.isLowDetail);
  bulbs.castShadow=true;lod.update(camera,695);assert.equal(bulbs.geometry,high);assert.equal(lod.stats.fallbackReason,'shadow-casting');bulbs.castShadow=false;
  const originalHook=material.onBeforeCompile;material.onBeforeCompile=shader=>{shader.vertexShader+='\n//unknown';};
  lod.update(camera,695);assert.equal(bulbs.geometry,high);assert.equal(lod.stats.fallbackReason,'unsupported-material-hook');material.onBeforeCompile=originalHook;
  for(const value of [0,-1,NaN,Infinity]){lod.update(camera,value);assert.equal(bulbs.geometry,high);}
  lod.update(new THREE.Camera(),695);assert.equal(bulbs.geometry,high);
  pose([0,3,50],[0,3,0]);camera.projectionMatrix.elements[5]*=2;
  lod.update(camera,695);assert.equal(bulbs.geometry,high);assert.equal(lod.stats.fallbackReason,'custom-projection-matrix');
  camera.updateProjectionMatrix();
  camera.scale.setScalar(.1);lod.update(camera,695);assert.equal(bulbs.geometry,high);
  assert.equal(lod.stats.fallbackReason,'nonrigid-camera-transform');camera.scale.setScalar(1);
  const partial=new THREE.InstancedMesh(new THREE.SphereGeometry(.028,24,16,0,Math.PI),material,240);
  assert.throws(()=>new NativeLightSphereLod(partial),/原生灯球候选/);partial.geometry.dispose();
  const invalid=new THREE.InstancedMesh(high,material,240);invalid.instanceMatrix.array[3]=.1;
  assert.throws(()=>new NativeLightSphereLod(invalid),/有限仿射/);
  const beforeShadowParameters=orbs.map(mesh=>[mesh.castShadow,mesh.receiveShadow]);identity();
  const disposals=Array.from(lod.levels,()=>0);lod.levels.forEach((level,i)=>level.geometry.addEventListener('dispose',()=>disposals[i]++));
  lod.update(camera,695);lod.dispose();lod.dispose();assert.equal(bulbs.geometry,high);assert.deepEqual(disposals,[0,1,1,1]);
  assert.equal(lod.update(camera,695),false);identity();assert.deepEqual(orbs.map(mesh=>[mesh.castShadow,mesh.receiveShadow]),beforeShadowParameters);
  const report={ok:true,sourceSha256:crypto.createHash('sha256').update(fs.readFileSync('src/lib/scene/NativeLightSphereLod.ts')).digest('hex'),
    softwareSourceSha256:crypto.createHash('sha256').update(fs.readFileSync('src/lib/scene/TreeSphereLod.ts')).digest('hex'),
    productionIntegrated:false,browserTested:false,ornamentsKeptHigh:95,nonShadowBulbs:240,
    geometryLevels:lod.levels.map(l=>({id:l.id,triangles:l.triangles*240,minRadius:l.minRadius,maxRadius:l.maxRadius,
      idealSphereError:l.idealSphereError,sourceErrorMeters:l.sourceError,sampledRadialError:l.sampledRadialError??0})),
    projectedSamples,maxProjectionToBoundRatio,geometryMaterialMatricesPreserved:true,projectionSphereShadowsIsolated:true,
    highDetailHoldAndNestedReleasePassed:true,photographyFailureFinallyReleasePassed:true,ownedGeometryDisposals:disposals,
    hysteresisDistances:{enter,stay,exit},metadata:lod.metadata,poses:results,
    limitation:'只有源几何及投影oracle；原生材质高光/Bloom、GPU时间和截图由独立画面探针核查。未复跑软件/engine捕获旧专项。'};
  fs.writeFileSync('docs/exploration/native-light-sphere-lod-qa.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({...report,poses:results.map(p=>({id:p.id,pixelHeight:p.pixelHeight,level:p.level,triangles:p.submittedTriangles,error:p.estimatedErrorPixels}))},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
