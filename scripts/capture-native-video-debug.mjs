/**
 * 对现有场景逐帧采样并编码，每个视频帧都来自独立的 Three.js 渲染。
 * 必须在 HTTPS 页面、素材加载及详情操作结束后调用；不使用补帧。
 */
export async function captureNativeVideo(scene, options = {}) {
  const {
    duration = 60, fps = 60, name = 'expanded-native60', bitrate = 20_000_000,
    width = 1920, height = 1080, saveChunk, onProgress, transformFrame, signal,
  } = options;
  if (!scene || typeof scene.beginFilmCapture !== 'function')
    throw new TypeError('需要已创建的 ChristmasScene');
  if (!Number.isInteger(fps) || fps < 1 || fps > 60 ||
      !Number.isFinite(duration) || duration <= 0 || duration > 120 ||
      !Number.isInteger(duration * fps))
    throw new RangeError('帧率须为1–60整数，片长须不超过120秒且包含整数帧');
  if (width !== 1920 || height !== 1080 || !Number.isInteger(bitrate) || bitrate < 1_000_000 || bitrate > 50_000_000)
    throw new RangeError('原生视频使用1920×1080，码率须为1–50Mbps');
  if (!/^[a-z0-9][a-z0-9-]{0,50}$/.test(name) ||
      (saveChunk !== undefined && typeof saveChunk !== 'function') ||
      (onProgress !== undefined && typeof onProgress !== 'function') ||
      (transformFrame !== undefined && typeof transformFrame !== 'function'))
    throw new TypeError('视频名称或回调无效');
  if (typeof VideoEncoder !== 'function' || typeof VideoFrame !== 'function')
    throw new Error('当前浏览器没有 WebCodecs 视频编码能力');
  const cancelled = () => {
    if (signal?.aborted) throw new DOMException('视频捕获已取消', 'AbortError');
  };
  cancelled();
  let config;
  for (const codec of ['avc1.64002a', 'avc1.4d002a', 'avc1.42002a']) {
    const candidate = { codec, width, height, bitrate, framerate: fps,
      hardwareAcceleration: 'prefer-hardware', latencyMode: 'realtime', avc: { format: 'annexb' } };
    const support = await VideoEncoder.isConfigSupported(candidate);
    cancelled();
    if (support.supported) { config = candidate; break; }
  }
  if (!config) throw new Error('当前浏览器无法编码1080p H264视频');
  const store = saveChunk ?? (async (blob, sequence) => {
    const response = await fetch(`/film-video/${name}.h264?chunk=${sequence}`, {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: blob, signal,
    });
    if (!response.ok) throw new Error(`视频块保存失败：${response.status}`);
  });
  await scene.readyPromise;
  cancelled();
  const total = duration * fps;
  let capture, encoder, encodingError, decoderConfig;
  let sequence = 0, encodedFrames = 0, savedBytes = 0, maxQueue = 0;
  const timestamps = [], pending = [];
  const check = () => { cancelled(); if (encodingError) throw encodingError; };
  const drain = async () => {
    while (pending.length) {
      check();
      const batch = [];
      let bytes = 0;
      while (pending.length && (bytes === 0 || bytes + pending[0].byteLength <= 4_000_000)) {
        const chunk = pending.shift();
        bytes += chunk.byteLength; batch.push(chunk);
      }
      await store(new Blob(batch, { type: 'application/octet-stream' }), sequence,
        { name, bytes, encodedFrames, total, fps, width, height });
      sequence++; savedBytes += bytes;
    }
  };
  try {
    capture = scene.beginFilmCapture(width, height);
    if (typeof capture.drawFrame !== 'function') throw new Error('场景缺少原生帧捕获接口');
    encoder = new VideoEncoder({
      output: (chunk, metadata) => {
        if (chunk.byteLength > 8_000_000) {
          encodingError = new Error('单个编码帧超过8MB'); return;
        }
        const bytes = new Uint8Array(chunk.byteLength); chunk.copyTo(bytes);
        pending.push(bytes); timestamps.push(chunk.timestamp); encodedFrames++;
        if (!decoderConfig && metadata?.decoderConfig) {
          const value = metadata.decoderConfig;
          decoderConfig = { codec: value.codec, codedWidth: value.codedWidth,
            codedHeight: value.codedHeight, colorSpace: value.colorSpace };
        }
      },
      error: error => { encodingError = error; },
    });
    encoder.configure(config);
    for (let index = 0; index < total; index++) {
      globalThis.__filmDebug = { index, queue: encoder.encodeQueueSize, encodedFrames, phase: 'queue' };
      check();
      while (encoder.encodeQueueSize >= 8) {
        await new Promise(resolve => setTimeout(resolve, 10)); check();
      }
      const timestamp = Math.round(index * 1_000_000 / fps);
      const frameDuration = Math.round((index + 1) * 1_000_000 / fps) - timestamp;
      globalThis.__filmDebug.phase = 'render';
      const canvas = capture.drawFrame(index / fps);
      globalThis.__filmDebug.phase = 'transform';
      const composed = transformFrame
        ? await transformFrame(canvas, { time: index / fps, index, total, fps, width, height })
        : canvas;
      check();
      if (!composed || composed.width !== width || composed.height !== height)
        throw new Error('UI合成须返回相同尺寸的视频画布');
      globalThis.__filmDebug.phase = 'video-frame';
      const frame = new VideoFrame(composed, { timestamp, duration: frameDuration });
      globalThis.__filmDebug.phase = 'encode';
      try { encoder.encode(frame, { keyFrame: index % 120 === 0 }); }
      finally { frame.close(); }
      maxQueue = Math.max(maxQueue, encoder.encodeQueueSize);
      if ((index + 1) % 120 === 0) {
        globalThis.__filmDebug.phase = 'flush';
        await encoder.flush(); check(); await drain();
      }
      await onProgress?.({ completed: index + 1, total, time: index / fps,
        encodedFrames, savedBytes, chunks: sequence, maxQueue });
    }
    globalThis.__filmDebug.phase = 'flush';
        await encoder.flush(); check(); await drain(); check();
    const ordered = [...timestamps].sort((a, b) => a - b);
    if (encodedFrames !== total || ordered.some((value, index) => value !== Math.round(index * 1_000_000 / fps)))
      throw new Error('编码帧数或时间戳与逐帧采样不一致');
    return { name, duration, fps, width, height, frames: total, encodedFrames,
      chunks: sequence, bytes: savedBytes, maxQueue, config, decoderConfig,
      timestampSummary: { first: ordered[0], last: ordered[ordered.length - 1],
        coverageMatches: true, encodedOrderMonotonic: timestamps.every((value, index) => index === 0 || value > timestamps[index - 1]) },
      interpolated: false, path: `/film-video/${name}.h264` };
  } finally {
    try { if (encoder && encoder.state !== 'closed') encoder.close(); }
    finally { capture?.close(); }
  }
}
