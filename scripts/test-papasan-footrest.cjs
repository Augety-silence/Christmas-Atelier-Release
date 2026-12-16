const assert=require('node:assert/strict');
const {createSceneLoader}=require('./scene-test-loader.cjs');
(async()=>{
 const {load,THREE}=await createSceneLoader(),f=load('src/lib/scene/home/ImportedFurniture.ts');
 const original=f.createModernOttoman(false),footrest=f.createModernOttoman(false,'footrest'),chair=f.createModernLounge('lazy-chaise',1.08,false);
 const box=o=>{o.updateWorldMatrix(true,true);return new THREE.Box3().setFromObject(o,true)};
 const size=o=>box(o).getSize(new THREE.Vector3());
 const a=size(original),b=size(footrest),c=size(chair);
 assert(Math.abs(c.x-1.08)<1e-6);assert(Math.abs(b.x-.58)<1e-6);
 assert(b.y>=.29&&b.y<=.34&&b.y<a.y*.65,'搁脚凳连垫显著降低至29–34cm');
 const ray=new THREE.Raycaster(new THREE.Vector3(0,1.5,.06),new THREE.Vector3(0,-1,0));
 const seat=ray.intersectObject(chair,true)[0];assert(seat);
 assert(seat.point.y-b.y>.04&&seat.point.y-b.y<.15,'搁脚面低于真实藤椅坐面4–15cm');
 assert(b.x/c.x>.50&&b.x/c.x<.56,'脚凳约为藤椅宽度的一半');
 assert(Math.abs(box(footrest).min.y)<1e-7,'新脚凳仍贴地');
 const model=footrest.getObjectByName('imported-furniture-model'),oldModel=original.getObjectByName('imported-furniture-model');
 const meshes=o=>{const a=[];o.traverse(m=>{if(m.isMesh)a.push(m)});return a};
 const old=meshes(oldModel),next=meshes(model);assert.equal(next.length,old.length);
 next.forEach((m,i)=>{assert.equal(m.geometry,old[i].geometry,'保留共享原皮面顶点和纹理坐标');assert.equal(m.material,old[i].material);});
 const pad=footrest.getObjectByName('ottoman-cream-soft-topper'),body=pad.getObjectByName('cushion-soft-body');
 const bounds=box(pad);let minimum=Infinity,maximum=-Infinity,samples=0;
 for(let ix=0;ix<23;ix++)for(let iz=0;iz<15;iz++){
  const x=-.20+ix*.40/22,z=-.115+iz*.23/14;
  ray.set(new THREE.Vector3(x,1,z),new THREE.Vector3(0,-1,0));const support=ray.intersectObject(model,true)[0];assert(support);
  ray.set(new THREE.Vector3(x,bounds.min.y-.1,z),new THREE.Vector3(0,1,0));const bottom=ray.intersectObject(body)[0];assert(bottom);
  const gap=bottom.point.y-support.point.y;minimum=Math.min(minimum,gap);maximum=Math.max(maximum,gap);samples++;
 }
 assert(minimum>=0&&maximum<=.003,`新软垫承托间隙${minimum}至${maximum}`);
 const again=f.createModernOttoman(false);assert.deepEqual(size(again).toArray(),a.toArray(),'新配置不串改原模板或原尺寸');
 console.log(JSON.stringify({original:a.toArray(),footrest:b.toArray(),chair:c.toArray(),seatHeight:seat.point.y,footrestBelowSeat:seat.point.y-b.y,contact:{samples,minimum,maximum},originalAssetShared:true},null,2));
})().catch(e=>{console.error(e);process.exitCode=1});
