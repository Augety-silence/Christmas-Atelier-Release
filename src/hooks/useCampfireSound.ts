import fireLoop from '@/assets/audio/fireplace-soft.ogg';
import { useCallback, useEffect, useRef, useState } from 'react';

export function useCampfireSound() {
  const context = useRef<AudioContext | null>(null);
  const gain = useRef<GainNode | null>(null);
  const source = useRef<AudioBufferSourceNode | null>(null);
  const loading = useRef<Promise<void> | null>(null);
  const request = useRef<AbortController | null>(null);
  const epoch = useRef(0);
  const [playing, setPlaying] = useState(false);
  const ensure = useCallback(() => {
    if (context.current) return context.current;
    const c = new AudioContext();
    context.current = c;
    const volume = c.createGain();
    volume.gain.value = 0;
    volume.connect(c.destination);
    gain.current = volume;
    const controller = new AbortController();
    request.current = controller;
    // 录音在点击时按需载入，与木屋画面的加载分离；解码与循环只创建一次。
    loading.current = fetch(fireLoop, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('柴火音效加载失败');
        return response.arrayBuffer();
      })
      .then(data => c.decodeAudioData(data))
      .then(buffer => {
        if (context.current !== c) return;
        const voice = c.createBufferSource();
        voice.buffer = buffer;
        voice.loop = true;
        voice.connect(volume);
        voice.start();
        source.current = voice;
      })
      .catch(error => {
        if (context.current === c) {
          context.current = null;
          gain.current = null;
          loading.current = null;
          void c.close();
        }
        throw error;
      });
    void loading.current.catch(() => {});
    return c;
  }, []);
  // 进屋点击同步resume；动画结束后才把柴火声淡入，避免自动播放被拦截。
  const prepare = useCallback(() => ensure().resume(), [ensure]);
  const stop = useCallback(() => {
    epoch.current++;
    const c = context.current;
    if (c && gain.current) {
      gain.current.gain.cancelScheduledValues(c.currentTime);
      gain.current.gain.setTargetAtTime(0, c.currentTime, 0.20);
    }
    setPlaying(false);
  }, []);
  const start = useCallback(async () => {
    const token = ++epoch.current;
    const c = ensure();
    await Promise.all([c.resume(), loading.current]);
    if (token !== epoch.current || context.current !== c) return;
    const volume = gain.current!.gain;
    volume.cancelScheduledValues(c.currentTime);
    volume.setTargetAtTime(0.25, c.currentTime, 0.32);
    setPlaying(true);
  }, [ensure]);
  useEffect(() => () => {
    epoch.current++;
    request.current?.abort();
    source.current?.stop();
    if (context.current) void context.current.close();
    context.current = null;
    source.current = null;
    gain.current = null;
  }, []);
  return { playing, prepare, start, stop };
}
