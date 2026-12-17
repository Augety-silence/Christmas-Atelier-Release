import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import ts from 'typescript';
import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js';

// Node does not rasterize images: this wrapper reads the real PNG dimensions only.
globalThis.self=globalThis;
globalThis.createImageBitmap=async blob=>{const a=new DataView(await blob.arrayBuffer());return{width:a.getUint32(16),height:a.getUint32(20),close(){}}};
globalThis.ProgressEvent=class{constructor(type,properties){this.type=type;Object.assign(this,properties)}};
const nativeFetch=globalThis.fetch;
const modelRequests=[];
globalThis.fetch=async(input,options)=>{
  const url=typeof input==='string'?input:input.url;
  if(url.endsWith('.glb'))modelRequests.push(url);
  if(url.startsWith('file:'))return new Response(await fs.readFile(new URL(url)),{status:200});
  return nativeFetch(input,options);
};
globalThis.window={fetch:globalThis.fetch,innerHeight:900};
const directory=path.resolve('src/assets/models/neighbours');
try { await fs.access(path.join(directory,'neighbour-1-source.json')); }
catch { execFileSync(process.execPath,['scripts/export-cloud-neighbours.cjs'],{cwd:process.cwd(),stdio:'pipe'}); }
const manifest=JSON.parse(await fs.readFile(path.join(directory,'cloud-models-manifest.json'),'utf8'));
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const geometryReport=[];
for(const home of manifest.neighbours)for(const model of home.models){
 const source=model.level==='high'?JSON.parse(await fs.readFile(path.join(directory,`neighbour-${home.id}-source.json`),'utf8')):null;
 const fidelity={vertices:0,maxPositionError:0,maxUVError:0,maxColorError:0,maxNormalError:0};
 const bytes=await fs.readFile(path.join(directory,model.file));
 const gltf=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
 let draws=0,triangles=0;
 gltf.scene.traverse(object=>{
  if(!object.isMesh)return;draws++;triangles+=object.geometry.index.count/3;
  for(const attribute of Object.values(object.geometry.attributes))assert(Array.from(attribute.array).every(Number.isFinite));
  assert(object.geometry.getAttribute('uv1'));assert(object.geometry.getAttribute('color'));
  assert.equal(object.material.aoMap.channel,1);assert.equal(object.material.aoMap.image.width,512);assert.equal(object.material.aoMap.image.height,512);
  if(source){
   const slot=Number(object.name.match(/slot-(\d+)/)[1]),group=source.groups.find(group=>group.material===slot),buckets=new Map();
   const position=object.geometry.attributes.position,uv=object.geometry.attributes.uv,normal=object.geometry.attributes.normal,color=object.geometry.attributes.color;
   for(let i=0;i<group.positions.length/3;i++){
    const key=group.positions.slice(i*3,i*3+3).map(value=>Math.round(value*1000)).join(',');
    const bucket=buckets.get(key)||[];bucket.push(i);buckets.set(key,bucket);
   }
   for(let i=0;i<position.count;i++){
    const coordinates=[position.getX(i),position.getY(i),position.getZ(i)],base=coordinates.map(value=>Math.round(value*1000));let best=null;
    for(let x=-1;x<=1&&!best;x++)for(let y=-1;y<=1&&!best;y++)for(let z=-1;z<=1&&!best;z++){
     const candidates=buckets.get([base[0]+x,base[1]+y,base[2]+z].join(','))||[];
     for(const j of candidates){
      const pError=Math.max(...coordinates.map((value,k)=>Math.abs(value-group.positions[j*3+k])));
      const uvError=Math.max(Math.abs(uv.getX(i)-group.uv[j*2]),Math.abs(uv.getY(i)-group.uv[j*2+1]));
      const colorError=Math.max(Math.abs(color.getX(i)-group.colors[j*3]),Math.abs(color.getY(i)-group.colors[j*3+1]),Math.abs(color.getZ(i)-group.colors[j*3+2]));
      const normalError=Math.hypot(normal.getX(i)-group.normals[j*3],normal.getY(i)-group.normals[j*3+1],normal.getZ(i)-group.normals[j*3+2]);
      if(pError<1e-5&&uvError<1e-5&&colorError<1e-5&&normalError<.001){best={pError,uvError,colorError,normalError};break;}
     }
    }
    assert(best,`原模型高档位置/UV/实例色/法线不一致: ${home.id}/${slot}/${i}`);
    fidelity.vertices++;fidelity.maxPositionError=Math.max(fidelity.maxPositionError,best.pError);
    fidelity.maxUVError=Math.max(fidelity.maxUVError,best.uvError);fidelity.maxColorError=Math.max(fidelity.maxColorError,best.colorError);
    fidelity.maxNormalError=Math.max(fidelity.maxNormalError,best.normalError);
   }
  }
 });
 assert.equal(draws,model.draws);assert.equal(triangles,model.triangles);
 assert.equal(bytes.length,model.bytes);assert(draws<home.sourceDraws);
 if(model.level==='high')assert.equal(triangles,home.sourceTriangles);else assert(triangles<home.sourceTriangles);
 geometryReport.push({id:home.id,level:model.level,triangles,draws,bytes:bytes.length,threeGLTFLoaderValidated:true,MeshoptDecoderValidated:true,aoChannel:1,...(source?{sourceFidelity:fidelity}:{})});
 gltf.scene.traverse(object=>{if(!object.isMesh)return;object.geometry.dispose();object.material.aoMap.dispose();object.material.dispose()});
}

