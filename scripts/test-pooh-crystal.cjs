const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const sculpt = require('../src/assets/keepsakes/pooh/sculpt.json');
  const hashes = {
  "poohHead": "560a5c5d40111086acfc5bd1c858da1b0d127214d079974f3ce5483e9646df08",
  "poohBody": "84e0e726310887ae372936a274793c90ef4d36bccf9e47de2c7a823b52e84304",
  "poohShirt": "588a203c6933ab5ba4452bade19eeeab8ade4093c75f820a72e6996c1d59e3ec",
  "piglet": "078a2f99e142f98d3a405cd9daf6af136a9cfa28ca196171bceb0cacd8f1a575",
  "poohNose": "f8461339f81cc225960723141c1ab9d1b3f1a11b317725aa029fd7bc2fd54917"
};
  function decode(encoded, stride) {
    const bytes = Buffer.from(encoded, 'base64');
    const result = [];
    const previous = Array(stride).fill(0);
    for (let cursor = 0; cursor < bytes.length; ) {
      let encoded = 0;
      let multiplier = 1;
      let value;
      do {
        value = bytes[cursor++];
        encoded += (value % 128) * multiplier;
        multiplier *= 128;
      } while (value >= 128);
      const delta = encoded % 2 ? -(encoded + 1) / 2 : encoded / 2;
      const channel = result.length % stride;
      previous[channel] += delta;
      result.push(previous[channel]);
    }
    return result;
  }
  const crypto = require('node:crypto');
  const fingerprint = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
  // 用户认可的1.0.3基线：本次仅改头部短吻和贴合鼻口，不改变其它成品数据。
  for (const [name, hash] of Object.entries({
    poohBody: 'f12bc686c22b34d8e344b5a8aae283f2c0bf9597f3e9a558de9bcf3fcf1a74ca',
    poohShirt: '5b2c5ae290395edbeafaf397d3cfa1e76ae69414045f071e38234c5d450664bb',
    piglet: '829b263444c614ae54c1403bf265924a55260791ff57e54ba27db3f6869fd2e3',
  })) assert.equal(fingerprint(sculpt.parts[name]), hash, `${name} 压缩网格字节保持1.0.3原样`);
  assert.equal(fingerprint(sculpt.shirtFeatures), 'a53b7e28b32397d82748b6e1c935dcf0c7c331996cf3452f95a6e8c404f77177',
    '衣领、下摆和袖口特征数据保持1.0.3全等');
  assert.equal(fingerprint(sculpt.pigletFeatures), '85c7c27ee9fa1b0daa38dd145697766cd3a65573741e7d0fbf3de1a5345b75bc',
    '小猪头身、脸耳与姿态特征数据保持1.0.3全等');
  assert.equal(fingerprint(sculpt.poohFeatures.eyes), '4746484c1ee4af209575085ddfacb085d2803303001881f9ebfa93be40c7e656',
    '维尼眼睛采样保持1.0.3全等');
  assert.equal(fingerprint(sculpt.poohFeatures.brows), 'd02ef959569410bf71abce25dfce87b5198e0ff2973ab2d0d33021f3ef3b5003',
    '维尼眉毛采样保持1.0.3全等');
  const decodedParts = {};
  for (const [name, packed] of Object.entries(sculpt.parts)) {
    const geometry = {
      position: decode(packed.position, 3),
      normal: decode(packed.normal, 3),
      index: decode(packed.index, 1),
    };
    decodedParts[name] = geometry;
    assert.equal(geometry.position.length, packed.vertexCount * 3);
    assert.equal(geometry.normal.length, packed.vertexCount * 3);
    for (let vertex = 0; vertex < packed.vertexCount; vertex++) {
      const length = Math.hypot(...geometry.normal.slice(vertex * 3, vertex * 3 + 3)) / 10000;
      assert(length > 0.99 && length < 1.01, '预生成平滑法线有效且归一化');
    }
    assert.equal(geometry.index.length, packed.indexCount);
    assert.equal(
      crypto
        .createHash('sha256')
        .update(JSON.stringify(geometry))
        .digest('hex'),
      hashes[name],
      `${name} 压缩后应逐个整数还原原始网格`,
    );
    assert(Math.max(...geometry.index) < 65536, '索引适合无损 16 位存储');
    const edges = new Map();
    const neighbours = new Map();
    for (let i = 0; i < geometry.index.length; i += 3) {
      const ids = geometry.index.slice(i, i + 3);
      const points = ids.map(n => geometry.position.slice(n * 3, n * 3 + 3));
      const a = points[1].map((n, j) => n - points[0][j]);
      const b = points[2].map((n, j) => n - points[0][j]);
      const area = Math.hypot(
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      );
      assert(area > 0, `${name} 不能出现退化面`);
      for (let j = 0; j < 3; j++) {
        const from = ids[j];
        const to = ids[(j + 1) % 3];
        const edge = [from, to].sort((a, b) => a - b).join(':');
        edges.set(edge, (edges.get(edge) || 0) + 1);
        for (const [a, b] of [
          [from, to],
          [to, from],
        ]) {
          if (!neighbours.has(a)) neighbours.set(a, new Set());
          neighbours.get(a).add(b);
        }
      }
    }
    assert(
      [...edges.values()].every(n => n === 2),
      `${name} 应为闭合曲面`,
    );
    const visited = new Set();
    const stack = [neighbours.keys().next().value];
    while (stack.length) {
      const v = stack.pop();
      if (visited.has(v)) continue;
      visited.add(v);
      for (const n of neighbours.get(v)) if (!visited.has(n)) stack.push(n);
    }
    assert.equal(
      visited.size,
      neighbours.size,
      `${name} 应为连续雕塑而非分离零件`,
    );
  }

  const root = load(
    'src/lib/scene/props/PoohCrystalGlobe.ts',
  ).createPoohCrystalGlobe();
  // 验证浏览器实际解码、索引展开和合并后的缓冲也逐值保持原样。
  for (const [meshName, parts] of [
    ['pooh-golden-sculpture', ['poohBody', 'poohHead']],
    ['pooh-red-shirt-and-collar', ['poohShirt']],
    ['piglet-pink-sculpture', ['piglet']],
    ['pooh-face-eyes-brows-and-smile', ['poohNose']],
  ]) {
    const geometry = root.getObjectByName(meshName).geometry;
    let offset = 0;
    for (const name of parts) {
      const source = decodedParts[name];
      for (const [attribute, scale] of [
        ['position', sculpt.positionScale],
        ['normal', 10000],
      ]) {
        const actual = geometry.attributes[attribute].array;
        for (let i = 0; i < source.index.length; i++) {
          for (let axis = 0; axis < 3; axis++) {
            assert.equal(
              actual[(offset + i) * 3 + axis],
              Math.fround(
                source[attribute][source.index[i] * 3 + axis] / scale,
              ),
              `${name} 的实际 ${attribute} 缓冲应无损还原`,
            );
          }
        }
      }
      offset += source.index.length;
    }
  }
  const headData = decodedParts.poohHead;
  const upperHead = [];
  for (let index = 0; index < headData.position.length; index += 3)
    if (headData.position[index + 1] >= 1665000)
      upperHead.push([...headData.position.slice(index, index + 3), ...headData.normal.slice(index, index + 3)]);
  upperHead.sort((a, b) => { for (let axis = 0; axis < 6; axis++) if (a[axis] !== b[axis]) return a[axis] - b[axis]; return 0; });
  assert.equal(upperHead.length, 3562, '眼线上方头顶与双耳顶点数量保持1.0.3原样');
  assert.equal(fingerprint(upperHead), '9531401ed003676a4d94cb826f65d84064b62c5525706463d2d64d855a5806d5',
    '眼线上方头顶与双耳的实际位置、法线逐整数全等');
  const headGeometry = new THREE.BufferGeometry();
  headGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      headData.position.map(n => n / sculpt.positionScale),
      3,
    ),
  );
  headGeometry.setIndex(headData.index);
  const headMesh = new THREE.Mesh(headGeometry, new THREE.MeshBasicMaterial());
  function front(x, y) {
    const ray = new THREE.Raycaster(
      new THREE.Vector3(x, y, 1),
      new THREE.Vector3(0, 0, -1),
    );
    return ray.intersectObject(headMesh)[0]?.point.z;
  }
  const noseAdvance = front(sculpt.anatomy.poohHeadAxis, sculpt.anatomy.poohNoseY) -
    front(sculpt.anatomy.poohHeadAxis, sculpt.anatomy.poohEyeY);
  assert(noseAdvance > 0.010 && noseAdvance < 0.014, '短吻较眼线前凸10–14mm，保持立体而不过长');
  const headFront = Math.max(...headData.position.filter((_, index) => index % 3 === 2)) / sculpt.positionScale;
  assert(headFront > 0.035 && headFront < 0.037, '局部短吻前端保持35–37mm范围，避免回到旧长吻');
  for (const [x, y, z] of sculpt.poohFeatures.smile) {
    const gap = z - front(x, y);
    assert(gap > 0.0001 && gap < 0.001, '笑线从最终短吻曲面重新采样，不能沿用旧前凸位置');
  }
  let symmetrySamples = 0;
  for (const y of [0.145, 0.15, 0.16, 0.17, 0.18, 0.185]) {
    let previous = Infinity;
    for (const offset of [0, 0.005, 0.01, 0.015, 0.02, 0.025]) {
      const left = front(sculpt.anatomy.poohHeadAxis - offset, y);
      const right = front(sculpt.anatomy.poohHeadAxis + offset, y);
      if (left === undefined || right === undefined) continue;
      assert(
        Math.abs(left - right) < 0.00006,
        '维尼额头、脸颊与鼻吻左右差异应小于0.06mm',
      );
      assert(
        right <= previous + 0.00004,
        '从鼻吻到两侧脸颊应平滑收退，不能出现侧面凸瘤',
      );
      previous = right;
      symmetrySamples++;
    }
  }
  assert(symmetrySamples >= 24, '覆盖额头、脸颊、鼻吻的真实正面曲面');
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root, true);
  assert.deepEqual(root.scale.toArray(), [1, 1, 1], '保持球体和底座的原始比例');
  const partMeshes = Object.fromEntries(
    Object.entries(decodedParts).map(([name, data]) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
          data.position.map(n => n / sculpt.positionScale),
          3,
        ),
      );
      geometry.setIndex(data.index);
      return [name, new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())];
    }),
  );
  const nosePosition = partMeshes.poohNose.geometry.attributes.position;
  const bodyBounds = new THREE.Box3().setFromObject(partMeshes.poohBody, true);
  const actualHeadBounds = new THREE.Box3().setFromObject(partMeshes.poohHead, true);
  const headHeight = actualHeadBounds.getSize(new THREE.Vector3()).y;
  const bodyHeight = bodyBounds.getSize(new THREE.Vector3()).y;
  assert(headHeight / bodyHeight < 0.9, '头部实际高度小于肩胸、胖腹与坐腿的整体高度');
  const silhouetteWidth = y => {
    const positions = partMeshes.poohHead.geometry.getAttribute('position');
    const xs = [];
    for (let index = 0; index < positions.count; index++)
      if (Math.abs(positions.getY(index) - y) < 0.0012) xs.push(positions.getX(index));
    assert(xs.length, '采样覆盖实际长圆头轮廓');
    return Math.max(...xs) - Math.min(...xs);
  };
  assert(
    silhouetteWidth(0.166) > silhouetteWidth(0.154) * 0.94,
    '眼线位置不收腰，下颊不再外鼓成葫芦形',
  );
  const frontOf = (mesh, x, y) => new THREE.Raycaster(
    new THREE.Vector3(x, y, 1), new THREE.Vector3(0, 0, -1),
  ).intersectObject(mesh)[0]?.point.z;
  const shirtChest = frontOf(partMeshes.poohShirt, sculpt.anatomy.poohHeadAxis, 0.128);
  const shirtNeck = frontOf(partMeshes.poohShirt, sculpt.anatomy.poohHeadAxis, 0.142);
  assert(shirtChest > 0.015, '短红衫有真实前胸衣面');
  assert(shirtNeck === undefined || shirtNeck < 0.004, '浅V领真实打开，颈前不再被厚红围圈封住');
  // 单看衣身曲面无法发现它被胖腹遮住，须用实际合并人物做可见性检查。
  for (const y of [0.116, 0.120, 0.124]) {
    const hits = new THREE.Raycaster(new THREE.Vector3(sculpt.anatomy.poohHeadAxis, y, 1),
      new THREE.Vector3(0, 0, -1)).intersectObject(root.getObjectByName('pooh-hugging-piglet'), true);
    assert.equal(hits[0]?.object.name, 'pooh-red-shirt-and-collar', '前胸衣片实际露在胖腹皮肤外');
  }
  for (const y of [0.130, 0.132]) {
    const hits = new THREE.Raycaster(new THREE.Vector3(sculpt.anatomy.poohHeadAxis, y, 1),
      new THREE.Vector3(0, 0, -1)).intersectObject(root.getObjectByName('pooh-hugging-piglet'), true);
    assert.equal(hits[0]?.object.name, 'pooh-golden-sculpture', '真V领在下巴下方可见金色胸口');
  }
  for (const side of [-1, 1]) {
    const x = sculpt.anatomy.poohHeadAxis + side * 0.018;
    assert(frontOf(partMeshes.poohShirt, x, 0.137) > 0.008, '深V领两侧保留独立肩胸衣面');
    const hits = new THREE.Raycaster(new THREE.Vector3(x, 0.137, 1),
      new THREE.Vector3(0, 0, -1)).intersectObject(root.getObjectByName('pooh-hugging-piglet'), true);
    assert.equal(hits[0]?.object.name, 'pooh-red-shirt-and-collar', '深V领两侧衣片在实际人物中可见');
  }
  const centreFoot = frontOf(partMeshes.poohBody, -0.025, 0.075);
  const feet = [-0.049, 0.001].map(x => frontOf(partMeshes.poohBody, x, 0.075));
  assert(feet.every(z => z > centreFoot + 0.010), '外展两脚向前伸出，腿间有可辨的坐姿轮廓');
  assert(frontOf(partMeshes.poohBody, -0.025, 0.091) < 0.038, '胖腹前方没有横穿整腹的长管手臂');
  const smileXs = sculpt.poohFeatures.smile.map(point => point[0]);
  assert(Math.max(...smileXs) - Math.min(...smileXs) < 0.021, '微笑限制在局部突吻，未横贯整片下巴');
  let embeddedNoseVertices = 0;
  let exposedNoseVertices = 0;
  let embeddedNoseRim = 0;
  let noseMinGap = Infinity;
  let noseMaxGap = -Infinity;
  for (let i = 0; i < nosePosition.count; i++) {
    const x = nosePosition.getX(i);
    const y = nosePosition.getY(i);
    const z = nosePosition.getZ(i);
    const faceRay = new THREE.Raycaster(
      new THREE.Vector3(x, y, 1),
      new THREE.Vector3(0, 0, -1),
    );
    const surface = faceRay.intersectObject(partMeshes.poohHead)[0];
    assert(surface, '每个鼻部顶点下面都有实际吻部曲面');
    const gap = z - surface.point.z;
    noseMinGap = Math.min(noseMinGap, gap);
    noseMaxGap = Math.max(noseMaxGap, gap);
    if (gap < 0) embeddedNoseVertices++;
    else exposedNoseVertices++;
    const ny = (y - sculpt.anatomy.poohNoseY) / 0.003;
    const nx = (x - sculpt.anatomy.poohHeadAxis) / (0.0045 * (0.85 + 0.15 * ny));
    if (nx * nx + ny * ny > 0.9999) {
      assert(
        gap < -0.00075 && gap > -0.00085,
        '鼻部周缘埋入实际吻部约0.8mm，侧面不能有间隙',
      );
      embeddedNoseRim++;
    }
  }
  assert(
    embeddedNoseVertices > nosePosition.count / 2 && exposedNoseVertices > 40,
    '鼻背与皮肤重叠，前方仍保留可辨识鼻尖',
  );
  assert(embeddedNoseRim >= 20, '覆盖整圈鼻部嵌合边缘');
  assert(
    noseMinGap < -0.0031 && noseMaxGap > 0.0015 && noseMaxGap < 0.0017,
    '鼻背稳固嵌入局部突吻，鼻尖保留约1.6mm圆润浮雕',
  );
  const headBounds = new THREE.Box3().setFromObject(partMeshes.poohHead, true);
  const pigBounds = new THREE.Box3().setFromObject(partMeshes.piglet, true);
  assert(
    headBounds.min.z < -0.028 &&
      headBounds.max.z - headBounds.min.z > 0.064 &&
      headBounds.max.z - headBounds.min.z < 0.08,
    '维尼保留圆后脑和短凸吻，侧面头部深度受控',
  );
  assert(
    pigBounds.max.z - pigBounds.min.z > 0.035 &&
      pigBounds.max.z - pigBounds.min.z < 0.07,
    '小猪后脑保留真实厚度，短吻与修长身形比例受控',
  );
  const characterGroup = new THREE.Group();
  characterGroup.add(
    root.getObjectByName('pooh-hugging-piglet').clone(true),
    root.getObjectByName('piglet-in-pooh-embrace').clone(true),
  );
  // 用户参考的耳片应宽而外展，头颅左右连续，不能退回窄竖兔耳。
  const pigPositions = partMeshes.piglet.geometry.getAttribute('position');
  const earXs = [];
  for (let vertex = 0; vertex < pigPositions.count; vertex++)
    if (pigPositions.getY(vertex) > 0.153) earXs.push(pigPositions.getX(vertex));
  assert(Math.max(...earXs) - Math.min(...earXs) > 0.037, '两片叶耳向外展开并保留可见宽度');
  // 环抱的手掌分别位于小猪下方和外侧，沿手臂路径有连续承托体积。
  for (const guide of sculpt.anatomy.armGuides) {    for (let segment = 1; segment < guide.length; segment++) {
      const start = new THREE.Vector3(...guide[segment - 1]);
      const end = new THREE.Vector3(...guide[segment]);
      for (let sample = 0; sample <= 4; sample++) {
        const center = start.clone().lerp(end, sample / 4);
        const front = new THREE.Raycaster(
          center.clone().add(new THREE.Vector3(0, 0, 0.2)),
          new THREE.Vector3(0, 0, -1),
        ).intersectObject(partMeshes.poohBody)[0];
        const back = new THREE.Raycaster(
          center.clone().add(new THREE.Vector3(0, 0, -0.2)),
          new THREE.Vector3(0, 0, 1),
        ).intersectObject(partMeshes.poohBody)[0];
        assert(front && back, '维尼肩、肘、腕和掌心之间保留完整截面');
        assert(front.point.z > center.z && back.point.z < center.z, '手臂路径在连续雕塑内部');
      }
    }
  }
  // 肩根、袖中及袖口前分别从外侧三个方向射线，检出实际红衣落在黄皮肤里的斑块。
  const shoulderAudit = [];
  for (const [arm, guide] of sculpt.anatomy.armGuides.entries()) {
    const start = new THREE.Vector3(...guide[0]), elbow = new THREE.Vector3(...guide[1]);
    const axis = elbow.clone().sub(start).normalize();
    const u = axis.clone().cross(new THREE.Vector3(0, 0, 1)).normalize();
    const v = axis.clone().cross(u).normalize();
    for (const fraction of [0.15, 0.35, 0.50]) {
      const center = start.clone().lerp(elbow, fraction);
      for (const offset of [-Math.PI / 4, 0, Math.PI / 4]) {
        const angle = (arm === 0 ? 0 : Math.PI) + offset;
        const normal = u.clone().multiplyScalar(Math.cos(angle)).addScaledVector(v, Math.sin(angle));
        const ray = new THREE.Raycaster(center.clone().addScaledVector(normal, 0.05), normal.clone().negate());
        const skin = ray.intersectObject(partMeshes.poohBody)[0];
        const cloth = ray.intersectObject(partMeshes.poohShirt)[0];
        assert(skin && cloth, '实际肩根与短袖中段必须有完整皮肤及衣料曲面');
        const clearance = skin.distance - cloth.distance;
        assert(clearance > 0.00035, '短袖在肩根和上臂外侧连续包住皮肤，不能有黄斑或碎裂共面边');
        shoulderAudit.push({ arm, fraction, angle, clearance });
      }
    }
  }
  const tunic = root.getObjectByName('piglet-striped-pink-tunic');
  const tunicColor = tunic.geometry.getAttribute('color');
  const tunicPalette = new Set();
  for (let index = 0; index < tunicColor.count; index++)
    tunicPalette.add(Math.round(tunicColor.getX(index) * 1000));
  assert(tunicPalette.size > 4, '小猪衣面拥有平滑染色条纹');
  const pigletGroup = root.getObjectByName('piglet-in-pooh-embrace');
  assert(
    pigletGroup.rotation.z > 0.24 && pigletGroup.rotation.z < 0.26,
    '小猪向维尼侧倾约14度，保持自然头身倚靠姿态',
  );
  let foot = new THREE.Vector3(0, Infinity, 0);
  pigletGroup.traverse(object => {
    if (!object.isMesh) return;
    const positions = object.geometry.getAttribute('position');
    for (let index = 0; index < positions.count; index++) {
      const point = new THREE.Vector3().fromBufferAttribute(positions, index);
      object.localToWorld(point);
      if (point.y < foot.y) foot = point;
    }
  });
  const platform = new THREE.Raycaster(
    new THREE.Vector3(foot.x, 0.2, foot.z),
    new THREE.Vector3(0, -1, 0),
  ).intersectObject(root.getObjectByName('pooh-continuous-honey-drips-and-crown'))
    .find(hit => hit.point.y < 0.1);
  assert(platform, '小猪脚下有蜜色底台实体');
  assert(
    Math.abs(foot.y - platform.point.y) < 0.002,
    '小猪倾靠后脚底与底台贴合，不悬空或深入底台',
  );
  const angleAudit = [];
  for (let step = 0; step < 8; step++) {
    const angle = (step * Math.PI) / 4;
    const direction = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle));
    const sections = {};
    for (const [label, meshName, center, minimum] of [
      ['poohSkull', 'poohHead', [-0.025, 0.166, -0.003], 0.045],
      ['poohNeck', 'poohHead', [-0.025, 0.139, -0.006], 0.024],
      ['pigletSkull', 'piglet', [0.021, 0.132, 0.026], 0.025],
      ['pigletNeck', 'piglet', [0.021, 0.115, 0.026], 0.012],
      ['pigletTorso', 'piglet', [0.021, 0.094, 0.030], 0.020],
    ]) {
      const c = new THREE.Vector3(...center);
      const positive = new THREE.Raycaster(
        c.clone().addScaledVector(direction, 0.5),
        direction.clone().negate(),
      ).intersectObject(partMeshes[meshName])[0];
      const negative = new THREE.Raycaster(
        c.clone().addScaledVector(direction, -0.5),
        direction.clone(),
      ).intersectObject(partMeshes[meshName])[0];
      assert(positive && negative, `${label} 在${step * 45}度均为连续实体`);
      const thickness = positive.point.distanceTo(negative.point);
      assert(thickness > minimum, `${label} 在${step * 45}度应有自然体积`);
      sections[label] = thickness;
    }
    characterGroup.rotation.y = angle;
    characterGroup.updateMatrixWorld(true);
    const size = new THREE.Box3()
      .setFromObject(characterGroup, true)
      .getSize(new THREE.Vector3());
    // 原95mm侧宽来自已撤销的厚头、长吻与横腹长臂，不能要求新参考造型增肥。
    // 当前稳定侧宽91.54mm、最窄斜后角86.63mm；截面与头身比例另行严格检查。
    assert(size.x > 0.085, '任意观察角度都保留人物轮廓体积');
    if (step === 2 || step === 6) assert(size.x > 0.090, '正侧面人物仍有完整头颊与圆腹体积');
    angleAudit.push({ angle: step * 45, projectedWidth: size.x, sections });
  }

  assert(Math.abs(bounds.min.y) < 1e-7, '底座应直接落在层板上');
  assert(bounds.max.y < 0.32 && bounds.max.y > 0.28, '高度符合展柜层间净空');
  assert(
    bounds.max.x - bounds.min.x < 0.23 && bounds.max.z - bounds.min.z < 0.23,
  );
  for (const name of [
    'pooh-hugging-piglet',
    'piglet-in-pooh-embrace',
    'honey-crown-little-bee',
    'pooh-continuous-honey-drips-and-crown',
    'pooh-single-glass-shell',
    'pooh-globe-iridescent-glitter',
  ]) {
    assert(root.getObjectByName(name), `${name} 应接入实际模型`);
  }
  let draws = 0;
  let triangles = 0;
  let glass = 0;
  root.traverse(object => {
    assert(!object.isLight, '模型借用柜内现有灯光');
    if (object.isPoints) draws++;
    if (!object.isMesh) return;
    draws++;
    const p = object.geometry.attributes.position;
    const n = object.geometry.attributes.normal;
    for (const attr of [p, n])
      for (let i = 0; i < attr.array.length; i++)
        assert(
          Number.isFinite(attr.array[i]),
          `${object.name} 的曲面顶点和法线应有效`,
        );
    triangles += (object.geometry.index?.count ?? p.count) / 3;
    assert(!object.material.transmission, '无需额外透射渲染');
    if (object.material.transparent) {
      glass++;
      assert.equal(object.material.depthWrite, false);
      assert.equal(object.material.side, THREE.FrontSide);
      assert.equal(object.renderOrder, 4);
    }
  });
  assert.equal(glass, 1, '玻璃保持单层，避免排序问题');
  assert(triangles < 130000 && draws <= 12, '完整细节仍符合浏览器模型预算');
  const point = new THREE.Vector3();
  let characterMaxRadius = 0;
  for (const name of ['pooh-hugging-piglet', 'piglet-in-pooh-embrace']) {
    root.getObjectByName(name).traverse(object => {
      if (!object.isMesh) return;
      const p = object.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        point.fromBufferAttribute(p, i);
        object.localToWorld(point);
        const radius = Math.hypot(point.x, point.y - root.userData.glassCenterY, point.z);
        characterMaxRadius = Math.max(characterMaxRadius, radius);
        assert(
          radius < root.userData.glassRadius - 0.0002,
          `${name} 不得穿过玻璃球`,
        );
      }
    });
  }
  const honey = root.getObjectByName('pooh-continuous-honey-drips-and-crown');
  const edgeCounts = new Map();
  const honeyPosition = honey.geometry.attributes.position;
  const vertexKey = i =>
    [honeyPosition.getX(i), honeyPosition.getY(i), honeyPosition.getZ(i)]
      .map(v => Math.round(v * 1e9))
      .join(',');
  for (let i = 0; i < honeyPosition.count; i += 3) {
    const vertices = [vertexKey(i), vertexKey(i + 1), vertexKey(i + 2)];
    for (let j = 0; j < 3; j++) {
      const edge = [vertices[j], vertices[(j + 1) % 3]].sort().join(':');
      edgeCounts.set(edge, (edgeCounts.get(edge) || 0) + 1);
    }
  }
  assert(
    [...edgeCounts.values()].every(count => count === 2),
    '上下蜜罩均应为完整闭合曲面，不能有环形裂口',
  );
  const ray = new THREE.Raycaster(
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, -1, 0),
  );
  assert(
    ray.intersectObject(honey).some(hit => hit.point.y > 0.23),
    '蜂蜜顶面绕序正确，从上面能看到',
  );
  const sideRay = new THREE.Raycaster(
    new THREE.Vector3(0, 0.044, 1),
    new THREE.Vector3(0, 0, -1),
  );
  assert(
    sideRay.intersectObject(honey).length > 0,
    '蜂蜜滴侧面朝外，不能反面消失',
  );
  const pooh = root.getObjectByName('pooh-hugging-piglet');
  for (const [x, y] of sculpt.poohFeatures.eyes) {    const faceRay = new THREE.Raycaster(
      new THREE.Vector3(x, y, 1),
      new THREE.Vector3(0, 0, -1),
    );
    assert.equal(
      faceRay.intersectObject(pooh, true)[0]?.object.name,
      'pooh-face-eyes-brows-and-smile',
      '两只睁眼的圆点应在头部表面外，不能被脸颊遮住',
    );
  }
  console.log(
    JSON.stringify(
      {
        ok: true,
        dimensions: bounds.getSize(new THREE.Vector3()).toArray(),
        triangles,
        draws,
        glass,
        symmetrySamples,
        headSize: headBounds.getSize(new THREE.Vector3()).toArray(),
        headToBodyHeight: headHeight / bodyHeight,
        noseAdvance,
        headFront,
        pigletSize: pigBounds.getSize(new THREE.Vector3()).toArray(),
        characterMaxRadius,
        glassClearance: root.userData.glassRadius - characterMaxRadius,
        angleAudit,
        shoulderAudit,
        noseConnection: {
          embeddedNoseVertices,
          exposedNoseVertices,
          embeddedNoseRim,
          noseMinGap,
          noseMaxGap,
        },
      },
      null,
      2,
    ),
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
