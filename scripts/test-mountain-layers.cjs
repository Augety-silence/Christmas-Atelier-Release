const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const world = load('src/lib/scene/landscape.ts').createLandscape();
  const mountains = world.root.children.find(o => o.isGroup && o.children.length === 3 &&
    o.children.every(child => child.geometry?.parameters?.width === 220));
  assert(mountains, '保留原三层北向山脊网格');
  world.root.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera(43, 16 / 9, .1, 180);
  // 保留扩展远景的真实雾指数与视锥边界；最终默认入口为较近的房树构图，chalet预设隐藏山体。
  camera.position.set(-2.4, 6.2, 23.8); camera.lookAt(-1.8, 2, -2); camera.updateMatrixWorld(true);
  const forward = camera.getWorldDirection(new THREE.Vector3());
  const reports = []; let triangles = 0;
  for (const mountain of mountains.children) {
    const g = mountain.geometry, p = g.attributes.position, n = g.attributes.normal;
    triangles += g.index.count / 3;
    const shader = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} };
    mountain.material.onBeforeCompile(shader, {});
    const fragment = shader.fragmentShader.replace('#include <fog_fragment>', THREE.ShaderChunk.fog_fragment);
    const expression = fragment.match(/float fogFactor = 1\.0 - exp\( - (.*?) \);/);
    assert(expression, '直接核对实际山材质的雾指数');
    const transmission = new Function('fogDensity', 'vFogDepth', `return Math.exp(-(${expression[1]}));`);
    const centerDepth = mountain.position.clone().sub(camera.position).dot(forward);
    const visible = transmission(.025, centerDepth);
    assert(visible >= .16 && visible <= .7, '扩展远景的三层山脊保持16%～70%的雾中可见度，避免远层彻底消失');
    assert(transmission(.025, centerDepth + 12) < visible, '远处山体继续受到真实距离雾衰减');
    const color = g.attributes.color; assert(color && color.count === p.count, '山体有连续高度色阶');
    assert.equal(mountain.material.transparent, false); assert.equal(mountain.material.fog, true);
    assert(!mountain.material.map && !mountain.material.bumpMap && !mountain.material.roughnessMap, '山脊无需新增贴图');
    let inView = 0, maxHeight = -Infinity, minLight = Infinity, maxLight = -Infinity, maxCrestStep = 0;
    for (let i = 0; i < p.count; i++) {
      assert([p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i)].every(Number.isFinite));
      assert(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-5);
      maxHeight = Math.max(maxHeight, p.getY(i));
      const light = color.getX(i) * .2126 + color.getY(i) * .7152 + color.getZ(i) * .0722;
      minLight = Math.min(minLight, light); maxLight = Math.max(maxLight, light);
      const screen = new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(mountain.matrixWorld).project(camera);
      if (Math.abs(screen.x) <= 1 && Math.abs(screen.y) <= 1 && screen.z >= -1 && screen.z <= 1) inView++;
    }
    const crestRow = 12, stride = 101;
    for (let column = 1; column < stride; column++) maxCrestStep = Math.max(maxCrestStep,
      Math.abs(p.getY(crestRow * stride + column) - p.getY(crestRow * stride + column - 1)));
    assert(inView > 300, '每层山脊都进入指定扩展远景视锥');
    assert(maxCrestStep < 2.4, '宽峰山脊保持连续轮廓，避免细碎锯齿');
    assert(maxLight - minLight > .08, '山脊高度色阶有可见范围');
    reports.push({ name: mountain.name, depth: centerDepth, transmission: visible, inView, maxHeight, maxCrestStep,
      lightRange: [minLight, maxLight] });
  }
  assert.equal(triangles, 15000); assert(reports[1].maxHeight > reports[0].maxHeight + 3 &&
    reports[2].maxHeight > reports[1].maxHeight + 3, '三层山体由近到远形成不同的宽峰高度');
  const near = mountains.children[0].geometry.attributes.position;
  const heightAt = x => near.getY(12 * 101 + Math.round((x + 110) / 2.2));
  assert(heightAt(5.6) + 7 < Math.max(heightAt(-38), heightAt(40)), '木屋后方留出宽缓山口');
  assert.equal(world.root.getObjectByName('winter-exploration-world').children.filter(mesh => mesh.material.visible).length, 7,
    '保留第一批溪流／桥／雪路的可见绘制，碰撞代理不增加可见物体');
  const exteriorTriangles = world.exploration.root.children.filter(mesh => mesh.material.visible).reduce((sum, mesh) =>
    sum + (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3 * (mesh.isInstancedMesh ? mesh.count : 1), 0);
  assert.equal(exteriorTriangles, 21456 + 512, '外景组合仅追加木屋雪路512三角');
  world.setWorld('chalet'); assert.equal(mountains.visible, false, '默认chalet预设保留原隐藏山体规则');
  world.setWorld('forest'); assert.equal(mountains.visible, true, '扩展世界预设实际显示山脊');
  console.log(JSON.stringify({ ok: true, mountainMeshes: 3, mountainTriangles: triangles, addedDrawCalls: 0,
    addedTextures: 0, addedLights: 0, exteriorTriangles, viewpoint: '扩展远景，非默认入口',
    visibleInDefaultChalet: false, camera: camera.position.toArray(), target: [-1.8, 2, -2], reports }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
