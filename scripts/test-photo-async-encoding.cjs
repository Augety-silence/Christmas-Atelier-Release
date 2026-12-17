const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const THREE = require('three');
async function scenario(mode, count = 1) {
  let closes = 0, textures = 0, releases = 0, syncCalls = 0, blobCalls = 0;
  const callbacks = [], readers = [], canvases = [], bitmapCloses = [];
  class Texture extends THREE.CanvasTexture {
    constructor(canvas) { super(canvas); textures++; }
    dispose() { releases++; super.dispose(); }
  }
  class Reader {
    readAsDataURL(blob) { readers.push(this); if (mode === 'reader-throw') throw new Error('reader-throw'); }
  }
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/memories.ts','utf8'), {
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  }).outputText, {exports, require:n=>n==='three'?{...THREE,CanvasTexture:Texture}:{}, FileReader:Reader,
    createImageBitmap:async()=>{const id=bitmapCloses.length;bitmapCloses.push(0);return {width:3200,height:1800,close(){closes++;bitmapCloses[id]++;}};},
    document:{createElement(){const c={getContext:()=>({drawImage(){}}),
      toDataURL(){syncCalls++;throw new Error('modern path called sync encoding');},
      toBlob(callback,type,quality){blobCalls++; assert.equal(type,'image/jpeg');assert.equal(quality,.9);if(mode==='encode-throw')throw new Error('encode-throw');callbacks.push(callback);}
    };canvases.push(c);return c;}}
  });
  const memories=new exports.TreeMemories([]);
  const operations=Array.from({length:count},()=> mode==='cancel'
    ? memories.add({type:'image/jpeg',size:1000})
    : memories.texture({type:'image/jpeg',size:1000},'contain',mode==='static'?'/asset.webp':undefined));
  const settled=Promise.allSettled(operations);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(syncCalls,0);
  if(callbacks.length){assert.equal(textures,0);assert.equal(closes,0,'异步编码期间bitmap仍受所有权保护');}
  if(mode==='cancel')memories.dispose();
  for(const callback of callbacks)callback(mode==='empty'?null:{});
  await new Promise(resolve=>setImmediate(resolve));
  for(const reader of readers){
    if(mode==='reader-throw')continue;
    if(mode==='reader-error')reader.onerror();
    else if(mode==='reader-abort')reader.onabort();
    else {reader.result='data:image/jpeg;base64,async';reader.onload();}
  }
  let timer;
  const results=await Promise.race([settled,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(`unsettled ${mode}`)),500);})]).finally(()=>clearTimeout(timer));
  assert.equal(closes,count,'每个bitmap恰好释放');assert(bitmapCloses.every(n=>n===1));
  if(['empty','encode-throw','reader-error','reader-abort','reader-throw','cancel'].includes(mode)){
    assert(results.every(r=>r.status==='rejected'));
    assert.equal(textures,mode==='cancel'?count:0);
    assert.equal(releases,mode==='cancel'?count:0);
  }else{
    assert(results.every(r=>r.status==='fulfilled'));
    for(const r of results){assert.equal(r.value.src,mode==='static'?'/asset.webp':'data:image/jpeg;base64,async');r.value.texture.dispose();}
  }
  if(mode==='static')assert.equal(blobCalls,0);
  else {assert.equal(blobCalls,count);const full=canvases.filter(c=>c.width===1600);assert.equal(full.length,count);assert(full.every(c=>c.height===900));}
  assert.equal(memories.photos().length,0);
  return {mode,count,closes,textures,releases,syncCalls,blobCalls};
}
(async()=>{const rows=[];for(const mode of ['success','static','empty','encode-throw','reader-error','reader-abort','reader-throw','cancel'])rows.push(await scenario(mode,mode==='cancel'?3:1));console.log(JSON.stringify({rows},null,2));})().catch(e=>{console.error(e);process.exitCode=1;});
