const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const vm=require('node:vm'),path=require('node:path'),ts=require('typescript');
const {createSceneLoader}=require('./scene-test-loader.cjs');

(async()=>{
 const {load,THREE}=await createSceneLoader();
 const sourcePath='src/lib/scene/landscape.ts',source=fs.readFileSync(sourcePath,'utf8');
 const call="  openNeighbourTrailFence(posts, rails, root.getObjectByName('neighbour-snow-footpath') as THREE.Mesh<THREE.BufferGeometry>);\n";
 assert(source.includes(call),'真实生产必须挂实体开口');
 const exports={},noise=await import('three/examples/jsm/math/ImprovedNoise.js');
 vm.runInNewContext(ts.transpileModule(source.replace(call,''),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
 {exports,Float32Array,Uint8Array,Uint16Array,Uint32Array,require:name=>name==='three'?THREE:name.endsWith('/ImprovedNoise.js')?noise:load(path.resolve(path.dirname(sourcePath),name+'.ts'))});
 const world=exports.createLandscape();world.root.updateMatrixWorld(true);
 const posts=world.root.getObjectByName('landscape-fence-posts'),rails=posts.parent.children.find(n=>n.isInstancedMesh&&n!==posts);
 const trail=world.root.getObjectByName('neighbour-snow-footpath');
 const {cameraObstacleBoxes,constrainCameraMove}=load('src/lib/scene/CameraCollision.ts');
 const digest=a=>crypto.createHash('sha256').update(Buffer.from(a.buffer,a.byteOffset,a.byteLength)).digest('hex');
 const descriptor=root=>{const result=[];root.traverse(n=>{if(!n.isMesh||[posts,rails].includes(n))return;result.push({name:n.name,
  matrix:n.matrixWorld.toArray(),attrs:Object.fromEntries(Object.entries(n.geometry.attributes).map(([k,v])=>[k,digest(v.array)])),
  index:n.geometry.index?digest(n.geometry.index.array):null,instances:n.isInstancedMesh?digest(n.instanceMatrix.array):null});});return result;};
 const original=descriptor(world.root),postRows=posts.instanceMatrix.array.slice(),railRows=rails.instanceMatrix.array.slice();
 const originalCounts=[posts.count,rails.count],originalBoxes=cameraObstacleBoxes(posts.parent);
 const p=trail.geometry.attributes.position;
 const points=side=>Array.from({length:65},(_,row)=>{const a=new THREE.Vector3().fromBufferAttribute(p,row*2),b=new THREE.Vector3().fromBufferAttribute(p,row*2+1);
  return side<0?a:side>0?b:a.add(b).multiplyScalar(.5);});
 const scan=boxes=>{let blocked=0,max=0,total=0;for(const side of [-1,0,1])for(const height of [.6,.9,1.65])for(const reverse of [false,true]){
  const lane=reverse?points(side).reverse():points(side);for(let i=1;i<lane.length;i++){const from=lane[i-1].clone(),goal=lane[i].clone();
   from.y=world.groundHeight(from.x,from.z)+height;goal.y=world.groundHeight(goal.x,goal.z)+height;
   const correction=constrainCameraMove(from,goal,boxes,.23).distanceTo(goal);if(correction>.005)blocked++;max=Math.max(max,correction);total++;}}
  return {blocked,max,total};};
 const negative=scan(originalBoxes);assert(negative.blocked>0,'真实原围栏在当前雪路有阻挡负例');
 const {openNeighbourTrailFence}=load('src/lib/scene/exterior/NeighbourTrailOpening.ts');
 const state=openNeighbourTrailFence(posts,rails,trail),candidate=scan(cameraObstacleBoxes(posts.parent));
 assert.equal(candidate.blocked,0,'候选围栏包络内三lane三眼高双向必须通行');
 assert(state.removedPosts.length>0&&state.removedRails.length>0);
 for(const [mesh,rows,retained] of [[posts,postRows,state.retainedPosts],[rails,railRows,state.retainedRails]]){
  assert.equal(mesh.count,retained.length);for(let i=0;i<retained.length;i++)assert.equal(digest(mesh.instanceMatrix.array.subarray(i*16,i*16+16)),
    digest(rows.subarray(retained[i]*16,retained[i]*16+16)),'保留矩阵逐字节保持');
 }
 const matrix=new THREE.Matrix4(),centres=[];for(let i=0;i<posts.count;i++){posts.getMatrixAt(i,matrix);centres.push(new THREE.Vector3().setFromMatrixPosition(matrix));}
 for(let i=0;i<rails.count;i++){rails.getMatrixAt(i,matrix);for(const y of [-.5,.5]){const end=new THREE.Vector3(0,y,0).applyMatrix4(matrix);
  assert(centres.some(c=>Math.hypot(c.x-end.x,c.z-end.z)<2e-5),'保留横杆端头有原柱承托');}}
 assert.equal(state.endPosts.length,2,'单一连续开口有两个保留端柱');
 assert(state.endCentres.every(c=>c[0]>8.5));
 assert.deepEqual(descriptor(world.root),original,'其余道路/房屋/树木/根影/地形保持');
 const activeRows=[digest(posts.instanceMatrix.array),digest(rails.instanceMatrix.array)];
 assert.equal(openNeighbourTrailFence(posts,rails,trail),state);assert.deepEqual([digest(posts.instanceMatrix.array),digest(rails.instanceMatrix.array)],activeRows);
 assert.equal(posts.userData.cameraObstacle,undefined);assert.equal(rails.userData.cameraObstacle,undefined,'实体碰撞继续启用');
 console.log(JSON.stringify({originalCounts,counts:[posts.count,rails.count],removedPosts:state.removedPosts,removedRails:state.removedRails,
  ends:state.endCentres,negative,candidate,geometryAndMaterialObjectsUnchanged:true,fullPorchRoute:'尚未验证门廊，这里只证明实体围栏局部',
  sourceSha256:crypto.createHash('sha256').update(fs.readFileSync('src/lib/scene/exterior/NeighbourTrailOpening.ts')).digest('hex')}));
})().catch(e=>{console.error(e);process.exitCode=1;});
