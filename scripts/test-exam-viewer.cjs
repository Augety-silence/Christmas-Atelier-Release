const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const source = fs.readFileSync('src/components/ExamViewer.tsx', 'utf8');
const css = fs.readFileSync('src/components/exam-viewer.css', 'utf8');
for (const selector of ['.paper-card img']) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rules = css.match(new RegExp(`${escaped}\\s*\\{([^}]+)\\}`))?.[1];
  const softness = Number(rules?.match(/filter:\s*blur\(([\d.]+)px\)/)?.[1]);
  assert(
    softness >= 1.4 && softness <= 1.8,
    `${selector} 图片加重柔化，保留文字的大致轮廓`,
  );
}
assert(/\.exam-image-viewport img\s*\{[^}]*filter:\s*none/.test(css), '电脑详情无CSS图像模糊');
assert(
  /\.exam-viewer::backdrop\s*\{[^}]*background:\s*transparent/.test(css),
  '图片层保持透明，继续透出当前3D场景',
);
assert(/backdrop-filter:\s*blur\(12px\)/.test(css), '保留场景背景模糊');
let slots = [];
let cursor = 0;
let effects = [];
const react = {
  useImperativeHandle(ref, create) { if (ref) ref.current = create(); },
  useRef(value) {
    const i = cursor++;
    if (!slots[i]) slots[i] = { current: value };
    return slots[i];
  },
  useState(value) {
    const i = cursor++;
    if (!(i in slots)) slots[i] = typeof value === 'function' ? value() : value;
    return [
      slots[i],
      next => {
        slots[i] = typeof next === 'function' ? next(slots[i]) : next;
      },
    ];
  },
  useEffect(effect, deps) {
    const i = cursor++;
    if (!(i in slots)) {
      slots[i] = deps;
      effects.push(effect);
    }
  },
};
const jsx = (type, props) => ({ type, props: props || {} });
const testExports = {};
vm.runInNewContext(
  ts.transpileModule(
    source,
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  ).outputText,
  {
    exports: testExports,
    require(name) {
      if (name === 'react') return react;
      if (name === 'react/jsx-runtime')
        return { jsx, jsxs: jsx, Fragment: 'fragment' };
      if (name === 'lucide-react')
        return { ArrowLeft: 'back', Minus: 'minus', Plus: 'plus', X: 'close' };
      if (/\.(png|jpg)$/.test(name)) return { default: name };
      return {};
    },
    ResizeObserver: class {
      constructor(callback) {
        this.callback = callback;
      }
      observe() {
        this.callback();
      }
      disconnect() {}
    },
    document: { activeElement: { focus() {} } },
    Math,
    Number,
    Map,
  },
);
const bounds = { width: 1200, height: 600, imageWidth: 1536, imageHeight: 864 };
const plain = value => JSON.parse(JSON.stringify(value));
assert.deepEqual(
  plain(testExports.clampImageView({ zoom: 1, x: 400, y: -300 }, bounds)),
  { zoom: 1, x: 0, y: 0 },
  '原比例保持完整居中',
);
const cropped = testExports.clampImageView(
  { zoom: 2, x: 3000, y: -3000 },
  bounds,
);
assert(Math.abs(cropped.x - (((1536 * 600) / 864) * 2 - 1200) / 2) < 1e-9);
assert.equal(cropped.y, -300);
assert.equal(
  testExports.clampImageView({ zoom: 8, x: 0, y: 0 }, bounds).zoom,
  4,
);
assert.equal(
  testExports.clampImageView({ zoom: 0.1, x: 10, y: 10 }, bounds).zoom,
  1,
);
const pivot = testExports.zoomImageAt(
  { zoom: 2, x: 10, y: 20 },
  3,
  100,
  100,
  bounds,
);
assert.equal((100 - pivot.x) / 3, (100 - 10) / 2, '缩放保持指针下的图片像素');
assert.equal((100 - pivot.y) / 3, (100 - 20) / 2);
const mobile = { width: 366, height: 650, imageWidth: 1536, imageHeight: 864 };
assert.deepEqual(
  plain(testExports.clampImageView({ zoom: 1, x: -900, y: 400 }, mobile)),
  { zoom: 1, x: 0, y: 0 },
  '移动端横图不偏左、不裁切',
);

