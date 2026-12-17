const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async()=>{
 const {load,THREE}=await createSceneLoader();
 const {root}=load('src/lib/scene/fireplace.ts').createFireplace();root.updateMatrixWorld(true);
 const garland=root.getObjectByName('mantel-resting-evergreen');assert(garland,'壁炉架新增平放常青枝束');
 const mesh=garland.getObjectByName('mantel-evergreen-branches'),p=mesh.geometry.attributes.position;
 const timber=root.children.find(o=>o.isMesh&&o.material.name==='interior-oak-mantel');assert(timber);
 for(const key of['map','bumpMap','roughnessMap'])assert.equal(mesh.material[key],timber.material[key],'贴图身份复用 '+key);
 assert.notEqual(mesh.material,timber.material);assert.equal(timber.material.color.getHexString(),'a78a64');
 assert.equal(mesh.castShadow,false);assert.equal(garland.userData.cameraObstacle,false);assert.equal(garland.children.length,1);
 const pieces=garland.userData.pieces,counts={};let closed=0,contacts=0,negatives=0;const stems=[];
 const ray=new THREE.Raycaster(),material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),g=mesh.geometry;
 for(const part of pieces) {
  counts[part.kind]=(counts[part.kind]||0)+1;const positions=Array.from(p.array.slice(part.start*3,(part.start+part.count)*3));
  const geometry=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  const edges=new Map();let volume=0;
  for(let i=0;i<part.count;i+=3){const v=[0,1,2].map(j=>new THREE.Vector3().fromBufferAttribute(geometry.attributes.position,i+j));
   assert(v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).length()>1e-10);
   volume+=v[0].dot(v[1].clone().cross(v[2]))/6;
   const keys=v.map(q=>q.toArray().map(n=>Math.round(n*1e7)).join(','));
   for(let j=0;j<3;j++){const key=[keys[j],keys[(j+1)%3]].sort().join('|');edges.set(key,(edges.get(key)||0)+1)}
  }
  assert(volume>0,'针叶和茎均具有闭合体积');assert(Array.from(edges.values()).every(v=>v===2));closed++;
  geometry.computeBoundingBox();const bounds=geometry.boundingBox;
  if(part.kind==='spine'){
   assert(bounds.min.y>=-1e-7&&bounds.min.y<.0005,'主枝平放接触木架，最多半毫米离面');
   const probe=new THREE.Mesh(geometry,material);probe.updateMatrixWorld(true);stems.push(probe);
   const low=new THREE.Vector3();let nearest=Infinity;
   for(let i=0;i<part.count;i++)if(geometry.attributes.position.getY(i)<nearest){nearest=geometry.attributes.position.getY(i);low.fromBufferAttribute(geometry.attributes.position,i)}
   low.applyMatrix4(mesh.matrixWorld);ray.set(low.clone().add(new THREE.Vector3(0,.1,0)),new THREE.Vector3(0,-1,0));
   const hit=ray.intersectObject(timber)[0];assert(hit&&Math.abs(.1-hit.distance)<.0005,'原木架真实射线承托');contacts++;
   ray.set(low.clone().add(new THREE.Vector3(0,.15,0)),new THREE.Vector3(0,-1,0));const lifted=ray.intersectObject(timber)[0];
   assert(lifted&&lifted.distance-.1>.049,'抬起五厘米的悬空负例拒绝');negatives++;
  } else geometry.dispose();
 }
 assert.deepEqual(counts,{spine:8,twig:19,needle:342});assert.equal(closed,369);
 const probeFor=part=>{
  const geometry=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(
   Array.from(p.array.slice(part.start*3,(part.start+part.count)*3)),3));
  const probe=new THREE.Mesh(geometry,material);probe.updateMatrixWorld(true);return probe;
 };
 const inside=(point,probe)=>{
  ray.set(point,new THREE.Vector3(.237,.873,.411).normalize());
  const distances=ray.intersectObject(probe).filter(h=>h.distance>1e-7).map(h=>h.distance);
  const unique=distances.filter((d,i)=>i===0||Math.abs(d-distances[i-1])>1e-7);
  return unique.length%2===1;
 };
 let twigContacts=0,needleContacts=0,rootNegatives=0;
 for(let i=0;i<19;i++) {
  const twigPart=pieces[8+i*19],twig=probeFor(twigPart);assert.equal(twigPart.kind,'twig');
  const vertices=twig.geometry.attributes.position;
  const roots=Array.from({length:vertices.count},(_,j)=>new THREE.Vector3().fromBufferAttribute(vertices,j))
   .filter(point=>stems.some(stem=>inside(point,stem)));
  assert(roots.length>0,'支枝根部进入实际主枝壳');twigContacts++;
  assert(!stems.some(stem=>inside(roots[0].clone().add(new THREE.Vector3(0,.05,0)),stem)),'支枝抬离5cm负例拒绝');rootNegatives++;
  for(let j=0;j<18;j++) {
   const part=pieces[9+i*19+j];assert.equal(part.kind,'needle');
   const roots=[];for(let k=part.start;k<part.start+part.count;k++) {
    const point=new THREE.Vector3().fromBufferAttribute(p,k);if(inside(point,twig))roots.push(point);
   }
   assert(roots.length>0,'针叶根部进入实际枝茎壳');needleContacts++;
   assert(!inside(roots[0].clone().add(new THREE.Vector3(0,.05,0)),twig),'针叶抬离5cm负例拒绝');rootNegatives++;
  }
  twig.geometry.dispose();
 }
 assert.equal(twigContacts,19);assert.equal(needleContacts,342);
 assert(g.attributes.normal.array.every(Number.isFinite));assert(g.attributes.color.array.every(Number.isFinite));
 const bounds=new THREE.Box3().setFromObject(garland),mantel=new THREE.Box3().setFromObject(timber);
 assert(bounds.min.x>mantel.min.x+.25&&bounds.max.x<mantel.max.x-.25,'两侧蜡烛留出净空');
 assert(bounds.min.z>.16&&bounds.max.z<.60&&bounds.max.y<1.74,'避开石墙和前沿挂袜并保持低矮枝束');
 assert(p.count/3<3600);stems.forEach(m=>m.geometry.dispose());
 console.log(JSON.stringify({closed,counts,contacts,negatives,twigContacts,needleContacts,rootNegatives,
  triangles:p.count/3,meshes:1,newTextures:0,newLights:0,bounds:[bounds.min.toArray(),bounds.max.toArray()]}));
})().catch(e=>{console.error(e);process.exitCode=1});
