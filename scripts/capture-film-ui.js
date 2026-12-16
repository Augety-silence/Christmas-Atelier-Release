/**
 * 仅用于审阅影片：驱动现有 React 界面，并把实际 DOM 快照合成到电影画布。
 * 依赖由调用方提供的 html-to-image（UMD 的 window.htmlToImage）；不修改产品组件。
 */
export async function createFilmUI(scene, options = {}) {
  const {
    shots, sampleFrame, htmlToImage = globalThis.htmlToImage,
    vendorScriptUrl, onSnapshot, achievementTrigger, fadeSeconds = 0.3,
  } = options;
  if (!scene?.host || !scene?.memories ||
      (!Array.isArray(shots) && typeof sampleFrame !== 'function'))
    throw new TypeError('需要实际场景及分镜表或 sampleFrame');
  if (onSnapshot !== undefined && typeof onSnapshot !== 'function')
    throw new TypeError('onSnapshot 须为函数');
  if (achievementTrigger !== undefined && typeof achievementTrigger !== 'function')
    throw new TypeError('achievementTrigger 须为函数');
  if (document.querySelector('dialog[open]'))
    throw new Error('请先关闭当前详情，再开始 UI 影片捕获');
  let raster = htmlToImage;
  if (!raster?.toCanvas && vendorScriptUrl) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = vendorScriptUrl;
      script.onload = resolve;
      script.onerror = () => reject(new Error('DOM 捕获依赖加载失败'));
      document.head.append(script);
    });
    raster = globalThis.htmlToImage;
  }
  if (typeof raster?.toCanvas !== 'function')
    throw new Error('需要 html-to-image.toCanvas；不能以手画界面替代实际 DOM');

  const storageKey = 'christmas-discovery-journal-v1';
  let savedStorage, storageReadable = false;
  try { savedStorage = localStorage.getItem(storageKey); storageReadable = true; } catch {}
  const savedFocus = document.activeElement;
  const output = document.createElement('canvas');
  output.width = 1920; output.height = 1080;
  const context = output.getContext('2d', { alpha: false });
  if (!context) throw new Error('无法创建 UI 合成画布');
  const evidence = [];
  let closed = false, activeShot = '', activeAction = '', phase = '', cached = null;
  let transition = null, fontEmbedCSS;

  const frames = async (count = 2) => {
    for (let i = 0; i < count; i++) await new Promise(resolve => requestAnimationFrame(resolve));
  };
  const wait = async (selector, timeout = 5000) => {
    const start = performance.now();
    while (performance.now() - start < timeout) {
      const element = document.querySelector(selector);
      if (element && element.getBoundingClientRect().width > 0) return element;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    throw new Error(`现有界面未出现：${selector}`);
  };
  const fire = (name, detail) => scene.host.dispatchEvent(new CustomEvent(name, { detail }));
  const click = (root, label) => {
    const button = [...root.querySelectorAll('button')].find(node => node.getAttribute('aria-label') === label);
    if (!button || button.disabled) throw new Error(`当前界面没有可用按钮：${label}`);
    button.click();
  };
  const releaseTransition = () => { transition?.node.remove(); transition = null; };
  const closeDialogs = async () => {
    releaseTransition(); cached = null;
    for (const [selector, label] of [
      ['.memory-viewer[open]', '关闭相册'], ['.exam-viewer[open]', '关闭书桌内容'],
      ['.discovery-journal[open]', '关闭足迹'],
    ]) {
      const dialog = document.querySelector(selector);
      if (dialog) click(dialog, label);
    }
    await frames();
  };
  const measure = node => {
    const rect = node.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height,
      viewportWidth: innerWidth, viewportHeight: innerHeight };
  };
  const readyImages = async node => {
    await document.fonts?.ready;
    await Promise.all([...node.querySelectorAll('img')].map(async image => {
      if (typeof image.decode === 'function') await image.decode();
      if (!image.naturalWidth) throw new Error('界面图片未完成加载');
    }));
  };
  const settleFaces = async node => {
    // 只等封面/对话框的短入场，保留420ms翻页与自动播放的真实进行状态。
    await Promise.all(node.getAnimations({ subtree: true }).filter(animation => {
      const timing = animation.effect?.getComputedTiming();
      return timing && Number.isFinite(timing.endTime) && timing.endTime <= 250;
    }).map(animation => animation.finished.catch(() => {})));
  };
  const snapshot = async (node, label, rect = measure(node)) => {
    await readyImages(node);
    if (fontEmbedCSS === undefined && raster.getFontEmbedCSS) {
      try { fontEmbedCSS = await raster.getFontEmbedCSS(node); } catch { fontEmbedCSS = ''; }
    }
    const image = await raster.toCanvas(node, {
      width: rect.width, height: rect.height,
      pixelRatio: Math.min(2, 1920 / rect.viewportWidth),
      backgroundColor: undefined, fontEmbedCSS,
      style: { position: 'relative', inset: 'auto', left: '0', top: '0',
        right: 'auto', bottom: 'auto', margin: '0', transform: 'none',
        width: `${rect.width}px`, height: `${rect.height}px`,
        maxHeight: 'none', boxSizing: 'border-box', opacity: '1' },
      filter: element => element.tagName !== 'CANVAS',
    });
    const backdrop = node instanceof HTMLDialogElement
      ? getComputedStyle(node, '::backdrop') : null;
    cached = { image, rect, backdrop: backdrop && {
      color: backdrop.backgroundColor,
      filter: backdrop.backdropFilter || backdrop.webkitBackdropFilter || 'none',
    } };
    const item = { shotId: activeShot, action: activeAction, state: label,
      stage: node.dataset?.albumStage,
      spread: node.querySelector('.book-spread:not(.turning-spread)')?.dataset.spreadIndex,
      photos: node.querySelectorAll('.book-spread:not(.turning-spread) .polaroid-photo img').length,
      papers: node.querySelectorAll('.paper-card').length,
      width: image.width, height: image.height, rect };
    evidence.push(item); await onSnapshot?.(image, item);
    return cached;
  };

  // 保存现有翻页层；其 React 420ms 清理计时不会截断离线渲染。
  // 捕获用副本按产品原 CSS 动画求值，按钮动作和前后双页来自真实界面。
  const preserveTurn = async (dialog, start) => {
    const rect = measure(dialog), clone = dialog.cloneNode(true);
    clone.setAttribute('aria-hidden', 'true'); clone.inert = true;
    Object.assign(clone.style, { display: 'block', position: 'fixed',
      inset: 'auto', left: '-10000px', top: '0', margin: '0',
      width: `${rect.width}px`, height: `${rect.height}px`, maxHeight: 'none' });
    document.body.append(clone); clone.getBoundingClientRect();
    const animations = clone.getAnimations({ subtree: true });
    for (const animation of animations) { animation.pause(); animation.currentTime = 0; }
    transition = { node: clone, rect, animations, start, end: start + 0.42 };
  };
  const openAction = async (action, info) => {
    if (action === 'album') {
      const id = scene.memories.photos()[0]?.record.id;
      if (!id) throw new Error('相册照片尚未加载');
      fire('memory-select', id);
      const node = await wait('.memory-viewer[open]'); await frames();
      await settleFaces(node);
      phase = 'cover'; await snapshot(node, '真实方形封面');
    } else if (action === 'computer' || action === 'notes') {
      fire('desk-easter-egg', action === 'computer' ? 'computer' : 'papers');
      const node = await wait('.exam-viewer[open]'); await frames();
      await settleFaces(node);
      phase = 'initial'; await snapshot(node, action === 'computer' ? '永久脱敏电脑详情' : '六张散落草稿纸');
    } else if (action === 'achievements') {
      // 已完成成就不会再次伪造解锁。默认只从正在查看的真实项链发出自然事件。
      if (achievementTrigger) await achievementTrigger(scene);
      else if (scene.showcase.active && /项链|Lucrece/i.test(scene.showcase.name))
        fire('gift-view-change', scene.showcase.name);
      await frames();
      const node = document.querySelector('.discovery-toast');
      if (node && getComputedStyle(node).display !== 'none') {
        await settleFaces(node);
        phase = 'toast'; await snapshot(node, '自然动作触发的右上通知');
      } else {
        phase = 'no-new-achievement';
        evidence.push({ shotId: activeShot, action, state: phase,
          limitation: '成就已完成或当前未发生新自然达成事件，没有伪造通知。' });
      }
    }
  };
  const descriptor = time => {
    if (sampleFrame) return sampleFrame(time);
    const shot = shots.find(value => time >= value.start && time < value.start + value.duration)
      ?? shots[shots.length - 1];
    const smooth = value => { const x = Math.min(1, Math.max(0, value)); return x * x * (3 - 2 * x); };
    return { ...shot, shotId: shot.id,
      fade: 1 - Math.min(smooth((time - shot.start) / fadeSeconds),
        smooth((shot.start + shot.duration - time) / fadeSeconds)),
      shotProgress: Math.min(1, Math.max(0, (time - shot.start) / shot.duration)) };
  };

  const transformFrame = async (canvas, info) => {
    if (closed) throw new Error('UI 捕获已经关闭');
    if (canvas.width !== 1920 || canvas.height !== 1080) throw new Error('需要1920×1080电影画布');
    const frame = descriptor(info.time), action = frame.uiAction || '';
    if (frame.shotId !== activeShot) {
      await closeDialogs(); activeShot = frame.shotId; activeAction = action; phase = '';
      if (action) await openAction(action, info);
    }
    if (!action || !cached) return canvas;

    if (action === 'album') {
      const dialog = await wait('.memory-viewer[open]');
      const next = frame.shotProgress < 0.17 ? 'cover' : frame.shotProgress < 0.39 ? 'spread-0'
        : frame.shotProgress < 0.58 ? 'spread-1' : frame.shotProgress < 0.78 ? 'playing' : 'back';
      if (next !== phase) {
        releaseTransition();
        if (next === 'spread-0') click(dialog, '打开相册');
        else if (next === 'spread-1') click(dialog, '下一页');
        else if (next === 'playing') click(dialog, '按时间线播放');
        else if (next === 'back') {
          const play = dialog.querySelector('[aria-label="暂停自动翻页"]'); play?.click();
          const index = dialog.querySelector('[aria-label="照片目录"]');
          if (index?.getAttribute('aria-expanded') !== 'true') index?.click();
          await frames(); click(dialog, '相册封底');
          await frames(); dialog.querySelector('[aria-label="照片目录"]')?.click();
        }
        await frames(); phase = next;
        if (next === 'back') await settleFaces(dialog);
        if (next === 'spread-1' && dialog.querySelector('.turning-spread'))
          await preserveTurn(dialog, info.time);
        await snapshot(dialog, next);
      }
      if (transition && info.time < transition.end) {
        const elapsed = Math.max(0, (info.time - transition.start) * 1000);
        for (const animation of transition.animations) animation.currentTime = elapsed;
        await snapshot(transition.node, `真实双页翻转@${Math.round(elapsed)}ms`, transition.rect);
      } else if (transition) {
        releaseTransition(); await frames(); await snapshot(dialog, 'spread-1稳定双页');
      }
    } else if (action === 'computer' && phase === 'initial' && frame.shotProgress >= 0.55) {
      const dialog = await wait('.exam-viewer[open]'); click(dialog, '放大图片');
      await frames(); phase = 'zoomed'; await snapshot(dialog, '原电脑详情放大');
    } else if (action === 'notes' && phase === 'initial' && frame.shotProgress >= 0.56) {
      const dialog = await wait('.exam-viewer[open]');
      dialog.querySelector('.paper-card:last-child')?.click();
      await frames(); phase = 'page-detail'; await snapshot(dialog, '真实草稿纸单页详情');
    }

    context.save();
    context.clearRect(0, 0, 1920, 1080);
    if (cached.backdrop?.filter && cached.backdrop.filter !== 'none')
      context.filter = cached.backdrop.filter;
    context.drawImage(canvas, 0, 0); context.filter = 'none';
    context.globalAlpha = Math.max(0, Math.min(1, 1 - (frame.fade || 0)));
    if (cached.backdrop?.color) {
      context.fillStyle = cached.backdrop.color; context.fillRect(0, 0, 1920, 1080);
    }
    const scale = Math.min(1920 / cached.rect.viewportWidth, 1080 / cached.rect.viewportHeight);
    const ox = (1920 - cached.rect.viewportWidth * scale) / 2;
    const oy = (1080 - cached.rect.viewportHeight * scale) / 2;
    context.drawImage(cached.image, ox + cached.rect.x * scale, oy + cached.rect.y * scale,
      cached.rect.width * scale, cached.rect.height * scale);
    context.restore();
    return output;
  };
  const close = async () => {
    if (closed) return;
    closed = true;
    try { await closeDialogs(); }
    finally {
      if (storageReadable) {
        try {
          if (savedStorage === null) localStorage.removeItem(storageKey);
          else localStorage.setItem(storageKey, savedStorage);
        } catch {}
      }
      if (savedFocus instanceof HTMLElement && savedFocus.isConnected) savedFocus.focus({ preventScroll: true });
      output.width = output.height = 1;
    }
  };
  return { transformFrame, close, evidence, provenance: {
    actualReactDOM: true, handDrawnUI: false, replaysCSSAnimationOnDOMCopy: true,
    capture: '状态变化快照；翻页副本按现有CSS关键帧求值；原场景逐帧作为底图。',
    storageRestoredOnClose: storageReadable,
    journalStateNeedsReloadAfterCapture: true,
  } };
}
