const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),crypto=require('node:crypto');
const {createSceneLoader}=require('./scene-test-loader.cjs');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const sourceFiles=['src/lib/scene/engine.ts','src/lib/scene/ExhibitFocus.ts','src/lib/scene/FocusWalkPredicate.ts','src/lib/scene/FocusGridSearch.ts','src/lib/scene/WalkControls.ts'];
const fingerprint=()=>Object.fromEntries(sourceFiles.map(f=>[f,hash(fs.readFileSync(f))]));
(async()=>{
  const sourceBefore=fingerprint(),{load,THREE}=await createSceneLoader();
  const {ExhibitFocus}=load('src/lib/scene/ExhibitFocus.ts');
  const {createFocusWalkPredicate}=load('src/lib/scene/FocusWalkPredicate.ts');
  const {canWalkAt,canWalkSafelyAt}=load('src/lib/scene/WalkControls.ts');
  const bounds={minX:-3,maxX:3,minZ:-3,maxZ:3},calls=[];
  const controls=()=>({target:new THREE.Vector3(),enabled:true,update(){}});
  const generic=new ExhibitFocus(new THREE.PerspectiveCamera(),controls(),(x,z)=>{calls.push([x,z]);return true;},bounds);
  assert(generic.safe({x:.5,z:.7}));
  assert.deepEqual(calls,[[.5,.7],[.5-.01,.7],[.5+.01,.7],[.5,.7-.01],[.5,.7+.01]],'四参数通用callback原顺序');
  for(let blocked=0;blocked<5;blocked++){let n=0;const f=new ExhibitFocus(new THREE.PerspectiveCamera(),controls(),()=>n++!==blocked,bounds);
    assert.equal(f.safe({x:0,z:0}),false);assert.equal(n,blocked+1,'保留短路次序');}
  let fastCalls=0,slowCalls=0;
  const optional=new ExhibitFocus(new THREE.PerspectiveCamera(),controls(),()=>{slowCalls++;throw Error('快路径不调用通用callback');},bounds,
    ()=>{fastCalls++;return true;});
  for(const p of [{x:4,z:0},{x:0,z:4},{x:NaN,z:0},{x:0,z:NaN}])assert.equal(optional.safe(p),false);
  assert.equal(fastCalls,0,'边界与无效点先检查');assert(optional.safe({x:0,z:0}));assert.equal(fastCalls,1);assert.equal(slowCalls,0);
  // 恢复已验证的完整旧四参数模块，证明本次仅新增可选参数与safe分支。
  const currentFocus=fs.readFileSync('src/lib/scene/ExhibitFocus.ts','utf8');
  const focusAst=ts.createSourceFile('ExhibitFocus.ts',currentFocus,ts.ScriptTarget.Latest,true);
  const focusClass=focusAst.statements.find(ts.isClassDeclaration),safeMember=focusClass.members.find(n=>n.name?.getText(focusAst)==='safe');
  const oldSafe=`private safe(point: Point) {
    return (
      point.x >= this.bounds.minX &&
      point.x <= this.bounds.maxX &&
      point.z >= this.bounds.minZ &&
      point.z <= this.bounds.maxZ &&
      this.canWalk(point.x, point.z) &&
      // 保留一厘米边缘余量，避免规划与慢帧复验的采样相位差切过家具角。
      this.canWalk(point.x - 0.01, point.z) &&
      this.canWalk(point.x + 0.01, point.z) &&
      this.canWalk(point.x, point.z - 0.01) &&
      this.canWalk(point.x, point.z + 0.01)
    );
  }`;
  const oldFocus=currentFocus.replace('    private safePoint?: (x: number, z: number) => boolean,\n','').replace(safeMember.getText(focusAst),oldSafe);
  const priorEvidence=JSON.parse(fs.readFileSync('docs/exploration/focus-walk-predicate-qa.json'));
  assert.equal(hash(oldFocus),priorEvidence.sourceAfter['src/lib/scene/ExhibitFocus.ts'],'其他规划/采样/交互方法逐字保持');
  const enginePath='src/lib/scene/engine.ts',engineText=fs.readFileSync(enginePath,'utf8'),ast=ts.createSourceFile(enginePath,engineText,ts.ScriptTarget.Latest,true);
  const definition=ast.statements.find(n=>ts.isClassDeclaration(n)&&n.name?.text==='ChristmasScene'),ctor=definition.members.find(ts.isConstructorDeclaration);
  const assignment=n=>ts.isExpressionStatement(n)&&ts.isBinaryExpression(n.expression)?n.expression.left.getText(ast):'';
  const initialization=ctor.body.statements.filter(n=>['this.exhibitFocus','this.basementFocus'].includes(assignment(n)));
  assert.equal(initialization.length,2);
  for(const [i,n]of initialization.entries()){
    const args=n.expression.right.arguments;assert.equal(args.length,5,'两层真实构造均默认接入');
    assert.equal(args[4].expression.getText(ast),'createFocusWalkPredicate');
    assert.equal(args[4].arguments[1].getText(ast),`this.roomObstacles[${i}]`);
  }
  const collector=ctor.body.statements.find(n=>ts.isForOfStatement(n)&&n.expression.getText(ast).includes('this.interior.root')&&n.expression.getText(ast).includes('this.basement.root'));
  assert(collector);
  const contacts=ctor.body.statements.filter(n=>ts.isExpressionStatement(n)&&ts.isCallExpression(n.expression)&&n.expression.expression.getText(ast)==='addFurnitureContactShadows');
  assert.equal(contacts.length,2);
  const access=ctor.body.statements.find(n=>n.getText(ast)==='this.interior.root.add(this.basementAccess);');assert(access);
  const obstacleField=definition.members.find(n=>n.name?.getText(ast)==='roomObstacles');assert(obstacleField);
  const upperDeclaration=ast.statements.find(n=>ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(ast)==='UPPER_BOUNDS'));
  let containerAssignments=0;
  const visit=n=>{if(ts.isBinaryExpression(n)&&n.operatorToken.kind===ts.SyntaxKind.EqualsToken&&/^this\.roomObstacles(?:\[.*\])?$/.test(n.left.getText(ast)))containerAssignments++;ts.forEachChild(n,visit);};visit(definition);
  assert.equal(containerAssignments,0,'实际engine构造后没有替换数组容器');
  const room=load('src/lib/scene/interior.ts').createInterior({loadAssets:false});await room.readyPromise;
  const {createBasement,createBasementAccess,BASEMENT_BOUNDS}=load('src/lib/scene/Basement.ts');
  const basement=createBasement(),accessObject=createBasementAccess();
  const {addFurnitureContactShadows}=load('src/lib/scene/ContactShadows.ts');
  const factoryBindings=[];let fallbackCalls=0;
  const api={};
  vm.runInNewContext(ts.transpileModule(`${upperDeclaration.getText(ast)}\nexport class Probe {
    ${obstacleField.getText(ast)}
    setup(){${contacts.map(n=>n.getText(ast)).join('\n')}\n${access.getText(ast)}\n${collector.getText(ast)}\n${initialization.map(n=>n.getText(ast)).join('\n')}}
  }`,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
  {exports:api,THREE,ExhibitFocus,BASEMENT_BOUNDS,addFurnitureContactShadows,
    canWalkAt:(...args)=>{fallbackCalls++;return canWalkAt(...args);},
    createFocusWalkPredicate:(...args)=>{factoryBindings.push(args);return createFocusWalkPredicate(...args);}});
  const probe=new api.Probe(),camera=new THREE.PerspectiveCamera(),sharedControls=controls();
  Object.assign(probe,{camera,controls:sharedControls,interior:room,basement,basementAccess:accessObject});probe.setup();
  assert.equal(factoryBindings.length,2);assert.equal(factoryBindings[0][1],probe.roomObstacles[0]);assert.equal(factoryBindings[1][1],probe.roomObstacles[1]);
  const focuses=[probe.exhibitFocus,probe.basementFocus],layers=focuses.map((focus,i)=>({focus,bounds:focus.bounds,obstacles:probe.roomObstacles[i]}));
  const genericLayer=layer=>new ExhibitFocus(camera,sharedControls,(x,z)=>canWalkAt(x,z,true,layer.obstacles,layer.bounds),layer.bounds);
  let sampleCount=0;
  for(const layer of layers){const reference=genericLayer(layer);for(let x=layer.bounds.minX;x<=layer.bounds.maxX;x+=.21)for(let z=layer.bounds.minZ;z<=layer.bounds.maxZ;z+=.19){
    assert.equal(layer.focus.safe({x,z}),reference.safe({x,z}));sampleCount++;}}
  const desk=room.root.getObjectByName('arc-memory-desk').userData.roomFocus,laptop=room.root.getObjectByName('arc-desk-mac-laptop').userData.roomFocus;
  const routes=[{id:'desk',from:[0,2.05,4.4],to:desk.position,target:desk.target},
    {id:'photos',from:[0,2.05,4.4],to:new THREE.Vector3(2.2,1.85,-2.56),target:desk.target},
    {id:'laptop',from:[0,2.05,4.4],to:laptop.position,target:laptop.target},
    {id:'showcase',from:[0,2.05,4.4],to:new THREE.Vector3(3.9,1.45,-1.4),target:desk.target},
    {id:'bookshelf-desk',from:[-4.9,1.7,-3.15],to:desk.position,target:desk.target}];
  const routeResults=[];
  for(const route of routes){const from=new THREE.Vector3(...route.from),fast=layers[0].focus.planPath(from,route.to),old=genericLayer(layers[0]).planPath(from,route.to);
    assert(fast&&old);assert.deepEqual(fast.map(p=>p.toArray()),old.map(p=>p.toArray()));routeResults.push({id:route.id,points:fast.length,pathHash:hash(JSON.stringify(fast.map(p=>p.toArray())))});}
  const movement=[];
  const move=(layer,route,motion)=>{layer.focus.clear();camera.position.set(...route.from);sharedControls.target.set(0,1.55,-2.9);sharedControls.enabled=true;
    sharedControls.update=function(){camera.position.x+=.004;this.target.x+=.004;};
    assert.equal(layer.focus.request(route.id,route.to,route.target),'moving');let frames=0;
    while(layer.focus.busy&&frames<180){layer.focus.update(motion==='slow'?9:1/60,motion==='reduced');
      assert(canWalkSafelyAt(camera.position.x,camera.position.z,true,layer.obstacles,layer.bounds));frames++;}
    assert(!layer.focus.busy&&sharedControls.enabled);assert(camera.position.distanceTo(route.to)<1e-8);assert(sharedControls.target.distanceTo(route.target)<1e-8);
    assert.equal(layer.focus.request(route.id,route.to,route.target),'detail');movement.push({id:route.id,motion,frames,arrived:true,secondClickDetail:true});};
  move(layers[0],routes[0],'60hz');move(layers[0],routes[1],'slow');move(layers[0],routes[2],'reduced');
  const basementRoute={id:'basement',from:[-5,1,0],to:new THREE.Vector3(2,1,4),target:new THREE.Vector3(0,1,0)};
  const fastBasement=layers[1].focus.planPath(new THREE.Vector3(...basementRoute.from),basementRoute.to),oldBasement=genericLayer(layers[1]).planPath(new THREE.Vector3(...basementRoute.from),basementRoute.to);
  assert(fastBasement&&oldBasement);assert.deepEqual(fastBasement.map(p=>p.toArray()),oldBasement.map(p=>p.toArray()));move(layers[1],basementRoute,'slow');
  const dynamic=[];
  for(const [i,layer]of layers.entries())for(const change of ['push','move-into','move-away']){
    const route=i?basementRoute:routes[0],b={minX:80,maxX:81,minZ:80,maxZ:81};
    if(change!=='push')layer.obstacles.push(b);
    layer.focus.clear();camera.position.set(...route.from);sharedControls.target.set(0,1.55,-2.9);sharedControls.enabled=true;sharedControls.update=()=>{};
    assert.equal(layer.focus.request(route.id,route.to,route.target),'moving');const points=layer.focus.plannedPath,mid=points[1].clone().lerp(points[2],.5);
    Object.assign(b,{minX:mid.x-.02,maxX:mid.x+.02,minZ:mid.z-.02,maxZ:mid.z+.02});if(change==='push')layer.obstacles.push(b);
    if(change==='move-away')Object.assign(b,{minX:80,maxX:81,minZ:80,maxZ:81});
    layer.focus.update(9);assert(!layer.focus.busy&&sharedControls.enabled);
    if(change==='move-away')assert(camera.position.distanceTo(route.to)<1e-8);
    else {assert(camera.position.distanceTo(new THREE.Vector3(...route.from))<1e-8);assert.equal(layer.focus.focusedId,null);}
    layer.obstacles.pop();const restored=layer.focus.planPath(new THREE.Vector3(...route.from),route.to);assert(restored);
    dynamic.push({layer:i,change,cancelled:change!=='move-away',arrived:change==='move-away',restored:true});
  }
  assert.equal(fallbackCalls,0,'真实engine两层全部用融合谓词');
  const sourceAfter=fingerprint();assert.deepEqual(sourceAfter,sourceBefore);
  const report={ok:true,sameSources:true,sourceBefore,sourceAfter,oldFourParameterModuleSha256:hash(oldFocus),
    genericCallbackOrderAndShortCircuitPreserved:true,boundsCheckedBeforeEitherCallback:true,engineConstructorBindingsVerified:true,
    actualCollectorContactsAndAccessExecuted:true,obstacleCounts:layers.map(l=>l.obstacles.length),sampleCount,routeResults,
    basementPathHash:hash(JSON.stringify(fastBasement.map(p=>p.toArray()))),movement,dynamic,engineFallbackCalls:fallbackCalls,
    arrayContainerAssignments:containerAssignments,containerReplacementRequiresPredicateRecreationDocumented:true,
    scope:'执行真实engine两层构造、接触阴影、地下室入口与障碍采集语句；真实模型几何和ExhibitFocus方法，不包含完整renderer/browser。',
    samplingAndSearchUnchanged:true,noFrameRateClaim:true};
  fs.writeFileSync('docs/exploration/focus-walk-integration-qa.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
