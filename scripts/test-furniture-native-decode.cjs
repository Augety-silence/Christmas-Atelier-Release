const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');const ts=require('typescript');
const source=ts.transpileModule(fs.readFileSync('src/lib/scene/home/FurnitureDecode.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
let nativeCalls=0,atobCalls=0;class NativeBytes extends Uint8Array{static fromBase64(value){nativeCalls++;return new Uint8Array(Buffer.from(value,'base64'));}}
class ManualBytes extends Uint8Array{static fromBase64=undefined;}
function decoder(Uint8Array,atob){const exports={};vm.runInNewContext(source,{exports,Uint8Array,atob});return exports.decodeFurnitureBuffer;}
const decode=[decoder(NativeBytes,()=>{throw Error('native branch must not call atob')}),decoder(ManualBytes,v=>{atobCalls++;return Buffer.from(v,'base64').toString('latin1')}),decoder(ManualBytes,undefined)];
const values=['','AA==','AAE=','AAEC','AAECA/7/'];
for(const name of ['lounge','sofa','armchair','coffee-table','sideboard','ottoman','floor-lamp']){const data=JSON.parse(fs.readFileSync('src/assets/models/home/modern-'+name+'.json','utf8'));for(const m of data.meshes)for(const p of m.primitives){values.push(...Object.values(p.attributes).map(a=>a.data));if(p.indices)values.push(p.indices);}}
let bytes=0;for(const value of values){const expected=Buffer.from(value,'base64');bytes+=expected.length;for(const fn of decode)assert.deepEqual(Buffer.from(fn(value)),expected,'native/atob/offline paths preserve every model byte');}
assert.equal(nativeCalls,values.length);assert.equal(atobCalls,values.length);
console.log(JSON.stringify({buffers:values.length,bytes,paths:3,nativeCalls,atobCalls,models:7}));
