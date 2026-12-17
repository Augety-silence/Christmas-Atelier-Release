const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const {load, THREE} = await createSceneLoader();
  const extras = {'three/examples/jsm/geometries/RoundedBoxGeometry.js': await import('three/examples/jsm/geometries/RoundedBoxGeometry.js'), 'three/examples/jsm/utils/BufferGeometryUtils.js': await import('three/examples/jsm/utils/BufferGeometryUtils.js')};
  const file = path.resolve('src/lib/scene/home/HomeFurnishings.ts');
  const exports = {};
  const original = fs.readFileSync(file, 'utf8').replace('const frame = builder(root, 1, true);', 'const frame = builder(root, 1, false);');
  vm.runInNewContext(ts.transpileModule(original,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports, Float32Array, Uint8Array, Uint16Array, Uint32Array, require(name){return name==='three'?THREE:extras[name]??load(path.resolve(path.dirname(file),name+'.ts'));}},{filename:file});
  const before = exports.createGlassDisplayCabinet({loadExternalAssets:false});
  const after = load('src/lib/scene/home/HomeFurnishings.ts').createGlassDisplayCabinet({loadExternalAssets:false});
  const stats = root => {let vertices=0,bytes=0,triangles=0,meshes=0;root.traverse(o=>{if(!o.isMesh)return;meshes++;vertices+=o.geometry.attributes.position.count;triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;bytes+=Object.values(o.geometry.attributes).reduce((n,a)=>n+a.array.byteLength,0)+(o.geometry.index?.array.byteLength??0);});return {vertices,bytes,triangles,meshes};};
  const evidence=[];
  for(const mesh of after.children.filter(o=>o.isMesh&&o.geometry.index&&o.name.startsWith('cabinet-'))){
    const old=before.getObjectByName(mesh.name);assert(old?.isMesh);if(old.geometry.index)continue;
    const expanded=mesh.geometry.toNonIndexed();
    for(const [name,a] of Object.entries(old.geometry.attributes)){
      const b=expanded.getAttribute(name);assert.equal(b.count,a.count);
      assert(Buffer.from(a.array.buffer,a.array.byteOffset,a.array.byteLength).equals(Buffer.from(b.array.buffer,b.array.byteOffset,b.array.byteLength)),mesh.name+' '+name+' expanded bytes identical');
    }
    assert.equal(mesh.material.name,old.material.name);assert.equal(mesh.castShadow,old.castShadow);assert.equal(mesh.receiveShadow,old.receiveShadow);
    evidence.push({name:mesh.name,before:old.geometry.attributes.position.count,after:mesh.geometry.attributes.position.count});expanded.dispose();
  }
  assert(evidence.length>=3);const a=stats(before),b=stats(after);assert(b.vertices<a.vertices);assert(b.bytes<a.bytes);assert.equal(a.triangles,b.triangles);assert.equal(a.meshes,b.meshes);
  const ba=new THREE.Box3().setFromObject(before),bb=new THREE.Box3().setFromObject(after);assert(ba.min.equals(bb.min)&&ba.max.equals(bb.max));
  assert.deepEqual(JSON.parse(JSON.stringify(before.userData.shelfSlots)),JSON.parse(JSON.stringify(after.userData.shelfSlots)));
  console.log(JSON.stringify({before:a,after:b,savedBytes:a.bytes-b.bytes,evidence},null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});