function walk(node, predicate) {
  if (!node) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = walk(item, predicate);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof node !== 'object') return null;
  if (predicate(node)) return node;
  return walk(node.props?.children, predicate);
}
const listeners = new Map();
const captured = new Set();
const host = {
  clientWidth: 1200,
  clientHeight: 600,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 600 }),
  addEventListener: (name, fn) => listeners.set(name, fn),
  removeEventListener() {},
  focus() {},
  setPointerCapture: id => captured.add(id),
  hasPointerCapture: id => captured.has(id),
  releasePointerCapture: id => captured.delete(id),
};
let tree;
const imageHandle = { current: null };
const swipes = [];
function renderImage() {
  cursor = 0;
  tree = testExports.ImageDetail({ ref: imageHandle, src: 'unchanged-image.png', alt: '原图', onSwipe: direction => swipes.push(direction) });
  walk(
    tree,
    node => node.props.className === 'exam-image-viewport',
  ).props.ref.current = host;
  walk(tree, node => node.type === 'img').props.ref.current = {
    naturalWidth: 1536,
    naturalHeight: 864,
  };
  for (const effect of effects.splice(0)) effect();
  const image = walk(tree, node => node.type === 'img');
  const blur = Number(image.props.style.filter.match(/blur\(([\d.]+)px\)/)[1]);
  const scale = Number(
    image.props.style.transform.match(/scale\(([\d.]+)\)/)[1],
  );
  assert(
    Math.abs(blur * scale - 1.6) < 1e-9,
    '真实缩放、拖动及捏合事件后，图片有效柔化始终为1.6个屏幕CSS像素',
  );
  return tree;
}
renderImage();
const imageStage = () =>
  walk(tree, node => node.props.className === 'exam-image-viewport');
const button = name => walk(tree, node => node.props['aria-label'] === name);
button('放大图片').props.onClick();
renderImage();
assert.equal(
  imageStage().props['data-image-zoom'],
  '1.40',
  '实际放大按钮更新缩放状态',
);
const keyEvent = key => ({ key, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } });
const panKey = keyEvent('ArrowRight');
imageHandle.current.handleKeyDown(panKey);
renderImage();
assert(panKey.defaultPrevented, '由相册父组件转接的方向键由真实图片组件消费');
assert(walk(tree, node => node.type === 'img').props.style.transform.includes('translate(-45px, 0px)'),
  '焦点位于图片之外时也平移实际图片');
imageHandle.current.handleKeyDown(keyEvent('ArrowLeft'));
renderImage();
imageHandle.current.handleKeyDown({ ...keyEvent('ArrowRight'), ctrlKey: true });
renderImage();
assert(walk(tree, node => node.type === 'img').props.style.transform.includes('translate(0px, 0px)'),
  '组合键不平移图片');
