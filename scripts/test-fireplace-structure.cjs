const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
(async () => {
  const { load, THREE } = await createSceneLoader();
  const { root } = load('src/lib/scene/fireplace.ts').createFireplace();
  root.updateMatrixWorld(true);
  const core = new THREE.Box3().setFromObject(
    root.getObjectByName('recessed-masonry-core'),
  );
  const stones = root.getObjectByName('fireplace-stones');
  assert.equal(stones.count, 42);
  const transform = new THREE.Matrix4();
  stones.geometry.computeBoundingBox();
  for (let i = 12; i < 42; i++) {
    stones.getMatrixAt(i, transform);
    const bounds = stones.geometry.boundingBox.clone().applyMatrix4(transform);
    for (const axis of ['x', 'z']) {
      for (const face of ['min', 'max']) {
        assert(Math.abs(bounds[face][axis] - core.min[axis]) > 0.009);
        assert(
          Math.abs(bounds[face][axis] - core.max[axis]) > 0.009,
          '灰浆与砖的可见表面不能共面',
        );
      }
    }
  }
  const hood = new THREE.Box3().setFromObject(
    root.getObjectByName('chimney-hood'),
  );
  const pipe = new THREE.Box3().setFromObject(
    root.getObjectByName('continuous-flue'),
  );
  assert(
    pipe.min.y < hood.max.y && pipe.min.y > hood.min.y,
    '烟管插入炉罩收口',
  );
  assert(pipe.max.y >= 3.82, '烟管接入天花板');
  assert(pipe.min.x >= hood.min.x && pipe.max.x <= hood.max.x);
  assert.equal(
    pipe.getCenter(new THREE.Vector3()).z,
    hood.getCenter(new THREE.Vector3()).z,
  );
  console.log('壁炉砖/灰浆无共面、炉罩和烟管连接、天花板收口验证通过');

  const socks = root.children.filter(
    object => object.userData.christmasStocking,
  );
  assert.equal(socks.length, 2);
  for (const sock of socks) {
    const bounds = new THREE.Box3().setFromObject(sock);
    assert(bounds.min.z > 0.625, '袜体放在壁炉台前缘外侧，不穿木台');
    const anchor = new THREE.Vector3(
      ...sock.userData.hangingAnchor,
    ).applyMatrix4(sock.matrixWorld);
    assert(
      root.children.some(
        object =>
          object.geometry?.type === 'TorusGeometry' &&
          object.position.distanceTo(anchor) < 0.001,
      ),
      '布挂环有真实金属钩支撑',
    );
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
