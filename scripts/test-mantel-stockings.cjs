const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const fireplace = load('src/lib/scene/fireplace.ts').createFireplace();
  fireplace.root.updateMatrixWorld(true);
  const decor = fireplace.root.getObjectByName('mantel-wool-stockings');
  assert(decor, '壁炉两侧有实体羊毛圣诞袜');
  assert.equal(decor.userData.cameraObstacle, false);
  const bodies = decor.getObjectByName('stocking-wool-bodies'), cuffs = decor.getObjectByName('stocking-folded-cuffs');
  const loops = decor.getObjectByName('stocking-wool-hanging-loops'), clips = decor.getObjectByName('stocking-mantel-clips');
  const m = new THREE.Matrix4(), meshes = [bodies, cuffs, loops, clips];
  assert(meshes.every(mesh => mesh?.isInstancedMesh && mesh.count === 2), '两只袜子共享四批次');
  let triangles = 0, contacts = 0;
  const bounds = (mesh, index) => {
    mesh.geometry.computeBoundingBox(); mesh.getMatrixAt(index, m);
    return mesh.geometry.boundingBox.clone().applyMatrix4(m);
  };
  for (let i = 0; i < 2; i++) {
    const b = bounds(bodies, i), c = bounds(cuffs, i), l = bounds(loops, i), h = bounds(clips, i);
    assert(b.max.y > c.min.y && b.min.y < c.min.y, '袜口覆盖羊毛袋身顶部');
    assert(l.min.y < c.max.y && l.max.y > c.max.y, '吊环下沿嵌入折口');
    assert(h.intersectsBox(l), '固定钩承接羊毛吊环');
    const mantel = new THREE.Box3(new THREE.Vector3(-1.325, 1.4, -.325), new THREE.Vector3(1.325, 1.56, .625));
    assert(h.intersectsBox(mantel), '金属固定钩落在真实木壁炉架');
    assert(b.min.y > .85 && b.max.y < 1.5, '袜身按常见半米尺度悬挂');
    assert(b.min.z > .43, '袋身不穿入石柱');
    assert(b.min.x > -1.325 && b.max.x < 1.325, '袜子保持在壁炉宽度内');
    contacts += 4;
  }
  for (const mesh of meshes) {
    assert(!mesh.material.transparent && !mesh.castShadow, '装饰不增加透明排序或实时阴影');
    assert(Array.from(mesh.instanceMatrix.array).every(Number.isFinite));
    assert(Array.from(mesh.geometry.attributes.position.array).every(Number.isFinite));
    assert(Array.from(mesh.geometry.attributes.normal.array).every(Number.isFinite));
    triangles += (mesh.geometry.index?.count || mesh.geometry.attributes.position.count) / 3 * mesh.count;
  }
  const colorA = new THREE.Color(), colorB = new THREE.Color();
  bodies.getColorAt(0, colorA); bodies.getColorAt(1, colorB);
  assert(!colorA.equals(colorB), '两只袜子具有独立深红/松绿配色');
  const body = bodies.geometry, p = body.attributes.position, uv = body.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    if (body.attributes.normal.getZ(i) > .9) {
      assert(Math.abs(uv.getX(i) - p.getX(i) / .08) < 1e-5, '正面羊毛织纹按真实8cm单元');
      assert(Math.abs(uv.getY(i) - p.getY(i) / .08) < 1e-5);
    }
  }
  let lights = 0; decor.traverse(object => { if (object.isLight) lights++; });
  assert.equal(lights, 0); assert(triangles < 3000);
  const shapeBounds = bounds(bodies, 0).getSize(new THREE.Vector3());
  assert(shapeBounds.z > .03 && shapeBounds.y > .5, '羊毛袋身有实际厚度和自然垂坠轮廓');
  console.log(JSON.stringify({ stockings: 2, meshes: 4, triangles, supportContacts: contacts, newLights: lights,
    bodySize: shapeBounds.toArray(), material: bodies.material.name }));
})().catch(error => { console.error(error); process.exitCode = 1; });
