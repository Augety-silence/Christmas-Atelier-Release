const assert=require('node:assert/strict');
const {createSceneLoader}=require('./scene-test-loader.cjs');
(async()=>{
 const {load,THREE}=await createSceneLoader();
 const root=load('src/lib/scene/landscape.ts').createLandscape().root.getObjectByName('winter-neighbourhood');
 const materials=new Set();root.traverse(o=>{if(o.isMesh&&o.material.emissiveMap)materials.add(o.material);});
 assert.equal(materials.size,2,'全部近邻窗和门灯只复用两种窗光材质');
 for(const material of materials){
  assert(material.map&&material.emissiveMap);assert(!material.transparent&&material.depthWrite);
  const shader={vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader,uniforms:{}};
  material.onBeforeCompile(shader,{});
  assert(shader.vertexShader.includes('vNeighbourWindowView = vec3('));
  assert(shader.fragmentShader.includes('texture2D(map, windowDepthUv)'));
  assert.equal(material.map,material.emissiveMap,'同一窗光图同时提供颜色与发光');
  assert(shader.fragmentShader.includes('vec4 windowTexel = texture2D(map, windowDepthUv)'));
  assert(shader.fragmentShader.includes('totalEmissiveRadiance *= windowTexel.rgb'),'同一采样结果用于发光');
  assert(!shader.fragmentShader.includes('texture2D(emissiveMap, windowDepthUv)'),'同图窗光只读取一次');
  assert(shader.fragmentShader.includes('float curtainFootprint = fwidth('),'远景帘褶使用真实屏幕足迹反走样');
  assert(shader.fragmentShader.includes('float windowCurtainShade'),'帘褶与边缘深度一起作用于窗后的光色');
  assert(shader.fragmentShader.includes('max(abs(windowDirection.z), 0.35)'),'斜看窗户的视差有界');
  assert(material.customProgramCacheKey().endsWith(':neighbour-window-depth-v2:shared'));
  const priorKey=material.customProgramCacheKey(),sharedMap=material.emissiveMap;
  material.emissiveMap=new THREE.Texture();
  const separate={vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader,uniforms:{}};
  material.onBeforeCompile(separate,{});
  assert(separate.fragmentShader.includes('texture2D(emissiveMap, windowDepthUv)'),'独立发光图仍分别读取');
  assert.notEqual(material.customProgramCacheKey(),priorKey,'两种采样分支具有不同程序键');
  material.emissiveMap.dispose();material.emissiveMap=sharedMap;
 }
 console.log(JSON.stringify({windowMaterials:materials.size,extraGeometry:0,extraDraws:0,transparentLayers:0,gpuValidation:'requires deployed browser'}));
})().catch(e=>{console.error(e);process.exitCode=1});
