const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),crypto=require('node:crypto'),THREE=require('three');
(async () => {
class Events {
  listeners=new Map();
  addEventListener(type,fn){if(!this.listeners.has(type))this.listeners.set(type,new Set());this.listeners.get(type).add(fn);}
  removeEventListener(type,fn){this.listeners.get(type)?.delete(fn);}
  dispatch(type,extra={}){const e={type,preventDefault(){},stopImmediatePropagation(){},...extra};for(const fn of [...(this.listeners.get(type)||[])])fn(e);return e;}
}
const enginePath='src/lib/scene/engine.ts',text=fs.readFileSync(enginePath,'utf8'),ast=ts.createSourceFile(enginePath,text,ts.ScriptTarget.Latest,true);
const definition=ast.statements.find(n=>ts.isClassDeclaration(n)&&n.name?.text==='ChristmasScene'),constructor=definition.members.find(ts.isConstructorDeclaration);
const names=['currentFocus','beginManualExploration','onPointerDown','onPointerUp','onPointerMove','onPointerCancel','onExplorationBlur','onVisibilityChange','previewTouchDistance','activateRoomFocus','describeRoomFocus','setFocusInteraction','publishInteraction','cancelInteraction','onGiftKey'];
let members;
const manual=constructor.body.statements.filter(n=>ts.isExpressionStatement(n)&&ts.isBinaryExpression(n.expression)&&['this.walking','this.roomLook'].includes(n.expression.left.getText(ast)));assert.equal(manual.length,2);
const listeners=constructor.body.statements.filter(n=>{
 if(!ts.isExpressionStatement(n)||!ts.isCallExpression(n.expression))return false;
 const call=n.expression,receiver=call.expression.getText(ast),event=call.arguments[0]?.text;
 return (receiver==='this.renderer.domElement.addEventListener'&&['pointerdown','pointerup','pointermove','pointercancel','lostpointercapture'].includes(event)) ||
 (receiver==='window.addEventListener'&&['blur','keydown'].includes(event)) ||
 (receiver==='document.addEventListener'&&event==='visibilitychange');
});
const callable=new Map(definition.members.filter(n=>n.name&&(ts.isMethodDeclaration(n)||ts.isGetAccessorDeclaration(n)||ts.isSetAccessorDeclaration(n)||
 (ts.isPropertyDeclaration(n)&&n.initializer&&(ts.isArrowFunction(n.initializer)||ts.isFunctionExpression(n.initializer))))).map(n=>[n.name.getText(ast),n]));
const selectedNames=new Set(names);
for(const statement of listeners) {
 const handler=statement.expression.arguments[1];
 if(ts.isPropertyAccessExpression(handler)&&handler.expression.kind===ts.SyntaxKind.ThisKeyword)selectedNames.add(handler.name.text);
}
let grew=true;
while(grew){
 grew=false;
 for(const name of [...selectedNames]){
  const member=callable.get(name);assert(member,'真实被测方法存在：'+name);
  function visit(node){
   if(ts.isPropertyAccessExpression(node)&&node.expression.kind===ts.SyntaxKind.ThisKeyword&&callable.has(node.name.text)&&!selectedNames.has(node.name.text)){
    selectedNames.add(node.name.text);grew=true;
   }
   ts.forEachChild(node,visit);
  }
  ts.forEachChild(member,visit);
 }
}
members=definition.members.filter(n=>n.name&&selectedNames.has(n.name.getText(ast)));assert.equal(members.length,selectedNames.size);
const referencedFields=new Set();
for(const member of members){
 function visit(node){if(ts.isPropertyAccessExpression(node)&&node.expression.kind===ts.SyntaxKind.ThisKeyword)referencedFields.add(node.name.text);ts.forEachChild(node,visit);}
 ts.forEachChild(member,visit);
}
const fields=definition.members.filter(n=>ts.isPropertyDeclaration(n)&&n.name&&referencedFields.has(n.name.getText(ast))&&n.initializer&&(
 ts.isNumericLiteral(n.initializer)||ts.isStringLiteral(n.initializer)||[ts.SyntaxKind.TrueKeyword,ts.SyntaxKind.FalseKeyword,ts.SyntaxKind.NullKeyword].includes(n.initializer.kind)||
 (ts.isPrefixUnaryExpression(n.initializer)&&ts.isNumericLiteral(n.initializer.operand))||
 (ts.isNewExpression(n.initializer)&&['Map','Set','THREE.Vector2','THREE.Vector3','THREE.Box3','THREE.Matrix4'].includes(n.initializer.expression.getText(ast)))));
function fixture(){
 const window=new Events(),document=new Events(),element=new Events();document.hidden=false;document.activeElement=null;document.querySelector=()=>null;
 element.style={};element.clientHeight=600;element.getBoundingClientRect=()=>({left:0,top:0,width:800,height:600});element.getRootNode=()=>document;
 const captured=new Set();element.setPointerCapture=id=>captured.add(id);element.hasPointerCapture=id=>captured.has(id);element.releasePointerCapture=id=>{if(captured.delete(id))element.dispatch('lostpointercapture',{pointerId:id});};
 const environment={THREE,window,document,CustomEvent,Element:class{},performance,queueMicrotask,COMPUTER_EGG_ID:'study-computer',IDLE_INTERACTION:{phase:'idle',name:'',actionLabel:''}};
 function load(path){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{...environment,exports,require:()=>THREE});return exports;}
 const {WalkControls}=load('src/lib/scene/WalkControls.ts'),{RoomLookControls}=load('src/lib/scene/RoomLookControls.ts'),exports={};
 vm.runInNewContext(ts.transpileModule('export class Probe {'+fields.map(n=>n.getText(ast)).join('\n')+'\n'+members.map(n=>n.getText(ast)).join('\n')+'\nsetupManual(){'+manual.map(n=>n.getText(ast)).join('\n')+'}\nsetupListeners(){'+listeners.map(n=>n.getText(ast)).join('\n')+'}}',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{...environment,exports,WalkControls,RoomLookControls});
 const probe=new exports.Probe(),camera=new THREE.PerspectiveCamera();camera.position.set(-8,1.6,10);const controls={target:new THREE.Vector3(-8,1.6,3),enabled:true,autoRotate:false};camera.lookAt(controls.target);
 const events=[],rotations=[],focus={busy:false,cancel(){},request(){return 'detail';}},showcase={active:false,bookReading:null,open(){this.active=true;return true;},close(){this.active=false;},update(){},rotate(x,y){rotations.push([x,y]);},canActivateDetail(){return false;},activateDetail(){return false;},zoom(){}};
 const object=new THREE.Object3D();object.userData={inspectable:true,inspectName:'probe-book',roomFocus:{id:'probe-room',position:new THREE.Vector3(),target:new THREE.Vector3()}};
 Object.assign(probe,{camera,controls,renderer:{domElement:element},host:{dataset:{},dispatchEvent:e=>events.push(e)},inside:false,underground:false,explorationEnabled:true,presentation:{blocked:false},journey:{busy:false,hoverDoor(){}},floorJourney:{busy:false},exhibitFocus:focus,basementFocus:focus,pendingGift:'',showcase,interaction:{phase:'idle'},interactionTarget:null,hoverInteractionTarget:null,hoverPose:null,activePointer:-1,pointerDragged:false,pointerStart:new THREE.Vector2(),showcasePointer:new THREE.Vector2(),previewTouches:new Map(),previewPinch:0,basementAccess:{userData:{}},world:{groundHeight:()=>0},memories:{photos:()=>[]},pickMemory(){this.memoryHitDistance=1;return 'probe-memory';},pickAction(){this.actionHitDistance=Infinity;return null;},pickExhibit(){return null;},pickRoomFocus(){return null;}});
 probe.setupManual();probe.setupListeners();
 const point=(id,x=100,type='touch')=>({pointerId:id,pointerType:type,isPrimary:true,button:0,buttons:1,clientX:x,clientY:100});
 const click=id=>{element.dispatch('pointerdown',point(id));element.dispatch('pointerup',{...point(id),buttons:0});};
 return {probe,window,document,element,captured,events,rotations,object,point,click};
}
const failures=[],controls=[];
function expect(condition,label,observed){try{assert(condition,label);}catch(e){failures.push({label,observed,message:e.message});}}
for(const interruption of ['pointercancel','blur','visibility','lostpointercapture']){
 const f=fixture();f.element.dispatch('pointerdown',f.point(10));
 if(interruption==='pointercancel')f.element.dispatch('pointercancel',{pointerId:10});
 else if(interruption==='blur')f.window.dispatch('blur');
 else if(interruption==='visibility'){f.document.hidden=true;f.document.dispatch('visibilitychange');f.document.hidden=false;f.document.dispatch('visibilitychange');}
 else f.element.releasePointerCapture(10);
 await Promise.resolve();
 const stateBeforeNext={activePointer:f.probe.activePointer,roomLookPointer:f.probe.roomLook.pointer,captured:f.captured.size};
 f.click(11);const selected=f.events.filter(e=>e.type==='memory-select').length;
 if(['pointercancel','blur'].includes(interruption)){assert.equal(selected,1);controls.push({interruption,nextGestureSelects:true});}
 else expect(selected===1,interruption+'后新touch手势应可点击',{stateBeforeNext,actualSelections:selected,expectedSelections:1,activePointerAfterNewGesture:f.probe.activePointer});
 f.probe.walking.dispose();f.probe.roomLook.dispose();
}
{
 const f=fixture();f.element.dispatch('pointerdown',f.point(1,100,'mouse'));f.element.dispatch('pointermove',f.point(1,180,'mouse'));
 const navigationTarget=f.probe.controls.target.toArray();f.probe.pickRoomFocus=()=>({object:f.object,distance:1});
 f.window.dispatch('keydown',{key:'e',code:'KeyE',repeat:false,target:{closest:()=>null},ctrlKey:false,metaKey:false,altKey:false});
 assert(f.probe.showcase.active);assert.equal(f.captured.size,0);
 const anchor=f.probe.showcasePointer.x,owner=f.probe.activePointer;
 f.element.dispatch('pointermove',f.point(1,185,'mouse'));
 expect(f.rotations.length===0,'导航拖动中E打开详情不应继承旧手势旋转',{navigationTarget,oldPointerOwner:owner,oldShowcaseAnchor:anchor,newMoveX:185,actualRotations:f.rotations.map(row=>[...row]),expectedRotationsBeforeNewPointerDown:0});
 f.element.dispatch('pointercancel',{pointerId:1});f.element.dispatch('pointerdown',f.point(2,200,'mouse'));f.element.dispatch('pointermove',f.point(2,203,'mouse'));assert.deepEqual(f.rotations.at(-1),[3,0]);controls.push({freshDetailGestureDelta:3});
 f.probe.walking.dispose();f.probe.roomLook.dispose();
}
{
 const f=fixture();f.click(7);assert.equal(f.events.filter(e=>e.type==='memory-select').length,1);
 f.element.dispatch('lostpointercapture',{pointerId:7});await Promise.resolve();
 assert.equal(f.probe.activePointer,-1);f.click(7);await Promise.resolve();
 assert.equal(f.events.filter(e=>e.type==='memory-select').length,2,'正常up后lost capture不吞点击或下一相同id手势');
 controls.push({normalPointerUpThenLostCaptureSelectsTwice:true});f.probe.walking.dispose();f.probe.roomLook.dispose();
}
{
 const f=fixture();f.probe.showcase.active=true;
 f.element.dispatch('pointerdown',f.point(1,100));f.element.dispatch('pointerdown',{...f.point(2,300),isPrimary:false});
 f.element.dispatch('pointermove',f.point(1,140));f.element.releasePointerCapture(2);await Promise.resolve();
 assert.equal(f.probe.activePointer,1);assert.deepEqual([...f.probe.previewTouches.keys()],[1]);assert(f.captured.has(1));
 f.element.dispatch('pointermove',f.point(1,144));assert.deepEqual(f.rotations.at(-1),[4,0],'pinch次指捕获丢失后剩指旋转锚点保持');
 f.element.dispatch('lostpointercapture',{pointerId:99});await Promise.resolve();
 assert.equal(f.probe.activePointer,1);f.element.dispatch('pointermove',f.point(1,147));assert.deepEqual(f.rotations.at(-1),[3,0]);
 let toggles=0;f.probe.showcase.activateDetail=()=>{toggles++;return true;};
 f.element.dispatch('pointerup',{...f.point(1,147),buttons:0});assert.equal(toggles,0,'pinch续转松手不误触详情');
 controls.push({pinchSecondaryLostKeepsPrimary:true,remainingFingerDelta:4,unrelatedLostIgnored:true,pinchReleaseNoDetailActivation:true});
 f.probe.walking.dispose();f.probe.roomLook.dispose();
}
{
 const f=fixture();f.probe.showcase.active=true;
 f.element.dispatch('pointerdown',f.point(1,100));f.element.dispatch('pointermove',f.point(1,120));
 f.probe.closeGiftView();assert.equal(f.probe.showcase.active,false);assert.equal(f.probe.previewTouches.size,0);assert.equal(f.captured.size,0);
 f.element.dispatch('pointerdown',f.point(1,200));await Promise.resolve();
 assert.equal(f.probe.activePointer,1);assert(f.captured.has(1),'关闭详情的旧lost capture不取消新同id导航手势');
 const before=f.probe.controls.target.clone();f.element.dispatch('pointermove',f.point(1,230));
 assert(f.probe.controls.target.distanceTo(before)>.01);assert.equal(f.rotations.length,1,'关闭后只转导航视线');
 f.element.dispatch('pointerup',{...f.point(1,230),buttons:0});await Promise.resolve();f.click(2);await Promise.resolve();
 assert.equal(f.events.filter(e=>e.type==='memory-select').length,1);
 controls.push({closeThenNewSameIdGestureSurvivesLateLost:true,newNavigationChangesView:true});f.probe.walking.dispose();f.probe.roomLook.dispose();
}
{
 const f=fixture();f.probe.showcase.active=true;
 f.element.dispatch('pointerdown',f.point(1,100));f.element.dispatch('pointerdown',{...f.point(2,300),isPrimary:false});
 f.element.releasePointerCapture(2);
 f.element.dispatch('pointercancel',{pointerId:1});f.element.releasePointerCapture(1);
 await Promise.resolve();
 assert.equal(f.probe.previewTouches.size,0,'次指lost的microtask不能因另一主指取消而留下旧触点');
 f.element.dispatch('pointerdown',f.point(3,200));f.element.dispatch('pointermove',f.point(3,203));
 assert.equal(f.probe.activePointer,3);assert.deepEqual(f.rotations.at(-1),[3,0],'全部旧触点结束后新单指正常旋转');
 f.probe.walking.dispose();f.probe.roomLook.dispose();
}
{
 const f=fixture();f.probe.showcase.active=true;
 f.element.dispatch('pointerdown',f.point(1,100));f.element.dispatch('pointerdown',{...f.point(2,300),isPrimary:false});
 f.element.releasePointerCapture(2);f.element.dispatch('pointercancel',{pointerId:2});
 f.element.dispatch('pointerdown',{...f.point(2,320),isPrimary:false});
 const replacement=f.probe.previewTouches.get(2);f.captured.delete(2);
 await Promise.resolve();
 assert.equal(f.probe.previewTouches.get(2),replacement,'同id次指替换后旧lost不能清除新的触点对象');
 f.element.dispatch('lostpointercapture',{pointerId:2});await Promise.resolve();
 assert.deepEqual([...f.probe.previewTouches.keys()],[1],'新次指自己的lost仍正常清理');
 f.probe.walking.dispose();f.probe.roomLook.dispose();
}
const lostAdd=listeners.filter(n=>n.expression.arguments[0]?.text==='lostpointercapture');
const lostRemove=[];const dispose=definition.members.find(n=>n.name?.getText(ast)==='dispose');
function visitDispose(node){if(ts.isCallExpression(node)&&node.expression.getText(ast)==='this.renderer.domElement.removeEventListener'&&node.arguments[0]?.text==='lostpointercapture')lostRemove.push(node);ts.forEachChild(node,visitDispose);}
ts.forEachChild(dispose,visitDispose);assert.equal(lostAdd.length,1);assert.equal(lostRemove.length,1);
assert.equal(lostAdd[0].expression.arguments[1].getText(ast),lostRemove[0].arguments[1].getText(ast),'新捕获丢失listener在dispose中匹配移除');
console.log(JSON.stringify({status:failures.length?'unfixed_specific_interruptions_confirmed':'specific_interruptions_passed',source_sha256:crypto.createHash('sha256').update(text).digest('hex'),failures,controls,lostCaptureListenerDisposePair:true,scope:'真实engine方法/实际构造器listener及WalkControls/RoomLookControls；真实THREE相机；ray pick与showcase绘制替身，受控事件/microtask顺序；dispose仅源码listener配对，无完整engine或浏览器事件顺序保证。'},null,2));
if(failures.length)process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});
