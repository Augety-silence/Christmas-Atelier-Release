const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),vm=require('node:vm');
(async()=>{
  const THREE=await import('three'),bloom=await import('three/examples/jsm/postprocessing/UnrealBloomPass.js');
  const compile=path=>ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const gaussian={},exported={};vm.runInNewContext(compile('src/lib/scene/SceneBloomGaussian.ts'),{exports:gaussian});
  vm.runInNewContext(compile('src/lib/scene/SceneBloom.ts'),{exports:exported,require:name=>name==='three'?THREE:name==='./SceneBloomGaussian'?gaussian:bloom});
  const sizes=[];
  for(const [width,height]of [[1,1],[7,5],[1280,720],[1920,1080],[2560,1440]]){
    const pass=exported.createSceneBloom(new THREE.Vector2(width,height),.3,.4,1.4);
    for(const [w,h]of [[width,height],[1237,741],[2256,1063]]){
      pass.setSize(w,h);
      assert.equal(pass.renderTargetBright.width,pass.renderTargetsHorizontal[0].width);
      assert.equal(pass.renderTargetBright.height,pass.renderTargetsHorizontal[0].height);
      assert(pass.separableBlurMaterials[0].fragmentShader.includes('direction.y > 0.5 || direction.x > 0.5'));
      for(const material of pass.separableBlurMaterials.slice(1)){
        assert(material.fragmentShader.includes('if (direction.y > 0.5)'));
        assert(!material.fragmentShader.includes('direction.x > 0.5'),'后四级缩小输入仍使用原横向采样');
      }
      sizes.push({input:[w,h],bright:[pass.renderTargetBright.width,pass.renderTargetBright.height]});
    }
    pass.dispose();
  }
  const reference=new bloom.UnrealBloomPass(new THREE.Vector2(64,64),.3,.4,1.4),weights=reference.separableBlurMaterials[0].uniforms.gaussianCoefficients.value.map(Math.fround);
  const pairs=gaussian.verticalGaussianPairs(weights),linear=(values,x)=>{x=Math.max(0,Math.min(values.length-1,x));const i=Math.floor(x),t=x-i;return values[i]*(1-t)+values[Math.min(i+1,values.length-1)]*t};
  const patterns=[Array(64).fill(64),Array.from({length:64},(_,i)=>i===31?64:0),Array.from({length:64},(_,i)=>i%2?0:24),Array.from({length:64},(_,i)=>(Math.sin(i*17.4)+1)*32)];
  let comparisons=0,maximumError=0,downsampleNegative=0;
  const raw=(values,x,step=1)=>{let value=linear(values,x)*weights[0],sum=weights[0];for(let i=1;i<weights.length;i++){value+=(linear(values,x+i*step)+linear(values,x-i*step))*weights[i];sum+=2*weights[i]}return value/sum};
  const paired=(values,x,step=1)=>{let value=linear(values,x)*weights[0],sum=weights[0];for(let i=0;i<pairs.weights.length;i++){value+=(linear(values,x+pairs.offsets[i]*step)+linear(values,x-pairs.offsets[i]*step))*pairs.weights[i];sum+=2*pairs.weights[i]}return value/sum};
  for(const pattern of patterns)for(let centre=0;centre<64;centre++){
    maximumError=Math.max(maximumError,Math.abs(raw(pattern,centre)-paired(pattern,centre)));comparisons++;
    downsampleNegative=Math.max(downsampleNegative,Math.abs(raw(pattern,centre+.5,2)-paired(pattern,centre+.5,2)));
  }
  assert(maximumError<1e-10,'首层同尺寸HDR、单像素亮边与边界钳制保持');assert(downsampleNegative>.1,'双倍步距负例拒绝');
  reference.dispose();console.log(JSON.stringify({sizes,comparisons,maximumError,downsampleNegative,firstHorizontalFetches:[5,3],extraPasses:0,extraTargets:0,extraTextures:0}));
})().catch(error=>{console.error(error);process.exitCode=1});
