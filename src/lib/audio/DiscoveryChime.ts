export interface DiscoveryChime {
  /** 在可信指针或键盘手势中直接调用。 */
  unlock(): Promise<void>;
  /** 新成就通知出现时调用一次。 */
  play(enabled?: boolean): void;
  dispose(): void;
}

type Voice = { oscillator: OscillatorNode; gain: GainNode };

/** 轻柔的C–E–G上行三音，无需加载音频文件。 */
export function createDiscoveryChime(): DiscoveryChime {
  let context: AudioContext | null = null;
  let pendingUnlock: Promise<void> | null = null;
  let unlocked = false;
  let disposed = false;
  const voices = new Set<Voice>();
  const page = typeof document === 'undefined' ? null : document;

  function release(voice: Voice, stop: boolean) {
    voices.delete(voice);
    voice.oscillator.onended = null;
    if (stop) {
      try { voice.oscillator.stop(); } catch { /* 音源已经结束。 */ }
    }
    voice.oscillator.disconnect();
    voice.gain.disconnect();
  }

  function silence() {
    for (const voice of voices) release(voice, true);
  }

  function onVisibilityChange() {
    if (page?.hidden) silence();
  }

  function unlock(): Promise<void> {
    if (disposed || page?.hidden) return Promise.resolve();
    if (typeof navigator !== 'undefined' && navigator.userActivation?.isActive === false) {
      return Promise.resolve();
    }
    if (pendingUnlock) return pendingUnlock;
    if (!context) {
      const Constructor = typeof AudioContext !== 'undefined' ? AudioContext
        : typeof window !== 'undefined'
          ? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
          : undefined;
      if (!Constructor) return Promise.resolve();
      try { context = new Constructor(); } catch { return Promise.resolve(); }
      page?.addEventListener('visibilitychange', onVisibilityChange);
    }
    const current = context;
    if (current.state === 'closed') return Promise.resolve();
    unlocked = current.state === 'running';
    if (unlocked) return Promise.resolve();
    try {
      // 在用户手势中同步解锁，此时不发声。
      pendingUnlock = current.resume().then(() => {
        if (!disposed && context === current) unlocked = current.state === 'running';
      }).catch(() => { unlocked = false; }).finally(() => { pendingUnlock = null; });
      return pendingUnlock;
    } catch {
      unlocked = false;
      return Promise.resolve();
    }
  }

  function play(enabled = true) {
    if (!enabled || page?.hidden) { silence(); return; }
    if (disposed || !unlocked || !context || context.state !== 'running' || voices.size > 0) return;
    const start = context.currentTime + 0.005;
    try {
      for (const [index, frequency] of [523.25, 659.25, 783.99].entries()) {
        const voice = { oscillator: context.createOscillator(), gain: context.createGain() };
        voices.add(voice);
        const onset = start + index * 0.085;
        voice.oscillator.type = 'sine';
        voice.oscillator.frequency.setValueAtTime(frequency, onset);
        voice.gain.gain.setValueAtTime(0, onset);
        voice.gain.gain.linearRampToValueAtTime(0.038, onset + 0.012);
        voice.gain.gain.exponentialRampToValueAtTime(0.0001, onset + 0.29);
        voice.gain.gain.linearRampToValueAtTime(0, onset + 0.32);
        voice.oscillator.connect(voice.gain);
        voice.gain.connect(context.destination);
        voice.oscillator.onended = () => release(voice, false);
        voice.oscillator.start(onset);
        voice.oscillator.stop(onset + 0.33);
      }
    } catch {
      silence();
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    unlocked = false;
    silence();
    page?.removeEventListener('visibilitychange', onVisibilityChange);
    const current = context;
    context = null;
    if (current && current.state !== 'closed') {
      try { void current.close().catch(() => {}); } catch { /* 音频环境可能已经不可用。 */ }
    }
  }

  return { unlock, play, dispose };
}
