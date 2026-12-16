const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const sourceBefore=crypto.createHash('sha256').update(fs.readFileSync('src/lib/scene/TreeSphereLodCandidate.ts')).digest('hex');
  const { load, THREE } = await createSceneLoader();
  const { TreeSphereLodCandidate, installTreeSphereLodCandidate } = load('src/lib/scene/TreeSphereLodCandidate.ts');
  const { TreeSphereLod } = load('src/lib/scene/TreeSphereLod.ts');
  const { OrnamentInstances } = load('src/lib/scene/OrnamentInstances.ts');
  const fixture = () => {
    const tree = load('src/lib/scene/tree.ts').createTree(false);
    const ornaments = new OrnamentInstances(tree.root, tree.ornaments);
    return { tree, ornaments };
  };
  const { tree, ornaments } = fixture();
  const sphere = tree.ornaments[0].object.children[0].geometry, bulb = tree.bulbs.geometry;
  const batches = tree.root.children.filter(mesh => mesh.name === 'animated-ornament-batch' && mesh.geometry === sphere);
  const unrelated = new THREE.Mesh(sphere.clone(), tree.ornaments[0].object.children[0].material);
  unrelated.position.y = 2; tree.root.add(unrelated);
  const unrelatedGeometry = unrelated.geometry;
  const meshes = []; tree.root.traverse(o => { if (o.isMesh) meshes.push(o); });
  const bytes = a => Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength);
  const hash = g => { const h = crypto.createHash('sha256');
    for (const a of [...Object.values(g.attributes), g.index]) if (a) h.update(bytes(a)); return h.digest('hex'); };
  const originals = new Map(meshes.map(mesh => [mesh, { geometry: mesh.geometry, material: mesh.material }]));
  const geometryEvidence = new Map([...new Set(meshes.map(mesh => mesh.geometry))].map(g => [g,
    { hash: hash(g), arrays: [...Object.values(g.attributes), g.index].filter(Boolean).map(a => a.array) }]));
  const instanceEvidence = new Map(meshes.filter(m => m.isInstancedMesh).map(mesh => [mesh,
    [mesh.instanceMatrix, mesh.instanceMatrix.array, mesh.instanceMatrix.version,
      crypto.createHash('sha256').update(bytes(mesh.instanceMatrix)).digest('hex'), mesh.instanceColor]]));
  const bones = tree.ornaments.flatMap(o => [o.object, ...o.object.children]);
  const transforms = () => bones.map(o => [o.position.toArray(), o.quaternion.toArray(), o.scale.toArray(), o.matrix.toArray()]);
  const beforeTransforms = transforms();
  const lod = new TreeSphereLodCandidate(tree);
  assert.equal(lod.ornamentInstances, 95); assert.equal(lod.bulbInstances, 240);
  assert.equal(lod.stats().sphereTriangles, 455520);
  const camera = new THREE.PerspectiveCamera(43, 390 / 318, .1, 2000);
  const b0Pose = () => { camera.position.set(1.7, 4.6, 15.5); camera.lookAt(1.3, 2.4, -1.2);
    camera.updateProjectionMatrix(); camera.updateMatrixWorld(true); };
  const pose = z => { camera.position.set(0, 3, z); camera.lookAt(0, 3, 0);
    camera.updateProjectionMatrix(); camera.updateMatrixWorld(true); };
  b0Pose(); lod.update(camera, 318);
  const b0 = lod.stats();
  assert.equal(b0.level, '24x16'); assert.equal(b0.sphereTriangles, 108720);
  assert(Math.abs(b0.errorsPixels[1] - .08948303532658754) < 1e-10);
  assert(Math.abs(b0.errorsPixels[2] - .17503725925640237) < 1e-10);
  assert(Math.abs(b0.errorsPixels[3] - .35570615355531715) < 1e-10);
  // 原二档应在原始高档构造，先撤候选后重新创建以避免候选灯几何干扰。
  lod.update(camera, 318, true);
  const comparisonLod = new TreeSphereLod(tree); comparisonLod.update(camera, 318);
  assert(!comparisonLod.isLowDetail); assert(Math.abs(comparisonLod.estimatedErrorPixels - b0.errorsPixels[3]) < 1e-10);
  comparisonLod.dispose();
  const ids = ['high', '32x24', '24x16', '16x12'], expectedTriangles = [455520, 224320, 108720, 52640];
  const lowGeometries = new Set(), levelRecords = [{level:'high',ornamentSegments:[48,32],bulbSegments:[24,16],triangles:455520}], hysteresis = [];
  camera.fov = 65; camera.aspect = 16 / 9; pose(120); lod.update(camera, 600, true); lod.update(camera, 600);
  const units = lod.stats().errorsPixels.map(e => e / 600);
  for (let level = 1; level < 4; level++) {
    const enterHeight = .249 / units[level];
    lod.update(camera, enterHeight, true); lod.update(camera, enterHeight);
    assert.equal(lod.level, ids[level]); assert.equal(lod.stats().sphereTriangles, expectedTriangles[level]);
    const sg = batches[0].geometry, bg = tree.bulbs.geometry;
    lowGeometries.add(sg); lowGeometries.add(bg);
    assert(batches.every(b => b.geometry === sg)); assert.equal(unrelated.geometry, unrelatedGeometry);
    assert(tree.ornaments.every(o => o.object.children[0].geometry === sphere));
    assert.equal(lod.update(camera, enterHeight), false);
    assert.equal(lod.update(camera, .30 / units[level]), false); assert.equal(lod.level, ids[level]);
    const releaseOuter = lod.holdHighDetail(), releaseInner = lod.holdHighDetail();
    assert.equal(lod.level, 'high'); lod.update(camera, enterHeight); assert.equal(lod.level, 'high');
    releaseOuter(); releaseOuter(); assert.equal(lod.level, 'high');
    releaseInner(); releaseInner(); assert.equal(lod.level, ids[level]);
    lod.update(camera, .351 / units[level]); assert.notEqual(lod.level, ids[level]);
    lod.update(camera, .30 / units[level], true); lod.update(camera, .30 / units[level]);
    assert.notEqual(lod.level, ids[level], '从高档不在该档滞回带提前进入');
    levelRecords.push({ level: ids[level], ornamentSegments: [sg.parameters.widthSegments, sg.parameters.heightSegments],
      bulbSegments: [bg.parameters.widthSegments, bg.parameters.heightSegments], triangles: expectedTriangles[level] });
    hysteresis.push({ level: ids[level], enter: .249, retain: .30, exit: .351, nestedHoldsRestored: true });
  }
  assert.equal(lowGeometries.size, 6);
  // 独立ray/triangle径向oracle对比真实高低曲面，不调用measureLightSphere。
  const radial = (geometry, direction) => {
    const ray = new THREE.Ray(new THREE.Vector3(), direction), p = geometry.attributes.position, ix = geometry.index;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), hit = new THREE.Vector3(); let nearest = Infinity;
    for (let i = 0; i < ix.count; i += 3) {
      a.fromBufferAttribute(p, ix.getX(i)); b.fromBufferAttribute(p, ix.getX(i + 1)); c.fromBufferAttribute(p, ix.getX(i + 2));
      if (ray.intersectTriangle(a, b, c, false, hit)) nearest = Math.min(nearest, hit.length());
    }
    assert(Number.isFinite(nearest)); return nearest;
  };
  let radialCases = 0, maxHighLowRadialError = 0, maxProjectedSample = 0;
  const sampledLevels = [];
  for (let level = 1; level < 4; level++) {
    pose(120); lod.update(camera, .249 / units[level], true); lod.update(camera, .249 / units[level]);
    for (const [low, high, ornament] of [[batches[0].geometry, sphere, true], [tree.bulbs.geometry, bulb, false]]) {
      const bound = lod.curveBounds.find(b => b.ornament === ornament && b.level === ids[level]);
      let sampledRadial = 0;
      for (let i = 0; i < 40; i++) {
        const y = -1 + (i + .5) / 20, phi = i * 2.399963229728653;
        const direction = new THREE.Vector3(Math.sqrt(1 - y * y) * Math.cos(phi), y, Math.sqrt(1 - y * y) * Math.sin(phi));
        const delta = Math.abs(radial(high, direction) - radial(low, direction));
        sampledRadial = Math.max(sampledRadial, delta); assert(delta <= bound.usedBound + 1e-12); radialCases++;
      }
      maxHighLowRadialError = Math.max(maxHighLowRadialError, sampledRadial);
    }
    // 真实低球面重心、各边中点对理想球面的实际屏幕位移验证。
    const height = .249 / units[level], geometry = batches[0].geometry, p = geometry.attributes.position, ix = geometry.index;
    tree.root.updateMatrixWorld(true);
    const instance = new THREE.Matrix4(), world = new THREE.Matrix4(); batches[0].getMatrixAt(0, instance);
    world.multiplyMatrices(batches[0].matrixWorld, instance);
    const vertices = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], point = new THREE.Vector3(), projected = new THREE.Vector3(), ideal = new THREE.Vector3();
    let sampled = 0, samples = 0;
    for (let i = 0; i < ix.count; i += 3) {
      vertices.forEach((v, j) => v.fromBufferAttribute(p, ix.getX(i + j)));
      for (const weights of [[1/3,1/3,1/3], [.5,.5,0], [.5,0,.5], [0,.5,.5]]) {
        point.set(0,0,0); vertices.forEach((v,j) => point.addScaledVector(v,weights[j]));
        ideal.copy(point).normalize().applyMatrix4(world).project(camera); projected.copy(point).applyMatrix4(world).project(camera);
        const error = Math.hypot((ideal.x-projected.x)*height*camera.aspect/2,(ideal.y-projected.y)*height/2);
        sampled = Math.max(sampled,error); samples++;
      }
    }
    assert(sampled <= lod.estimatedErrorPixels); maxProjectedSample = Math.max(maxProjectedSample, sampled);
    sampledLevels.push({ level:ids[level], samples, actualMaxPixels:sampled, conservativeBoundPixels:lod.estimatedErrorPixels });
  }
  let frameCases = 0;
  for (const [width,height] of [[1470,693],[390,318],[390,844],[320,568],[844,390]]) for (const fov of [35,43,65,90]) {
    camera.aspect=width/height; camera.fov=fov; camera.zoom=1; pose(500);
    lod.update(camera,height,true); lod.update(camera,height);
    assert.equal(lod.level,'16x12'); assert(lod.estimatedErrorPixels <= .25); frameCases++;
  }
  camera.aspect=16/9; camera.fov=65; pose(120); lod.update(camera,600,true); lod.update(camera,600);
  const baseErrors=lod.stats().errorsPixels;
  camera.zoom=2; camera.updateProjectionMatrix(); lod.update(camera,600);
  assert(lod.stats().errorsPixels[3]>baseErrors[3]);
  camera.zoom=1; camera.updateProjectionMatrix(); lod.update(camera,1200);
  assert(Math.abs(lod.stats().errorsPixels[3]-2*baseErrors[3])<1e-10);
  camera.aspect=.4; camera.updateProjectionMatrix(); lod.update(camera,600); const narrow=lod.stats().errorsPixels;
  camera.aspect=3; camera.updateProjectionMatrix(); lod.update(camera,600);
  assert(Math.abs(lod.stats().errorsPixels[3]-narrow[3])<1e-10);
  tree.root.scale.set(2,1,3); tree.root.rotation.y=.6; lod.update(camera,600);
  assert(lod.stats().errorsPixels[3]>baseErrors[3]); tree.root.scale.set(1,1,1); tree.root.rotation.y=0;
  const invalidCases=[];
  const reject=(name,change,restore)=> { pose(500); lod.update(camera,600); change(); lod.update(camera,600);
    assert.equal(lod.level,'high',name); invalidCases.push(name); restore(); };
  for (const value of [NaN,Infinity,-1,0]) { pose(500); lod.update(camera,600); lod.update(camera,value);
    assert.equal(lod.level,'high'); invalidCases.push('invalid-height:'+String(value)); }
  reject('invalid-fov',()=>camera.fov=0,()=>camera.fov=65);
  reject('invalid-aspect',()=>camera.aspect=0,()=>camera.aspect=16/9);
  reject('invalid-near',()=>camera.near=NaN,()=>camera.near=.1);
  reject('cross-near',()=>camera.near=600,()=>camera.near=.1);
  reject('view-offset',()=>camera.setViewOffset(1200,600,0,0,600,600),()=>camera.clearViewOffset());
  reject('film-offset',()=>camera.filmOffset=1,()=>camera.filmOffset=0);
  reject('camera-scale',()=>camera.scale.set(2,1,1),()=>camera.scale.set(1,1,1));
  reject('camera-in-box',()=>pose(0),()=>pose(500));
  reject('behind-camera',()=>camera.lookAt(0,3,1000),()=>pose(500));
  pose(500); lod.update(camera,600); lod.update(camera,600,true); assert.equal(lod.level,'high');
  const disposals = new Map([...lowGeometries].map(g=>[g,0])); let highDisposals=0;
  for (const g of lowGeometries) g.addEventListener('dispose',()=>disposals.set(g,disposals.get(g)+1));
  sphere.addEventListener('dispose',()=>highDisposals++); bulb.addEventListener('dispose',()=>highDisposals++);
  lod.dispose(); lod.dispose(); assert.equal(lod.update(camera,600),false);
  assert.deepEqual([...disposals.values()],[1,1,1,1,1,1]); assert.equal(highDisposals,0);
  for (const [mesh,original] of originals) { assert.equal(mesh.geometry,original.geometry); assert.equal(mesh.material,original.material); }
  for (const [g,evidence] of geometryEvidence) { assert.equal(hash(g),evidence.hash);
    [...Object.values(g.attributes),g.index].filter(Boolean).forEach((a,i)=>assert.equal(a.array,evidence.arrays[i])); }
  for (const [mesh,evidence] of instanceEvidence) assert.deepEqual([mesh.instanceMatrix,mesh.instanceMatrix.array,mesh.instanceMatrix.version,
    crypto.createHash('sha256').update(bytes(mesh.instanceMatrix)).digest('hex'),mesh.instanceColor],evidence);
  assert.deepEqual(transforms(),beforeTransforms); assert.equal(ornaments.update(false),false);
  // 后来的geometry/material/count改动都回退，释放不得覆盖外部geometry。
  for (const kind of ['geometry','material','count']) {
    const { tree: altered }=fixture(), candidate=new TreeSphereLodCandidate(altered);
    pose(500); candidate.update(camera,600); const external=new THREE.SphereGeometry(.028,10,8);
    if(kind==='geometry') altered.bulbs.geometry=external;
    if(kind==='material') altered.bulbs.material=new THREE.MeshBasicMaterial();
    if(kind==='count') altered.bulbs.count=239;
    candidate.update(camera,600); assert.equal(candidate.level,'high'); assert.equal(candidate.stats().fallback,'unsupported-target-change');
    candidate.dispose(); if(kind==='geometry') assert.equal(altered.bulbs.geometry,external); external.dispose();
  }
  for (const kind of ['source-count','nan-source','partial-source','truncated-index','displaced-source']) {
    const { tree: altered }=fixture();
    if(kind==='source-count') altered.ornaments=altered.ornaments.slice(1);
    if(kind==='nan-source') altered.ornaments[0].object.children[0].geometry.attributes.position.array[0]=NaN;
    if(kind==='partial-source') altered.ornaments[0].object.children[0].geometry.parameters.phiLength=Math.PI;
    if(kind==='truncated-index') { const g=altered.ornaments[0].object.children[0].geometry;
      g.setIndex(new THREE.BufferAttribute(g.index.array.slice(3),1)); }
    if(kind==='displaced-source') altered.ornaments[0].object.children[0].geometry.attributes.position.array[20] += .001;
    const candidate=new TreeSphereLodCandidate(altered); pose(500); candidate.update(camera,600);
    assert.equal(candidate.level,'high'); assert(candidate.stats().fallback?.startsWith('unsupported')); candidate.dispose();
  }
  // 安装器从原二档低态正确进入；撤销恢复原对象与原低态。
  const { tree: installTree }=fixture(), old=new TreeSphereLod(installTree), target={tree:installTree,treeSphereLod:old};
  pose(500); old.update(camera,600); assert(old.isLowDetail); const oldSphere=installTree.bulbs.geometry;
  const installed=installTreeSphereLodCandidate(target); assert.equal(target.treeSphereLod,installed.candidate);
  installed.candidate.update(camera,600); assert.equal(installed.candidate.level,'16x12');
  installed.dispose(); installed.dispose(); assert.equal(target.treeSphereLod,old); assert(old.isLowDetail); assert.equal(installTree.bulbs.geometry,oldSphere);
  const again=installTreeSphereLodCandidate(target), later={external:true}; target.treeSphereLod=later;
  const laterGeometry=new THREE.SphereGeometry(.028,10,8); installTree.bulbs.geometry=laterGeometry;
  again.dispose(); assert.equal(target.treeSphereLod,later); assert.equal(installTree.bulbs.geometry,laterGeometry);
  old.dispose(); laterGeometry.dispose();
  const report={ok:true,sourceFile:'src/lib/scene/TreeSphereLodCandidate.ts',
    sourceSha256:crypto.createHash('sha256').update(fs.readFileSync('src/lib/scene/TreeSphereLodCandidate.ts')).digest('hex'),
    sourceBefore,sameSource:true,
    b0:{...b0,originalTwoLevelErrorPixels:comparisonLod.estimatedErrorPixels,originalTwoLevelWasHigh:true,
      cameraPosition:[1.7,4.6,15.5],target:[1.3,2.4,-1.2],fov:43,canvas:[390,318],sphereTriangleReduction:455520-108720},
    levels:levelRecords,hysteresis,frameCases,radialCases,maxHighLowRadialError,sampledLevels,maxProjectedSample,invalidCases,
    sourceAndInstanceBuffersAndMaterialsPreserved:true,sourceBonesPreserved:true,unrelatedSphereNotOwned:true,
    externalEditsPreserved:true,unsupportedSourcesConservative:true,ownedDisposals:[...disposals.values()],highDisposals,
    installerPreservesPreviousLowAndLaterObject:true,
    limitations:['只验证静止树几何轮廓、理论三角数量与可恢复性；尚未测浏览器rAF/FPS或GPU收益。',
      '0.25px进入、0.35px保留只约束几何曲面位移，不证明高光、阴影或后处理像素一致。',
      '动画、散落与摄影依赖调用方forceHigh/holdHighDetail；摄影需先恢复镜头再释放。',
      '静止实例与初始树包围盒沿用原LOD契约；未新增跨帧实例缓存策略。']};
  assert.equal(report.sourceSha256,sourceBefore,'整个专项期间源码稳定');
  fs.writeFileSync('docs/exploration/tree-sphere-lod-candidate-qa.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
