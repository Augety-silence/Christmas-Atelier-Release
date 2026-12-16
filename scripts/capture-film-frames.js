/**
 * 使用现有 ChristmasScene 按固定时间导出介绍片；保存由调用方明确提供。
 * 调用前应完成照片加载与当前详情操作，capture 会复用并恢复原场景。
 */
export async function captureFilmFrames(scene, options = {}) {
  const {
    fps = 60, duration = 60, width = 1920, height = 1080,
    saveFrame, onProgress,
  } = options;
  if (!scene || typeof scene.beginFilmCapture !== 'function')
    throw new TypeError('需要已创建的 ChristmasScene');
  if (!Number.isInteger(fps) || fps < 1 || fps > 60 ||
      !Number.isFinite(duration) || duration <= 0 || duration > 120)
    throw new RangeError('帧率须为1–60的整数，片长须大于0且不超过120秒');
  if (!Number.isInteger(width) || !Number.isInteger(height) ||
      width < 320 || height < 180 || width > 2560 || height > 1440)
    throw new RangeError('视频画面尺寸无效');
  if (typeof saveFrame !== 'function' ||
      (onProgress !== undefined && typeof onProgress !== 'function'))
    throw new TypeError('需要 saveFrame 回调；onProgress 须为函数');
  await scene.readyPromise;
  let capture;
  const total = Math.ceil(duration * fps) + 1;
  try {
    capture = scene.beginFilmCapture(width, height);
    for (let index = 0; index < total; index++) {
      const time = Math.min(duration, index / fps);
      const blob = await capture.frame(time);
      await saveFrame(blob, index, { time, total, fps, width, height });
      await onProgress?.({ completed: index + 1, total, time });
    }
    return { frames: total, fps, duration, width, height };
  } finally {
    capture?.close();
  }
}