const event = (id, x, y) => ({
  pointerId: id,
  clientX: x,
  clientY: y,
  button: 0,
  currentTarget: host,
});
imageStage().props.onPointerDown(event(1, 600, 300));
imageStage().props.onPointerMove(event(1, 700, 380));
renderImage();
assert(
  walk(tree, node => node.type === 'img').props.style.transform.includes(
    'translate(100px, 80px)',
  ),
  '放大后真实指针事件可拖动',
);
imageStage().props.onPointerUp(event(1, 700, 380));
button('还原图片大小').props.onClick();
renderImage();
assert(
  walk(tree, node => node.type === 'img').props.style.transform.includes(
    'translate(0px, 0px) scale(1)',
  ),
  '还原回到视窗中央',
);
let prevented = false;
listeners.get('wheel')({
  deltaY: -80,
  deltaMode: 0,
  clientX: 600,
  clientY: 300,
  preventDefault() {
    prevented = true;
  },
});
renderImage();
assert(
  prevented && +imageStage().props['data-image-zoom'] > 1,
  '滚轮缩放且不带动网页',
);
button('还原图片大小').props.onClick();
renderImage();
imageStage().props.onPointerDown(event(1, 500, 300));
imageStage().props.onPointerDown(event(2, 700, 300));
imageStage().props.onPointerMove(event(2, 900, 300));
renderImage();
assert.equal(
  imageStage().props['data-image-zoom'],
  '2.00',
  '两个真实触点可捏合放大',
);
imageStage().props.onPointerUp(event(1, 500, 300));
imageStage().props.onPointerMove(event(2, 930, 300));
renderImage();
assert(
  walk(tree, node => node.type === 'img').props.style.transform.includes(
    'translate(130px,',
  ),
  '捏合结束后单指继续平移不跳变',
);
imageStage().props.onPointerCancel(event(2, 930, 300));
assert.equal(captured.size, 0, '取消手势释放指针');

// 真正丢失捕获后，下一只手势不能与过期触点组成捏合。
button('还原图片大小').props.onClick(); renderImage();
button('放大图片').props.onClick(); renderImage();
const beforeLostZoom = imageStage().props['data-image-zoom'];
imageStage().props.onPointerDown(event(3, 500, 300));
captured.delete(3);
imageStage().props.onLostPointerCapture?.(event(3, 500, 300));
imageStage().props.onPointerDown(event(4, 700, 300));
imageStage().props.onPointerMove(event(4, 800, 300)); renderImage();
assert.equal(imageStage().props['data-image-zoom'], beforeLostZoom,
  '捕获丢失后新手势只平移，不与失效触点产生额外捏合缩放');
imageStage().props.onPointerUp(event(4, 800, 300));

// 旧lost通知迟到但新手势仍持有捕获时，不清除新手势；无关id也不重置捏合。
imageStage().props.onPointerDown(event(5, 500, 300));
imageStage().props.onLostPointerCapture(event(5, 500, 300));
imageStage().props.onPointerMove(event(5, 540, 300)); renderImage();
assert(walk(tree, node => node.type === 'img').props.style.transform.includes('translate(140px,'),
  '仍持有捕获的新手势继续平移，迟到lost通知不终止它');
imageStage().props.onPointerUp(event(5, 540, 300));
button('还原图片大小').props.onClick(); renderImage();
imageStage().props.onPointerDown(event(6, 500, 300));
imageStage().props.onPointerDown(event(7, 700, 300));
imageStage().props.onLostPointerCapture(event(99, 0, 0));
imageStage().props.onPointerMove(event(7, 900, 300)); renderImage();
assert.equal(imageStage().props['data-image-zoom'], '2.00', '无关lost通知不改变现有双指捏合');
captured.delete(6); imageStage().props.onLostPointerCapture(event(6, 500, 300));
imageStage().props.onPointerMove(event(7, 930, 300)); renderImage();
assert(walk(tree, node => node.type === 'img').props.style.transform.includes('translate(130px,'),
  '真实丢失一指后剩余单指沿当前视图平移，不跳变');
imageStage().props.onPointerUp(event(7, 930, 300));
assert.equal(captured.size, 0, '所有结束的手势归还捕获');

button('还原图片大小').props.onClick(); renderImage();
let swipeId = 100;
const touch = (id, x, y, timeStamp = 100, pointerType = 'touch') => ({ ...event(id, x, y), timeStamp, pointerType });
function swipeOnce(dx, dy = 0, options = {}) {
  const id = swipeId++;
  imageStage().props.onPointerDown(touch(id, 600, 300, 100, options.pointerType));
  imageStage().props.onPointerMove(touch(id, 600 + dx, 300 + dy)); renderImage();
  const end = touch(id, 600 + dx, 300 + dy, 100 + (options.duration || 250));
  if (options.cancel) imageStage().props.onPointerCancel(end);
  else if (options.lost) { captured.delete(id); imageStage().props.onLostPointerCapture(end); }
  else imageStage().props.onPointerUp(end);
  renderImage();
}
swipeOnce(-100, 10); swipeOnce(100, -10);
assert.deepEqual(swipes, [1, -1], '原尺寸真实单指横滑可前后浏览照片');
for (const [dx, dy, options] of [[40, 0, {}], [100, 180, {}], [100, 0, { pointerType: 'mouse' }],
  [100, 0, { duration: 900 }], [100, 0, { cancel: true }], [100, 0, { lost: true }]]) swipeOnce(dx, dy, options);
