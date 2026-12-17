const assert=require('node:assert/strict');
const {createSceneLoader}=require('./scene-test-loader.cjs');
const original=require('./fixtures/mineral-surface-original.cjs');
(async()=>{
 const {load}=await createSceneLoader();const source='src/lib/scene/MineralSurfacePixels.ts';
 assert(require('node:fs').existsSync(source),'矿物微表面采样优化尚未接入');
 const {fillMineralSurfacePixels}=load(source),{randomSource}=load('src/lib/scene/materials.ts');let cases=0,bytes=0;
 for(const family of ['mineral','metal'])for(const size of [1,7,32,256])for(const seed of [728,729]){
  const before={data:new Uint8ClampedArray(size*size*4)},beforeRelief={data:new Uint8ClampedArray(size*size*4)};
  const guardA=new Uint8ClampedArray(size*size*4+32).fill(93),guardB=guardA.slice(),a=guardA.subarray(16,-16),b=guardB.subarray(16,-16);
  const oldRandom=randomSource(seed),newRandom=randomSource(seed);original(before,beforeRelief,size,family,oldRandom);fillMineralSurfacePixels(a,b,size,family,newRandom);
  assert.deepEqual(a,before.data);assert.deepEqual(b,beforeRelief.data);assert.equal(newRandom(),oldRandom(),'随机序列未因丢弃无用云纹而改变');
  assert(guardA.subarray(0,16).every(x=>x===93)&&guardA.subarray(-16).every(x=>x===93)&&guardB.subarray(0,16).every(x=>x===93)&&guardB.subarray(-16).every(x=>x===93));cases++;bytes+=a.length+b.length;
 }
 const fs=require('node:fs'),ts=require('typescript'),vm=require('node:vm');let candidateSin=0,candidateRound=0,originalSin=0,originalRound=0;
 const counted=()=>{const math=Object.create(Math);math.sin=x=>{candidateSin++;return Math.sin(x)};math.round=x=>{candidateRound++;return Math.round(x)};return math};
 const api={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(source,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:api,Math:counted()});
 const oldMath=Object.create(Math);oldMath.sin=x=>{originalSin++;return Math.sin(x)};oldMath.round=x=>{originalRound++;return Math.round(x)};
 for(const family of ['mineral','metal']){const size=256,random=randomSource(728);api.fillMineralSurfacePixels(new Uint8ClampedArray(size*size*4),new Uint8ClampedArray(size*size*4),size,family,random);original({data:new Uint8ClampedArray(size*size*4)},{data:new Uint8ClampedArray(size*size*4)},size,family,randomSource(728),oldMath)}
 assert.equal(originalSin,458752);assert.equal(candidateSin,66304);assert.equal(originalRound,655360);assert.equal(candidateRound,393216);

 const oldSource=fs.readFileSync(require('node:path').join(__dirname,'fixtures/mineral-surface-materials-original.ts.txt'),'utf8');
 const document={createElement(){const canvas={width:0,height:0,pixels:null};canvas.getContext=()=>({createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(data){canvas.pixels=data.data.slice()}});return canvas}};
 const evaluate=source=>{const api={};vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:api,document,Uint8ClampedArray,require:name=>name==='three'?require('three'):load('src/lib/scene/'+name.slice(2)+'.ts')});return api};
 const oldAPI=evaluate(oldSource),newAPI=evaluate(fs.readFileSync('src/lib/scene/materials.ts','utf8'));let integrationTextures=0;
 for(const finish of ['stone','metal']){
  const a=oldAPI.mineralSurface('#ffffff',finish),b=newAPI.mineralSurface('#ffffff',finish);
  for(const key of ['map','bumpMap']){assert.deepEqual(b[key].image.pixels,a[key].image.pixels);assert.equal(b[key].name,a[key].name);assert.equal(b[key].colorSpace,a[key].colorSpace);assert.deepEqual(b[key].repeat.toArray(),a[key].repeat.toArray());assert.equal(b[key].anisotropy,a[key].anisotropy);integrationTextures++;}
  assert.equal(b.bumpMap,b.roughnessMap);assert.equal(newAPI.mineralSurface('#222222',finish).map,b.map,'同族颜色仍复用唯一静态贴图');
 }
 console.log(JSON.stringify({cases,bytes,allRGBAEqual:true,randomTailEqual:true,nonzeroOffsetGuards:true,originalSin,candidateSin,originalRound,candidateRound,integrationTextures,actualMaterialsPixels:true,metadataAndSharing:true}));
})().catch(e=>{console.error(e);process.exitCode=1});
