const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

// 从实际物体射线检查整块毯面和缝边；覆盖旧算法在前垂区的断带回归。
(async () => {
  const { load, THREE } = await createSceneLoader();
  // 该回归针对仍保留的程序软座工厂；当前室内已使用导入家具，
  // 其真实承托由 test-modern-furniture / test-keepsake-display 检查。
  const { createLazySofa, createLazyChaise } = load('src/lib/scene/home/SoftSeating.ts');
  const objects = [createLazySofa('family'), createLazySofa('reading'),
    createLazyChaise(), createLazyChaise()];
  objects[1].name = 'reading-sofa-factory';
  objects[3].name = 'reading-chaise-factory';
  for (const object of objects) object.updateWorldMatrix(true, true);
  const results = [];
  for (const object of objects) {
    assert(object);
    const blanket = object.getObjectByName('textile-blanket');
    assert(blanket, `${object.name}保留整块毛毯`);
    // 家具支撑体；原有毛绒纪念物可以放在毯面之上，不把它们误当成毯子穿透。
    const solids = object.children.filter(child => child.userData.seamOrientation === 'horizontal')
      .flatMap(child => child.children.filter(part => part.isMesh));
    const ray = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    const topY = new THREE.Box3().setFromObject(object).max.y + 1;
    const measuredHeights = new Map();
    let sampled = 0, supported = 0, minimum = Infinity, maximumContact = 0, maximumFrontJump = 0;
    const check = (point, label) => {
      const key = `${point.x.toFixed(8)}:${point.z.toFixed(8)}`;
      let actualY = measuredHeights.get(key);
      if (actualY === undefined) {
        ray.set(new THREE.Vector3(point.x, topY, point.z), down);
        const hit = ray.intersectObjects(solids, false)[0];
        actualY = hit ? hit.point.y : null;
        measuredHeights.set(key, actualY);
      }
      sampled++;
      if (actualY === null) return;
      supported++;
      const clearance = point.y - actualY;
      minimum = Math.min(minimum, clearance);
      maximumContact = Math.max(maximumContact, clearance);
      assert(clearance >= -0.0008,
        `${object.name}/${label}穿透软座${(-clearance * 1000).toFixed(3)}mm，不能用闭合网格替代接触验收`);
    };
    blanket.traverse(mesh => {
      if (!mesh.isMesh) return;
      const p = mesh.geometry.attributes.position;
      for (let i = 0; i < p.count; i++)
        check(mesh.localToWorld(new THREE.Vector3().fromBufferAttribute(p, i)), `${mesh.name}顶点${i}`);
      const index = mesh.geometry.index;
      // 连续铺面与前垂的每个三角形中心，排除顶点合格但三角面被切断。
      if (mesh.name === 'blanket-folded-cloth') {
        assert(index);
        const layer = p.count / 2;
        for (let i = 0; i < layer; i++)
          assert(Math.abs(p.getY(i) - p.getY(i + layer) - 0.008) < 1e-6,
            '双层8mm厚度保持，前垂不压扁成片');
        // 下沿的密集横向采样，针对上一轮31mm尖齿而非只检查网格闭合。
        for (let row = 38; row <= 44; row++) {
          for (let x = 1; x <= 36; x++) {
            const jump = Math.abs(p.getY(row * 37 + x) - p.getY(row * 37 + x - 1));
            maximumFrontJump = Math.max(maximumFrontJump, jump);
            assert(jump < 0.012, `${object.name}前垂相邻高度跳变${(jump * 1000).toFixed(3)}mm，仍有尖齿`);
          }
        }
        for (let i = 0; i < index.count; i += 3) {
          const center = new THREE.Vector3();
          for (let j = 0; j < 3; j++) center.add(new THREE.Vector3().fromBufferAttribute(p, index.getX(i + j)));
          center.divideScalar(3);
          check(mesh.localToWorld(center), `连续布面三角${i / 3}`);
        }
      }
    });
    assert(sampled > 10000 && supported > 3000, `覆盖所有布面、边线、流苏与连续三角面: ${sampled}全部/${supported}有支撑`);
    assert(minimum < 0.018, '毛毯有实际接触，不以整块抬高规避穿透');
    results.push({ name: object.name, sampled, supported, minimumClearance: minimum,
      maximumOverSurface: maximumContact, maximumFrontJump });
  }
  console.log(JSON.stringify({ result: '四处软座毛毯全顶点、连续面及缝边接触通过', results }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
