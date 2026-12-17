const assert=require('node:assert/strict');const {createSceneLoader}=require('./scene-test-loader.cjs');
(async()=>{const {load,THREE}=await createSceneLoader();const {cameraObstacleBoxes,constrainCameraMove}=load('src/lib/scene/CameraCollision.ts');const world=load('src/lib/scene/landscape.ts').createLandscape();
 const details=[];world.root.traverse(o=>{if(o.name==='neighbour-crafted-details'||o.name==='porch-seasonal-details')details.push(o);});
 const current=cameraObstacleBoxes(world.root);for(const group of details)delete group.userData.cameraObstacle;const previous=cameraObstacleBoxes(world.root);
 for(const group of details)group.userData.cameraObstacle=false;
 assert(previous.length-current.length>=300,'排除表面细件，实际相机扫掠至少减少300盒');assert(current.length<800);
 const neighbours=world.root.getObjectByName('winter-neighbourhood').children.filter(x=>x.name.startsWith('neighbour-house-'));
 for(const home of neighbours){home.updateWorldMatrix(true,true);const from=home.localToWorld(new THREE.Vector3(0,1.5,5)),desired=home.localToWorld(new THREE.Vector3(0,1.5,0));
 const safe=constrainCameraMove(from,desired,current,.23);const local=home.worldToLocal(safe.clone());assert(local.z>2.1,'去除表面细件后仍被真实邻居墙体拦截');}
 console.log(JSON.stringify({previousBoxes:previous.length,currentBoxes:current.length,savedBoxes:previous.length-current.length,guardedHouses:neighbours.length}));
})().catch(e=>{console.error(e);process.exitCode=1});
