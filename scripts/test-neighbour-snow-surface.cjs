const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const vm = require('node:vm');
const nodePath = require('node:path');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  assert(fs.existsSync('src/lib/scene/exterior/NeighbourSnowSurface.ts'), '近邻雪路需要独立表面过渡');
  const { load, THREE } = await createSceneLoader();
  const { applyNeighbourSnowSurface } = load('src/lib/scene/exterior/NeighbourSnowSurface.ts');
  const world = load('src/lib/scene/landscape.ts').createLandscape();
  const path = world.root.getObjectByName('neighbour-snow-footpath'), snow = world.snowMaterial;
  const material = path.material;
  assert(material.userData.neighbourSnowSurface, '真实生产必须启用候选');
  const digest = array => crypto.createHash('sha256').update(Buffer.from(array.buffer, array.byteOffset, array.byteLength)).digest('hex');
  const attrs = Object.fromEntries(['position', 'normal', 'uv'].map(key => [key, digest(path.geometry.attributes[key].array)]));
  const index = digest(path.geometry.index.array), positions = path.geometry.attributes.position;
  const neighbourhoodFile = 'src/lib/scene/exterior/Neighbourhood.ts', neighbourhoodSource = fs.readFileSync(neighbourhoodFile, 'utf8');
  const prior = neighbourhoodSource.replace('  applyNeighbourSnowSurface(path, snow);\n', '')
    .replace('  refineNeighbourApproachGeometry(pathGeometry, groundHeight);\n', '')
    .replace("color: '#c6d4d8', map: surfaceTexture('snow')", "color: '#aab8bd', map: surfaceTexture('snow')");
  assert.notEqual(prior, neighbourhoodSource);
  const exported = {};
  vm.runInNewContext(ts.transpileModule(prior, { compilerOptions: { module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022 } }).outputText, { exports: exported, Float32Array, Uint8Array,
    require: name=>name==='three'?THREE:load(nodePath.resolve(nodePath.dirname(neighbourhoodFile),name+'.ts')) });
  const oldRoot = exported.createNeighbourhood(world.terrainHeight, snow), oldPath=oldRoot.getObjectByName(path.name);
  const oldPosition = oldPath.geometry.attributes.position, oldNormal = oldPath.geometry.attributes.normal;
  assert.equal(digest(positions.array.subarray(32 * 3)), digest(oldPosition.array.subarray(32 * 3)),
    'row16及所有尾段position保持原字节');
  assert.equal(digest(path.geometry.attributes.normal.array.subarray(34 * 3)), digest(oldNormal.array.subarray(34 * 3)),
    '只因前16行改变重算normal，row17及所有尾段法线保持原字节');
  assert.equal(attrs.uv, digest(oldPath.geometry.attributes.uv.array), '原UV全量保持');
  assert.notEqual(digest(positions.array.subarray(0, 32 * 3)), digest(oldPosition.array.subarray(0, 32 * 3)),
    '门廊分叉前16行必须真实改变');
  const expectedGeometry = oldPath.geometry.clone();
  load('src/lib/scene/exterior/NeighbourApproach.ts').refineNeighbourApproachGeometry(expectedGeometry, world.terrainHeight);
  expectedGeometry.computeVertexNormals();
  assert.deepEqual(positions.array, expectedGeometry.attributes.position.array, '完整新position匹配真实门廊规划');
  assert.deepEqual(path.geometry.attributes.normal.array, expectedGeometry.attributes.normal.array, '完整新normal匹配实际重新计算');
  expectedGeometry.dispose();
  assert.equal(index,digest(oldPath.geometry.index.array));
  assert.equal(oldPath.material.color.getHexString(),'aab8bd');
  assert.equal(material.color.getHexString(),'c6d4d8','压实雪色与已有溪桥路一致');
  const oldParameters={roughness:oldPath.material.roughness,
    polygonOffset:oldPath.material.polygonOffset,polygonOffsetFactor:oldPath.material.polygonOffsetFactor};
  assert.deepEqual(oldParameters,{roughness:material.roughness,
    polygonOffset:material.polygonOffset,polygonOffsetFactor:material.polygonOffsetFactor});
  assert.deepEqual(oldPath.material.map.matrix.toArray(),material.map.matrix.toArray());
  assert.deepEqual(oldPath.material.map.repeat.toArray(),material.map.repeat.toArray());
  const describe = root => { root.updateMatrixWorld(true);const records=[];root.traverse(node=>{if(!node.isMesh||node.name===path.name)return;
    records.push({name:node.name,matrix:node.matrixWorld.toArray(),position:digest(node.geometry.attributes.position.array),
      instances:node.isInstancedMesh?digest(node.instanceMatrix.array):null});});return records;};
  assert.deepEqual(describe(oldRoot),describe(world.root.getObjectByName('winter-neighbourhood')));
  const cross = path.geometry.attributes.neighbourTrailCross;
  assert.equal(positions.count, 130); assert.equal(cross.count, 130);
  for (let row = 0; row < 65; row++) {
    const width = new THREE.Vector2(positions.getX(row * 2) - positions.getX(row * 2 + 1),
      positions.getZ(row * 2) - positions.getZ(row * 2 + 1)).length() / 2;
    assert(Math.abs(cross.getY(row * 2) - width) < 1e-6);
    assert.equal(cross.getX(row * 2), -cross.getY(row * 2));
    assert.equal(cross.getX(row * 2 + 1), cross.getY(row * 2 + 1));
  }
  assert.notEqual(material.map, snow.map); assert.equal(material.map.source, snow.map.source);
  assert.equal(material.roughnessMap, snow.roughnessMap);
  assert.equal(material.bumpMap, snow.bumpMap); assert.equal(material.transparent, false);
  assert.equal(path.userData.cameraObstacle, false);
  const state = material.userData.neighbourSnowSurface, version = material.version;
  assert.equal(applyNeighbourSnowSurface(path, snow), path);
  assert.equal(material.version, version);
  assert.deepEqual(attrs, Object.fromEntries(['position', 'normal', 'uv'].map(key => [key, digest(path.geometry.attributes[key].array)])));
  assert.equal(digest(path.geometry.index.array), index);
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader, {});
  assert.equal(shader.uniforms.neighbourSnowEnabled, state.enabled);
  assert.equal(shader.uniforms.neighbourSnowColor.value, snow.color);
  assert.equal(shader.uniforms.neighbourSnowMapMatrix.value, snow.map.matrix);
  assert.equal(shader.uniforms.neighbourSnowMap.value, snow.map);
  assert(shader.fragmentShader.indexOf('vec3 neighbourCenterDiffuse = diffuseColor.rgb;') > shader.fragmentShader.indexOf('#include <map_fragment>'),
    '原中心map采样保留在混合前');
  assert.match(shader.fragmentShader, /texture2D\(neighbourSnowMap, neighbourWorldMapUv\)/);
  assert.match(shader.fragmentShader, /dHdxy_fwd\(\) \* \(1.0 - neighbourCompaction\)/);
  assert.match(shader.fragmentShader, /vLandscapeMicroUv/);
  const expr = shader.fragmentShader.match(/float neighbourCompaction = ([\s\S]*?);/)[1];
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const smoothstep = (a, b, x) => { const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t); };
  const mix = (a,b,t) => a*(1-t)+b*t;
  const evaluate = (distance, enabled) => Function('neighbourEdgeDistance','neighbourNoise','neighbourSnowEnabled','mix','smoothstep','clamp',`return (${expr});`)(distance,0,enabled,mix,smoothstep,clamp);
  assert.equal(evaluate(0, 1), 0); assert.equal(evaluate(.34, 1), 1); assert.equal(evaluate(0, 0), 1);
  const oldTint = snow.color.toArray(); snow.color.set('#edf1ee');
  assert.deepEqual(shader.uniforms.neighbourSnowColor.value.toArray(), snow.color.toArray()); snow.color.fromArray(oldTint);
  let lights=0;world.root.traverse(node=>{if(node.isLight)lights++;});
  const cache = material.customProgramCacheKey();
  assert.match(cache,/neighbour-snow-surface-v1/);
  assert.throws(()=>applyNeighbourSnowSurface(path,snow.clone()),/另一/);
  console.log(JSON.stringify({vertices:130,extraAttributeBytes:cross.array.byteLength,triangles:path.geometry.index.count/3,
    originalAttributes:attrs,index,lights,sharedSnowSource:true,originalCentreTexture:true,worldEdgeMap:true,
    shaderNumericsOnly:true,sourceSha256:crypto.createHash('sha256').update(fs.readFileSync('src/lib/scene/exterior/NeighbourSnowSurface.ts')).digest('hex')}));
})().catch(error=>{console.error(error);process.exitCode=1;});
