const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const file = 'src/lib/scene/home/ArcMemoryDesk.ts';
  const source = fs.readFileSync(file, 'utf8');
  // 23381f7只覆盖桌面UV，长侧保留fitSurfaceUV的旧X/Y投影。
  // 仅在真实模块的内存副本中移除新长侧覆盖，其余构件/材料/书籍均调用真实模块。
  const sideOverride = /\n    else if \(Math\.abs\(tabletopNormals\.getZ\(i\)\) > Math\.abs\(tabletopNormals\.getX\(i\)\)\)\n(?:[ \t]*\/\/[^\n]*\n)*[ \t]*tabletopUV\.setXY\(i, tabletopVertices\.getY\(i\) \/ 0\.6, tabletopVertices\.getX\(i\) \/ 1\.8\);/g;
  assert.equal([...source.matchAll(sideOverride)].length, 1, '旧UV负例只替换一个真实桌面长侧覆盖分支');
  const oldSource = source.replace(sideOverride, '');
  const originalRead = fs.readFileSync;
  let before;
  try {
    fs.readFileSync = function (name, ...args) {
      return path.resolve(String(name)) === path.resolve(file) ? oldSource : originalRead.call(this, name, ...args);
    };
    const { load, THREE } = await createSceneLoader();
    before = load(file).createArcMemoryDesk({ paper: new THREE.Texture(), screen: new THREE.Texture() });
  } finally { fs.readFileSync = originalRead; }
  const { load, THREE } = await createSceneLoader();
  const after = load(file).createArcMemoryDesk({ paper: new THREE.Texture(), screen: new THREE.Texture() });
  // ccd4614新增的两组居家陈列单独审计；原ZIP完整桌体、书籍和电脑局部几何仍锁定原SHA。
  const approvedDecorNames = new Set(['desk-ceramic-pencil-pot', 'desk-handwritten-note']);
  const isApprovedDecor = object => {
    for (let node = object; node; node = node.parent) if (approvedDecorNames.has(node.name)) return true;
    return false;
  };
  function measure(root, includeApprovedDecor = false) {
    const geometries = new Set(), materials = new Set(), textures = new Set();
    const hash = crypto.createHash('sha256');
    let meshes = 0, lights = 0, triangles = 0;
    root.traverse(object => {
      if (!includeApprovedDecor && isApprovedDecor(object)) return;
      if (object.isLight) lights++;
      if (!object.isMesh) return;
      meshes++; geometries.add(object.geometry);
      // 包05恢复两个构件身份；只将这两个明确别名规范为原名，所有其它名字与变换照常入指纹。
      const identity = ['arc-desk-walnut-joinery', 'arc-desk-warm-oak-frame'].includes(object.name)
        ? 'arc-desk-home-waxed-wood' : object.name;
      hash.update(identity + JSON.stringify([object.position.toArray(), object.quaternion.toArray(), object.scale.toArray()]));
      for (const key of ['position', 'normal']) hash.update(Buffer.from(object.geometry.getAttribute(key).array.buffer));
      if (object.geometry.index) hash.update(Buffer.from(object.geometry.index.array.buffer));
      triangles += (object.geometry.index?.count ?? object.geometry.getAttribute('position').count) / 3;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material);
        for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
      }
    });
    return { meshes, geometries: geometries.size, materials: materials.size, textures: textures.size,
      lights, triangles, geometryHash: hash.digest('hex') };
  }
  // 来源：原始用户源码ZIP，逐字节核对记录见original-zip-material-baselines.json。
  const baseline = { meshes: 76, geometries: 76, materials: 37, textures: 19,
    lights: 0, triangles: 85292, geometryHash: 'fd70c045b7e7104d8f010064a08fb97fe2d2b69ea9ea15bb9a1327c7eee1f6df' };
  const changed = measure(after);
  assert.deepEqual(measure(before), baseline, '内存旧UV负例仍保持固定实物几何与资源基线');
  assert.deepEqual(changed, baseline, '仅修改木纹UV，几何/实例/材料/纹理/光源预算完全保持');
  assert.deepEqual(measure(before, true), measure(after, true), '旧新UV完整桌组连同已授权桌面陈列保持全部几何与资源');
  const approvedDecor = { meshes: 0, triangles: 0, lights: 0 };
  after.updateMatrixWorld(true);
  after.traverse(object => {
    if (!isApprovedDecor(object)) return;
    if (object.isLight) approvedDecor.lights++;
    if (object.isMesh) {
      approvedDecor.meshes++;
      approvedDecor.triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3;
    }
  });
  assert.deepEqual(approvedDecor, { meshes: 6, triangles: 1130, lights: 0 }, '笔筒和便签精确保持已批准的6网格低成本陈列');
  for (const name of approvedDecorNames) {
    const item = after.getObjectByName(name);
    assert(item && item.userData.supportSurface?.y === .78, '新增陈列落在真实桌面支撑');
    assert(Math.abs(new THREE.Box3().setFromObject(item).min.y - .78) < 1e-7, '新增陈列没有悬空或穿过桌面');
    assert.equal(item.userData.walkObstacle, false);
  }
  // c438078已授权16寸电脑比例；原局部网格继续受上述固定SHA保护，组尺度另行审计。
  for (const root of [before, after]) {
    const laptop = root.getObjectByName('arc-desk-mac-laptop');
    assert.deepEqual(laptop.scale.toArray(), [16 / 13, 16 / 13, 16 / 13]);
    assert.equal(laptop.userData.presentationScale, 16 / 13);
    assert(Math.abs(laptop.userData.screenDiagonalInches - 16) < .01, '电脑保留已批准的16寸真实屏幕尺度');
  }
  const desktop = after.getObjectByName('arc-continuous-desktop').geometry;
  const original = before.getObjectByName('arc-continuous-desktop').geometry;
  const p = desktop.getAttribute('position'), n = desktop.getAttribute('normal');
  const uv = desktop.getAttribute('uv'), oldUV = original.getAttribute('uv');
  function verifyDesktopUV(geometry) {
    const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal'), uv = geometry.getAttribute('uv');
    let topVertices = 0, sideVertices = 0;
    for (let i = 0; i < p.count; i++) {
      assert(Number.isFinite(uv.getX(i)) && Number.isFinite(uv.getY(i)), '全桌面UV有限');
      if (Math.abs(n.getY(i)) > .7) {
        assert(Math.abs(uv.getX(i) * .6 - p.getZ(i)) < 1e-6);
        assert(Math.abs(uv.getY(i) * 1.8 - p.getX(i)) < 1e-6);
        topVertices++;
      } else if (Math.abs(n.getZ(i)) > Math.abs(n.getX(i))) {
        assert(Math.abs(uv.getX(i) * .6 - p.getY(i)) < 1e-6, '桌侧横向UV按真实厚度展开');
        assert(Math.abs(uv.getY(i) * 1.8 - p.getX(i)) < 1e-6, '前侧长边纤维沿长桌X轴');
        sideVertices++;
      }
    }
    assert(topVertices > 100 && sideVertices > 100);
    return { topVertices, sideVertices };
  }
  const { topVertices, sideVertices } = verifyDesktopUV(desktop);
  assert.throws(() => verifyDesktopUV(original), /桌侧横向UV按真实厚度展开|前侧长边纤维沿长桌X轴/,
    '同一米制UV检查必须拒绝真实模块的旧桌侧投影');
  let visiblyChanged = 0;
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(n.getY(i)) > .7) {
      assert.equal(uv.getX(i), oldUV.getX(i)); assert.equal(uv.getY(i), oldUV.getY(i));
    } else if (Math.abs(n.getZ(i)) > Math.abs(n.getX(i)) && Math.abs(uv.getY(i) - oldUV.getY(i)) > .1) visiblyChanged++;
  }
  assert(visiblyChanged > 100);
  const walnut = after.children.find(o => o.isMesh && o.material.name === 'home-waxed-wood' &&
    o.material.color.getHexString() === '71573f').geometry;
  const wp = walnut.getAttribute('position'), wn = walnut.getAttribute('normal'), wu = walnut.getAttribute('uv');
  let legSamples = 0;
  for (let i = 0; i < wp.count; i++) {
    const radius = Math.hypot(wp.getX(i) + 1.38, wp.getZ(i) + .54);
    if ((Math.abs(wp.getY(i)) < 1e-5 || Math.abs(wp.getY(i) - .72) < 1e-5) &&
        radius > .025 && radius < .04 && Math.abs(wn.getY(i)) < .8) {
      assert(Math.abs(wu.getY(i) * 1.8 - wp.getY(i)) < 1e-6, '圆腿沿高度走纤维');
      assert(wu.getX(i) >= -1e-6 && wu.getX(i) <= Math.PI * 2 * radius / .6 + 1e-6,
        '圆腿木纹按真实周长展开');
      legSamples++;
    }
  }
  assert(legSamples > 100);
  const points = desktop.parameters.shapes.getPoints(24).map(point => new THREE.Vector3(point.x, .78 - .053, point.y));
  if (points[0].distanceTo(points[points.length - 1]) < 1e-6) points.pop();
  const length = new THREE.CatmullRomCurve3(points, true, 'centripetal').getLength();
  const rimVertices = 480 * 6 * 6;
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < rimVertices; i++) {
    min = Math.min(min, wu.getY(i)); max = Math.max(max, wu.getY(i));
    assert(wu.getX(i) >= -1e-6 && wu.getX(i) <= Math.PI * 2 * .002 / .6 + 1e-6);
  }
  assert(Math.abs((max - min) * 1.8 - length) < 1e-5, '下沿木线按真实曲线全长展开');
  for (const root of [before, after].filter(Boolean)) {
    for (const [name, tint] of [['arc-desk-walnut-joinery', '71573f'], ['arc-desk-warm-oak-frame', 'bba17c']]) {
      assert.equal(root.children.filter(o => o.name === name).length, 1, '两个合法实木批节点身份独立');
      assert.equal(root.getObjectByName(name).material.name, 'home-waxed-wood');
      assert.equal(root.getObjectByName(name).material.color.getHexString(), tint, '规范名称仅属于正确的深浅实木批次');
    }
    assert.equal(root.children.filter(o => o.userData.ferrymanVolume).length, 3);
    assert.equal(root.userData.dimensions.tableHeight, .78);
    assert(root.getObjectByName('arc-desk-mac-laptop') && root.getObjectByName('large-study-monitor'));
    const maps = root.children.filter(o => o.isMesh && o.material.name === 'home-waxed-wood').map(o => o.material);
    assert(maps.every(m => m.map.colorSpace === THREE.SRGBColorSpace && m.bumpMap.colorSpace === THREE.NoColorSpace));
    assert.equal(new Set(maps.map(m => m.bumpMap)).size, 1, '桌面、木腿、柜体共享同一线性微表面');
    const versions = maps.map(m => [m.map.version, m.bumpMap.version]);
    for (let frame = 0; frame < 120; frame++) root.updateMatrixWorld(true);
    assert.deepEqual(maps.map(m => [m.map.version, m.bumpMap.version]), versions, '静止桌组不重新上传木纹');
  }
  console.log(JSON.stringify({ result: '长弧桌立边、圆腿、曲线木条UV实物尺度与预算通过',
    before: baseline, after: changed, topVertices, sideVertices, visiblyChanged, legacyUVRejected: true,
    gitIndependentBaseline: true, legSamples, rimLengthMeters: length,
    approvedDecor, completeCurrentDesk: measure(after, true), approvedLaptopInches: 16 }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
