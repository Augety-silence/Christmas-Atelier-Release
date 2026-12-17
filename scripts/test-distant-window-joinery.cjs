const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
 const { load, THREE } = await createSceneLoader();
 const utils = await import('three/examples/jsm/utils/BufferGeometryUtils.js');
 const file = 'src/lib/scene/exterior/DistantVillage.ts';
 const oldSource = execFileSync('git', ['show', '99ee2de:' + file], { encoding: 'utf8' });
 const oldApi = {};
 vm.runInNewContext(ts.transpileModule(oldSource, { compilerOptions: { module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2022 } }).outputText, { exports: oldApi, require: name => name === 'three' ? THREE :
  name === 'three/examples/jsm/utils/BufferGeometryUtils.js' ? utils : load(path.resolve(path.dirname(file), name + '.ts')) });
 const ground = (x,z) => Math.sin(x * .14) * .05 + Math.cos(z * .09) * .07;
 const before = oldApi.createDistantVillage(ground), after = load(file).createDistantVillage(ground);
 const body = after.children[0], previous = before.children[0];
 const g = body.geometry, p = g.attributes.position, tag = g.attributes.villageWindowJoinery;
 const oldCount = previous.geometry.attributes.position.count;
 assert.equal(oldCount, 648);
 assert.equal(Array.from(tag.array).filter(v=>v>0).length,840,'五实体窗组保持原840顶点');
 assert.equal(p.count-oldCount-840,288,'雨棚新增独立顶点由入口专项验证');
 assert(Array.from(tag.array.slice(0, oldCount)).every(v => v === 0));
 for (const name of ['position','normal','uv','color','villageSurface','villageDoorPart']) {
  const a = previous.geometry.attributes[name].array, b = g.attributes[name].array.slice(0,a.length);
  assert(Buffer.from(a.buffer,a.byteOffset,a.byteLength).equals(Buffer.from(b.buffer,b.byteOffset,b.byteLength)), name + '原屋体逐字节保持');
 }
 for (let i=0;i<3;i++) {
  assert.deepEqual(Array.from(after.children[i].instanceMatrix.array), Array.from(before.children[i].instanceMatrix.array));
  if (before.children[i].instanceColor) assert.deepEqual(Array.from(after.children[i].instanceColor.array), Array.from(before.children[i].instanceColor.array));
  else assert.equal(after.children[i].instanceColor, null);
  assert.equal(after.children[i].count,before.children[i].count);
 }
 assert.equal(after.children.length,3); assert.equal(new Set(after.children.map(m=>m.material)).size,2);
 assert.equal(g.attributes.villageDoorPart.array.filter(v=>v===1).length,144);
 const shader={vertexShader:THREE.ShaderLib.basic.vertexShader,fragmentShader:THREE.ShaderLib.basic.fragmentShader,uniforms:{}};
 body.material.onBeforeCompile(shader,{});
 assert.equal(shader.uniforms.villageGlassMap.value,after.children[2].material.map,'暗玻璃复用唯一暖窗图集');
 for(let i=0;i<tag.count;i++)if(tag.getX(i)>10)
  assert(Math.abs(g.attributes.villageSurface.getX(i)-(5+(tag.getX(i)-11)*.01))<1e-6,'五玻璃图集格按真实顶点标记');
 assert(shader.vertexShader.includes('vVillageGlassUv = uv;') && shader.fragmentShader.includes('texture2D(villageGlassMap, atlasUv)'));
 const { VILLAGE_WINDOW_PANES: panes } = load('src/lib/scene/exterior/DistantWindowJoinery.ts');
 function subset(id) {
  const v=[];for(let i=0;i<p.count;i++)if(tag.getX(i)===id)v.push(p.getX(i),p.getY(i),p.getZ(i));
  return new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(v,3));
 }
 const parts = Array.from({length:15},(_,i)=>subset(i+1)); let closed=0;
 for(const geo of parts) {
  const vertices=geo.attributes.position,edges=new Map(); let volume=0;
  for(let i=0;i<vertices.count;i+=3) {
   const points=[0,1,2].map(j=>new THREE.Vector3().fromBufferAttribute(vertices,i+j));
   assert(points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])).length()>1e-9);
   volume+=points[0].dot(points[1].clone().cross(points[2]))/6;
   const keys=points.map(v=>v.toArray().map(n=>Math.round(n*1e6)).join(','));
   for(let j=0;j<3;j++){const k=[keys[j],keys[(j+1)%3]].sort().join('|');edges.set(k,(edges.get(k)||0)+1)}
  }
  assert(volume>0);assert(Array.from(edges.values()).every(n=>n===2),'空心窗套与窗台各自闭合');closed++;
 }
 let holes=0,contacts=0,negative=0,sillContacts=0,doorChecks=0,darkGlass=0; const gaps=[];
 const mat = new THREE.MeshBasicMaterial({side:THREE.DoubleSide}), ray=new THREE.Raycaster();
 const transforms=[], point=new THREE.Vector3(), q=new THREE.Quaternion(), scale=new THREE.Vector3();
 for(let i=0;i<42;i++) {
  const m=new THREE.Matrix4();body.getMatrixAt(i,m);m.decompose(point,q,scale);transforms.push(m);
  const rise=g.attributes.villageRoofRise.getX(i), ds=g.attributes.villageDoorScale;
  const pose=(v,door=false)=>{if(door){v.x*=ds.getX(i);v.y*=ds.getY(i)}else if(v.y>.6)v.y=.66+(v.y-.66)*rise;return v};
  const original = new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(Array.from(previous.geometry.attributes.position.array),3));
  for(let j=0;j<oldCount;j++){const v=pose(new THREE.Vector3().fromBufferAttribute(original.attributes.position,j),g.attributes.villageDoorPart.getX(j)>0);original.attributes.position.setXYZ(j,v.x,v.y,v.z)}
  original.computeVertexNormals();const wall=new THREE.Mesh(original,mat);wall.matrixAutoUpdate=false;wall.matrix.copy(m);wall.updateMatrixWorld(true);
  panes.forEach((pane,index)=>{
   const local = v => v.applyAxisAngle(new THREE.Vector3(0,1,0),pane.turn).add(new THREE.Vector3(pane.x,pane.y,pane.z));
   const normal=new THREE.Vector3(0,0,1).applyAxisAngle(new THREE.Vector3(0,1,0),pane.turn).transformDirection(m);
   const paneMesh=new THREE.Mesh(parts[10+index].clone(),mat);
   for(let j=0;j<paneMesh.geometry.attributes.position.count;j++) {
    const v=pose(new THREE.Vector3().fromBufferAttribute(paneMesh.geometry.attributes.position,j));
    paneMesh.geometry.attributes.position.setXYZ(j,v.x,v.y,v.z);
   }
   paneMesh.geometry.computeVertexNormals();paneMesh.matrixAutoUpdate=false;paneMesh.matrix.copy(m);paneMesh.updateMatrixWorld(true);
   const panePoint=pose(local(new THREE.Vector3())).applyMatrix4(m);
   ray.set(panePoint.clone().addScaledVector(normal,.1),normal.clone().negate());
   const glassHit=ray.intersectObject(paneMesh)[0];assert(glassHit && glassHit.distance>.101 && glassHit.distance<.106,
    '全部窗位有实体暗玻璃，暖窗图集在其外面保留1–6mm净空');darkGlass++;paneMesh.geometry.dispose();
   for(const sign of[-1,1]) {
    const back=pose(local(new THREE.Vector3(sign*(pane.w/2+.004),0,-.003))).applyMatrix4(m);
    ray.set(back.clone().addScaledVector(normal,.1),normal.clone().negate());
    const hit=ray.intersectObject(wall)[0];assert(hit);const embed=.1-hit.distance;
    assert(embed>.001 && embed<.005,'真实窗套背板嵌墙1–5mm');contacts++;
    const lifted=back.clone().addScaledVector(normal,.05);
    ray.set(lifted.clone().addScaledVector(normal,.1),normal.clone().negate());
    const wrong=ray.intersectObject(wall)[0];assert(wrong && .1-wrong.distance<-.04,'抬离墙5cm负例拒绝');negative++;
   }
   const frame=parts[index*2].clone(),sill=parts[index*2+1].clone();
   for(const geo of[frame,sill]) {for(let j=0;j<geo.attributes.position.count;j++){const v=pose(new THREE.Vector3().fromBufferAttribute(geo.attributes.position,j));geo.attributes.position.setXYZ(j,v.x,v.y,v.z)}geo.computeBoundingBox();}
   const overlap=sill.boundingBox.max.y-frame.boundingBox.min.y;
   assert(Math.abs(overlap-.0035*(pane.y>.66?rise:1))<1e-6,'窗台与下框按真实屋顶抬升比例搭接');sillContacts++;
   if(i<3){const mesh=new THREE.Mesh(frame,mat);mesh.updateMatrixWorld(true);
    for(const x of[-.4,0,.4])for(const y of[-.4,0,.4]){const origin=pose(local(new THREE.Vector3(x*pane.w,y*pane.h,.1)));ray.set(origin,new THREE.Vector3(0,0,-1).applyAxisAngle(new THREE.Vector3(0,1,0),pane.turn));assert.equal(ray.intersectObject(mesh).length,0,'空心窗洞保留玻璃图集视野');holes++;}
   }
   if(index<2){const doorHalf=.093*ds.getX(i)*scale.x;const gap=(Math.abs(pane.x)-pane.w/2-.008)*scale.x-doorHalf;assert(gap>.025,'新增窗套不挤占原米制入口');gaps.push(gap);doorChecks++;}
   frame.dispose();sill.dispose();
  });original.dispose();
 }
 assert.equal(contacts,420);assert.equal(negative,420);assert.equal(sillContacts,210);assert.equal(holes,135);assert.equal(doorChecks,84);
 assert.equal(darkGlass,210);
 console.log(JSON.stringify({ok:true,originalVertices:oldCount,newTriangles:280,totalAddedTriangles:11760,
  originalGeometryAndInstancesIdentical:true,closedParts:closed,contacts,negative,sillContacts,holes,doorChecks,darkGlass,
  doorClearance:[Math.min(...gaps),Math.max(...gaps)],batches:3,addedDraws:0,addedMaterials:0,addedTextures:0}));
})().catch(e=>{console.error(e);process.exitCode=1});
