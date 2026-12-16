const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const api = {};
class Element { constructor(interactive=false) { this.interactive=interactive; } closest() {return this.interactive ? this : null;} }
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/sceneKeyboard.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:api,Element});
const root={dataset:{arrival:'open'},querySelector(){return null}};
const event={target:new Element(),defaultPrevented:false};
assert.equal(api.canUseSceneShortcuts(event,root),true,'场景内空间/R仍可使用');
assert.equal(api.canUseSceneShortcuts({...event,defaultPrevented:true},root),false,'已消费的空格不能再散开树饰');
for(const arrival of ['loading','invitation','arriving']) {
 root.dataset.arrival=arrival;
 assert.equal(api.canUseSceneShortcuts(event,root),false,arrival+'期间快捷键不能操作背景');
}
root.dataset.arrival='open';
assert.equal(api.canUseSceneShortcuts({...event,target:new Element(true)},root),false,'按钮/链接/编辑输入拥有自己的快捷键');
for (const [pending, allowed] of [['true', false], [undefined, true], ['true', false]]) {
 if (pending === undefined) delete root.dataset.preparationPending;
 else root.dataset.preparationPending = pending;
 assert.equal(api.canUseSceneShortcuts(event,root),allowed,
  allowed ? 'prepared后同一个真实helper立即恢复快捷键' : '软件pending阶段全局键不得绕过inert');
}
delete root.dataset.preparationPending;
assert.equal(api.canUseSceneShortcuts(event,root),true,'硬件默认路径无pending属性时保留快捷键');
root.querySelector=()=>({});
assert.equal(api.canUseSceneShortcuts(event,root),false,'进屋遮罩中不能重置相机');
assert.equal(api.canUseSceneShortcuts(event,null),false,'卸载期间不处理');
console.log('入场/转场/已消费键/交互控件、pending→ready→再次pending与硬件默认快捷键检查通过');
