const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const fixturePath = 'docs/exploration/fixtures/chalet-joined-snow-304.json';
const fixtureSha256 = '039b2e86c210da83df8baf1fabf550b3f5778436069b1b8da980d6ca41a9c6bb';
const attributeHashes = {
  position: '4137eb56011fbfb532552f2e240e84f39b561624ba75303879bd3c6da6d32433',
  normal: '7f2f7a3023153b6163f1a847ae59aba176953481a06ebf8f431f41cb580466bc',
};
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

/** 固定旧304tri并集；测试候选不依赖生产构造器当前采用哪个版本。 */
function createChaletSnowBaselineFixture(THREE) {
  const bytes = fs.readFileSync(path.resolve(__dirname, '..', fixturePath));
  assert.equal(digest(bytes), fixtureSha256, '原304并集fixture必须保持固定指纹');
  const fixture = JSON.parse(bytes);
  const geometry = new THREE.BufferGeometryLoader().parse(fixture.geometry);
  // JSON数值会把-0变成0；按保存字节还原，保持原normal哈希。
  for (const [name, encoded] of Object.entries(fixture.attributeBytes)) {
    const bytes = Uint8Array.from(Buffer.from(encoded, 'base64'));
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(bytes.buffer), 3));
  }
  assert.equal(geometry.index, null);
  assert.equal(geometry.attributes.position.count / 3, 304);
  assert.deepEqual(Object.keys(geometry.attributes), ['position', 'normal']);
  for (const [name, expected] of Object.entries(attributeHashes)) {
    const array = geometry.attributes[name].array;
    assert.equal(digest(Buffer.from(array.buffer, array.byteOffset, array.byteLength)), expected,
      '原304并集Float32属性必须逐字节相同');
  }
  assert.equal(geometry.userData.chaletSnowRimCandidate, undefined);
  assert.equal(geometry.userData.chaletSnowVolumeCandidate, undefined);
  return geometry;
}

/** 仅测试内交换geometry；既有材质与场景结构继续使用真实生产模型。 */
function installChaletSnowBaselineFixture(mesh, THREE) {
  assert(mesh.userData.joinedPorchRoof, 'fixture只能用于真实主屋门廊并集mesh');
  const productionGeometry = mesh.geometry;
  const geometry = createChaletSnowBaselineFixture(THREE);
  if ((productionGeometry.index?.count ?? productionGeometry.attributes.position.count) / 3 === 304) {
    for (const [name, expected] of Object.entries(attributeHashes)) {
      const array = productionGeometry.attributes[name].array;
      assert.equal(digest(Buffer.from(array.buffer, array.byteOffset, array.byteLength)), expected,
        '生产仍为304tri时必须与保存基线逐字节一致');
    }
  }
  mesh.geometry = geometry;
  let restored = false;
  return { geometry, productionGeometry, restore() {
    if (restored) return;
    assert.equal(mesh.geometry, geometry, '基线恢复前应归还自有fixture geometry');
    mesh.geometry = productionGeometry;
    geometry.dispose();
    restored = true;
  } };
}

module.exports = { createChaletSnowBaselineFixture, installChaletSnowBaselineFixture,
  fixtureInfo: { path: fixturePath, sha256: fixtureSha256, triangles: 304, attributeHashes } };
