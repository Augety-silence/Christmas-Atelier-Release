const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const make = module => module.createEntryAccessories(new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial());
  const current = make(load('src/lib/scene/props/EntryAccessories.ts'));
  // 仅将真实模块中的新增褶曲公式还原为旧式；其余构壳/法线/路径/封边均走实际代码。
  // 在内存读入时注入，禁止依赖补充包、Git或备份整份生产源码。
  const modulePath = path.resolve('src/lib/scene/props/EntryAccessories.ts');
  const source = fs.readFileSync(modulePath, 'utf8');
  const modernFormula = /    const hanging=[^\n]*;\n    const relax=[^\n]*;\n    const amplitude=[^\n]*;\n    const phase=[^\n]*;\n    p\.z\+=[^\n]*;/g;
  assert.equal([...source.matchAll(modernFormula)].length, 1, '旧曲面注入必须精确命中唯一静态褶曲公式');
  const baselineSource = source.replace(modernFormula,
    '    p.z+=.010*Math.cos(s*Math.PI*3)+.008*Math.sin(t*17+s*2);');
  const baselineLoader = await createSceneLoader(), originalRead = fs.readFileSync;
  let original;
  try {
    fs.readFileSync = function (file, ...args) {
      return path.resolve(String(file)) === modulePath ? baselineSource : originalRead.call(this, file, ...args);
    };
    original = make(baselineLoader.load(modulePath));
  } finally { fs.readFileSync = originalRead; }
  const sheetCount = 19 * 81;
  const center = (position, row, column) => new THREE.Vector3().fromBufferAttribute(position, row * 19 + column)
    .add(new THREE.Vector3().fromBufferAttribute(position, sheetCount + row * 19 + column)).multiplyScalar(.5);
  // 从实际内外层中面取横向轮廓，度量原图三道等幅槽的高频分量。
  const foldedAmplitude = (position, row) => {
    let cosine = 0, sine = 0;
    for (let column = 0; column <= 18; column++) {
      const weight = column === 0 || column === 18 ? .5 : 1, angle = (column / 9 - 1) * Math.PI * 3;
      const z = center(position, row, column).z;
      cosine += weight * z * Math.cos(angle); sine += weight * z * Math.sin(angle);
    }
    return Math.hypot(cosine, sine) / 9;
  };
  function verifyRestshape(candidate, baseline) {
    const reports = [];
  for (const name of ['entry-pastel-scarf', 'entry-black-white-scarf']) {
    const item = candidate.getObjectByName(name), oldItem = baseline.getObjectByName(name);
    const body = item.getObjectByName('continuous-draped-wool-two-ends');
    const oldBody = oldItem.getObjectByName('continuous-draped-wool-two-ends');
    const p = body.geometry.attributes.position, oldP = oldBody.geometry.attributes.position;
    const n = body.geometry.attributes.normal, oldN = oldBody.geometry.attributes.normal;
    let supportedVertices = 0, maxDisplacement = 0;
    for (let sheet = 0; sheet < 2; sheet++) for (let row = 0; row <= 80; row++) for (let column = 0; column <= 18; column++) {
      const i = sheet * sheetCount + row * 19 + column;
      const moved = new THREE.Vector3().fromBufferAttribute(p, i).distanceTo(new THREE.Vector3().fromBufferAttribute(oldP, i));
      maxDisplacement = Math.max(maxDisplacement, moved);
      if (row >= 30 && row <= 50) {
        assert(moved < 1e-8, '上端挂持曲面保持原顶点');
        assert(new THREE.Vector3().fromBufferAttribute(n, i).distanceTo(new THREE.Vector3().fromBufferAttribute(oldN, i)) < 1e-7,
          '上端挂持法线保持原形，不以变形或遮挡掩盖支撑');
        supportedVertices++;
      }
    }
    const endAmplitude = [0, 80].map(row => foldedAmplitude(p, row));
    const oldEndAmplitude = [0, 80].map(row => foldedAmplitude(oldP, row));
    for (let end = 0; end < 2; end++) assert(endAmplitude[end] < oldEndAmplitude[end] * .75,
      '两条垂边末端的规则高频槽需至少减弱25%，不能整条维持等幅刻槽');
    assert(maxDisplacement > .004 && maxDisplacement < .020, '局部软化4至20mm，保持原垂落轮廓和净空');
    for (const side of [[0, 8, 16, 24], [56, 64, 72, 80]]) {
      const amplitudes = side.map(row => foldedAmplitude(p, row));
      assert(Math.max(...amplitudes) - Math.min(...amplitudes) > .002, '横向起伏沿各垂边缓慢改变，不能恒幅');
      for (let column = 0; column <= 18; column++) for (let row = side[0]; row < side.at(-1); row++) {
        const a = center(p, row, column), b = center(p, row + 1, column);
        assert(Math.abs(b.z - a.z) < .009, '相邻长度采样无突变或新折痕');
        assert(side[0] === 0 ? b.y > a.y : b.y < a.y, '垂边沿重力方向单调，无回折自交');
      }
    }
    let frontMinimumZ = Infinity, backMaximumZ = -Infinity;
    for (let column = 0; column <= 18; column++) {
      for (let row = 0; row <= 28; row++) frontMinimumZ = Math.min(frontMinimumZ, center(p, row, column).z);
      for (let row = 52; row <= 80; row++) backMaximumZ = Math.max(backMaximumZ, center(p, row, column).z);
    }
    assert(frontMinimumZ - backMaximumZ > .04, '两条垂边保持真实前后空气间隙，不以交叠软化刻槽');
    assert.deepEqual(body.geometry.index.array, oldBody.geometry.index.array, '闭壳拓扑不变');
    reports.push({ name, supportedVertices, maxDisplacement, endAmplitude, oldEndAmplitude,
      hangingEndsGap: frontMinimumZ - backMaximumZ });
  }
    return reports;
  }
  assert.throws(() => verifyRestshape(original, original), {
    code: 'ERR_ASSERTION', message: /两条垂边末端的规则高频槽需至少减弱25%/,
  }, '真实旧曲面负例必须被同一严格检查拒绝');
  const reports = verifyRestshape(current, original);
  console.log(JSON.stringify({ ok: true, baseline: '真实模块内存注入原静态褶曲公式', negativeControlRejected: true, reports }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
