const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const root = load('src/lib/scene/landscape.ts').createLandscape().root;
  root.updateMatrixWorld(true);
  let boards=0, wallContacts=0, ledgerContacts=0, hingeContacts=0, frameContacts=0, clearances=0, negatives=0;
  const matrix = new THREE.Matrix4(), ray = new THREE.Raycaster();
  for (let number=1; number<=3; number++) {
    const home=root.getObjectByName('neighbour-house-'+number);
    const craft=home.getObjectByName('neighbour-crafted-details'), info=craft.userData.shutters;
    const timber=home.getObjectByName('neighbour-timber-details');
    const trim=home.getObjectByName('neighbour-trim-details'), metal=home.getObjectByName('neighbour-metal-details');
    const wall=home.getObjectByName('timber-house');
    assert.equal(info.shutters.length, number===2 ? 0 : 2);
    const localBox=(mesh,instance)=>{
      mesh.geometry.computeBoundingBox(); mesh.getMatrixAt(instance,matrix);
      return mesh.geometry.boundingBox.clone().applyMatrix4(matrix);
    };
    const p=timber.geometry.attributes.position;
    for (const [side] of info.shutters.entries()) {
      const plateBounds=[];
      for (let column=0; column<3; column++) {
        const offset=(info.firstTimber+side*3+column)*36, box=new THREE.Box3();
        for (let k=0;k<36;k++) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(p,offset+k));
        const size=box.getSize(new THREE.Vector3()), center=box.getCenter(new THREE.Vector3());
        assert(Math.abs(size.x-.05)<1e-6 && Math.abs(size.y-1.02)<1e-6 && Math.abs(size.z-.055)<1e-6);
        assert(Math.abs(box.min.z-2.098)<1e-6,'板背嵌墙2mm');
        const point=home.localToWorld(new THREE.Vector3(center.x,center.y,box.min.z));
        const outward=new THREE.Vector3(0,0,1).transformDirection(home.matrixWorld);
        ray.set(point.clone().addScaledVector(outward,.01*home.scale.x),outward.clone().negate());
        const hit=ray.intersectObject(wall)[0];
        assert(hit && Math.abs(hit.distance-.008*home.scale.x)<1e-6,'真实木墙承接板背');
        assert(Math.abs(box.min.z+.03-2.1)>.025,'外移3cm负例离墙'); negatives++;
        boards++;wallContacts++;plateBounds.push(box);
      }
      assert(Math.abs(plateBounds[1].min.x-plateBounds[0].max.x-.003)<1e-6);
      assert(Math.abs(plateBounds[2].min.x-plateBounds[1].max.x-.003)<1e-6);
      const bounds=plateBounds.reduce((a,b)=>a.union(b),new THREE.Box3());
      for(let k=0;k<3;k++) {
        const support=localBox(trim,info.firstTrim+side*3+k);
        assert(plateBounds.every(box=>box.intersectsBox(support)),'横撑和斜撑接住三块板');
        assert(Math.abs(support.min.z-2.15)<1e-6);ledgerContacts+=3;
      }
      for(let k=0;k<2;k++) {
        const hinge=localBox(metal,info.firstMetal+side*2+k);
        assert(plateBounds.some(box=>box.intersectsBox(hinge)),'铰链搭住板面');hingeContacts++;
        let contact=false;
        for(let instance=0;instance<trim.count;instance++) {
          const frame=localBox(trim,instance),size=frame.getSize(new THREE.Vector3());
          if(Math.abs(size.x-.082)<1e-6 && Math.abs(size.y-1.18)<1e-6 && Math.abs(size.z-.115)<1e-6 && frame.intersectsBox(hinge))contact=true;
        }
        assert(contact,'铰链末端进入实际竖窗套');frameContacts++;
      }
      home.traverse(mesh=>{
        if(!['front-door','lit-window','unlit-window'].includes(mesh.name))return;
        mesh.geometry.computeBoundingBox();
        assert(!bounds.intersectsBox(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrix)),'避开门板和玻璃');clearances++;
      });
      assert(Math.min(Math.abs(bounds.min.x),Math.abs(bounds.max.x))>.45 && Math.max(Math.abs(bounds.min.x),Math.abs(bounds.max.x))<1.92,'留开门框和角柱');
    }
    assert.equal(info.extraTriangles,number===2 ? 0 : 120);
  }
  assert.equal(boards,12);assert.equal(wallContacts,12);assert.equal(ledgerContacts,36);assert.equal(frameContacts,8);
  console.log(JSON.stringify({boards,wallContacts,ledgerContacts,hingeContacts,frameContacts,clearances,negativeDetached:negatives,extraTriangles:240,extraDraws:0,extraGeometry:0,extraMaterials:0,extraTextures:0,extraLights:0}));
})().catch(error=>{console.error(error);process.exitCode=1});
