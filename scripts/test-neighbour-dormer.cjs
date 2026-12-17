const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const world = load('src/lib/scene/landscape.ts').createLandscape().root; world.updateMatrixWorld(true);
  const sha=a=>require('node:crypto').createHash('sha256').update(new Uint8Array(a.buffer,a.byteOffset,a.byteLength)).digest('hex');
  const baseline=require('./fixtures/neighbour-dormer-baseline.json');
  for(const expected of baseline){
    let object=world.getObjectByName('neighbour-house-'+expected.n);for(const i of expected.path)object=object.children[i];
    assert.equal(object.name,expected.name);assert.equal(sha(new Float64Array(object.matrix.elements)),expected.matrixSHA);assert.equal(sha(new Float64Array(object.matrixWorld.elements)),expected.matrixWorldSHA);
    const attributes=object.geometry?Object.fromEntries(Object.entries(object.geometry.attributes).map(([k,a])=>[k,sha(a.array)])):null;
    assert.deepEqual(attributes,expected.geometry,'原全部邻居几何属性逐字节保持');
    assert.equal(object.geometry?.index?sha(object.geometry.index.array):null,expected.indices);
    assert.equal(object.instanceMatrix?sha(object.instanceMatrix.array):null,expected.instances,'原全部五金/线缆/木构实例矩阵逐字节保持');
  }
  const house = world.getObjectByName('neighbour-house-3'), root = house.getObjectByName('neighbour-roof-dormer');
  assert(root, '第三户需要独立的实体老虎窗');
  assert(!world.getObjectByName('neighbour-house-1').getObjectByName(root.name));
  assert(!world.getObjectByName('neighbour-house-2').getObjectByName(root.name));
  const wood = root.getObjectByName('neighbour-dormer-timber-shell'), snow = root.getObjectByName('neighbour-dormer-snow-cap');
  const glass = root.getObjectByName('neighbour-dormer-window'), frame = root.getObjectByName('neighbour-dormer-window-frame');
  assert.equal(wood.material, house.getObjectByName('timber-house').material);
  assert.equal(snow.material, house.getObjectByName('neighbour-roof-snow').material);
  assert.equal(glass.material, house.getObjectByName('side-lit-window').material);
  assert.equal(frame.material, house.getObjectByName('neighbour-trim-details').material);
  assert.equal(glass.geometry, frame.geometry); assert.equal(glass.geometry, house.getObjectByName('window-frame').geometry);
  assert.equal(frame.count, 7); assert.equal(root.children.length, 4); assert.equal(root.userData.cameraObstacle, false);
  let closedParts = 0, triangles = 0;
  for (const mesh of root.children) {
    assert(!mesh.castShadow && !mesh.isLight); assert(Array.from(mesh.geometry.attributes.position.array).every(Number.isFinite));
    triangles += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3 * (mesh.count ?? 1);
    if (mesh !== wood && mesh !== snow) continue;
    const p = mesh.geometry.attributes.position, n = mesh.geometry.attributes.normal, tag = mesh.geometry.attributes.dormerPart, edges = new Map(), parts = new Set();
    for (let i = 0; i < p.count; i += 3) {
      const vertices = [0,1,2].map(k => new THREE.Vector3().fromBufferAttribute(p, i+k));
      const face = vertices[1].clone().sub(vertices[0]).cross(vertices[2].clone().sub(vertices[0])); assert(face.length() > 1e-9);
      assert(face.normalize().dot(new THREE.Vector3().fromBufferAttribute(n,i)) > .9999, '闭合件保留实际外法线');
      const part = tag.getX(i); parts.add(part); const keys = vertices.map(v => v.toArray().map(x => Math.round(x*1e6)).join(','));
      for (let k=0;k<3;k++){const key=part+':'+[keys[k],keys[(k+1)%3]].sort().join('|');edges.set(key,(edges.get(key)??0)+1)}
    }
    assert(Array.from(edges.values()).every(count=>count===2), '每个实体独立闭合'); closedParts += parts.size;
  }
  assert.equal(triangles, 256); assert.equal(closedParts, 14);
  const ray = new THREE.Raycaster(), direction = new THREE.Vector3(-1,0,0).transformDirection(house.matrixWorld);
  let openWindow = 0, roofContacts = 0, snowContacts = 0;
  for (const y of [3.4,3.7]) for (const z of [-.12,.12]) {
    ray.set(house.localToWorld(new THREE.Vector3(5,y,z)), direction);
    const hole = ray.intersectObject(wood)[0], pane = ray.intersectObject(glass)[0];
    assert(!hole || house.worldToLocal(hole.point.clone()).x < .55, '前墙窗洞实际为空；低处射线也可进入原斜屋面下方');
    assert(pane && Math.abs(house.worldToLocal(pane.point.clone()).x-1.689)<1e-5); openWindow++;
  }
  const filled=glass.clone();filled.material=wood.material;filled.updateWorldMatrix(true,true);
  filled.matrixAutoUpdate=false;filled.matrix.copy(glass.matrixWorld);filled.matrixWorld.copy(glass.matrixWorld);
  for(const y of [3.4,3.7])for(const z of [-.12,.12]){
    ray.set(house.localToWorld(new THREE.Vector3(5,y,z)),direction);
    const hit=ray.intersectObject(filled)[0];assert(hit && house.worldToLocal(hit.point.clone()).x>1.6,'填满前墙的负例必须阻挡窗洞射线');
  }
  for (const x of [.48,1.6]) for (const z of [-.48,.48]) {
    ray.set(house.localToWorld(new THREE.Vector3(x,4.5,z)), new THREE.Vector3(0,-1,0));
    const hit = ray.intersectObject(house.getObjectByName('neighbour-roof'))[0];
    assert(hit && Math.abs(house.worldToLocal(hit.point.clone()).y - (4-x*1.4/2.38)) < 1e-5); roofContacts++;
    const oldSnow = ray.intersectObject(house.getObjectByName('neighbour-roof-snow'))[0], cap = ray.intersectObject(snow)[0];
    assert(cap && oldSnow && cap.point.y-oldSnow.point.y>.07*house.scale.x); snowContacts++;
  }
  const double=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}), shell=wood.clone(), cap=snow.clone();shell.material=cap.material=double;
  for(const o of [shell,cap]){o.matrixAutoUpdate=false;o.matrix.copy(wood.matrixWorld);o.updateMatrixWorld(true)}
  let sideRoofContacts=0,capSupport=0,negativeSuspension=0;
  for(const x of [.6,1.5])for(const z of [-.47,.47]){
    ray.set(house.localToWorld(new THREE.Vector3(x,4.5,z)),new THREE.Vector3(0,-1,0));
    const hits=ray.intersectObject(shell),tag=wood.geometry.attributes.dormerPart;
    const roof=hits.filter(h=>tag.getX(h.faceIndex*3)>=8).map(h=>house.worldToLocal(h.point.clone()).y);
    const walls=hits.filter(h=>tag.getX(h.faceIndex*3)<2).map(h=>house.worldToLocal(h.point.clone()).y);
    const depth=Math.max(...walls)-Math.min(...roof);assert(depth>0&&depth<.02,'真实木屋面下表面嵌入侧墙顶端');sideRoofContacts++;
    assert(!(depth-.05>0),'抬高屋面5cm必须失去侧墙承托');negativeSuspension++;
  }
  for(const x of [.6,1.5])for(const z of [-.3,.3]){
    ray.set(house.localToWorld(new THREE.Vector3(x,4.5,z)),new THREE.Vector3(0,-1,0));
    const tag=wood.geometry.attributes.dormerPart;
    const roof=ray.intersectObject(shell).filter(h=>tag.getX(h.faceIndex*3)>=8).map(h=>house.worldToLocal(h.point.clone()).y);
    const capYs=ray.intersectObject(cap).map(h=>house.worldToLocal(h.point.clone()).y);
    const gap=Math.min(...capYs)-Math.max(...roof);assert(Math.abs(gap)<1e-5,'真实雪板下表面接触木屋面上表面');capSupport++;
    assert(Math.abs(gap+.05)>.04,'抬高5cm雪板失去接触');negativeSuspension++;
  }
  let wallFeet=0;const p=wood.geometry.attributes.position,tag=wood.geometry.attributes.dormerPart;
  for(let i=0;i<p.count;i++)if(tag.getX(i)<2&&p.getY(i)<3.9){
    ray.set(house.localToWorld(new THREE.Vector3(p.getX(i),4.5,p.getZ(i))),new THREE.Vector3(0,-1,0));
    const roof=ray.intersectObject(house.getObjectByName('neighbour-roof'))[0];const penetration=house.worldToLocal(roof.point.clone()).y-p.getY(i);
    assert(Math.abs(penetration-.012)<1e-5,'实际侧墙脚嵌入原斜屋面12mm');wallFeet++;
    assert(!(penetration-.05>0),'抬高侧墙5cm失去原屋面承托');negativeSuspension++;
  }
  double.dispose();
  assert.equal(root.userData.extraTriangles,triangles);
  const roof=house.getObjectByName('neighbour-roof');
  assert.equal(roof.userData.cameraBoundsObject,root.name,'老虎窗扩展原屋顶碰撞体积');
  const {cameraObstacleBoxes}=load('src/lib/scene/CameraCollision.ts');
  const extended=cameraObstacleBoxes(world);delete roof.userData.cameraBoundsObject;
  const originalBoxes=cameraObstacleBoxes(world);roof.userData.cameraBoundsObject=root.name;
  assert.equal(extended.length,originalBoxes.length,'复用原屋顶碰撞盒，不逐段增加细件扫描');
  const changed=extended.map((box,index)=>box.equals(originalBoxes[index])?-1:index).filter(index=>index>=0);assert.equal(changed.length,1);
  const dormerBounds=new THREE.Box3().setFromObject(root,true);assert(extended[changed[0]].containsBox(dormerBounds));
  assert(!originalBoxes[changed[0]].containsBox(dormerBounds),'新增雪檐超出原屋顶体积，原碰撞盒不足');
  let ridgeSamples=0;
  for(const z of [-.035,-.02,-.005,0,.005,.02,.035]){
    ray.set(house.localToWorld(new THREE.Vector3(1,4.6,z)),new THREE.Vector3(0,-1,0));
    const hits=ray.intersectObject(cap);assert(hits.length>=2,'两坡之间保留连续闭合雪脊');ridgeSamples++;
  }
  let releases=0,sharedGeometry=0;wood.geometry.addEventListener('dispose',()=>releases++);snow.geometry.addEventListener('dispose',()=>releases++);glass.geometry.addEventListener('dispose',()=>sharedGeometry++);
  const materialReleases=[wood.material,snow.material,glass.material,frame.material].map(material=>{const counter={value:0};material.addEventListener('dispose',()=>counter.value++);return counter});
  load('src/lib/scene/materials.ts').disposeObject(world);assert.equal(releases,2);assert.equal(sharedGeometry,1);assert(materialReleases.every(x=>x.value===1),'借用材质仍由完整场景唯一释放');
  console.log(JSON.stringify({houses:1,parts:closedParts,triangles,meshes:4,newGeometry:2,newMaterials:0,newTextures:0,newLights:0,openWindow,roofContacts,snowContacts,sideRoofContacts,capSupport,wallFeet,negativeSuspension,ridgeSamples,extendedCameraBoxes:changed.length,cameraBoxes:extended.length,originalNodes:baseline.length,fullSceneRelease:true}));
})().catch(e => { console.error(e); process.exitCode=1; });
