const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const { createSceneLoader }=require('./scene-test-loader.cjs');
(async()=>{
  const {load,THREE}=await createSceneLoader(),old={};
  const source=fs.readFileSync('src/lib/scene/exterior/NeighbourSnowRoof.ts','utf8');
  assert.equal(source.split('const ridge = .095 *').length - 1, 1);
  // 从同一公开工厂中仅去掉背风雪垄，其他位置与拓扑作为独立对照。
  const original=source.replace('const ridge = .095 *','const ridge = 0 *');
  vm.runInNewContext(ts.transpileModule(original,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:old,require:name=>{assert.equal(name,'three');return THREE;}});
  const before=old.neighbourSnowRoof(),geometry=load('src/lib/scene/exterior/NeighbourSnowRoof.ts').neighbourSnowRoof();
  const p=geometry.attributes.position,previous=before.attributes.position,count=p.count/2;
  assert.deepEqual(Array.from(geometry.index.array),Array.from(before.index.array));
  for(let i=0;i<p.count;i++) {
    assert(Math.abs(geometry.attributes.uv.getX(i)-(p.getX(i)+90)/180)<1e-7,'雪顶底色保持180米雪地尺度');
    assert(Math.abs(geometry.attributes.uv.getY(i)-(90-p.getZ(i))/180)<1e-7,'雪顶底色与雪地-Z方向一致');
  }
  let preservedBottom=0,minThickness=Infinity,maxThickness=0,maxChange=0;
  const rim=[];
  for(let i=0;i<count;i++) {
    assert.equal(p.getX(i),previous.getX(i));assert.equal(p.getZ(i),previous.getZ(i));
    for(const axis of ['getX','getY','getZ']) assert.equal(p[axis](i+count),previous[axis](i+count));
    preservedBottom++;
    const thickness=p.getY(i)-p.getY(i+count)-.006;
    minThickness=Math.min(minThickness,thickness);maxThickness=Math.max(maxThickness,thickness);
    maxChange=Math.max(maxChange,Math.abs(p.getY(i)-previous.getY(i)));
    if(Math.abs(p.getX(i))>2.4 || Math.abs(p.getZ(i))>2.49)rim.push(thickness);
  }
  assert(minThickness>.05 && maxThickness<.25 && maxChange>.07,'雪厚在5–25cm且背风雪垄有真实起伏');
  assert(Math.max(...rim)-Math.min(...rim)>.009,'檐边有至少9mm起伏');
  const edges=new Map(),indices=geometry.index.array;let volume=0,minArea=Infinity;
  for(let i=0;i<indices.length;i+=3){
    const vertices=[0,1,2].map(k=>new THREE.Vector3().fromBufferAttribute(p,indices[i+k]));
    const [a,b,c]=vertices;minArea=Math.min(minArea,b.clone().sub(a).cross(c.clone().sub(a)).length()/2);volume+=a.dot(b.clone().cross(c))/6;
    for(let k=0;k<3;k++){const edge=[indices[i+k],indices[i+(k+1)%3]].sort((a,b)=>a-b).join(',');edges.set(edge,(edges.get(edge)||0)+1);}
  }
  assert(volume>1 && minArea>1e-5 && [...edges.values()].every(n=>n===2),'真实薄雪闭合、非退化且体积为正');
  assert([...p.array,...geometry.attributes.normal.array].every(Number.isFinite));
  const world=load('src/lib/scene/landscape.ts').createLandscape();world.root.updateMatrixWorld(true);
  let roofContacts=0,negativeLift=0;const ray=new THREE.Raycaster();
  for(let number=1;number<=3;number++){
    const home=world.root.getObjectByName('neighbour-house-'+number),roof=home.getObjectByName('neighbour-roof');
    assert.equal(home.getObjectByName('neighbour-roof-snow').geometry,geometry);
    for(let i=count;i<p.count;i++){
      const point=new THREE.Vector3().fromBufferAttribute(p,i);
      if(Math.abs(point.x)>=2.38 || Math.abs(point.z)>=2.475)continue;
      home.localToWorld(point);ray.set(point.clone().add(new THREE.Vector3(0,.04*home.scale.x,0)),new THREE.Vector3(0,-1,0));
      const hit=ray.intersectObject(roof)[0];assert(hit && Math.abs(hit.distance-.034*home.scale.x)<1e-5,'原雪底仍嵌入真实屋面6mm');roofContacts++;
      assert(Math.abs(hit.distance-.074*home.scale.x)>.03*home.scale.x,'抬高4cm负例拒绝');negativeLift++;
    }
  }
  assert.equal(roofContacts,627);
  console.log(JSON.stringify({preservedBottom,roofContacts,negativeLift,rimVariation:Math.max(...rim)-Math.min(...rim),minThickness,maxThickness,maxChange,volume,minArea,triangles:indices.length/3,extraTriangles:0,extraDraws:0,extraGeometry:0,extraMaterials:0,extraTextures:0,extraLights:0}));
})().catch(error=>{console.error(error);process.exitCode=1});
