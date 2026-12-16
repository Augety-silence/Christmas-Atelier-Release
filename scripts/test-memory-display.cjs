const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

function webpSize(file) {
  const data = fs.readFileSync(file);
  assert.equal(data.toString('ascii', 8, 12), 'WEBP', '素材是可识别的 WebP');
  for (let offset = 12; offset + 8 <= data.length;) {
    const kind = data.toString('ascii', offset, offset + 4);
    const length = data.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (kind === 'VP8X') return {
      width: data.readUIntLE(start + 4, 3) + 1,
      height: data.readUIntLE(start + 7, 3) + 1,
    };
    if (kind === 'VP8 ') return {
      width: data.readUInt16LE(start + 6) & 0x3fff,
      height: data.readUInt16LE(start + 8) & 0x3fff,
    };
    if (kind === 'VP8L') {
      const bits = data.readUInt32LE(start + 1);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    offset = start + length + (length % 2);
  }
  throw new Error(`无法读取素材尺寸：${file}`);
}


(async () => {
  const { load, THREE } = await createSceneLoader();
  let seed = 20261212;
  const math = Object.create(Math);
  math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const document = {
    createElement: () => {
      const canvas = { width: 0, height: 0, toDataURL: () => `data:image/jpeg,${canvas.name}` };
      canvas.getContext = () => ({
        drawImage(bitmap, ...rectangle) { canvas.name = bitmap.name; canvas.rectangle = rectangle; },
      });
      return canvas;
    },
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/memories.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports, document, Math: math,
    createImageBitmap: async file => ({ ...file, close() {} }),
    require: name => name === 'three' ? THREE : load('src/lib/scene/materials.ts'),
  });
  const branches = Array.from({ length: 120 }, (_, i) => {
    const y = 1.1 + Math.floor(i / 12) * 0.43;
    const angle = (i % 12) * Math.PI / 6;
    const radius = (6 - y) * 0.36;
    return { angle, end: new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius) };
  });
  assert.equal((fs.readFileSync('src/lib/scene/examples.ts', 'utf8').match(/^import photo\d+ from/gm) || []).length, 50, '附件三批共50张实际接入');
  const memories = new exports.TreeMemories(branches);
  for (let i = 0; i < 50; i++) {
    const size = webpSize(`src/assets/memories/couple/photo-${String(i + 1).padStart(2, '0')}.webp`);
    await memories.add({ name: String(i), type: 'image/webp', size: 100,
      width: size.width, height: size.height }, false, undefined, 'contain');
    assert(memories.root.children.filter(o => o.visible).length <= 4, '加载过程中树上也不会超过四张');
  }
  const visibleIds = () => memories.root.children.filter(o => o.visible).map(o => o.userData.memoryId).sort();
  memories.randomizeTreePhotos();
  assert.equal(visibleIds().length, 4);
  const selected = visibleIds();
  for (let frame = 0; frame < 600; frame++) memories.update(frame / 60);
  assert.deepEqual(visibleIds(), selected, '选定四张后逐帧动画不重新随机');
  const reached = new Set();
  for (let trial = 0; trial < 160; trial++) {
    memories.randomizeTreePhotos();
    assert.equal(new Set(visibleIds()).size, 4);
    visibleIds().forEach(id => reached.add(id));
  }
  assert.equal(reached.size, 50, '随机抽取可覆盖全部五十张，未固定前四张');
  assert.equal(memories.photos().length, 50, '树上抽样不删减相册与展板');
  for (const { record, texture } of memories.photos()) {
    assert(Math.abs(texture.image.width / texture.image.height - record.aspect) < 0.002);
    assert.deepEqual(Array.from(texture.image.rectangle), [0, 0, texture.image.width, texture.image.height], '全图铺满纹理，没有额外留白或裁掉人物');
  }
  for (const style of ['wood', 'gold', 'polaroid']) {
    memories.setStyle(style);
    for (const item of memories.items.values()) {
      assert.equal(item.image.scale.x, item.image.scale.y, '切换相框保持人物宽高比');
      assert(Math.abs(item.frame.position.y + item.frame.geometry.parameters.height / 2 + 0.235) < 1e-8, '横竖相框顶边都接触同一个悬挂夹');
    }
  }
  const wall = new (load('src/lib/scene/PhotoWall.ts').PhotoWall)();
  wall.setPhotos(memories.photos());
  assert.equal(wall.root.userData.memoryCount, 50);
  assert.equal(wall.root.userData.printCount, 50);
  for (const group of wall.root.getObjectByName('polaroid-collage').children) {
    const picture = group.getObjectByName('polaroid-picture');
    const paper = group.getObjectByName('polaroid-paper');
    const p = picture.geometry.parameters, frame = paper.geometry.parameters;
    const texture = picture.material.map.image;
    assert(Math.abs(p.width / p.height - texture.width / texture.height) < 1e-8, '相纸内图片与纹理同比例');
    assert(frame.width - p.width < 0.121 && frame.height - p.height < 0.201, '横竖相纸只保留窄边和拍立得下边');
    assert(frame.width <= 0.791 && frame.height <= 1.05, '适配后的相纸保留原拼贴净空');
  }
  const { photoCollageLayout } = load('src/lib/scene/photoCollage.ts');
  const layout = photoCollageLayout(50);
  assert.equal(new Set(layout.map(p => p.recordIndex)).size, 50, '全部50张照片都有展板印刷位置');
  assert.equal(photoCollageLayout(15).length, 30, '上一批15张仍保留原有叠放密度');
  for (const p of layout) assert(p.x > 0 && p.x < 4 && p.y > 0.85 && p.y < 3.55, '新拼贴保持展板范围');
  const parsed = ts.createSourceFile('engine.ts', fs.readFileSync('src/lib/scene/engine.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const scene = parsed.statements.find(n => ts.isClassDeclaration(n) && n.name.text === 'ChristmasScene');
  const pick = scene.members.find(n => n.name?.getText(parsed) === 'pickMemory');
  const probeExports = {};
  vm.runInNewContext(ts.transpileModule(`export class Probe { ${pick.getText(parsed)} }`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { exports: probeExports, THREE });
  const probe = new probeExports.Probe();
  const root = new THREE.Group();
  for (const [id, z, visible] of [['visible', 0, true], ['hidden', 1, false]]) {
    const group = new THREE.Group(); group.userData.memoryId = id; group.visible = visible;
    group.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial()));
    group.position.z = z; root.add(group);
  }
  root.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera(); camera.position.set(0, 0, 3); camera.updateMatrixWorld(true);
  Object.assign(probe, { camera, memories: { root }, raycaster: new THREE.Raycaster(), renderer: { domElement: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) } } });
  assert.equal(probe.pickMemory({ clientX: 50, clientY: 50 }), 'visible', '隐藏照片不挡住树上四张照片的点击');
  console.log('照片显示：随机四张、600帧稳定、全相册保留、原生比例、窄边相纸和隐藏照片点击排除通过。');
})().catch(error => { console.error(error); process.exitCode = 1; });
