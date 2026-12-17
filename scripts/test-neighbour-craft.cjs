const assert=require('node:assert/strict');
const {createSceneLoader}=require('./scene-test-loader.cjs');
(async()=>{
 const {load,THREE}=await createSceneLoader();
 const {createNeighbourhood}=load('src/lib/scene/exterior/Neighbourhood.ts');
 const group=load('src/lib/scene/landscape.ts').createLandscape().root.getObjectByName('winter-neighbourhood');
 const houses=group.children.filter(x=>x.name.startsWith('neighbour-house-'));
 const styles=new Set();let triangles=0,meshes=0,lights=0,addedTriangles=0,addedMeshes=0;
 group.traverse(o=>{if(o.isLight)lights++;if(!o.isMesh)return;meshes++;triangles+=(o.geometry.index?.count||o.geometry.attributes.position.count)/3*(o.geometry.instanceCount||o.count||1);
  const joinery=o.geometry.attributes.villageWindowJoinery,canopy=o.geometry.attributes.villageDoorPart;
  if(joinery)addedTriangles+=Array.from(joinery.array).filter(v=>v>0).length/3*o.count;
  if(canopy)addedTriangles+=Array.from(canopy.array).filter(v=>v>1).length/3*o.count;
  if(o.name==='neighbour-door-evergreen')addedTriangles+=o.geometry.attributes.position.count/3*o.count;
  if(o.name==='neighbour-chimney-flashing')addedMeshes++;
  if(o.name==='neighbour-eave-light-bulbs'){addedMeshes++;addedTriangles+=o.geometry.index.count/3*o.count;}
  if(o.parent?.name==='neighbour-roof-dormer'){addedMeshes++;addedTriangles+=(o.geometry.index?.count||o.geometry.attributes.position.count)/3*(o.count||1);}
 });
 for(const h of houses){
  const craft=h.getObjectByName('neighbour-crafted-details');assert(craft,'近邻具备真实构造细节');
  styles.add(h.userData.craftPalette);
  assert(craft.userData.boardSegments>=40,'侧墙与正墙有连续分段木板接缝');
  assert(craft.userData.cornerPosts===4,'四角封边承托山墙和屋檐');
  assert(craft.userData.fasciaBeams===4,'前后屋檐均沿真实斜屋面布置');
  assert(craft.userData.doorHardware===5,'门把、锁孔与铰链为有厚度实体');
  assert(craft.userData.realtimeLights===0);
  assert.equal(craft.userData.splitFirewood,9,'柴架与花箱相对布置，9根劈柴有实体承托');
  assert.equal(craft.userData.supportedEntryLantern,true,'门口暖灯由墙面挑架承托');
  for(const key of ['windowSillSupport','roofDrain','chimneyFlashing','postbox','doorJoinery','eaveRafters'])addedTriangles+=craft.userData[key].triangles;
  for(const key of ['planter','shutters','lanternHousing'])addedTriangles+=craft.userData[key].extraTriangles;
  addedTriangles+=craft.userData.stringLights.extraFrameTriangles;
  const lamp=craft.getObjectByName('neighbour-window-details'),lampMatrix=new THREE.Matrix4();
  lamp.getMatrixAt(0,lampMatrix);const lampX=Math.abs(lampMatrix.elements[12]);
  assert(lampX-.065>.444&&lampX+.065<.634,'门灯不覆盖门套或相邻窗套');
  craft.traverse(o=>{if(!o.isInstancedMesh)return;assert(Array.from(o.instanceMatrix.array).every(Number.isFinite));assert(o.count>0);assert(!o.castShadow);});
  const pane=h.getObjectByName('neighbour-right-lit-window');assert(pane.material.emissiveIntensity>0);
  assert(pane.position.x>2.12,'侧窗位于实墙外面，不能被实体墙遮挡');
 }
 assert.equal(styles.size,3,'近邻用三种不同木墙色与门窗陈设');
 assert.equal(lights,0);assert(triangles-addedTriangles<20000,'各专项装饰独立核算，原近邻/远村20000三角预算保持');assert(meshes-addedMeshes<=110);
 console.log(JSON.stringify({houses:houses.length,palettes:styles.size,triangles,meshes,addedTriangles,addedMeshes,realtimeLights:lights}));
})().catch(e=>{console.error(e);process.exitCode=1});
