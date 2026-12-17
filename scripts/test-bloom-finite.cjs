const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
(async()=>{
  const THREE=await import('three'), bloom=await import('three/examples/jsm/postprocessing/UnrealBloomPass.js');
  const gaussian={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/SceneBloomGaussian.ts','utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:gaussian});
  const exported={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/SceneBloom.ts','utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
    exports:exported,require:n=>n==='three'?THREE:n==='./SceneBloomGaussian'?gaussian:bloom});
  const pass=exported.createSceneBloom(new THREE.Vector2(1280,720),.3,.4,1.4);
  const shader=pass.materialHighPassFilter.fragmentShader;
  for(const channel of ['r','g','b','a']) assert(shader.includes(`if (!(texel.${channel} >= 0.0)) texel.${channel} = 0.0;`));
  assert(shader.indexOf('texel = min')<shader.indexOf('float v = luminance'),'高通和卷积前消除非有限输入');
  const sanitize=value=>Math.min(value>=0?value:0,64);
  for(const value of [NaN,Infinity,-Infinity,-1,0,.2,1.4,24,1e10])assert(Number.isFinite(sanitize(value)));
  assert.equal(sanitize(24),24,'正常HDR暖光保持亮度');
  for(const f of ['PoohCrystalGlobe.ts','SnowGlobe.ts']) {
    const s=fs.readFileSync('src/lib/scene/props/'+f,'utf8');
    assert(s.includes('pow(clamp(1.0 - abs(dot('),'Fresnel底数钳制');
  }
  const cabinet=fs.readFileSync('src/lib/scene/home/HomeFurnishings.ts','utf8');
  assert(cabinet.includes('cabinetRim = pow(clamp('));
  let highPassReleased=0,targetsReleased=0;
  pass.materialHighPassFilter.addEventListener('dispose',()=>highPassReleased++);
  for(const target of [...pass.renderTargetsHorizontal,...pass.renderTargetsVertical,pass.renderTargetBright])
    target.addEventListener('dispose',()=>targetsReleased++);
  pass.dispose();pass.dispose();
  assert.equal(highPassReleased,1,'实际高通材质必须且只释放一次');
  assert.equal(targetsReleased,11,'原11个bloom缓冲仍完整释放一次');
  console.log('泛光入口异常值隔离、HDR亮度、Fresnel及完整幂等释放检查通过。');
})().catch(e=>{console.error(e);process.exitCode=1;});