const sourceModule=path.resolve('src/lib/scene/exterior/CloudNeighbourModels.ts');
const temporary=path.resolve('scripts/.cloud-model-test-temp.mjs');
const code=ts.transpileModule((await fs.readFile(sourceModule,'utf8')).replaceAll('import.meta.url',JSON.stringify(pathToFileURL(sourceModule).href)),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
await fs.writeFile(temporary,code);
try{
 const {installCloudNeighbourModels,cloudNeighbourLevel}=await import(pathToFileURL(temporary));
 assert.equal(cloudNeighbourLevel(230,'medium'),'medium');assert.equal(cloudNeighbourLevel(250,'medium'),'high');
 assert.equal(cloudNeighbourLevel(200,'high'),'high');assert.equal(cloudNeighbourLevel(190,'high'),'medium');
 assert.equal(cloudNeighbourLevel(85,'medium'),'medium');assert.equal(cloudNeighbourLevel(79,'medium'),'low');
 assert.equal(cloudNeighbourLevel(95,'low'),'low');assert.equal(cloudNeighbourLevel(101,'low'),'medium');
 assert.equal(cloudNeighbourLevel(0,'low',true),'high');
 const root=new THREE.Group();root.name='winter-neighbourhood';
 const originals=[];let originalDisposed=0;
 for(let id=1;id<=3;id++){
  const source=JSON.parse(await fs.readFile(path.join(directory,`neighbour-${id}-source.json`),'utf8'));
  const home=new THREE.Group();home.name=`neighbour-house-${id}`;home.position.set((id-2)*8,0,0);root.add(home);
  for(const group of source.groups){
   const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(group.positions,3));geometry.setAttribute('normal',new THREE.Float32BufferAttribute(group.normals,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(group.uv,2));
   const material=new THREE.MeshStandardMaterial({color:new THREE.Color(...group.color),roughness:group.roughness,metalness:group.metalness});
   geometry.addEventListener('dispose',()=>originalDisposed++);material.addEventListener('dispose',()=>originalDisposed++);
   const mesh=new THREE.Mesh(geometry,material);home.add(mesh);originals.push(mesh);
  }
 }
 const scene=new THREE.Scene();scene.add(root);scene.updateMatrixWorld(true);
 const api=installCloudNeighbourModels(root),camera=new THREE.PerspectiveCamera(43,1,.1,180);camera.position.set(0,3,12);camera.updateMatrixWorld(true);
 api.update(camera,true);assert(api.readyPromise);await api.readyPromise;
 assert.equal(api.status.failed,0,JSON.stringify(api.status.errors));assert.equal(api.status.loaded,3);assert.equal(api.status.ready,true);
 assert.equal(modelRequests.length,3);assert(modelRequests.every(url=>url.includes('-high.glb')));
 api.update(camera,true);assert.equal(api.status.requested,3);
 api.update(camera,true);assert(api.status.levels.every(value=>value==='high'));assert(originals.every(object=>!object.visible));
 camera.position.set(0,3,160);camera.updateMatrixWorld(true);api.update(camera);await api.readyPromise;api.update(camera);
 assert(api.status.levels.every(value=>value==='low'));
 let visibleModels=0;root.traverse(object=>{if(object.name==='cloud-neighbour-visual'&&object.visible)visibleModels++});assert.equal(visibleModels,3);
 assert.equal(api.status.loaded,6);
 camera.position.set(0,3,80);camera.updateMatrixWorld(true);api.update(camera);await api.readyPromise;api.update(camera);
 assert(api.status.levels.every(value=>value==='medium'));assert.equal(api.status.loaded,9);
 assert.equal(new Set(modelRequests).size,9);assert.equal(modelRequests.length,9);
 api.dispose();api.dispose();assert(originals.every(object=>object.visible));assert.equal(originalDisposed,0);
 root.traverse(object=>assert.notEqual(object.name,'cloud-neighbour-visual'));
 const report={models:geometryReport,lifecycle:{initialLoaded:3,initialRequests:3,loaded:9,onDemandOnly:true,failed:0,forcedHigh:true,farLow:true,visibleModels:3,originalObjectsRestored:true,originalResourcesDisposed:0},note:'Node image wrapper checks PNG dimensions; GPU visual validation is separate'};
 await fs.mkdir('docs/iterations/2026-12-17/cloud-integration',{recursive:true});await fs.writeFile('docs/iterations/2026-12-17/cloud-integration/neighbour-loader-validation.json',JSON.stringify(report,null,2));
 console.log(JSON.stringify(report));
}finally{await fs.rm(temporary,{force:true});globalThis.fetch=nativeFetch;delete globalThis.window;}
