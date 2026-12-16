const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const THREE = require('three');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const rounded = await import(
    'three/examples/jsm/geometries/RoundedBoxGeometry.js'
  );
  const canvases = [];
  const loadedImages = [];
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      fs.readFileSync('src/lib/scene/home/DeskExam.ts', 'utf8'),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      },
    ).outputText,
    {
      exports,
      require: name => (name === 'three' ? THREE : rounded),
      document: {
        createElement() {
          const draws = [];
          const saved = [];
          const context = {
            filter: 'none',
            save() {
              saved.push(this.filter);
            },
            restore() {
              this.filter = saved.pop();
            },
            fillRect() {},
            fillText() {},
            drawImage(...args) {
              draws.push({ filter: this.filter, args });
            },
          };
          const canvas = {
            width: 0,
            height: 0,
            draws,
            context,
            getContext: () => context,
          };
          canvases.push(canvas);
          return canvas;
        },
      },
      Image: class {
        naturalWidth = 1920;
        naturalHeight = 1080;
        set src(url) {
          this.url = url;
          loadedImages.push(this);
          this.onload();
        }
      },
    },
  );
  const textures = exports.createExamTextures();
  const previous = [textures.screen.version, textures.laptopScreen.version];
  await textures.loadDesktop('study-desktop-blurred.png');
  const desktop = canvases[1];
  const laptop = canvases[2];
  for (const [canvas, filter] of [
    [desktop, 'none'],
    [laptop, 'none'],
  ]) {
    assert.equal(canvas.draws.length, 1, '每块屏幕只绘制一次脱敏桌面图');
    assert.equal(
      canvas.draws[0].filter,
      filter,
      '两块电脑屏幕直接使用脱敏源像素，无运行时模糊',
    );
    assert.equal(canvas.context.filter, 'none', '绘制后恢复画布滤镜状态');
    const [image, x, y, width, height] = canvas.draws[0].args;
    assert.equal(
      image.url,
      'study-desktop-blurred.png',
      '使用已永久模糊的源图片地址',
    );
    assert.equal(x, 0);
    assert(
      Math.abs(y - (canvas.height - height) / 2) < 1e-8,
      '内容按原图比例居中',
    );
    assert.equal(width / height, 16 / 9, '未拉伸原图比例');
  }
  assert(
    textures.screen.version > previous[0] &&
      textures.laptopScreen.version > previous[1],
    '两块屏幕纹理均通知重新上传',
  );
  await textures.load('unmodified-exam-page.jpg');
  assert.equal(
    canvases[0].draws[0].filter,
    'none',
    '桌面屏幕滤镜不污染试卷纹理',
  );
  const monitor = exports.createStudyMonitor(textures.screen);
  const face = monitor.getObjectByName('monitor-cream-exam-screen');
  assert.equal(face.material.map, textures.screen, '大显示器继续使用屏幕纹理');
  assert(
    face.material.isMeshBasicMaterial && !face.material.toneMapped,
    '屏幕保留独立发光外观',
  );
  const { load } = await createSceneLoader();
  const desk = load('src/lib/scene/home/ArcMemoryDesk.ts').createArcMemoryDesk(
    textures,
  );
  const macScreen = desk.getObjectByName('mac-screen');
  assert.equal(
    macScreen.material.map,
    textures.laptopScreen,
    '实际 Mac 屏幕接入自己的模糊纹理',
  );
  assert.equal(
    macScreen.material.emissiveMap,
    textures.laptopScreen,
    'Mac 原有屏幕自发光沿用同一纹理',
  );
  assert(macScreen.material.emissiveIntensity > 0, 'Mac 白色屏幕光仍然保留');
  assert.equal(
    loadedImages[0].url,
    'study-desktop-blurred.png',
    '两块屏幕共用已永久模糊的源图片',
  );
  console.log(
    '显示器与 Mac 直接使用脱敏源图，居中比例、独立纹理、上传与屏光检查通过。',
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
