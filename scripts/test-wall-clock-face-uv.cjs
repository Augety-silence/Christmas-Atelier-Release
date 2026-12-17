const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const {createSceneLoader}=require('./scene-test-loader.cjs');
(async()=>{
 const {load,THREE}=await createSceneLoader();
 const clock=load('src/lib/scene/props/WallClock.ts').createWallClock();
 const dial=clock.getObjectByName('wall-clock-ivory-dial');clock.updateMatrixWorld(true);
 const old=new THREE.CylinderGeometry(.278,.278,.009,96);old.rotateX(Math.PI/2);old.translate(0,0,.0405);
 for(const key of['position','normal'])assert.deepEqual(dial.geometry.attributes[key].array,old.attributes[key].array,'仅修正表盘UV，原几何保持');
 assert.deepEqual(dial.geometry.index.array,old.index.array);
 const ast=ts.createSourceFile('clock.ts',fs.readFileSync('src/lib/scene/props/WallClock.ts','utf8'),ts.ScriptTarget.Latest,true);
 const face=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='clockFace');assert(face);
 const digits=[];const context=new Proxy({fillText:(text,x,y)=>digits.push({text,x,y})},{get:(t,k)=>t[k]||(()=>{})});
 vm.runInNewContext(face.getText(ast)+';clockFace();',{THREE,document:{createElement:()=>({width:0,height:0,getContext:()=>context})}});
 assert.equal(digits.length,12);assert.equal(dial.material.map.flipY,true);
 const ray=new THREE.Raycaster(),frontUv=(mesh,x,y)=>{ray.set(new THREE.Vector3(x,y,.3),new THREE.Vector3(0,0,-1));const hit=ray.intersectObject(mesh)[0];assert(hit?.uv);return hit.uv};
 const oldMesh=new THREE.Mesh(old,dial.material);oldMesh.updateMatrixWorld(true);
 let maxUVError=0;
 for(const digit of digits){
  const u=digit.x/512,v=1-digit.y/512,x=(u-.5)*.556,y=(v-.5)*.556;
  const uv=frontUv(dial,x,y),error=Math.hypot(uv.x-u,uv.y-v);maxUVError=Math.max(maxUVError,error);
  assert(error<2e-6,'实际'+digit.text+'数字在正确盘面方位，原转90度映射应失败');
 }
 const top=frontUv(dial,0,.19),right=frontUv(dial,.19,0),bottom=frontUv(dial,0,-.19),left=frontUv(dial,-.19,0);
 assert(top.y>.8&&right.x>.8&&bottom.y<.2&&left.x<.2,'12/3/6/9分别向上/右/下/左');
 assert(frontUv(oldMesh,0,.19).distanceTo(top)>.4,'真实原CylinderGeometry的旋转UV必须被拒绝');
 const center=frontUv(dial,0,0),dx=frontUv(dial,.01,0).sub(center),dy=frontUv(dial,0,.01).sub(center);
 assert(dx.x>0&&Math.abs(dx.y)<1e-6&&dy.y>0&&Math.abs(dy.x)<1e-6,'数字字形保持直立且不镜像');
 const p=dial.geometry.attributes.position,n=dial.geometry.attributes.normal,uv=dial.geometry.attributes.uv;let corrected=0,unchanged=0;
 for(let i=0;i<p.count;i++){if(n.getZ(i)>.5)corrected++;else{assert.equal(uv.getX(i),old.attributes.uv.getX(i));assert.equal(uv.getY(i),old.attributes.uv.getY(i));unchanged++;}}
 assert(corrected>0&&unchanged>0);assert.equal(clock.children.length,5);old.dispose();
 console.log(JSON.stringify({digits:12,cardinalsUpright:true,glyphsUpright:true,maxUVError,corrected,unchanged,originalRotationRejected:true,geometryUnchanged:true,meshes:5}));
})().catch(error=>{console.error(error);process.exitCode=1});
