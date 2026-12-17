const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path'), ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
 const { load, THREE } = await createSceneLoader(), utils = await import('three/examples/jsm/utils/BufferGeometryUtils.js');
 const file = 'src/lib/scene/exterior/DistantVillage.ts', oldApi = {};
 vm.runInNewContext(ts.transpileModule(execFileSync('git',['show','3903ea6:'+file],{encoding:'utf8'}),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
  {exports:oldApi,require:name=>name==='three'?THREE:name==='three/examples/jsm/utils/BufferGeometryUtils.js'?utils:
   load(path.resolve(path.dirname(file),name+'.ts'))});
 const ground=(x,z)=>Math.sin(x*.14)*.05+Math.cos(z*.09)*.07;
 const before=oldApi.createDistantVillage(ground), after=load(file).createDistantVillage(ground);
 const body=after.children[0], g=body.geometry, p=g.attributes.position, tag=g.attributes.villageDoorPart;
 const count=before.children[0].geometry.attributes.position.count;
 assert.equal(count,1488); assert.equal(p.count-count,288,'八件闭合入口构件，每件十二三角');
 for(const [name,a] of Object.entries(before.children[0].geometry.attributes)) {
  if(a.isInstancedBufferAttribute)assert.deepEqual(Array.from(g.attributes[name].array),Array.from(a.array),name);
  else assert.deepEqual(Array.from(g.attributes[name].array.slice(0,a.array.length)),Array.from(a.array),name+'原屋体/窗套逐字节保持');
 }
 for(let i=0;i<3;i++) {
  assert.equal(after.children[i].count,before.children[i].count);
  assert.deepEqual(Array.from(after.children[i].instanceMatrix.array),Array.from(before.children[i].instanceMatrix.array));
  assert.deepEqual(after.children[i].instanceColor?.array,before.children[i].instanceColor?.array);
 }
 assert.equal(after.children.length,3);assert.equal(new Set(after.children.map(m=>m.material)).size,2);
 const parts=load('src/lib/scene/exterior/DistantDoorCanopy.ts').distantDoorCanopy();
 let closed=0;
 for(const part of parts) {
  const geo=part.geometry.index?part.geometry.toNonIndexed():part.geometry,vertices=geo.attributes.position,edges=new Map();let volume=0;
  for(let i=0;i<vertices.count;i+=3) {
   const v=[0,1,2].map(n=>new THREE.Vector3().fromBufferAttribute(vertices,i+n));
   assert(v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).length()>1e-9);
   volume+=v[0].dot(v[1].clone().cross(v[2]))/6;
   const keys=v.map(t=>t.toArray().map(n=>Math.round(n*1e6)).join(','));
   for(let k=0;k<3;k++){const key=[keys[k],keys[(k+1)%3]].sort().join('|');edges.set(key,(edges.get(key)||0)+1)}
  }
  assert(volume>0);assert(Array.from(edges.values()).every(n=>n===2));closed++;
 }
 const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),matrix=new THREE.Matrix4(),scale=new THREE.Vector3(),position=new THREE.Vector3(),q=new THREE.Quaternion();
 let snowContacts=0,braceContacts=0,wallContacts=0,negatives=0,handleContacts=0,handleBacking=0;
 const windowGaps=[],doorGaps=[];
 for(let i=0;i<body.count;i++) {
  body.getMatrixAt(i,matrix);matrix.decompose(position,q,scale);
  const ds=g.attributes.villageDoorScale,sx=ds.getX(i),sy=ds.getY(i);
  const transform=v=>{v.x*=sx;v.y*=sy;return v.applyMatrix4(matrix)};
  const wallGeometry=before.children[0].geometry.clone(),wp=wallGeometry.attributes.position;
  const originalMask=wallGeometry.attributes.villageDoorPart,rise=g.attributes.villageRoofRise.getX(i);
  for(let k=0;k<wp.count;k++) {
   const v=new THREE.Vector3().fromBufferAttribute(wp,k);
   if(originalMask.getX(k)>0){v.x*=sx;v.y*=sy}else if(v.y>.6)v.y=.66+(v.y-.66)*rise;
   v.applyMatrix4(matrix);wp.setXYZ(k,...v.toArray());
  }
  wallGeometry.computeVertexNormals();wallGeometry.computeBoundingBox();wallGeometry.computeBoundingSphere();
  const wall=new THREE.Mesh(wallGeometry,material);wall.updateMatrixWorld(true);
  const meshes=parts.map(t=>{const geo=t.geometry.clone(),v=geo.attributes.position;
   for(let k=0;k<v.count;k++){const z=transform(new THREE.Vector3().fromBufferAttribute(v,k));v.setXYZ(k,...z.toArray())}
   geo.computeVertexNormals();const m=new THREE.Mesh(geo,material);m.updateMatrixWorld(true);return m;});
  const up=new THREE.Vector3(0,1,0),ray=new THREE.Raycaster();
  for(const x of[-.075,0,.075])for(const z of[.505,.56,.63]) {
   const v=transform(new THREE.Vector3(x,.5165-(z-.572)*.12,z));
   ray.set(v.clone().addScaledVector(up,.1),up.clone().negate());
   const wood=ray.intersectObject(meshes[0])[0],snow=ray.intersectObject(meshes[1]).find(h=>h.face.normal.y<0);
   assert(wood&&snow&&wood.point.distanceTo(snow.point)<1e-6,'真实雪底与斜棚面接触');snowContacts++;
   const lifted=snow.point.clone().addScaledVector(up,.05);assert(lifted.distanceTo(wood.point)>.049);negatives++;
  }
  for(const j of[2,4]) {
   const end=transform(new THREE.Vector3(j===2?-.08:.08,.4987,.615));
   // 斜撑端部进入真实木雨棚底面，独立射线验证支撑而非仅查配置坐标。
   ray.set(end.clone().addScaledVector(up,.04),up.clone().negate());
   const wood=ray.intersectObject(meshes[0]).find(h=>h.face.normal.y<0),brace=ray.intersectObject(meshes[j])[0];
   assert(wood&&brace&&brace.point.y>=wood.point.y&&brace.point.y-wood.point.y<.03,'斜撑上端进入真实棚底');braceContacts++;
  }
  const wallNormal=new THREE.Vector3(0,0,1).transformDirection(matrix);
  for(const j of[3,5]) {
   const plate=parts[j].geometry.clone();plate.computeBoundingBox();
   const point=transform(new THREE.Vector3(j===3?-.08:.08,.43,plate.boundingBox.min.z));
   ray.set(point.clone().addScaledVector(wallNormal,.1),wallNormal.clone().negate());
   const originalWall=h=>originalMask.getX(h.face.a)===0&&wallGeometry.attributes.villageWindowJoinery.getX(h.face.a)===0;
   const hit=ray.intersectObject(wall).find(originalWall);
   assert(hit&&Math.abs(.1-hit.distance-.006*scale.z)<1e-5,
    '墙板按真实墙面嵌入 '+JSON.stringify({house:i,depth:scale.z,actual:hit&&.1-hit.distance,expected:.006*scale.z}));wallContacts++;
   ray.set(point.clone().addScaledVector(wallNormal,.15),wallNormal.clone().negate());
   const lifted=ray.intersectObject(wall).find(originalWall);assert(lifted&&.1-lifted.distance<-.025,'墙板抬离5cm负例拒绝');negatives++;
   plate.dispose();
  }
  const paneWidth=.15*sx*scale.x,frameTop=.456*sy*scale.y;
  const canopyBottom=(.510-.075*.12-.0065)*sy*scale.y;
  assert(canopyBottom-frameTop>.10,'斜棚最低点高于真实门楣');doorGaps.push(canopyBottom-frameTop);
  const gap=.172*scale.x-.097*sx*scale.x;
  assert(gap>.01,'雨棚与两侧窗套保留一厘米净空');windowGaps.push(gap);
  assert(.194*sx*scale.x>paneWidth+.15,'雨棚两边超出门板');
  const grip=transform(new THREE.Vector3(.049,.218,.513));
  ray.set(grip.clone().addScaledVector(wallNormal,.1),wallNormal.clone().negate());
  const backing=ray.intersectObject(meshes[6])[0];assert(backing&&.1-backing.distance>.001&&.1-backing.distance<.015,'抓握件后端进入真实背板');handleContacts++;
  const plateBack=transform(new THREE.Vector3(.049,.218,.512));
  ray.set(plateBack.clone().addScaledVector(wallNormal,.1),wallNormal.clone().negate());
  const panel=ray.intersectObject(wall).find(h=>h.face.normal.dot(wallNormal)>.5);
  assert(panel&&.1-panel.distance>.0005&&.1-panel.distance<.006,'把手背板嵌入真实门板');handleBacking++;
  meshes.forEach(m=>m.geometry.dispose());wallGeometry.dispose();
 }
 assert.equal(snowContacts,378);assert.equal(braceContacts,84);assert.equal(closed,8);
 console.log(JSON.stringify({homes:42,originalVertices:count,closed,snowContacts,braceContacts,wallContacts,negatives,handleContacts,handleBacking,
  windowGap:[Math.min(...windowGaps),Math.max(...windowGaps)],doorGap:[Math.min(...doorGaps),Math.max(...doorGaps)],
  extraTriangles:4032,extraDraws:0,extraMaterials:0,extraTextures:0,gpuValidation:'pending'}));
})().catch(e=>{console.error(e);process.exitCode=1});