assert.deepEqual(swipes, [1, -1], '轻触、竖滑、鼠标、长按、取消及捕获丢失不误翻照片');
button('放大图片').props.onClick(); renderImage();
swipeOnce(-120);
assert.deepEqual(swipes, [1, -1], '放大后的单指只平移，不切换照片');
button('还原图片大小').props.onClick(); renderImage();
imageStage().props.onPointerDown(touch(200, 500, 300));
imageStage().props.onPointerDown(touch(201, 700, 300));
imageStage().props.onPointerMove(touch(201, 900, 300)); renderImage();
assert.equal(imageStage().props['data-image-zoom'], '2.00', '双指缩放仍正常');
imageStage().props.onPointerMove(touch(201, 700, 300)); renderImage();
imageStage().props.onPointerUp(touch(201, 700, 300, 300));
imageStage().props.onPointerUp(touch(200, 650, 300, 350)); renderImage();
assert.deepEqual(swipes, [1, -1], '双指恢复原尺寸后剩余单指也不误触翻照片');
swipeOnce(-100);
assert.deepEqual(swipes, [1, -1, 1], '取消和双指手势结束后的新横滑仍可使用');
assert.equal(captured.size, 0, '横滑及拒绝的手势全部归还捕获');

slots = [];
cursor = 0;
effects = [];
let closeCount = 0;
const renderPapers = () => {
  cursor = 0;
  tree = testExports.ExamViewer({
    kind: 'papers',
    onClose() {
      closeCount++;
    },
  });
  return tree;
};
renderPapers();
assert.equal(
  walk(tree, node => node.props.className === 'paper-board').props.children
    .length,
  6,
  '六张草稿纸保持散落状态',
);
const firstCard = walk(tree, node => node.props.className === 'paper-card');
walk(tree, node => node.props.className === 'paper-board').props.ref.current =
  host;
const paperHost = {
  ...host,
  getBoundingClientRect: () => ({ width: 276, height: 330 }),
};
firstCard.props.onPointerDown({
  ...event(3, 300, 200),
  currentTarget: paperHost,
  isPrimary: true,
});
firstCard.props.onPointerDown({ ...event(99, 320, 205), currentTarget: paperHost, isPrimary: true });
firstCard.props.onPointerMove({
  ...event(99, 350, 210), currentTarget: paperHost, buttons: 1, isPrimary: false,
});
renderPapers();
assert(walk(tree, node => node.props.className === 'paper-card').props.style.transform
  .includes('translate(0px, 0px)'), '另一触点不能接管已由主触点拖动的同一张纸');
firstCard.props.onPointerCancel({ ...event(99, 350, 210), currentTarget: paperHost });
firstCard.props.onPointerMove({
  ...event(3, 400, 250),
  currentTarget: paperHost,
  buttons: 1,
});
firstCard.props.onPointerUp({
  ...event(3, 400, 250),
  currentTarget: paperHost,
});
firstCard.props.onClick({ detail: 1 });
renderPapers();
assert(
  walk(tree, node => node.props.className === 'paper-board'),
  '拖纸后不会误打开原图',
);
assert(
  walk(
    tree,
    node => node.props.className === 'paper-card',
  ).props.style.transform.includes('translate(100px, 50px)'),
  '散纸位置保留',
);
firstCard.props.onPointerMove({ ...event(3, 450, 280), currentTarget: paperHost, buttons: 1 });
renderPapers();
assert(walk(tree, node => node.props.className === 'paper-card').props.style.transform
  .includes('translate(100px, 50px)'), '归还捕获后迟到move不能继续已结束的散纸拖动');
