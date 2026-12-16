const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript');
const assert = require('node:assert/strict'), crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const roof = load('src/lib/scene/chalet.ts').createChalet().root.getObjectByName('chalet-roof-snow');
  const versions = [];
  for (const file of ['docs/exploration/fixtures/chalet-snow-deposition-v1.ts', 'src/lib/scene/exterior/ChaletSnowDepositionCandidate.ts']) {
    // 只在隔离执行中返回既有face元数据，不修改源文件、位移、法线或细分逻辑。
    const original = fs.readFileSync(file, 'utf8');
    const traced = original.replace('faces.push({ vertices, kind, side:', 'faces.push({ vertices, kind, sourceId: i / 3, side:')
      .replace('return { geometry, stats };', 'return { geometry, stats, debugFaces: faces };');
    assert.notEqual(traced, original);
    const exports = {};
    vm.runInNewContext(ts.transpileModule(traced, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
      { exports, Float32Array, require(name) { assert.equal(name, 'three'); return THREE; } }, { filename: file });
    const api = exports, result = api.createChaletSnowDepositionCandidate(roof.geometry);
    const mesh = new THREE.Mesh(result.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.position.set(5.6, -.04, -4.8); mesh.rotation.y = -.14; mesh.scale.setScalar(1.06); mesh.updateMatrixWorld(true);
    const heightAt = (kind, x, z) => {
      const y = kind === 'main' ? 4.72 - Math.abs(x) * 1.5 / 2.55
        : 2.87 - (z - 2.87) * .28 / 1.04 + .092 / Math.cos(Math.atan(.28 / 1.04));
      return y + api.chaletSnowDepositionLift(x, y, z);
    };
    const normalAt = (kind, point) => {
      const height = (x, z) => heightAt(kind, x, z);
      const e = .0005;
      return new THREE.Vector3(-(height(point.x + e, point.z) - height(point.x - e, point.z)) / (2 * e), 1,
        -(height(point.x, point.z + e) - height(point.x, point.z - e)) / (2 * e)).normalize();
    };
    const camera = new THREE.PerspectiveCamera(43, 1470 / 695, .1, 200), samples = [];
    for (const pose of [
      { id: 'roof-oblique', position: [11.3, 7.8, 3], target: [5.6, 3, -4.1], pixels: [[810, 402], [790, 412], [850, 412], [770, 401], [499, 405], [555, 430], [475, 405]] },
      { id: 'porch-side', position: [12, 3.4, .1], target: [5.6, 3, -3], pixels: [[806, 230], [780, 260], [900, 250], [820, 255], [780, 250]] },
    ]) {
      camera.position.set(...pose.position); camera.lookAt(...pose.target); camera.updateMatrixWorld(true);
      for (const pixel of pose.pixels) {
        const ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2(pixel[0] / 1470 * 2 - 1, 1 - pixel[1] / 695 * 2), camera);
        const hit = ray.intersectObject(mesh)[0]; assert(hit);
        const point = mesh.worldToLocal(hit.point.clone()), face = result.debugFaces[hit.faceIndex];
        assert(face.kind, '所查新折痕位置命中上雪面，不是未分类的内部封面');
        const positions = [0, 1, 2].map(i => new THREE.Vector3().fromBufferAttribute(result.geometry.attributes.position, hit.faceIndex * 3 + i));
        const bary = new THREE.Triangle(...positions).getBarycoord(point, new THREE.Vector3());
        const n = new THREE.Vector3();
        for (let i = 0; i < 3; i++) n.addScaledVector(new THREE.Vector3().fromBufferAttribute(result.geometry.attributes.normal, hit.faceIndex * 3 + i), bary.getComponent(i));
        n.normalize();
        const angle = n.angleTo(normalAt(face.kind, point)) * 180 / Math.PI;
        samples.push({ pose: pose.id, pixel, local: point.toArray(), kind: face.kind, sourceFace: face.sourceId,
          interpolationAngleDegrees: angle, heightErrorMeters: point.y - heightAt(face.kind, point.x, point.z), triangle: hit.faceIndex });
      }
    }
    let activeUndefinedFaces = 0, activeUndefinedNonVerticalFaces = 0;
    const patch = { main: { samples: 0, maxNormalErrorDegrees: 0 }, porch: { samples: 0, maxNormalErrorDegrees: 0 } };
    for (let faceId = 0; faceId < result.debugFaces.length; faceId++) {
      const face = result.debugFaces[faceId];
      if (!face.kind) {
        if (face.vertices.some(v => api.chaletSnowDepositionLift(v.point.x, v.point.y, v.point.z) > 1e-7)) {
          activeUndefinedFaces++;
          const p = face.vertices.map(v => v.point);
          const area = Math.abs((p[1].x - p[0].x) * (p[2].z - p[0].z) - (p[1].z - p[0].z) * (p[2].x - p[0].x));
          if (area > 1e-10) activeUndefinedNonVerticalFaces++;
        }
        continue;
      }
      for (const weights of [[1 / 3, 1 / 3, 1 / 3], [.6, .2, .2], [.2, .6, .2], [.2, .2, .6]]) {
        const point = new THREE.Vector3(), n = new THREE.Vector3();
        for (let i = 0; i < 3; i++) {
          point.addScaledVector(new THREE.Vector3().fromBufferAttribute(result.geometry.attributes.position, faceId * 3 + i), weights[i]);
          n.addScaledVector(new THREE.Vector3().fromBufferAttribute(result.geometry.attributes.normal, faceId * 3 + i), weights[i]);
        }
        const within = face.kind === 'main' ? Math.abs(point.x) >= 1.4 && Math.abs(point.x) <= 2.6 && point.z >= .6 && point.z <= 2.3
          : Math.abs(point.x) <= 2.1 && point.z >= 2.8 && point.z <= 3.486;
        if (!within) continue;
        const metrics = patch[face.kind]; metrics.samples++;
        metrics.maxNormalErrorDegrees = Math.max(metrics.maxNormalErrorDegrees, n.normalize().angleTo(normalAt(face.kind, point)) * 180 / Math.PI);
      }
    }
    versions.push({ file, sha256: sha(file), candidateTriangles: result.stats.candidateTriangles, samples, patch,
      activeUndefinedFaces, activeUndefinedNonVerticalFaces, maxLocatedNormalErrorDegrees: Math.max(...samples.map(sample => sample.interpolationAngleDegrees)),
      maxLocatedHeightErrorMeters: Math.max(...samples.map(sample => Math.abs(sample.heightErrorMeters))) });
    result.geometry.dispose(); mesh.material.dispose();
  }
  assert.equal(versions[0].sha256, '77d1a2382ea612e0a8e6c1d85102f4c5b975874a3f0914e83bc093318d0fe3fa');
  assert(versions[0].maxLocatedNormalErrorDegrees > 10, '固定v1负例必须保留原折痕定位的大插值偏差');
  assert(versions[1].maxLocatedNormalErrorDegrees < 5, 'v2相同镜位定位的normal插值偏差须低于5度');
  assert(versions[1].maxLocatedHeightErrorMeters < .012, 'v2实图定位点也须满足12mm高度误差');
  assert(versions[1].patch.main.maxNormalErrorDegrees < 5 && versions[1].patch.porch.maxNormalErrorDegrees < 5,
    'v2主屋保护过渡与门廊片内采样均须保持5度normal误差');
  assert.equal(versions[1].activeUndefinedNonVerticalFaces, 0, '未分类的活动面只能是竖向封面，不把未分类曲面混入上雪面');
  const report = { ok: true, versions,
    interpretation: '片内插值误差与曲率急变可同时存在于共享顶点normal完全连续的网格；v2简化并扩大C2过渡降低该偏差。定位采样不等于根因或视觉改善已完全证实。',
    scope: '同真实v3、相同世界变换和两镜位CPU射线；固定v1作负例，未操作浏览器，也未修改生产或v1证据。' };
  fs.writeFileSync('docs/exploration/chalet-snow-deposition-v2-interpolation-qa.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
