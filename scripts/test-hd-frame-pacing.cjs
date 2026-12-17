const assert = require('node:assert/strict');
const {createSceneLoader} = require('./scene-test-loader.cjs');
(async()=>{
 const {load}=await createSceneLoader();
 const {frameDeadline}=load('src/lib/scene/FramePacing.ts');
 function simulate(hz,jitter=0){let next=0;const rendered=[];for(let i=0;i<hz*10;i++){
  const now=i*1000/hz+Math.sin(i*.71)*jitter;
  const deadline=frameDeadline(next,now);if(deadline!==null){rendered.push(now);next=deadline;}
 }return rendered;}
 const jittered=simulate(60,.7);
 assert(jittered.length>=595,'60Hz轻微抖动不应误跳过完整浏览器帧');
 assert(jittered.every((v,i)=>i===0||v-jittered[i-1]<20),'轻微时钟抖动不制造33ms停顿');
 for(const hz of [90,120,144,240]){
  const frames=simulate(hz,.3);assert(frames.length>=580&&frames.length<=605,`${hz}Hz保持约60次提交/秒`);
  assert(frames.every((v,i)=>i===0||v>frames[i-1]));
 }
 assert.equal(frameDeadline(0,NaN),null,'无效时间不推进渲染时钟');
 const afterPause=frameDeadline(100,10000);
 assert(afterPause>10015&&afterPause<10018,'长暂停后建立新的下一帧基准');
 assert.equal(frameDeadline(afterPause,10008),null,'恢复后不补交过期帧');
 const {THREE}=await createSceneLoader();
 const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
 const native=await import('three/examples/jsm/postprocessing/UnrealBloomPass.js');
 const gaussian={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/SceneBloomGaussian.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:gaussian});
 const api={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/SceneBloom.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:api,require:n=>n==='three'?THREE:n==='./SceneBloomGaussian'?gaussian:native});
 const {createSceneBloom}=api;
 const bloom=createSceneBloom(new THREE.Vector2(1,1),.3,.4,1.4);
 bloom.setSize(3840,2160);
 const bright=bloom.renderTargetBright;
 assert(Math.max(bright.width,bright.height)<=768,'辉光软卷积缓冲独立控制，主高清画面无需缩小');
 assert(Math.abs(bright.width/bright.height-16/9)<.02,'辉光保持画面比例');
 const pixels=[bright,...bloom.renderTargetsHorizontal,...bloom.renderTargetsVertical].reduce((sum,t)=>sum+t.width*t.height,0);
 bloom.dispose();bloom.dispose();
 console.log(JSON.stringify({jittered60HzFrames:jittered.length,seconds:10,bloomPixels:pixels,hdScenePixels:3840*2160}));
})().catch(e=>{console.error(e);process.exitCode=1});
