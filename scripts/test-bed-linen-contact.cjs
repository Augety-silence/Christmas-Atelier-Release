const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

// 在真实床垫表面检查所有床单/被体顶点与三角中心，防止落边斜切床垫。
(async () => {
  const {load, THREE} = await createSceneLoader();
  const basement = load('src/lib/scene/Basement.ts').createBasement();
  basement.root.updateWorldMatrix(true, true);
  const bed = basement.root.getObjectByName('basement-bed');
  const mattress = bed.getObjectByName('basement-bed-mattress');
  const sheet = bed.getObjectByName('basement-draped-sheet');
  const duvet = bed.getObjectByName('basement-soft-duvet');
  assert(sheet && duvet, '保留真实薄床单与独立被体');
  const ray = new THREE.Raycaster(), down = new THREE.Vector3(0,-1,0);
  const results = [];
  for (const item of [sheet,duvet]) {
    let supported = 0, samples = 0, lowest = Infinity;
    const heights = new Map();
    const check = (mesh, point) => {
      const world = mesh.localToWorld(point);
      const key = `${world.x.toFixed(7)}:${world.z.toFixed(7)}`;
      let height = heights.get(key);
      if(height === undefined) {
        ray.set(new THREE.Vector3(world.x,2,world.z),down);
        height = ray.intersectObject(mattress,false)[0]?.point.y ?? null;
        heights.set(key,height);
      }
      samples++;
      if(height === null) return;
      supported++;
      const gap = world.y-height;
      lowest = Math.min(lowest,gap);
      assert(gap >= -0.001, `${item.name}床垫内穿透${(-gap*1000).toFixed(2)}mm`);
    };
    item.traverse(mesh => {
      if(!mesh.isMesh) return;
      const p=mesh.geometry.attributes.position, index=mesh.geometry.index;
      for(let i=0;i<p.count;i++) check(mesh,new THREE.Vector3().fromBufferAttribute(p,i));
      if(index) for(let i=0;i<index.count;i+=3) {
        const center=new THREE.Vector3();
        for(let j=0;j<3;j++) center.add(new THREE.Vector3().fromBufferAttribute(p,index.getX(i+j)));
        check(mesh,center.multiplyScalar(1/3));
      }
    });
    assert(supported>2000 && samples>5000,'密集检查床面与垂落转角');
    assert(lowest < 0.025,'保留床面的实际贴合');
    results.push({name:item.name,samples,supported,minimumGap:lowest});
  }
  const bounds=new THREE.Box3().setFromObject(sheet).applyMatrix4(bed.matrixWorld.clone().invert());
  assert(bounds.min.y>0.34 && bounds.min.y<0.50,'薄床单落边止于床框上方');
  const closed = [];
  bed.traverse(mesh => {
    if (!mesh.isMesh || !mesh.userData.closedCloth) return;
    const p=mesh.geometry.attributes.position, index=mesh.geometry.index;
    const layer=mesh.userData.layerVertices;
    assert.equal(p.count,layer*2,'床品上下层共享完整采样');
    for(let i=0;i<layer;i++) {
      assert(p.getY(i)-p.getY(i+layer)>0.0005,'布厚始终为正，避免上下层倒转');
      for(const value of [p.getX(i),p.getY(i),p.getZ(i)]) assert(Number.isFinite(value));
    }
    const edges=new Map();
    for(let i=0;i<index.count;i+=3) {
      const ids=[index.getX(i),index.getX(i+1),index.getX(i+2)];
      const a=new THREE.Vector3().fromBufferAttribute(p,ids[0]);
      const b=new THREE.Vector3().fromBufferAttribute(p,ids[1]);
      const c=new THREE.Vector3().fromBufferAttribute(p,ids[2]);
      assert(b.sub(a).cross(c.sub(a)).lengthSq()>1e-16,'无退化床品三角形');
      for(let j=0;j<3;j++) {
        const x=ids[j],y=ids[(j+1)%3],key=x<y?`${x}:${y}`:`${y}:${x}`;
        edges.set(key,(edges.get(key)??0)+1);
      }
    }
    assert([...edges.values()].every(count=>count===2),'床品全部边封闭，无开口或重叠面');
    closed.push({name:mesh.name,vertices:p.count,triangles:index.count/3});
  });
  assert.equal(closed.length,5,'床单、被体、翻折和双枕全部验收');
  console.log(JSON.stringify({ok:true,results,closed},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
