const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const {createSceneLoader}=require('./scene-test-loader.cjs');
(async()=>{
 const file=path.resolve('src/lib/scene/home/SoftTopperContact.ts'),previous=cp.execFileSync('git',['show','aebdf78:src/lib/scene/home/SoftTopperContact.ts'],{encoding:'utf8'});
 const originalRead=fs.readFileSync,oldLoader=await createSceneLoader();let oldFactory;
 try{fs.readFileSync=function(name,...args){return path.resolve(String(name))===file?previous:originalRead.call(this,name,...args)};oldFactory=oldLoader.load('src/lib/scene/home/ImportedFurniture.ts')}finally{fs.readFileSync=originalRead}
 const next=await createSceneLoader(),factory=next.load('src/lib/scene/home/ImportedFurniture.ts'),rows=[];
 const hash=root=>{const h=crypto.createHash('sha256');root.traverse(o=>{if(!o.isMesh)return;h.update(o.name);for(const a of [...Object.values(o.geometry.attributes),o.geometry.index])if(a)h.update(Buffer.from(a.array.buffer,a.array.byteOffset,a.array.byteLength))});return h.digest('hex')};
 for(const profile of ['original','footrest']){let now=performance.now();const before=oldFactory.createModernOttoman(false,profile),oldMs=performance.now()-now;now=performance.now();const after=factory.createModernOttoman(false,profile),newMs=performance.now()-now;
  assert.equal(hash(before),hash(after),'原布体位置/法线/UV/索引与皮凳全部逐字节一致');
  const a=before.getObjectByName('ottoman-cream-soft-topper').userData.softTopperContact,b=after.getObjectByName('ottoman-cream-soft-topper').userData.softTopperContact;
  for(const key of ['clearance','sampledColumns','minimumShift','maximumShift','perFrameBufferUploads'])assert.equal(a[key],b[key]);
  rows.push({profile,oldMs,newMs,bytesEqual:true,sampledColumns:b.sampledColumns,supportTriangleTests:b.supportTriangleTests,bottomTriangleTests:b.bottomTriangleTests})
 }
 console.log(JSON.stringify({rows,scope:'真实旧/新软垫装配的CPU夹具与全部几何字节，尚非浏览器启动提速结论'}));
})().catch(e=>{console.error(e);process.exitCode=1});
