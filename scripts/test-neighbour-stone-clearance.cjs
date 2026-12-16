const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),ts=require('typescript');
const {createSceneLoader}=require('./scene-test-loader.cjs');
(async()=>{
 const {load,THREE}=await createSceneLoader(),file='src/lib/scene/landscape.ts',source=fs.readFileSync(file,'utf8');
 const call='  clearNeighbourTrailStones(rocks, root, groundHeight);\n';assert(source.includes(call));
 const world=load(file).createLandscape(),baselineSource=source.replace(call,''),exports={};
 const noise=await import('three/examples/jsm/math/ImprovedNoise.js');
 vm.runInNewContext(ts.transpileModule(baselineSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
 {exports,Float32Array,Uint8Array,Uint16Array,Uint32Array,require:name=>name==='three'?THREE:name.endsWith('/ImprovedNoise.js')?noise:load(path.resolve(path.dirname(file),name+'.ts'))});
 const before=exports.createLandscape();world.root.updateMatrixWorld(true);before.root.updateMatrixWorld(true);
 const stones=world.root.getObjectByName('landscape-snow-side-stones'),old=before.root.getObjectByName(stones.name);
 const state=stones.userData.neighbourTrailClearance;assert(state?.moves.length>0);assert.equal(stones.count,18);assert.equal(old.count,18);
 const hash=a=>crypto.createHash('sha256').update(Buffer.from(a.buffer,a.byteOffset,a.byteLength)).digest('hex');
 for(const [key,attr]of Object.entries(stones.geometry.attributes))assert.equal(hash(attr.array),hash(old.geometry.attributes[key].array));
 assert.equal(stones.geometry.index, null, '原景石为非索引几何');
 assert.equal(old.geometry.index, null);
 const moved=new Set(state.moves.map(m=>m.index)),matrix=new THREE.Matrix4(),previous=new THREE.Matrix4();
 for(let i=0;i<18;i++){
  stones.getMatrixAt(i,matrix);old.getMatrixAt(i,previous);
  if(!moved.has(i))assert.equal(hash(stones.instanceMatrix.array.subarray(i*16,i*16+16)),hash(old.instanceMatrix.array.subarray(i*16,i*16+16)));
  else{
   for(const n of [0,1,2,3,4,5,6,7,8,9,10,11,15])assert.equal(matrix.elements[n],previous.elements[n],'朝向与尺度逐值保持');
   const embed=m=>m.elements[13]-world.terrainHeight(m.elements[12],m.elements[14]);assert(Math.abs(embed(matrix)-embed(previous))<1e-6,'原埋雪深度保持');
  }
 }
 const describe=w=>{const result=[];w.root.traverse(n=>{if(!n.isMesh||n.name===stones.name)return;result.push({name:n.name,matrix:n.matrixWorld.toArray(),
  attributes:Object.fromEntries(Object.entries(n.geometry.attributes).map(([k,a])=>[k,hash(a.array)])),index:n.geometry.index?hash(n.geometry.index.array):null,
  instances:n.isInstancedMesh?hash(n.instanceMatrix.array):null});});return result;};
 assert.deepEqual(describe(world),describe(before),'其余树/屋/门廊/围栏/道路/根影保持');
 const collision=load('src/lib/scene/CameraCollision.ts'),trail=world.root.getObjectByName('neighbour-snow-footpath').geometry.attributes.position;
 const sweep=mesh=>{const boxes=collision.cameraObstacleBoxes(mesh);let total=0,blocked=0,max=0;
  for(const height of [.6,.9,1.65])for(const lane of [-1,0,1])for(const reverse of [false,true]){
   const points=Array.from({length:65},(_,row)=>{const a=new THREE.Vector3().fromBufferAttribute(trail,row*2),b=new THREE.Vector3().fromBufferAttribute(trail,row*2+1);
    return lane<0?a:lane>0?b:a.add(b).multiplyScalar(.5);});if(reverse)points.reverse();
   for(let i=1;i<points.length;i++){const from=points[i-1].clone(),goal=points[i].clone();from.y=world.groundHeight(from.x,from.z)+height;
    goal.y=world.groundHeight(goal.x,goal.z)+height;const distance=collision.constrainCameraMove(from,goal,boxes,.23).distanceTo(goal);
    total++;if(distance>.005)blocked++;max=Math.max(max,distance);}}
  return{total,blocked,max};};
 const negative=sweep(old),candidate=sweep(stones);assert(negative.blocked>0,'实际旧景石必须仍能复现阻挡');assert.equal(candidate.blocked,0);
 assert.equal(load('src/lib/scene/exterior/NeighbourStoneClearance.ts').clearNeighbourTrailStones(stones,world.root,world.terrainHeight),state);
 console.log(JSON.stringify({ok:true,moved:[...moved],moves:state.moves,negative,candidate,originalStoneCount:18,geometryUnchanged:true,otherWorldUnchanged:true,
  scope:'真实散石局部扫掠，不替代完整控制器验收'}));
})().catch(e=>{console.error(e);process.exitCode=1;});