const cancelledCard = walk(tree, node => node.props.className === 'paper-card');
cancelledCard.props.onPointerDown({ ...event(88, 300, 200), currentTarget: paperHost, isPrimary: true });
assert(captured.has(88));
cancelledCard.props.onPointerCancel({ ...event(88, 300, 200), currentTarget: paperHost });
assert(!captured.has(88), '所属纸张拖动取消后明确归还捕获');
cancelledCard.props.onPointerMove({ ...event(88, 450, 250), currentTarget: paperHost, buttons: 1 });
renderPapers();
assert(walk(tree, node => node.props.className === 'paper-card').props.style.transform
  .includes('translate(100px, 50px)'), '所属取消后迟到move不再改变纸张位置');
const lostCard = walk(tree, node => node.props.className === 'paper-card');
lostCard.props.onPointerDown({ ...event(89, 300, 200), currentTarget: paperHost, isPrimary: true });
paperHost.releasePointerCapture(89);
lostCard.props.onLostPointerCapture({ ...event(89, 300, 200), currentTarget: paperHost });
lostCard.props.onPointerMove({ ...event(89, 450, 250), currentTarget: paperHost, buttons: 1 });
renderPapers();
assert(walk(tree, node => node.props.className === 'paper-card').props.style.transform
  .includes('translate(100px, 50px)'), '真实捕获丢失后旧指针不再拖动散纸');
const restartedCard = walk(tree, node => node.props.className === 'paper-card');
restartedCard.props.onPointerDown({ ...event(90, 300, 200), currentTarget: paperHost, isPrimary: true });
restartedCard.props.onLostPointerCapture({ ...event(89, 300, 200), currentTarget: paperHost });
restartedCard.props.onLostPointerCapture({ ...event(90, 300, 200), currentTarget: paperHost });
restartedCard.props.onPointerMove({ ...event(90, 330, 220), currentTarget: paperHost, buttons: 1 });
renderPapers();
assert(walk(tree, node => node.props.className === 'paper-card').props.style.transform
  .includes('translate(130px, 70px)'), '新指针持有捕获时迟到同id及其他id通知不结束新拖动');
restartedCard.props.onPointerUp({ ...event(90, 330, 220), currentTarget: paperHost });
walk(tree, node => node.props.className === 'paper-card').props.onClick({
  detail: 0,
});
renderPapers();
assert(
  !walk(tree, node => node.props.className === 'paper-board'),
  '键盘点击可打开原图',
);
walk(
  tree,
  node => node.props['aria-label'] === '回到散落的草稿纸',
).props.onClick();
renderPapers();
assert(
  walk(
    tree,
    node => node.props.className === 'paper-card',
  ).props.style.transform.includes('translate(130px, 70px)'),
  '返回原图保留散落位置',
);
walk(tree, node => node.props['aria-label'] === '关闭书桌内容').props.onClick();
assert.equal(closeCount, 1);
slots = []; cursor = 0; effects = [];
const computer = testExports.ExamViewer({ kind: 'computer', onClose() {} });
const detail = walk(computer, node => node.type === testExports.ImageDetail);
assert.equal(detail.props.softness, 0, '电脑详情禁用运行时柔化');
assert(detail.props.src.endsWith('study-desktop-blurred.png'), '电脑详情加载脱敏源文件');
slots = []; cursor = 0; effects = [];
const directImage = testExports.ImageDetail(detail.props);
assert.equal(walk(directImage, node => node.type === 'img').props.style.filter, 'none', '电脑图实际样式不依赖滤镜');
console.log(
  '2D图片 contain 居中、移动端比例、边界/焦点缩放、按钮/滚轮/拖动/捏合/取消/捕获丢失与迟到通知，以及散纸指针归属/取消/拖拽/原图返回/关闭通过。',
);
