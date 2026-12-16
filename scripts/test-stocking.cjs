const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
const THREE = require('three');

const exportsObject = {};
const code = ts.transpileModule(
  fs.readFileSync('src/lib/scene/props/ChristmasStocking.ts', 'utf8'),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
vm.runInNewContext(code, { exports: exportsObject, require });

function depthAt(body, x, y) {
  const ray = new THREE.Raycaster(
    new THREE.Vector3(x, y, 1),
    new THREE.Vector3(0, 0, -1),
  );
  const previousSide = body.material.side;
  body.material.side = THREE.DoubleSide;
  const hits = ray.intersectObject(body);
  body.material.side = previousSide;
  assert(hits.length >= 2, `袜体在 ${x},${y} 必须有圆弧前后表面`);
  return hits[0].point.z - hits[hits.length - 1].point.z;
}

const colors = new Set();
const ownedMaps = new Set();
for (const variant of ['burgundy', 'forest', 'sage']) {
  const root = exportsObject.createChristmasStocking(variant);
  root.updateMatrixWorld(true);
  const body = root.getObjectByName('stocking-soft-body');
  const cuff = root.getObjectByName('stocking-plush-rolled-cuff');
  const loop = root.getObjectByName('stocking-fabric-hanging-loop');
  assert(body && cuff && loop);
  colors.add(body.material.color.getHex());
  ownedMaps.add(body.material.map);
  assert(
    body.geometry.type === 'BufferGeometry',
    '连续程序曲面，不能再用挤出板',
  );
  assert(depthAt(body, 0, -0.2) > 0.105, '小腿织物真实膨起');
  assert(depthAt(body, 0.21, -0.468) > 0.09, '脚背与脚掌均有厚度');
  const toeDepth = depthAt(body, 0.306, -0.467);
  assert(toeDepth > 0.025 && toeDepth < 0.065, '脚尖以圆顶平滑收拢');
  assert(depthAt(body, -0.043, -0.41) > 0.05, '后跟有圆弧鼓起');

  const opening = new THREE.Raycaster(
    new THREE.Vector3(0, 0.04, 0),
    new THREE.Vector3(0, -1, 0),
  );
  const centerHit = opening.intersectObject(root, true)[0];
  assert(centerHit && centerHit.object.name === 'stocking-open-inner-lining');
  assert(centerHit.point.y < -0.135, '中央袜口必须真实敞开，可看进深内衬');
  const rim = new THREE.Raycaster(
    new THREE.Vector3(0.092, 0.04, 0),
    new THREE.Vector3(0, -1, 0),
  );
  assert(rim.intersectObject(cuff)[0].point.y > -0.002, '奶油翻边有厚软上缘');
  const cuffNormal = cuff.geometry.attributes.normal;
  assert(cuffNormal.getX(0) > 0.9, '翻口外表面法线朝外');
  assert(cuffNormal.getX(12 * 65) < -0.9, '翻口内壁法线朝袜口内部');

  const normals = body.geometry.attributes.normal;
  const positions = body.geometry.attributes.position;
  const uvs = body.geometry.attributes.uv;
  let previousCenter;
  let hasCurvedHeel = false;
  let hasRoundToe = false;
  for (let i = 0; i < positions.count; i++) {
    const n = new THREE.Vector3().fromBufferAttribute(normals, i);
    assert(
      Number.isFinite(n.length()) && Math.abs(n.length() - 1) < 0.001,
      '平滑有效单位法线',
    );
    if (positions.getX(i) > 0.307 && n.x > 0.8) hasRoundToe = true;
    if (
      positions.getX(i) < -0.025 &&
      positions.getY(i) < -0.42 &&
      Math.abs(n.y) > 0.4
    )
      hasCurvedHeel = true;
  }
  assert(hasCurvedHeel && hasRoundToe, '脚跟和脚尖有朝向渐变的弧面');
  // Duplicate UV vertices must share normals at the longitudinal seam.
  for (let i = 0; i < 88; i++) {
    const first = new THREE.Vector3().fromBufferAttribute(normals, i * 57);
    const last = new THREE.Vector3().fromBufferAttribute(normals, i * 57 + 56);
    assert(first.distanceTo(last) < 0.00001, '织物UV接缝不产生硬阴影');
    const front = new THREE.Vector3().fromBufferAttribute(normals, i * 57 + 14);
    if (previousCenter && uvs.getY(i * 57) < 0.84) {
      assert(previousCenter.angleTo(front) < 0.32, '踝部平滑过渡，无硬折角');
    }
    previousCenter = front;
  }

  const bounds = new THREE.Box3().setFromObject(root);
  assert(bounds.min.y > -0.56 && bounds.min.y < -0.53);
  assert(bounds.max.x > 0.3 && bounds.max.x < 0.34);
  assert(bounds.max.y < 0.085 && bounds.max.y > 0.075);
  const loopBounds = new THREE.Box3().setFromObject(loop);
  assert(
    loopBounds.min.y < -0.015 && loopBounds.max.y > 0.075,
    '挂环两尾接入翻口，顶端可连接壁炉台',
  );
  assert(loopBounds.max.z < 0.01, '挂环在后侧，保持正面刺绣清晰');

  const map = body.material.map;
  assert(map.isDataTexture && map.repeat.x >= 8 && map.repeat.y >= 10);
  const gray = Array.from(map.image.data).filter((_, i) => i % 4 === 0);
  assert(Math.max(...gray) - Math.min(...gray) > 45, '针织V线有足够高低纱纹');
  assert(body.material.bumpMap === map && body.material.bumpScale > 0);
  assert(
    root.getObjectByName('stocking-embroidered-snowflakes').geometry.attributes
      .position.count > 500,
  );
  assert(root.getObjectByName('stocking-side-tailored-seams'));
  assert(root.getObjectByName('stocking-fleece-tufts').isInstancedMesh);
  assert(root.getObjectByName('stocking-small-gold-stitches').isInstancedMesh);
  let calls = 0;
  let triangles = 0;
  root.traverse(object => {
    if (!object.isMesh) return;
    calls++;
    triangles +=
      (object.geometry.index
        ? object.geometry.index.count / 3
        : object.geometry.attributes.position.count / 3) *
      (object.isInstancedMesh ? object.count : 1);
  });
  assert(calls <= 10 && triangles < 32000, '绒毛和细金饰合批控制预算');
  console.log(
    `${variant}: ${calls} draws, ${triangles} triangles; bounds ${bounds.min.toArray().map(n => n.toFixed(5))} → ${bounds.max.toArray().map(n => n.toFixed(5))}`,
  );
}
assert(colors.size === 3, '酒红、森林绿、鼠尾草绿有独立色调');
assert(ownedMaps.size === 3, '实例拥有独立纹理，卸载时互不影响');
console.log(
  '柔软曲袜厚度、圆跟圆趾、深袜口、平滑法线、织纹刺绣、连接挂环与合批预算验证通过',
);
