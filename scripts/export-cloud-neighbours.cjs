const fs = require('node:fs');
const path = require('node:path');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async()=>{
 const {load,THREE}=await createSceneLoader();
 const world=load('src/lib/scene/landscape.ts').createLandscape();
 const root=world.root.getObjectByName('winter-neighbourhood');
 world.root.updateMatrixWorld(true);
 const out=path.resolve('src/assets/models/neighbours');fs.mkdirSync(out,{recursive:true});
 const result=[];
 for(let id=1;id<=3;id++){
  const home=root.getObjectByName(`neighbour-house-${id}`), inverse=home.matrixWorld.clone().invert(), slots=[], groups=new Map();
  let originalDraws=0,originalTriangles=0;
  home.traverse(mesh=>{
   if(!mesh.isMesh||!mesh.visible||['stone-footing','doorstep'].includes(mesh.name))return;
   if(Array.isArray(mesh.material))throw Error('多材质源需要逐primitive导出');
   originalDraws++;const source=mesh.geometry.index?mesh.geometry.toNonIndexed():mesh.geometry.clone();
   const material=mesh.material;
   let slot=slots.indexOf(material);if(slot<0){slot=slots.length;slots.push(material);}
   const key=`slot-${slot}`;let g=groups.get(key);if(!g){g={name:key,positions:[],normals:[],uv:[],colors:[],material:slot,names:[],color:material.color?.toArray()||[1,1,1],roughness:material.roughness??1,metalness:material.metalness??0,emissive:material.emissive?.toArray()||[0,0,0]};groups.set(key,g);}g.names.push(mesh.name);
   const position=source.attributes.position,normal=source.attributes.normal,uv=source.attributes.uv;
   const m=new THREE.Matrix4(),instance=new THREE.Matrix4(),normalM=new THREE.Matrix3(),p=new THREE.Vector3(),n=new THREE.Vector3(),tint=new THREE.Color();
   for(let i=0;i<(mesh.isInstancedMesh?mesh.count:1);i++){
    m.multiplyMatrices(inverse,mesh.matrixWorld);if(mesh.isInstancedMesh){mesh.getMatrixAt(i,instance);m.multiply(instance);}normalM.getNormalMatrix(m);tint.setRGB(1,1,1);if(mesh.isInstancedMesh&&mesh.instanceColor)mesh.getColorAt(i,tint);
    for(let j=0;j<position.count;j++){p.fromBufferAttribute(position,j).applyMatrix4(m);n.fromBufferAttribute(normal,j).applyNormalMatrix(normalM);g.positions.push(...p.toArray());g.normals.push(...n.toArray());g.uv.push(uv?uv.getX(j):0,uv?uv.getY(j):0);g.colors.push(tint.r,tint.g,tint.b);}
    originalTriangles+=position.count/3;
   }source.dispose();
  });
  const data={id,units:'meters',axis:'Y',source:'current christmas-atelier near-neighbour production geometry',originalDraws,originalTriangles,groups:[...groups.values()]};
  fs.writeFileSync(path.join(out,`neighbour-${id}-source.json`),JSON.stringify(data));result.push({id,originalDraws,originalTriangles,mergedDraws:groups.size});
 }
 fs.writeFileSync(path.join(out,'source-manifest.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
})();
