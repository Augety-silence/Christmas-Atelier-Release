const assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const {createSceneLoader}=require('./scene-test-loader.cjs');
(async()=>{
 const {load,THREE}=await createSceneLoader(),w=load('src/lib/scene/landscape.ts').createLandscape();
 const {cameraObstacleBoxes,constrainCameraMove}=load('src/lib/scene/CameraCollision.ts');
 const homes=[1,2,3].map(i=>w.root.getObjectByName('neighbour-house-'+i));w.root.updateMatrixWorld(true);
 const rootBoxes=cameraObstacleBoxes(w.root),metadata=homes.map(h=>h.getObjectByName('neighbour-roof-snow').userData.cameraObstacleLocalBoxes);
 assert(metadata.every(a=>a.length===2),'两坡代理共六盒');
 const g=homes[0].getObjectByName('neighbour-roof-snow').geometry,p=g.attributes.position,idx=g.index;
 const localBoxes=metadata[0].map(b=>new THREE.Box3(new THREE.Vector3().fromArray(b.min),new THREE.Vector3().fromArray(b.max)));
 for(let i=0;i<idx.count;i+=3){const verts=[0,1,2].map(k=>new THREE.Vector3().fromBufferAttribute(p,idx.getX(i+k)));assert(localBoxes.some(b=>verts.every(v=>b.containsPoint(v))),'每个真实三角完全包含在至少一个代理');}
 const negatives=[];
 for(const h of homes){
  const cases=[['墙','timber-house',[0,1.5,3],[0,1.5,1]],['雪坡','neighbour-roof-snow',[1.6,6,0],[1.6,3,0]],['木檐','neighbour-roof',[3,2.65,0],[1.8,2.65,0]]];
  for(const [name,obj,a,b]of cases){const from=h.localToWorld(new THREE.Vector3(...a)),to=h.localToWorld(new THREE.Vector3(...b));const correction=constrainCameraMove(from,to,cameraObstacleBoxes(h.getObjectByName(obj)),.23).distanceTo(to);assert(correction>.1,'真实'+name+'不得穿越');negatives.push({house:h.name,name,correction});}
 }
 const from=new THREE.Vector3(20.996965408325195,3.9696775758606337,-22.45417594909668),desired=new THREE.Vector3(20.810171127319336,3.9800280604372036,-22.102214813232422);
 const afterCorrection=constrainCameraMove(from,desired,rootBoxes,.23).distanceTo(desired);assert(afterCorrection<1e-6);
 homes.forEach(h=>delete h.getObjectByName('neighbour-roof-snow').userData.cameraObstacleLocalBoxes);
 const oldBoxes=cameraObstacleBoxes(w.root),beforeCorrection=constrainCameraMove(from,desired,oldBoxes,.23).distanceTo(desired);assert(beforeCorrection>.03,'原粗盒必须保留误碰负例');
 homes.forEach((h,i)=>h.getObjectByName('neighbour-roof-snow').userData.cameraObstacleLocalBoxes=metadata[i]);
 function bench(boxes,startPoint=from,endPoint=desired){const start=performance.now();for(let i=0;i<10000;i++)constrainCameraMove(startPoint,endPoint,boxes,.23);return performance.now()-start;}
 for(let i=0;i<1000;i++){constrainCameraMove(from,desired,oldBoxes,.23);constrainCameraMove(from,desired,rootBoxes,.23);}
 const samples=[];for(let i=0;i<4;i++){const entry={};for(const [name,boxes]of (i%2?[['after',rootBoxes],['before',oldBoxes]]:[['before',oldBoxes],['after',rootBoxes]]))entry[name]=bench(boxes);samples.push(entry);}
 const clearFrom=new THREE.Vector3(10,5,-8),clearTo=new THREE.Vector3(10.2,5,-8.2),clearSamples=[];
 for(let i=0;i<4;i++){const entry={};for(const [name,boxes]of (i%2?[['after',rootBoxes],['before',oldBoxes]]:[['before',oldBoxes],['after',rootBoxes]]))entry[name]=bench(boxes,clearFrom,clearTo);clearSamples.push(entry);}
 const invalid=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial());invalid.userData.cameraObstacleLocalBoxes=[{min:[0,0,0],max:[1,NaN,1]}];assert.throws(()=>cameraObstacleBoxes(invalid),/有限/);
 console.log(JSON.stringify({ok:true,boxesBefore:oldBoxes.length,boxesAfter:rootBoxes.length,extraBoxes:rootBoxes.length-oldBoxes.length,roofBoxesPerHome:2,beforeCorrection,afterCorrection,trianglesCovered:idx.count/3,negatives,benchmark:{iterationsPerSample:10000,samplesMs:samples,clearPathSamplesMs:clearSamples,scope:'sandbox真实constrain同误碰路线，交替4轮；非GPU/本机帧率，before包含误碰求解成本'},extraRenderObjects:0},null,2));
})().catch(e=>{console.error(e);process.exitCode=1});
