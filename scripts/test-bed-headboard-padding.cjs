const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const basement = load('src/lib/scene/Basement.ts').createBasement();
  const bed = basement.root.getObjectByName('basement-bed');
  const headboard = bed.getObjectByName('basement-bed-oak-headboard');
  const headrest = bed.getObjectByName('basement-upholstered-headrest');
  const mattress = bed.getObjectByName('basement-bed-mattress');
  assert(headboard && headrest && mattress, '实际床体保留原木板、原软面与床垫');
  basement.root.updateWorldMatrix(true, true);
  const localPoint = (part, point) => point.applyMatrix4(part.matrixWorld)
    .applyMatrix4(bed.matrixWorld.clone().invert());
  const bounds = item => {
    const box = new THREE.Box3();
    item.traverse(part => {
      if (!part.isMesh) return;
      const p = part.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) box.expandByPoint(localPoint(part,
        new THREE.Vector3().fromBufferAttribute(p, i)));
    });
    return box;
  };
  const h = bounds(headrest), wood = bounds(headboard), m = bounds(mattress);
  assert.deepEqual(bed.position.toArray(), [-3.75, .024, -2.8], '床布局位置保留');
  assert.equal(bed.rotation.y, 0, '床朝向保留');
  assert.equal(headrest.position.y, .79, '软面保留原安装中心，不上移规避接触');
  assert(h.min.x > wood.min.x && h.max.x < wood.max.x &&
    h.min.y > wood.min.y && h.max.y < wood.max.y, '软面完整留在原橡木框范围');
  assert(h.max.z < -1.52, '上方软面保留床单与枕头的头端净空');
  const body = headrest.getObjectByName('cushion-soft-body');
  const positions = body.geometry.attributes.position, index = body.geometry.index;
  const ray = new THREE.Raycaster();
  let backed = 0, minimumBackingGap = Infinity, maximumBackingGap = -Infinity;
  let footSamples = 0, smallestMattressGap = Infinity;
  for (let i = 0; i < positions.count; i++) {
    const point = localPoint(body, new THREE.Vector3().fromBufferAttribute(positions, i));
    assert([point.x, point.y, point.z].every(Number.isFinite), '软面顶点有限');
    if (point.y <= m.max.y) {
      const clearance = m.min.z - point.z;
      assert(clearance > .004, '收薄的下沿不穿入实际床垫');
      smallestMattressGap = Math.min(smallestMattressGap, clearance);footSamples++;
    }
    if (Math.abs(positions.getZ(i)) > 1e-8) continue;
    const from = bed.localToWorld(point.clone().add(new THREE.Vector3(0, 0, .1)));
    const direction = new THREE.Vector3(0, 0, -1).transformDirection(bed.matrixWorld);
    ray.set(from, direction);
    const hit = ray.intersectObject(headboard, false)[0];
    assert(hit, '每个后背平面顶点都由实际木板承托');
    const actual = bed.worldToLocal(hit.point.clone());
    const gap = point.z - actual.z;
    assert(gap >= -.003 && gap <= .001, '软面与实际木板保持毫米级安装接触');
    minimumBackingGap = Math.min(minimumBackingGap, gap);
    maximumBackingGap = Math.max(maximumBackingGap, gap);backed++;
  }
  assert(backed > 700 && footSamples > 200, '覆盖软面整个背部与床垫高度范围');
  const colliders = [mattress, ...bed.children.filter(o => ['basement-bed-pillow',
    'basement-draped-sheet', 'basement-soft-duvet'].includes(o.name))];
  const colliderBounds = colliders.map(item => ({ item, box: bounds(item) }));
  for (const { item, box } of colliderBounds) {
    const overlap = ['x', 'y', 'z'].map(axis => Math.min(h.max[axis], box.max[axis]) -
      Math.max(h.min[axis], box.min[axis]));
    if (item === mattress) continue; // 下沿的逐顶点净空单独验证。
    assert(overlap.some(value => value <= 0), item.name + '与床头软面保留真实净空');
  }
  const edges = new Map(), pkey = i => [positions.getX(i), positions.getY(i), positions.getZ(i)]
    .map(v => Math.round(v * 1e7)).join(':');
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let volume = 0;
  for (let i = 0; i < index.count; i += 3) {
    const ids = [index.getX(i), index.getX(i+1), index.getX(i+2)];
    a.fromBufferAttribute(positions, ids[0]);b.fromBufferAttribute(positions, ids[1]);c.fromBufferAttribute(positions, ids[2]);
    assert(b.clone().sub(a).cross(c.clone().sub(a)).lengthSq() > 1e-20, '收薄后的软面没有新增零面积面');
    volume += a.dot(b.clone().cross(c)) / 6;
    for (let j=0;j<3;j++) { const x=pkey(ids[j]),y=pkey(ids[(j+1)%3]);const key=x<y?x+'|'+y:y+'|'+x;edges.set(key,(edges.get(key)||0)+1); }
  }
  assert([...edges.values()].every(count => count === 2) && volume > 0,
    '软面仍为闭合正体积，不以单面薄片冒充填充');
  const { canWalkAt } = load('src/lib/scene/WalkControls.ts');
  const focus = bed.userData.roomFocus.position;
  assert(canWalkAt(focus.x, focus.z, true, basement.obstacles, basement.bounds), '原床边接近点保持可达');
  let meshes=0,triangles=0,lights=0;
  headrest.traverse(part => {if(part.isLight)lights++;if(part.isMesh){meshes++;triangles+=(part.geometry.index?.count??part.geometry.attributes.position.count)/3;}});
  assert.equal(meshes,2);assert.equal(lights,0);assert.equal(triangles,4992);
  console.log(JSON.stringify({result:'既有床头亚麻软面、木框承托、床品净空与闭合填充通过',
    backingSamples:backed,backingGap:[minimumBackingGap,maximumBackingGap],footSamples,
    minimumMattressGap:smallestMattressGap,dimensions:h.getSize(new THREE.Vector3()).toArray(),
    originalCentreY:headrest.position.y,meshes,triangles,volume},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
