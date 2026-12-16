const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const cabinet = load('src/lib/scene/home/HomeFurnishings.ts')
    .createGlassDisplayCabinet({ loadExternalAssets: false });
  cabinet.updateMatrixWorld(true);
  const necklace = cabinet.getObjectByName('lucrece-necklace');
  const stand = cabinet.getObjectByName('lucrece-velvet-bust');
  const slot = cabinet.shelfSlots.find(s => s.id === necklace.userData.displaySlotId);
  assert.equal(necklace.parent, cabinet, '项链单独参与柜内拾取');
  assert.equal(stand.parent, cabinet, '台座独立留在柜内');
  assert(!stand.userData.supportSurface, '台座不进入收藏拾取集合');
  assert(necklace.userData.inspectable && necklace.userData.inspectName.includes('500'), '500天礼物可查看');
  const standBox = new THREE.Box3().setFromObject(stand, true);
  const necklaceBox = new THREE.Box3().setFromObject(necklace, true);
  const full = standBox.clone().union(necklaceBox);
  assert(Math.abs(full.min.y - slot.position.y) < .00001, '台座真实落在层板');
  assert(full.min.x > slot.position.x - slot.maxWidth / 2 && full.max.x < slot.position.x + slot.maxWidth / 2, '完整陈列不侵占邻格');
  assert(full.min.z > -.22 && full.max.z < .21, '避开后板及前玻璃');
  assert(full.max.y < slot.position.y + slot.maxHeight, '台座和项链不碰上层');
  assert(full.max.x < -.05, '完整项链避开门中框');
  assert(necklaceBox.min.y > standBox.min.y, '项链承在台座上');
  const pearls = necklace.getObjectByName('lucrece-50-glass-pearls');
  const matrix = new THREE.Matrix4();
  pearls.getMatrixAt(5, matrix);
  const point = new THREE.Vector3().setFromMatrixPosition(matrix).applyMatrix4(pearls.matrixWorld);
  const objects = cabinet.children.filter(o => o.userData.supportSurface);
  const ray = new THREE.Raycaster(point.clone().add(new THREE.Vector3(0,0,.5)), new THREE.Vector3(0,0,-1));
  const hit = ray.intersectObjects(objects, true)[0];
  assert(hit, '射线实际命中珍珠');
  let owner = hit.object;
  while (owner.parent !== cabinet) owner = owner.parent;
  assert.equal(owner, necklace, '命中珍珠选择项链本体');
  const source = ts.createSourceFile('engine.ts', fs.readFileSync('src/lib/scene/engine.ts','utf8'),ts.ScriptTarget.Latest,true);
  const definition = source.statements.find(n => ts.isClassDeclaration(n) && n.name?.text === 'ChristmasScene');
  const names = ['pickVisibleRoomHit','pickExhibit','pickCollectible','collectibleDistance'];
  const members = definition.members.filter(n => n.name && names.includes(n.name.getText(source)));
  assert.equal(members.length,names.length);
  const exported = {};
  vm.runInNewContext(ts.transpileModule(`export class Probe {${members.map(n=>n.getText(source)).join('\n')}}`,{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  }).outputText,{exports:exported,THREE});
  const room = new THREE.Group(), wall = new THREE.Group();room.add(cabinet,wall);
  cabinet.userData.exhibitId='cabinet';
  const probe = new exported.Probe();
  Object.assign(probe,{inside:true,underground:false,interior:{root:room,wall:{root:wall}},raycaster:new THREE.Raycaster()});
  room.updateMatrixWorld(true);
  let standSelections=0;
  for(let x=1;x<9;x++)for(let y=1;y<9;y++){
    const origin=new THREE.Vector3(standBox.min.x+(standBox.max.x-standBox.min.x)*x/9,
      standBox.min.y+(standBox.max.y-standBox.min.y)*y/9,standBox.max.z+.5);
    probe.raycaster.set(origin,new THREE.Vector3(0,0,-1));
    if(probe.raycaster.intersectObject(necklace,true).length || !probe.raycaster.intersectObject(stand,true).length)continue;
    const obstruction=probe.pickVisibleRoomHit();
    if(!obstruction || !stand.getObjectById(obstruction.object.id))continue;
    assert.equal(probe.pickCollectible(),necklace,'点击没有珍珠的绒面区域也选择项链');
    assert(Number.isFinite(probe.collectibleDistance(necklace,obstruction)),'台座不能被判成项链的遮挡');
    assert.equal(probe.pickExhibit(obstruction)?.id,'cabinet','正常点击可进入展柜的拿起流程');
    const blocker = new THREE.Mesh(new THREE.BoxGeometry(.04,.04,.02),new THREE.MeshBasicMaterial());
    blocker.position.copy(obstruction.point).add(new THREE.Vector3(0,0,.15));room.add(blocker);room.updateMatrixWorld(true);
    assert.equal(probe.collectibleDistance(necklace,probe.pickVisibleRoomHit()),Infinity,'其他真实物体仍会遮挡项链');
    assert.equal(probe.pickExhibit(probe.pickVisibleRoomHit()),null,'不能穿过遮挡拿取');
    room.remove(blocker);blocker.geometry.dispose();blocker.material.dispose();standSelections++;
  }
  assert(standSelections>=5,'覆盖多个绒面点击位置，不能要求用户精确点击毫米级珍珠');
  const { GiftShowcase } = load('src/lib/scene/GiftShowcase.ts');
  const showcase = new GiftShowcase();
  const detailScene = new THREE.Scene();
  detailScene.environment = new THREE.Texture();
  const camera = new THREE.PerspectiveCamera();
  camera.add(showcase.root); detailScene.add(camera);
  assert(showcase.open(necklace, necklace.userData.inspectName));
  showcase.update(0,true);
  const stoneMaterials = new Set();
  showcase.root.traverse(o => {
    if (o.isMesh && o.material.name === 'lucrece-cubic-zirconia') {
      stoneMaterials.add(o.material);
      assert.equal(o.material.envMap, detailScene.environment, '石冠复用场景环境，不能逐物件创建纹理');
      assert(o.material.envMapIntensity > 0 && o.material.envMapIntensity < .5, '镶石环境反射保留明暗，避免刷成白片');
      assert(!o.material.transparent && !o.material.transmission, '石冠无需透明排序或屏幕折射');
    }
  });
  assert.equal(stoneMaterials.size, 1, '两组镶石详情共享一份克隆材质');
  assert(!showcase.root.getObjectByName('lucrece-velvet-bust'), '360度详情不带台座');
  assert(showcase.root.getObjectByName('lucrece-pin-bails-bezels-clasp-extension'), '背扣与前吊坠完整保留');
  const position = showcase.root.position.clone();
  for (let i=0;i<8;i++) {
    showcase.rotate((Math.PI / 4) / .008, 0);
    showcase.update(0,true);
    assert(showcase.root.position.distanceTo(position) < 1e-10, '旋转时中心不位移');
  }
  showcase.close(); showcase.update(0,true);
  detailScene.environment.dispose();
  assert.equal(stand.parent, cabinet, '详情关闭后台座仍在原柜');
  console.log('项链柜内落地、完整净空、真实射线拾取、独立360度详情通过。');
})().catch(e => { console.error(e); process.exitCode = 1; });
