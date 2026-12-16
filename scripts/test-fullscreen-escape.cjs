const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
(async () => {
  let cleanup, resolveLock, locks = 0, unlocks = 0, exits = 0;
  const listeners = new Map(), document = {fullscreenElement:null,
    addEventListener(type, cb){listeners.set(type,cb);}, removeEventListener(type){listeners.delete(type);},
    querySelector(){return null;}, exitFullscreen(){exits++;return Promise.resolve();}};
  const root = {current:{dataset:{},classList:{contains(){return false;}},querySelector(){return null;}}};
  const keyboard = {lock(keys){assert.deepEqual(Array.from(keys),['Escape']);locks++;
    return new Promise(resolve=>{resolveLock=resolve;});},unlock(){unlocks++;}};
  const exported = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/hooks/useFullscreenKeyboard.ts','utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText, {
    exports:exported,require:()=>({useEffect(cb){cleanup=cb();}}),navigator:{keyboard},document,
    window:{addEventListener(type,cb){listeners.set(type,cb);},removeEventListener(type){listeners.delete(type);}}});
  exported.useFullscreenKeyboard(root);
  assert.equal(root.current.dataset.escapeLock,'off');
  document.fullscreenElement = root.current;
  const a = listeners.get('fullscreenchange')(), oldResolve = resolveLock;
  const b = listeners.get('fullscreenchange')(), newResolve = resolveLock;
  newResolve(); await b; assert.equal(root.current.dataset.escapeLock,'locked');
  const before = unlocks; oldResolve(); await a; assert.equal(unlocks,before,'旧锁完成不能解除新锁');
  let prevented=0;
  root.current.classList.contains=()=>true;
  listeners.get('keydown')({key:'Escape',preventDefault(){prevented++;}});
  assert.equal(exits,0,'详情让engine消费Esc');
  root.current.classList.contains=()=>false;
  document.querySelector=()=>({});
  listeners.get('keydown')({key:'Escape',preventDefault(){prevented++;}});
  assert.equal(exits,0,'相册和图片详情保留原生关闭路径');
  document.querySelector=()=>null;
  listeners.get('keydown')({key:'Escape',preventDefault(){prevented++;}});
  assert.equal(exits,1,'没有详情时仍保留短按退出全屏');
  document.fullscreenElement=null; await listeners.get('fullscreenchange')();
  assert.equal(root.current.dataset.escapeLock,'off');
  cleanup(); assert.equal(listeners.size,0); assert(locks===2 && unlocks>before);
  console.log('全屏Esc详情优先、原生dialog、真实状态、异步锁竞态与释放检查通过。');
})().catch(error=>{console.error(error);process.exitCode=1;});
