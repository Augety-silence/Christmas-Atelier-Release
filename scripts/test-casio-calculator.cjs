const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { createCasioCalculator } = load(
    'src/lib/scene/props/CasioCalculator.ts',
  );
  const root = createCasioCalculator();
  const bounds = new THREE.Box3().setFromObject(root);
  const size = bounds.getSize(new THREE.Vector3());
  assert.equal(root.name, 'casio-calculator-keepsake');
  assert.equal(root.userData.inspectName, '你送我的卡西欧');
  assert.equal(root.userData.inspectable, true);
  assert(root.userData.officialURL.startsWith('https://www.casio.com.cn/'));
  assert(Math.abs(bounds.min.y) < 1e-7, '机身底部真正贴住承托面');
  size
    .toArray()
    .forEach((value, i) =>
      assert(
        Math.abs(value - root.userData.dimensions[i]) < 1e-6,
        '匹配官方长宽厚',
      ),
    );
  const keys = root.userData.keys;
  assert.equal(
    keys.length,
    50,
    '包括首排空出 Replay 的22函数键、20数字键、8控制键',
  );
  assert.equal(keys.filter(key => key.family === 'function').length, 22);
  assert.equal(
    keys
      .filter(key => key.family === 'lime')
      .map(key => key.label)
      .join(','),
    'DEL,AC',
  );
  assert.equal(keys.filter(key => key.shape === 'replay').length, 4);
  assert.equal(keys.filter(key => key.shape === 'circle').length, 4);
  const shell = root.getObjectByName('casio-rounded-ivory-curved-shell');
  const shellBox = new THREE.Box3().setFromObject(shell);
  const labels = root.getObjectByName('casio-legible-keycap-legend-atlas');
  const labelsBox = new THREE.Box3().setFromObject(labels);
  const capBoxes = [];
  for (const family of ['function', 'number', 'lime', 'control']) {
    const object = root.getObjectByName(
      `casio-${family}-rounded-raised-keycaps`,
    );
    assert(
      object &&
        object.userData.keyCount ===
          keys.filter(key => key.family === family).length,
    );
    const box = new THREE.Box3().setFromObject(object);
    assert(box.min.z >= shellBox.max.z - 1e-7, '按钮基座和机壳有真实接触');
    assert(box.max.z > shellBox.max.z + 0.001, '不是把照片贴在平面上的按钮');
    assert(labelsBox.min.z > box.max.z + 0.000015, '字面与凸面有深度净空');
    capBoxes.push(box);
  }
  for (let i = 0; i < keys.length; i++)
    for (let j = i + 1; j < keys.length; j++) {
      const a = keys[i];
      const b = keys[j];
      const widthA =
        a.shape === 'replay' && Math.abs(Math.sin(a.turn || 0)) > 0.9
          ? a.height
          : a.width;
      const heightA =
        a.shape === 'replay' && Math.abs(Math.sin(a.turn || 0)) > 0.9
          ? a.width
          : a.height;
      const widthB =
        b.shape === 'replay' && Math.abs(Math.sin(b.turn || 0)) > 0.9
          ? b.height
          : b.width;
      const heightB =
        b.shape === 'replay' && Math.abs(Math.sin(b.turn || 0)) > 0.9
          ? b.width
          : b.height;
      assert(
        Math.abs(a.x - b.x) > (widthA + widthB) / 2 ||
          Math.abs(a.y - b.y) > (heightA + heightB) / 2,
        '各按钮间保留可辨认的真实间隙',
      );
    }
  const lcd = root.getObjectByName('casio-green-lcd');
  assert.equal(lcd.userData.displayState, 'message');
  assert.equal(lcd.userData.displayText, 'xr + zjr = 520');
  assert.equal(lcd.material.map.userData.displayText, 'xr + zjr = 520');
  assert.equal(lcd.material.emissiveIntensity, 1);
  assert.equal(lcd.material.emissive.getHex(), 0, 'LCD保留实体液晶质感');
  const lcdBox = new THREE.Box3().setFromObject(lcd);
  const frameBox = new THREE.Box3().setFromObject(
    root.getObjectByName('casio-lcd-recessed-bevel-frame'),
  );
  assert(lcdBox.max.z < frameBox.max.z - 0.0001, 'LCD位于实体边框内部');
  assert(
    lcdBox.min.z > shellBox.max.z && lcdBox.min.z < shellBox.max.z + 0.0002,
    'LCD紧靠机壳，不悬空',
  );
  let draws = 0;
  let triangles = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  root.traverse(object => {
    assert(!(object instanceof THREE.Light), '不额外增加灯');
    if (!(object instanceof THREE.Mesh)) return;
    draws++;
    const positions = object.geometry.getAttribute('position');
    const normals = object.geometry.getAttribute('normal');
    for (let i = 0; i < positions.count; i++) {
      assert(
        Number.isFinite(
          positions.getX(i) + positions.getY(i) + positions.getZ(i),
        ),
      );
      assert(
        Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i)) > 0.5,
        '曲面法线正确',
      );
    }
    const index = object.geometry.index;
    const count = index ? index.count : positions.count;
    triangles += count / 3;
    for (let i = 0; i < count; i += 3) {
      a.fromBufferAttribute(positions, index ? index.getX(i) : i);
      b.fromBufferAttribute(positions, index ? index.getX(i + 1) : i + 1);
      c.fromBufferAttribute(positions, index ? index.getX(i + 2) : i + 2);
      assert(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-24, '几何没有退化面');
    }
  });
  assert(
    triangles <= 30000 && draws <= 12,
    '全部50按键、细字和机壳遵守渲染预算',
  );
  assert.equal(triangles, root.userData.triangleCount);
  const clone = root.clone(true);
  assert.equal(clone.userData.keys.length, 50);
  assert(
    new THREE.Box3()
      .setFromObject(clone)
      .getSize(new THREE.Vector3())
      .distanceTo(size) < 1e-9,
    '详情模型安全克隆',
  );
  console.log(
    JSON.stringify(
      {
        ok: true,
        dimensions: size.toArray(),
        bounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
        triangles,
        draws,
        keys: keys.length,
      },
      null,
      2,
    ),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
