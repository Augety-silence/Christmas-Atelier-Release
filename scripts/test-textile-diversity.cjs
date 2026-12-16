const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const textiles = load('src/lib/scene/props/Textiles.ts');
  const finishes = ['tartan', 'linen-stripe', 'loose-knit', 'herringbone'];
  const profiles = finishes.map(finish => {
    const blanket = textiles.createBlanket({ finish });
    const body = blanket.getObjectByName('blanket-folded-cloth');
    return {
      finish,
      shape: Buffer.from(body.geometry.attributes.position.array.buffer).toString('base64'),
      colors: Buffer.from(body.geometry.attributes.color.array.buffer).toString('base64'),
    };
  });
  assert.equal(new Set(profiles.map(item => item.shape)).size, 4, '四种毯子实际折峰不同');
  assert.equal(new Set(profiles.map(item => item.colors)).size, 4, '四种织法实际图案不同');
  const basement = load('src/lib/scene/Basement.ts').createBasement();
  basement.root.updateMatrixWorld(true);
  const root = basement.root;
  const bed = root.getObjectByName('basement-bed');
  const body = bed.getObjectByName('basement-soft-duvet').getObjectByName('cushion-soft-body');
  const p = body.geometry.attributes.position;
  const layer = body.userData.layerVertices;
  const crown = [], leftFoot = [], rightFoot = [];
  for (let i = 0; i < layer; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (Math.abs(x) < 1.05 && z > -0.45 && z < 1.2) crown.push(y);
    if (x < -1.25 && z > 1.2) leftFoot.push(y);
    if (x > 1.25 && z > 1.2) rightFoot.push(y);
  }
  const foldRange = Math.max(...crown) - Math.min(...crown);
  const hemDifference = Math.min(...leftFoot) - Math.min(...rightFoot);
  assert(foldRange > 0.09, '被面宽缓峰谷真实起伏，不仅修改颜色');
  assert(hemDifference > 0.012, '左侧被角带回后与另一侧下摆不同高');
  // 将真实床单上层三角面按地面网格索引，密集检查新增松褶不会穿入被体。
  const sheet = bed.getObjectByName('basement-draped-sheet');
  const sp = sheet.geometry.attributes.position, si = sheet.geometry.index;
  const cells = new Map(), cellSize = 0.10;
  for (let i = 0; i < si.count; i += 3) {
    const ids = [si.getX(i), si.getX(i + 1), si.getX(i + 2)];
    if (ids.some(id => id >= sheet.userData.layerVertices)) continue;
    const tri = ids.map(id => new THREE.Vector3().fromBufferAttribute(sp, id));
    const bounds = new THREE.Box3().setFromPoints(tri);
    for (let x = Math.floor(bounds.min.x / cellSize); x <= Math.floor(bounds.max.x / cellSize); x++)
      for (let z = Math.floor(bounds.min.z / cellSize); z <= Math.floor(bounds.max.z / cellSize); z++) {
        const key = `${x}:${z}`, list = cells.get(key) ?? [];
        list.push(tri); cells.set(key, list);
      }
  }
  let sheetGap = Infinity, contactSamples = 0;
  const check = (point, label = '被体穿入床单松褶') => {
    let surface = -Infinity;
    for (const [a, b, c] of cells.get(`${Math.floor(point.x / cellSize)}:${Math.floor(point.z / cellSize)}`) ?? []) {
      const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      if (Math.abs(d) < 1e-14) continue;
      const u = ((b.z - c.z) * (point.x - c.x) + (c.x - b.x) * (point.z - c.z)) / d;
      const v = ((c.z - a.z) * (point.x - c.x) + (a.x - c.x) * (point.z - c.z)) / d;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      surface = Math.max(surface, u * a.y + v * b.y + (1 - u - v) * c.y);
    }
    if (!Number.isFinite(surface)) return;
    const gap = point.y - surface;
    sheetGap = Math.min(sheetGap, gap); contactSamples++;
    assert(gap > -0.001, `${label}${(-gap * 1000).toFixed(2)}mm，${point.toArray()}，支撑${surface}`);
  };
  for (let i = layer; i < p.count; i++) check(new THREE.Vector3().fromBufferAttribute(p, i));
  const di = body.geometry.index;
  for (let i = 0; i < di.count; i += 3) {
    const ids = [di.getX(i), di.getX(i + 1), di.getX(i + 2)];
    if (ids.some(id => id < layer)) continue;
    check(ids.reduce((sum, id) => sum.add(new THREE.Vector3().fromBufferAttribute(p, id)),
      new THREE.Vector3()).multiplyScalar(1 / 3));
  }
  assert(contactSamples > 5000, '覆盖被底连续面与床单接触');
  const sheetContact = { sheetGap, contactSamples };
  cells.clear();
  for (let i = 0; i < di.count; i += 3) {
    const ids = [di.getX(i), di.getX(i + 1), di.getX(i + 2)];
    if (ids.some(id => id >= layer)) continue;
    const tri = ids.map(id => new THREE.Vector3().fromBufferAttribute(p, id));
    const bounds = new THREE.Box3().setFromPoints(tri);
    for (let x = Math.floor(bounds.min.x / cellSize); x <= Math.floor(bounds.max.x / cellSize); x++)
      for (let z = Math.floor(bounds.min.z / cellSize); z <= Math.floor(bounds.max.z / cellSize); z++) {
        const key = `${x}:${z}`, list = cells.get(key) ?? [];
        list.push(tri); cells.set(key, list);
      }
  }
  const bedThrow = bed.getObjectByName('basement-bed-throw');
  assert.equal(bedThrow.userData.unfoldedDimensions[0], 1.2, '床搭毯覆盖约半床宽');
  assert(Math.abs(bedThrow.rotation.y) > 0.15, '床毯有轻微斜搭');
  const throwBody = bedThrow.getObjectByName('blanket-folded-cloth');
  const tp = throwBody.geometry.attributes.position, ti = throwBody.geometry.index;
  const throwLayer = tp.count / 2, inverse = bed.matrixWorld.clone().invert();
  sheetGap = Infinity; contactSamples = 0;
  const throwCheck = point => check(point.applyMatrix4(throwBody.matrixWorld).applyMatrix4(inverse), '床搭毯穿入被面');
  for (let i = throwLayer; i < tp.count; i++) throwCheck(new THREE.Vector3().fromBufferAttribute(tp, i));
  for (let i = 0; i < ti.count; i += 3) {
    const ids = [ti.getX(i), ti.getX(i + 1), ti.getX(i + 2)];
    if (ids.some(id => id < throwLayer)) continue;
    throwCheck(ids.reduce((sum, id) => sum.add(new THREE.Vector3().fromBufferAttribute(tp, id)),
      new THREE.Vector3()).multiplyScalar(1 / 3));
  }
  assert(contactSamples > 3500, '展宽斜搭的床毯检查实际支撑与连续三角面');
  const throwContact = { minimumGap: sheetGap, contactSamples };
  const turnover = bed.getObjectByName('basement-duvet-ivory-turnover');
  const vp = turnover.geometry.attributes.position, vi = turnover.geometry.index, vl = vp.count / 2;
  sheetGap = Infinity; contactSamples = 0;
  for (let i = vl; i < vp.count; i++) check(new THREE.Vector3().fromBufferAttribute(vp, i), '柔回折穿入被面');
  for (let i = 0; i < vi.count; i += 3) {
    const ids = [vi.getX(i), vi.getX(i + 1), vi.getX(i + 2)];
    if (ids.some(id => id < vl)) continue;
    check(ids.reduce((sum, id) => sum.add(new THREE.Vector3().fromBufferAttribute(vp, id)),
      new THREE.Vector3()).multiplyScalar(1 / 3), '柔回折连续面穿入被面');
  }
  assert(contactSamples > 4500, '已有回折上下层保留并覆盖真实被面');
  const turnoverContact = { minimumGap: sheetGap, contactSamples };
  // 阅读区已使用原导入家具；四种程序织物的差异仍由前述真实网格检查覆盖。
  for (const name of ['basement-reading-sofa', 'basement-lazy-chaise']) {
    const seat = root.getObjectByName(name);
    assert(seat?.userData.importedFurniture && seat.getObjectByName('imported-furniture-model'),
      `${name}保留实际导入模型`);
  }
  const expected = [['basement-bed-throw', 'herringbone']];
  for (const [name, finish] of expected) {
    const object = root.getObjectByName(name);
    const blanket = name === 'basement-bed-throw' ? object : object.getObjectByName('textile-blanket');
    assert.equal(blanket.userData.weaveFinish, finish, `${name}接入不同织物`);
  }
  const basket = root.getObjectByName('basement-blanket-basket');
  const roll = basket.getObjectByName('basement-basket-spare-blanket');
  assert(!roll.getObjectByName('blanket-folded-cloth'), '篮中备用毯是独立卷毯');
  const rollBody = roll.getObjectByName('rolled-blanket-continuous-six-turn-cloth');
  const rp = rollBody.geometry.attributes.position;
  let minimum = Infinity, maximum = -Infinity, minimumWallGap = Infinity;
  for (let i = 0; i < rp.count; i++) {
    const point = basket.worldToLocal(rollBody.localToWorld(new THREE.Vector3().fromBufferAttribute(rp, i)));
    const innerRadius = point.y < 0.035 ? 0.272 : point.y > 0.39 ? 0.308 :
      0.272 + (point.y - 0.035) / 0.355 * (0.308 - 0.272);
    minimumWallGap = Math.min(minimumWallGap, innerRadius - Math.hypot(point.x, point.z));
    minimum = Math.min(minimum, point.y); maximum = Math.max(maximum, point.y);
  }
  assert(Math.abs(minimum - 0.035) < 0.0001, '卷毯真实底面落在篮底');
  assert(minimumWallGap > 0.001, '卷毯全部顶点避开篮壁');
  assert(maximum > 0.395 && maximum < 0.46, '卷毯从篮口露出少量柔软布面');
  assert.equal(roll.children.length, 1, '卷毯单网格、无额外灯');
  console.log(JSON.stringify({ result: '床品真实褶形、四种织物及篮中卷毯通过', foldRange,
    hemDifference, sheetContact, throwContact, turnoverContact,
    roll: { minimum, maximum, minimumWallGap, vertices: rp.count } }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
