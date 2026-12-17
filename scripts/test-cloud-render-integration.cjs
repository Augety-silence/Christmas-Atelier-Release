const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const { renderWithVisibleMatrices } = load('src/lib/scene/VisibleSceneMatrices.ts');
  const parsed=ts.createSourceFile('engine.ts',fs.readFileSync('src/lib/scene/engine.ts','utf8'),ts.ScriptTarget.Latest,true);
  const engine=parsed.statements.find(node=>ts.isClassDeclaration(node)&&node.name.text==='ChristmasScene');
  const method=engine.members.find(node=>node.name?.getText(parsed)==='renderScene');
  const api={};vm.runInNewContext(ts.transpileModule('class Engine {'+method.getText(parsed)+'} exports.renderScene=Engine.prototype.renderScene;',{
    compilerOptions:{target:ts.ScriptTarget.ES2022}
  }).outputText,{exports:api,renderWithVisibleMatrices});
  const cases=[];
  for(const mode of ['normal','still','film','interior']){
    const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera();scene.add(camera);scene.position.x=1.7;
    const neighbourhood=new THREE.Group(),distantVillage=new THREE.Group();scene.add(neighbourhood,distantVillage);
    const calls=[];const detail=mode==='still'||mode==='film';
    neighbourhood.userData.updateCloudModels=(actualCamera,force)=>{
      assert.equal(actualCamera,camera);assert.equal(force,detail);assert.equal(scene.matrixWorldAutoUpdate,false);
      assert.equal(neighbourhood.matrixWorld.elements[12],1.7,'先更新实际世界矩阵再判断云模型LOD');calls.push('near');
    };
    distantVillage.userData.updateSpatialVisibility=(actualCamera,force)=>{
      assert.equal(actualCamera,camera);assert.equal(force,detail);assert.equal(scene.matrixWorldAutoUpdate,false);
      assert.equal(camera.matrixWorld.elements[12],1.7,'先更新相机矩阵再裁剪远村实例');calls.push('far');
    };
    const holder={scene,camera,neighbourhood,distantVillage,inside:mode==='interior',filmCaptureActive:mode==='film',
      settings:{scattered:false},scattering:false,defocus:{setActive(){}},showcase:{active:false},
      composer:{render(){assert.equal(scene.matrixWorldAutoUpdate,false);calls.push('render');}},warmup:{start(){calls.push('warmup');}},
      renderer:{domElement:{height:1080}},treeSphereLod:{update(){}}};
    api.renderScene.call(holder,mode==='still');
    assert.deepEqual(calls,mode==='interior'?['render','warmup']:mode==='film'?['near','far','render']:['near','far','render','warmup']);
    assert.equal(scene.matrixWorldAutoUpdate,true,'提交后恢复Three公开矩阵更新设置');
    holder.composer.render=()=>{throw Error('submit failed');};
    assert.throws(()=>api.renderScene.call(holder,mode==='still'),/submit failed/);
    assert.equal(scene.matrixWorldAutoUpdate,true,'渲染异常也恢复矩阵设置');
    cases.push({mode,nearAndFarUseUpdatedMatrices:mode!=='interior',forceDetail:detail,exceptionRestored:true});
  }
  console.log(JSON.stringify({ok:true,actualEngineMethod:true,cases},null,2));
})().catch(error=>{console.error(error);process.exitCode=1});
