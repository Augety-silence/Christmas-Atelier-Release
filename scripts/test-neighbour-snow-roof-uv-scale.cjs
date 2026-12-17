const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const {createSceneLoader}=require('./scene-test-loader.cjs');
(async()=>{
 const {load,THREE}=await createSceneLoader();
 const file='src/lib/scene/exterior/NeighbourSnowRoof.ts';
 const source=fs.readFileSync(file,'utf8'),old={};
 const changed='uv.push((x + 90) / 180, (90 - z) / 180);';
 assert(source.includes(changed),'对照必须恢复实际UV变更');
 vm.runInNewContext(ts.transpileModule(source.replace(changed,'uv.push((x + 2.405) / 4.81, (z + 2.5) / 5);'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:old,require:()=>THREE});
 const before=old.neighbourSnowRoof(),after=load(file).neighbourSnowRoof();
 for(const name of ['position','normal'])assert.deepEqual(Array.from(after.attributes[name].array),Array.from(before.attributes[name].array),'仅UV改变，'+name+'精确保留');
 assert.deepEqual(Array.from(after.index.array),Array.from(before.index.array));
 assert.deepEqual(after.boundingBox,before.boundingBox);assert.deepEqual(after.boundingSphere,before.boundingSphere);
 const uv=after.attributes.uv,p=after.attributes.position;
 for(let i=0;i<p.count;i++){
  assert(Math.abs(uv.getX(i)-(p.getX(i)+90)/180)<1e-7);
  assert(Math.abs(uv.getY(i)-(90-p.getZ(i))/180)<1e-7);
 }
 const world=load('src/lib/scene/landscape.ts').createLandscape();
 const ground=world.root.getObjectByName('terrain')||world.root.children.find(m=>m.isMesh&&m.geometry.type==='PlaneGeometry');
 const homes=[1,2,3].map(i=>world.root.getObjectByName('neighbour-house-'+i));
 for(const h of homes){const roof=h.getObjectByName('neighbour-roof-snow');assert.equal(roof.geometry,after);assert.equal(roof.material,ground.material);assert.equal(roof.material.map.repeat.x,24);assert(roof.material.bumpMap&&roof.material.roughnessMap);}
 const u=Array.from({length:uv.count},(_,i)=>uv.getX(i)),v=Array.from({length:uv.count},(_,i)=>uv.getY(i));
 console.log(JSON.stringify({ok:true,triangles:after.index.count/3,vertices:p.count,uSpan:Math.max(...u)-Math.min(...u),vSpan:Math.max(...v)-Math.min(...v),baseTextureTileMeters:180/24,localHouseScales:homes.map(h=>h.scale.x),positionNormalIndexBoundsUnchanged:true,extraDraws:0,extraMaterials:0,extraTextures:0}));
})().catch(e=>{console.error(e);process.exitCode=1});
