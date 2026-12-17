const assert=require('node:assert/strict');
const {createSceneLoader}=require('./scene-test-loader.cjs');
(async()=>{
 const {load,THREE}=await createSceneLoader();
 const root=load('src/lib/scene/landscape.ts').createLandscape().root.getObjectByName('winter-neighbourhood');
 const smoke=root.getObjectByName('neighbour-chimney-wisps');assert(smoke,'三户烟囱有共享薄烟');
 assert.equal(smoke.userData.cameraObstacle,false);assert(smoke.geometry.isInstancedBufferGeometry);
 assert.equal(smoke.geometry.instanceCount,24);assert.equal(smoke.geometry.index.count/3*24,48);
 assert.equal(smoke.material.depthWrite,false);assert(smoke.material.transparent);assert(!smoke.castShadow);
 const origins=smoke.geometry.attributes.smokeOrigin,phases=smoke.geometry.attributes.smokeOffset;
 const originBytes=origins.array.slice(),phaseBytes=phases.array.slice(),originVersion=origins.version,phaseVersion=phases.version;
 const homes=root.children.filter(o=>o.name.startsWith('neighbour-house-'));root.updateMatrixWorld(true);
 homes.forEach((h,i)=>{const chimney=h.getObjectByName('chimney');const p=h.localToWorld(new THREE.Vector3(-1.2,4.3,-.5));
  for(let n=0;n<8;n++){const j=i*8+n;assert(new THREE.Vector3().fromBufferAttribute(origins,j).distanceTo(p)<1e-5,'烟从真实空心烟道口升起');assert(Math.abs(phases.getX(j)-n/8-i*.07)<1e-6);}
 });
 const shader=smoke.material;assert(shader.vertexShader.includes('fract(smokeCycle + smokeOffset)'));assert(shader.vertexShader.includes('mvPosition.xy += position.xy'));
 assert(shader.fragmentShader.includes('texture2D(smokeMap, vUv)'));assert(shader.fragmentShader.includes('#include <fog_fragment>'));
 for(const t of [0,1.25,72000.011,365*86400+.013,12,20,12]){root.update(t);const phase=shader.uniforms.smokeCycle.value;assert(phase>=0&&phase<1);assert(Math.abs(phase-(t*.15)%1)<1e-8);assert(Number.isFinite(shader.uniforms.smokeWind.value.x));}
 root.update(12);const first=JSON.stringify({cycle:shader.uniforms.smokeCycle.value,wind:shader.uniforms.smokeWind.value.toArray()});root.update(9999);root.update(12);assert.equal(JSON.stringify({cycle:shader.uniforms.smokeCycle.value,wind:shader.uniforms.smokeWind.value.toArray()}),first,'摄影乱序seek能立即复原');
 assert.deepEqual(origins.array,originBytes);assert.deepEqual(phases.array,phaseBytes);assert.equal(origins.version,originVersion);assert.equal(phases.version,phaseVersion);
 for(const t of [-1,NaN,Infinity])assert.throws(()=>root.update(t));
 let meshes=0,triangles=0,lights=0;root.traverse(o=>{if(o.isLight)lights++;if(!o.isMesh)return;meshes++;triangles+=(o.geometry.index?.count||o.geometry.attributes.position.count)/3*(o.geometry.instanceCount||o.count||1);});
 assert(triangles<20000);assert(meshes<=110);assert.equal(lights,0);
 console.log(JSON.stringify({homes:3,puffs:24,smokeDraws:1,smokeTriangles:48,triangles,meshes,newLights:0,staticAttributeVersions:[originVersion,phaseVersion],longTimeAndSeek:true}));
})().catch(e=>{console.error(e);process.exitCode=1;});
