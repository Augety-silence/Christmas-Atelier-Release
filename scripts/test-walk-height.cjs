const assert = require('node:assert/strict');
const {createSceneLoader}=require('./scene-test-loader.cjs');
(async()=>{
 const {load,THREE}=await createSceneLoader();
 const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
 const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/WalkControls.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:()=>THREE,window:{addEventListener(){},removeEventListener(){}},document:{hidden:false,activeElement:null,querySelector:()=>null,addEventListener(){},removeEventListener(){}}});
 const {WalkControls,boundedWalkHeight,walkDelta}=exports;
 // loader的轻量window无需模拟按键；虚拟前后输入走同一真实更新路径。
 const camera=new THREE.PerspectiveCamera();
 const controls={target:new THREE.Vector3(),autoRotate:false};
 const walking=new WalkControls(camera,controls,()=>true,()=>false,()=>{},()=>[.9,3.3]);
 walking.setInteriorObstacles(new THREE.Group(),{minX:-100,maxX:100,minZ:-100,maxZ:100});
 function reset(y,pitch){walking.clear();camera.position.set(0,y,0);controls.target.set(0,y+pitch,-5);camera.lookAt(controls.target);}
 const results=[];
 for(const pitch of [-2,2])for(const direction of ['forward','backward']){
  reset(1.68,pitch);const separation=controls.target.clone().sub(camera.position);
  walking.setIntent(direction,true);for(let i=0;i<30;i++)walking.update(1/60);
  const expected=Math.sign(pitch)*(direction==='forward'?1:-1);
  assert((camera.position.y-1.68)*expected>.2,'前进随俯仰升降，后退反向');
  assert(controls.target.clone().sub(camera.position).distanceTo(separation)<1e-8,'上下平移不改变视线角度');
  walking.setIntent(direction,false);const stopped=camera.position.clone();for(let i=0;i<120;i++)walking.update(1/60);assert(camera.position.equals(stopped),'松开后无惯性高度漂移');
  results.push({pitch,direction,height:camera.position.y});
 }
 for(const [y,pitch,bound] of [[.91,-2,.9],[3.29,2,3.3]]){
  reset(y,pitch);walking.setIntent('forward',true);for(let i=0;i<300;i++)walking.update(1/60);assert(Math.abs(camera.position.y-bound)<1e-8,'连续走动到边界停止升降');
 }
 reset(1.68,-2);const obstacle=new THREE.Mesh(new THREE.BoxGeometry(10,1,1));obstacle.position.set(0,.5,-.7);obstacle.userData.walkObstacle=true;const root=new THREE.Group();root.add(obstacle);walking.setInteriorObstacles(root,{minX:-100,maxX:100,minZ:-100,maxZ:100});walking.setIntent('forward',true);for(let i=0;i<60;i++)walking.update(1/60);assert.equal(camera.position.y,1.68,'撞墙后不原地升降');
 assert.equal(boundedWalkHeight(9,.1,.9,4.3),9,'高预设不继续上升或突然跳落');assert.equal(boundedWalkHeight(9,-.1,.9,4.3),8.9,'高预设逐步回到限定高度');
 const forward=new THREE.Vector3(0,.6,-.8);assert(Math.abs(walkDelta(forward,1,1,2,true).length()-2)<1e-8,'斜向与俯仰合成后不超速');
 walking.dispose();console.log(JSON.stringify({result:'四方向高度规则、上下限、视线保持、撞墙及停止保护通过',results},null,2));
})().catch(error=>{console.error(error);process.exitCode=1});
