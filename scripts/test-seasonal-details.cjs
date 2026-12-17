const assert=require('node:assert/strict');
const {createSceneLoader}=require('./scene-test-loader.cjs');
(async()=>{
 const {load,THREE}=await createSceneLoader();
 const chalet=load('src/lib/scene/chalet.ts').createChalet();
 const room=load('src/lib/scene/interior.ts').createInterior({loadAssets:false});await room.readyPromise;
 chalet.root.updateMatrixWorld(true);room.root.updateMatrixWorld(true);
 const outside=chalet.root.getObjectByName('porch-seasonal-details');
 const window=room.root.getObjectByName('living-winter-window');const inside=window.getObjectByName('window-seasonal-details');
 assert(outside&&inside,'室内外装饰进入真实场景');
 let triangles=0,meshes=0,lights=0;
 for(const root of [outside,inside])root.traverse(o=>{if(o.isLight)lights++;if(!o.isMesh)return;meshes++;
  assert(!o.castShadow,'细松针不新增阴影投射');
  assert(!o.material.transparent,'装饰不增加透明过绘');
  triangles+=(o.geometry.index?.count||o.geometry.attributes.position.count)/3*(o.count||1);
  assert(Array.from(o.geometry.attributes.position.array).every(Number.isFinite));
  if(o.isInstancedMesh)assert(Array.from(o.instanceMatrix.array).every(Number.isFinite));
 });
 assert.equal(lights,0);assert(triangles<24000);assert(meshes<=13);
 const m=new THREE.Matrix4(),v=new THREE.Vector3(),s=new THREE.Vector3();
 const branches=inside.getObjectByName('window-sill-pine-branch-axes');
 const sill=window.children.find(x=>x.isMesh&&x.geometry.parameters?.width===2.8);
 const sillTop=sill.position.y+sill.geometry.parameters.height/2;
 for(let i=0;i<branches.count;i+=2){branches.getMatrixAt(i,m);m.decompose(v,new THREE.Quaternion(),s);
  const low=new THREE.Vector3(0,-.5,0).applyMatrix4(m).add(branches.parent.position);
  assert(Math.abs(low.y-sillTop)<.005,'每段主要枝轴实际接触窗台');
 }
 const holders=inside.children.filter(x=>x.name==='window-candle-holder');
 const candles=inside.children.filter(x=>x.name==='window-wax-candle');
 holders.forEach((h,i)=>{assert(Math.abs(h.position.y-.009-sillTop)<1e-8,'烛台底面落在实际窗台');
 assert(Math.abs(h.position.y+.009-(candles[i].position.y-.085))<1e-8,'蜡烛底面由烛台承托');});
 const outerBounds=new THREE.Box3().setFromObject(outside);
 for(const opened of [0,.25,.5,.75,1]){chalet.door.setOpen(opened);chalet.door.update(1,true);chalet.root.updateMatrixWorld(true);
 assert(!outerBounds.intersectsBox(new THREE.Box3().setFromObject(chalet.door.leaf)),'松枝避开整个门扇扫掠范围');}
 const needleBatch=outside.getObjectByName('porch-pine-swag-pine-needles');
 assert(needleBatch.isInstancedMesh&&needleBatch.count>=200,'针叶合成一个实例批次');
 console.log(JSON.stringify({triangles,meshes,realtimeLights:lights,sillContacts:branches.count/2,candles:candles.length,doorAngles:5}));
})().catch(e=>{console.error(e);process.exitCode=1});
