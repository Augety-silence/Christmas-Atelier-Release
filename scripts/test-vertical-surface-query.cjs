const assert=require('node:assert/strict');
const {createSceneLoader}=require('./scene-test-loader.cjs');
(async()=>{
 const {load,THREE}=await createSceneLoader(),{createVerticalSurfaceQuery}=load('src/lib/scene/home/VerticalSurfaceQuery.ts');
 let samples=0,maxError=0;
 for(const transform of [[0,0,0,1,1,1],[2,.7,-1,.8,.6,1.2],[-2,.4,3,-.9,1.1,.7]]){
  const group=new THREE.Group(),surface=new THREE.Mesh(new THREE.SphereGeometry(.5,32,24),new THREE.MeshStandardMaterial({side:THREE.DoubleSide}));group.add(surface);group.position.set(...transform.slice(0,3));group.scale.set(...transform.slice(3));group.rotation.y=.37;group.updateWorldMatrix(true,true);
  const bounds=new THREE.Box3().setFromObject(group,true),query=createVerticalSurfaceQuery(group,true,bounds),ray=new THREE.Raycaster();
  const original=surface.geometry.index.array.slice();
  for(let iz=0;iz<=24;iz++)for(let ix=0;ix<=24;ix++)for(const up of [false,true]){
   ray.set(new THREE.Vector3(THREE.MathUtils.lerp(bounds.min.x-.01,bounds.max.x+.01,ix/24),up?bounds.min.y-.1:bounds.max.y+.1,THREE.MathUtils.lerp(bounds.min.z-.01,bounds.max.z+.01,iz/24)),new THREE.Vector3(0,up?1:-1,0));
   const old=ray.intersectObject(group,true)[0],fast=query.first(ray);assert.equal(!!fast,!!old);if(old){const error=old.point.distanceTo(fast.point);maxError=Math.max(maxError,error);assert(error<1e-9);}samples++;
  }
  ray.set(new THREE.Vector3(transform[0],transform[1],transform[2]+2),new THREE.Vector3(0,0,-1));assert.equal(!!query.first(ray),!!ray.intersectObject(group,true)[0],'倾斜射线回退原实现');
  assert.deepEqual(surface.geometry.index.array,original);assert(query.stats.selectedTriangles<query.stats.fullTriangles*query.stats.queries*.12,'实际垂直候选远少于全三角遍历');
  query.dispose();assert.throws(()=>query.first(ray),'释放后不保留临时几何');
 }
 console.log(JSON.stringify({samples,maxError,transforms:3,mirroredAndNonUniform:true,sourceTopologyPreserved:true,obliqueFallback:true}));
})().catch(e=>{console.error(e);process.exitCode=1});
