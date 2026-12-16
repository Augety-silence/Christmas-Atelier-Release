const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const room = load('src/lib/scene/interior.ts').createInterior({loadAssets:false});
  await room.readyPromise;
  const basement = load('src/lib/scene/Basement.ts').createBasement();
  const cup = room.root.getObjectByName('table-hot-drink');
  assert(cup, '热饮接入实际客厅茶几');
  assert.equal(cup.parent.name, 'coffee-table');
  assert.equal(cup.position.y, cup.parent.userData.tableTop, '热饮使用现成茶几的实际桌面高度');
  assert.equal(cup.userData.detailProp, 'coffee-cup');
  const window = room.root.getObjectByName('living-winter-window');
  const frost = window.getObjectByName('winter-window-frost-and-beads');
  assert(frost.material.map.isCanvasTexture);
  assert.equal(frost.material.map.image.width, 768);
  assert.equal(frost.material.map.image.height, 576);
  assert.equal(frost.material.depthWrite, false);
  const glass = window.getObjectByName('winter-window-thin-glass');
  assert(glass.position.z < frost.position.z);
  assert.equal(window.userData.roomFocus.id, 'winter-window');
  room.root.updateWorldMatrix(true, true);
  const overlap = [];
  // Test all thin left-wall strips, not just the newly named replacements.
  room.root.traverse(o => {
    const p=o.geometry?.parameters;
    if (!p || p.width!==.015 || p.height!==.014 || o.position.x>=0) return;
    const b=new THREE.Box3().setFromObject(o);
    if (b.min.y<3.0 && b.max.y>1.0 && b.min.z<1.4 && b.max.z>-1.1) overlap.push(o.name);
  });
  assert.deepEqual(overlap, [], '墙缝不能穿入实际窗格');
  const obstacles=[];
  room.root.traverse(o=>{
    if(!o.userData.walkObstacle)return;
    const b=new THREE.Box3().setFromObject(o);
    obstacles.push({minX:b.min.x,maxX:b.max.x,minZ:b.min.z,maxZ:b.max.z});
  });
  const bounds={minX:-5.65,maxX:5.65,minZ:-4.27,maxZ:5.12};
  const safe=load('src/lib/scene/FocusWalkPredicate.ts').createFocusWalkPredicate(true,obstacles,bounds,bounds);
  const camera=new THREE.PerspectiveCamera(),controls={enabled:true,target:new THREE.Vector3(),update(){}};
  const Focus=load('src/lib/scene/ExhibitFocus.ts').ExhibitFocus;
  const windowFocus=window.userData.roomFocus;
  for(const dt of [1/60,.04,.1]){
    camera.position.copy(windowFocus.position);controls.target.copy(windowFocus.target);
    const focus=new Focus(camera,controls,safe,bounds,safe);
    const photoPosition=new THREE.Vector3(2.2,1.85,-2.56),photoTarget=new THREE.Vector3(2.2,2.15,-4.42);
    assert.equal(focus.request('photos',photoPosition,photoTarget),'moving');
    let frames=0;while(focus.busy&&frames++<300)focus.update(dt,false);
    assert.equal(focus.focusedId,'photos','从新增窗边位置到照片墙，在不同帧步长下完整到达');
    assert.equal(focus.request('photos',photoPosition,photoTarget),'detail');
    assert(controls.enabled,'到达后恢复控制');
  }
  const metas=[];
  for (const [model,expected] of [[room,1],[basement,2]]) {
    const steam=model.root.getObjectByName('hot-drink-steam');
    assert.equal(steam.userData.cups,expected);
    assert.equal(steam.userData.newTextures,0);
    assert(steam.userData.heightMetres <= .2, "热气仅在杯口上方短距离扩散");
    assert(steam.userData.triangles <= expected * 12, "热气没有连续长丝几何");
    const version=steam.geometry.attributes.position.version;
    model.update(14.7); assert(steam.visible);
    assert.equal(steam.material.uniforms.time.value,14.7);
    model.update(1.2); model.update(14.7);
    assert.equal(steam.material.uniforms.time.value,14.7, '摄影seek和恢复不依赖历史帧');
    assert.equal(steam.geometry.attributes.position.version,version,'时间更新不上传几何');
    model.update(20,true); assert.equal(steam.visible,false);
    model.update(20,false); assert.equal(steam.visible,true);
    model.update(NaN); assert.equal(steam.material.uniforms.time.value,0);
    const anchors=steam.geometry.attributes.anchor;
    const cups=[]; model.root.traverse(o=>{if(o.isGroup&&o.userData.detailProp==='coffee-cup')cups.push(o);});
    model.root.updateWorldMatrix(true,true);
    cups.forEach((c,i)=>{
      const p=new THREE.Vector3(0,.1303,0);c.localToWorld(p);model.root.worldToLocal(p);
      const a=new THREE.Vector3().fromBufferAttribute(anchors,i*steam.userData.verticesPerCup);
      assert(a.distanceTo(p)<1e-6,'蒸汽起点贴合真实液面及杯子层级');
      assert(steam.geometry.boundingBox.containsPoint(p),'包围盒包含实际发射点');
    });
    const hits=[];steam.raycast(new THREE.Raycaster(),hits);assert.equal(hits.length,0);
    let gm=0,mt=0;steam.geometry.addEventListener('dispose',()=>gm++);steam.material.addEventListener('dispose',()=>mt++);
    load('src/lib/scene/materials.ts').disposeObject(model.root);
    assert.deepEqual([gm,mt],[1,1],'新资源纳入实际场景释放');
    metas.push(steam.userData);
  }
  // Transform regression: scaled and rotated parent cups still emit from the liquid.
  const nested=new THREE.Group(), holder=new THREE.Group();holder.position.set(1,2,-3);holder.rotation.y=.9;holder.scale.setScalar(.8);nested.add(holder);
  holder.add(load('src/lib/scene/props/CoffeeCup.ts').createCoffeeCup());
  const transformed=load('src/lib/scene/home/HotDrinkSteam.ts').addHotDrinkSteam(nested);
  const anchor=new THREE.Vector3().fromBufferAttribute(transformed.mesh.geometry.attributes.anchor,0);
  assert(anchor.distanceTo(new THREE.Vector3(1,2+.1303*.8,-3))<1e-6);
  console.log(JSON.stringify({wallWindowOverlap:overlap,glazingLayers:2,roomSteam:metas,reducedMotion:true,seekRestore:true,scaledCupAnchor:true}));
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
