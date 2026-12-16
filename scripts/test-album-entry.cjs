const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),assert=require('node:assert/strict'),React=require('react');
const {renderToStaticMarkup}=require('react-dom/server');
const cache=new Map();
function load(file){if(cache.has(file))return cache.get(file);const exports={};cache.set(file,exports);vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,document:{hidden:false},require:name=>name.endsWith('.css')?{}:name.startsWith('@/assets/')?{default:name}:name.startsWith('@/lib/')?load('src/'+name.slice(2)+'.ts'):name.startsWith('./')?load(require('node:path').join(require('node:path').dirname(file),name+'.tsx')):require(name)});return exports;}
const {MemoryViewer}=load('src/components/MemoryViewer.tsx');
const memories=Array.from({length:50},(_,i)=>({id:'photo-'+(i+1),name:'',src:'photo-'+(i+1)+'.webp',example:false,aspect:.8}));
const render=initialStage=>renderToStaticMarkup(React.createElement(MemoryViewer,{memory:memories[27],memories,initialStage,onClose(){},onSelect(){}}));
const wall=render('spread'),table=render('front');
assert(wall.includes('data-album-stage="spread"'));assert(wall.includes('data-spread-index="13"'),'所点右页照片进入第27–28张整组');
assert(wall.includes('data-memory-id="photo-28"')&&wall.includes('data-memory-id="photo-27"'));assert(!wall.includes('aria-label="打开相册"'),'墙入口无需经过封面');
assert(table.includes('data-album-stage="front"')&&table.includes('aria-label="打开相册"'));assert(!table.includes('data-spread-index='),'桌上入口显示单册封面');
// 执行实际Canvas事件转接函数，核对进入React前的来源阶段。
const source=fs.readFileSync('src/components/ChristmasCanvas.tsx','utf8'),ast=ts.createSourceFile('canvas.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);const handlers={};
function visit(n){if(ts.isVariableDeclaration(n)&&['select','album'].includes(n.name.getText(ast)))handlers[n.name.getText(ast)]=n.initializer.getText(ast);ts.forEachChild(n,visit)}visit(ast);
const calls=[],api={};vm.runInNewContext(ts.transpileModule(`export const select=${handlers.select}; export const album=${handlers.album};`,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:api,callbacks:{current:{onPhotoSelect:(...args)=>calls.push(args)}}});
api.select({detail:'photo-28'});api.album({detail:'photo-1'});assert.deepEqual(calls,[['photo-28','spread'],['photo-1','front']]);
console.log('真实MemoryViewer首帧图片组/封面及Canvas来源转接通过；实际拾取另做线上复验');
const THREE=require('three'),engine=fs.readFileSync('src/lib/scene/engine.ts','utf8'),parsed=ts.createSourceFile('engine.ts',engine,ts.ScriptTarget.Latest,true);
const cls=parsed.statements.find(n=>ts.isClassDeclaration(n)&&n.name.text==='ChristmasScene');
const methods=cls.members.filter(n=>['activateExhibit','activateRoomFocus'].includes(n.name?.getText(parsed)));
const engineAPI={},events=[];
vm.runInNewContext(ts.transpileModule(`export class Probe {${methods.map(n=>n.getText(parsed)).join('\n')}}`,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:engineAPI,THREE,CustomEvent});
const probe=new engineAPI.Probe();Object.assign(probe,{exhibitFocus:{cancel(){},request(){throw Error('照片墙不能先靠近')}},currentFocus:{cancel(){}},walking:{clear(){}},clearPointerGesture(){},setFocusInteraction(){},describeRoomFocus(){return{name:'相册',actionLabel:'查看相册'}},memories:{photos:()=>[{record:{id:'photo-1'}}]},host:{dispatchEvent:e=>events.push(e)}});
probe.activateExhibit('photos','photo-28',undefined,Infinity);assert.equal(events.at(-1).type,'memory-select');assert.equal(events.at(-1).detail,'photo-28');
probe.activateRoomFocus({userData:{albumBook:true,roomFocus:{id:'table-album'}}},0);assert.equal(events.at(-1).type,'album-open');assert.equal(events.at(-1).detail,'photo-1');
console.log('真实engine：照片墙任意可见距离直接选中图片，桌上相册触发封面事件通过');
