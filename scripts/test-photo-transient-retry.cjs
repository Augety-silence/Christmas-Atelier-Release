const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load(fetch) {
  const api = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/examples.ts','utf8'), {
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  }).outputText, { exports:api, require:path=>({default:path}), fetch,
    AbortController, setTimeout, clearTimeout, setInterval, clearInterval,
    File: class { constructor(_parts,name) { this.name=name; } } });
  return api;
}
(async()=>{
 const attempts=new Map(),accepted=[];
 const api=load(async url=>{
  const index=Number(url.match(/photo-(\d+)/)[1]),count=(attempts.get(index)||0)+1;
  attempts.set(index,count);
  if(index===20&&count===1)throw Error('fixture interrupted fetch');
  return{ok:true,blob:async()=>{if(index===33&&count===1)throw Error('fixture interrupted stream');return {};}};
 });
 let randomized=0;
 await api.loadExampleMemories({addPhoto:async file=>({name:file.name}),randomizeTreePhotos:()=>randomized++},r=>accepted.push(r.name),()=>true);
 assert.equal(accepted.length,50,'短暂网络或响应流错误不能静默丢掉照片');
 assert.deepEqual(accepted,Array.from({length:50},(_,i)=>'photo-'+String(i+1).padStart(2,'0')+'.webp'),'重试成功后按原附件顺序加入');
 assert.equal(attempts.get(20),2);assert.equal(attempts.get(33),2);assert.equal(randomized,1);
 assert(Array.from(attempts).every(([i,n])=>n===([20,33].includes(i)?2:1)),'正常照片不增加请求');
 const persistent=new Map();const broken=load(async url=>{const index=Number(url.match(/photo-(\d+)/)[1]);persistent.set(index,(persistent.get(index)||0)+1);return{ok:index!==7,blob:async()=>({})};});
 const remaining=[];await broken.loadExampleMemories({addPhoto:async file=>({name:file.name}),randomizeTreePhotos(){}},r=>remaining.push(r),()=>true);
 assert.equal(remaining.length,49);assert.equal(persistent.get(7),2,'永久失败只重试一次，不无限阻塞入场');
 console.log(JSON.stringify({photos:accepted.length,retried:[20,33],normalExtraRequests:0,persistentAttempts:2,attachmentOrderPreserved:true}));
})().catch(e=>{console.error(e);process.exitCode=1});
