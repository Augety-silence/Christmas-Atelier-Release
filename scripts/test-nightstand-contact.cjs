const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const basement = load('src/lib/scene/Basement.ts').createBasement();
  const root = basement.root;
  root.updateWorldMatrix(true, true);
  const rug = root.getObjectByName('bedroom-rug');
  const stands = root.children.filter(part => part.name === 'basement-nightstand');
  assert(rug && stands.length === 2, '卧室保留实际薄织毯和两只床头柜');
  const ray = new THREE.Raycaster();
  const contacts = [];
  for (const stand of stands) {
    const inverse = stand.matrixWorld.clone().invert();
    const parts = stand.children.filter(part => part.isMesh);
    let localBottom = Infinity;
    for (const part of parts) {
      const transform = inverse.clone().multiply(part.matrixWorld);
      const positions = part.geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        const point = new THREE.Vector3().fromBufferAttribute(positions, i).applyMatrix4(transform);
        localBottom = Math.min(localBottom, point.y);
      }
    }
    for (const x of [-.25, .25]) for (const z of [-.19, .19]) {
      const foot = stand.localToWorld(new THREE.Vector3(x, localBottom, z));
      ray.set(foot.clone().add(new THREE.Vector3(0, .1, 0)), new THREE.Vector3(0, -1, 0));
      const hit = ray.intersectObject(rug, true)[0];
      assert(hit, '两条柜脚的四个实际承托位置都位于织毯内');
      const gap = foot.y - hit.point.y;
      assert(gap >= -.0002 && gap <= .002, '柜脚与真实织毯保留毫米级接触，不悬空或沉入毯面');
      contacts.push({ standX: stand.position.x, x: foot.x, z: foot.z, floorY: hit.point.y, gap });
    }
    ray.set(stand.localToWorld(new THREE.Vector3(0, .68, 0)), new THREE.Vector3(0, -1, 0));
    const top = ray.intersectObjects(parts, false)[0];
    assert(top, '真实合批柜面保持完整');
    for (const prop of stand.children.filter(part => part.isGroup)) {
      const bounds = new THREE.Box3().setFromObject(prop, true);
      assert(Math.abs(bounds.min.y - top.point.y) <= .001,
        `${prop.name}由柜面承托并随整柜下降`);
      if (prop.name === 'bedside-philosophy-book') {
        const focus = prop.userData.roomFocus;
        assert(focus, '原哲学书交互保持');
        assert(Math.abs(focus.target.y - (top.point.y + .016)) < 1e-6,
          '书的镜头目标同步实际父柜位移');
        const bookOrigin = prop.getWorldPosition(new THREE.Vector3());
        assert(Math.abs(focus.target.x - bookOrigin.x) < 1e-6 &&
          Math.abs(focus.target.z - bookOrigin.z) < 1e-6, '书的目标继续对准实际书心');
        assert.deepEqual(focus.position.toArray(), [-5.6, 1.45, -2.9], '原书边接近位置保持');
      }
    }
  }
  const { canWalkAt } = load('src/lib/scene/WalkControls.ts');
  const book = root.getObjectByName('bedside-philosophy-book');
  const focus = book.userData.roomFocus.position;
  assert(canWalkAt(focus.x, focus.z, true, basement.obstacles, basement.bounds), '书边交互点保持可达');
  console.log(JSON.stringify({ result: '床头柜八个脚点贴毯、柜面书灯承托及书心目标同步通过',
    standPositions: stands.map(stand => stand.position.toArray()), contacts }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
