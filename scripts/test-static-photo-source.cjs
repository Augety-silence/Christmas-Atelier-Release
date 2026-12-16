const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
(async()=>{
  const THREE=await import('three'); let canvases=0,encodes=0,closed=0;
  const exported={};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/memories.ts','utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
    exports:exported,require:n=>n==='three'?THREE:{},
    createImageBitmap:async()=>({width:1470,height:871,close(){closed++;}}),
    document:{createElement(){canvases++;return {getContext(){return {drawImage(){}};},
      toDataURL(){encodes++;return 'data:image/jpeg;base64,compressed';}};}}});
  const memory=new exported.TreeMemories([]),file={type:'image/webp',size:1000};
  const staticPhoto=await memory.texture(file,'contain','/assets/photo-01.webp');
  assert.equal(staticPhoto.src,'/assets/photo-01.webp');assert.equal(canvases,1);assert.equal(encodes,0);
  assert.equal(staticPhoto.aspect,1470/871);assert.equal(staticPhoto.texture.image.width,768);
  const uploaded=await memory.texture(file,'contain');
  assert.equal(canvases,3);assert.equal(encodes,1);assert(uploaded.src.startsWith('data:'));
  assert.equal(closed,2);staticPhoto.texture.dispose();uploaded.texture.dispose();
  console.log('静态WebP不做全图Canvas/JPEG编码，上传压缩路径及GPU原生比例检查通过。');
})().catch(e=>{console.error(e);process.exitCode=1;});
