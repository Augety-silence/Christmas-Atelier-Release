const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const compile = source => ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const parse = file => ts.createSourceFile(file, fs.readFileSync(file,'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const engine = parse('src/lib/scene/engine.ts');
const scene = engine.statements.find(n => ts.isClassDeclaration(n) && n.name.text === 'ChristmasScene');
const handler = scene.members.find(n => n.name?.getText(engine) === 'onGiftKey');
assert(handler, 'use the production keyboard handler');
const document = {fullscreenElement:null,querySelector(){return null;}};
const exported = {};
vm.runInNewContext(compile(`export class Probe { ${handler.getText(engine)} dispatch(event){this.onGiftKey(event);} }`), {exports:exported,document});
function probe(room, floor) {
 const instance = new exported.Probe(), calls = [];
 Object.assign(instance, {journey:{busy:room,cancel(){calls.push('room');this.busy=false;}},floorJourney:{busy:floor,cancel(){calls.push('floor');this.busy=false;}},pendingRoomRender:true,currentFocus:{busy:false,clear(){calls.push('focus-clear');}},interaction:{phase:'idle'},showcase:{active:false},walking:{clear(){calls.push('walk-clear');}},clearPointerGesture(){calls.push('pointer-clear');}});
 const event = {key:'Escape',target:{closest(){return null;}},preventDefault(){calls.push('prevent');},stopImmediatePropagation(){calls.push('stop');}};
 return {instance,calls,event};
}
for (const [room,floor,expected] of [[true,false,'room'],[false,true,'floor'],[true,true,'room']]) {
 const f=probe(room,floor);f.instance.dispatch(f.event);
 assert.deepEqual(f.calls,['prevent','stop',expected,'pointer-clear','walk-clear','focus-clear']);
 assert.equal(f.instance.pendingRoomRender,false,'cancelled entry cannot later emit room-ready');
}
for (const guard of ['dialog','input','fullscreen','modified']) {
 const f=probe(true,false);
 if(guard==='dialog')document.querySelector=()=>({});
 if(guard==='input')f.event.target.closest=()=>({});
 if(guard==='fullscreen')document.fullscreenElement={};
 if(guard==='modified')f.event.ctrlKey=true;
 f.instance.dispatch(f.event);assert.equal(f.calls.includes('room'),false,guard+' retains its own Escape');
 document.querySelector=()=>null;document.fullscreenElement=null;
}
const canvas=parse('src/components/ChristmasCanvas.tsx');let end;
(function visit(n){if(ts.isVariableDeclaration(n)&&n.name.getText(canvas)==='end')end=n.initializer;ts.forEachChild(n,visit);})(canvas);
assert(end);const forwarded=[],canvasExports={};
vm.runInNewContext(compile('export const end='+end.getText(canvas)),{exports:canvasExports,callbacks:{current:{onTravel(...args){forwarded.push(args);}}}});
canvasExports.end({detail:{cancelled:true}});canvasExports.end({detail:undefined});canvasExports.end({detail:{cancelled:false}});
assert.deepEqual(forwarded,[[false,undefined,true],[false,undefined,undefined],[false,undefined,false]],'actual DOM end bridge preserves normal and cancelled travel');
const page=parse('src/routes/page.tsx');let travel;
(function visit(n){if(ts.isJsxAttribute(n)&&n.name.getText(page)==='onTravel')travel=n.initializer.expression;ts.forEachChild(n,visit);})(page);
assert(travel);const state={travelling:true,entering:true,rendered:false},pageExports={};
vm.runInNewContext(compile('export const travel='+travel.getText(page)),{exports:pageExports,setTravelling:v=>state.travelling=v,setEnteringCabin:v=>state.entering=v,setCabinRendered:v=>state.rendered=v,setTransitionLabel(){},ambient:{prepare(){},enabled:false},campfire:{},fireOn:true});
pageExports.travel(false,undefined,true);
assert.deepEqual(state,{travelling:false,entering:false,rendered:false},'cancel removes narrative which otherwise waits forever for an unvisited room');
state.entering=true;pageExports.travel(false);
assert.equal(state.entering,true,'normal room end still waits for actual room drawing and narrative');
pageExports.travel(true,'走进木屋');assert.equal(state.travelling,true);assert.equal(state.entering,true);assert.equal(state.rendered,false);
console.log('旅程取消真实engine Escape、Canvas DOM事件桥与Page文案恢复检查通过；正常进入与全屏/输入/弹窗保留。');
