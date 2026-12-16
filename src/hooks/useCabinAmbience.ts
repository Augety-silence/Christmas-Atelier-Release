import { useCallback, useEffect, useRef, useState } from 'react';

const LEVELS = { exterior: 0.26, interior: 0.22 };

export function useCabinAmbience() {
  const outdoorRef = useRef<HTMLAudioElement>(null);
  const indoorRef = useRef<HTMLAudioElement>(null);
  const inside = useRef(false);
  const enabledRef = useRef(true);
  const activated = useRef(false);
  const epoch = useRef(0);
  const disposed = useRef(false);
  const pendingStart = useRef<{ player: HTMLAudioElement; token: number; promise: Promise<void> } | null>(null);
  const pendingUnlock = useRef(new Map<HTMLAudioElement, Promise<void>>());
  const fadeTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [playing, setPlaying] = useState(false);
  const [enabled, setEnabled] = useState(true);

  const fade = useCallback((outsideLevel: number, insideLevel: number) => {
    if (disposed.current) return;
    if (fadeTimer.current) clearInterval(fadeTimer.current);
    const outside = outdoorRef.current;
    const room = indoorRef.current;
    if (!outside || !room) return;
    const fromOutside = outside.volume;
    const fromInside = room.volume;
    const began = performance.now();
    fadeTimer.current = setInterval(() => {
      const progress = Math.min(1, (performance.now() - began) / 1200);
      const smooth = progress * progress * (3 - 2 * progress);
      outside.volume = fromOutside + (outsideLevel - fromOutside) * smooth;
      room.volume = fromInside + (insideLevel - fromInside) * smooth;
      if (progress === 1) {
        if (fadeTimer.current) clearInterval(fadeTimer.current);
        fadeTimer.current = null;
        if (outsideLevel === 0) outside.pause();
        if (insideLevel === 0) room.pause();
      }
    }, 40);
  }, []);

  const start = useCallback((): Promise<void> => {
    if (disposed.current) return Promise.resolve();
    const player = inside.current ? indoorRef.current : outdoorRef.current;
    const pending = pendingStart.current;
    if (player && enabledRef.current && pending?.player === player && pending.token === epoch.current)
      return pending.promise;
    const token = ++epoch.current;
    pendingStart.current = null;
    if (fadeTimer.current) clearInterval(fadeTimer.current);
    fadeTimer.current = null;
    enabledRef.current = true;
    setEnabled(true);
    if (!player) return Promise.resolve();
    fade(
      inside.current ? 0 : LEVELS.exterior,
      inside.current ? LEVELS.interior : 0,
    );
    try {
      // 在真实手势中同步 play；待决期间复用同一 Promise，不反复重启淡入。
      const promise = player.play().then(() => {
        if (disposed.current || token !== epoch.current) {
          const active = inside.current ? indoorRef.current : outdoorRef.current;
          if (disposed.current || !enabledRef.current || player !== active) player.pause();
          return;
        }
        activated.current = true;
        setPlaying(true);
      }).catch(error => {
        if (disposed.current || token !== epoch.current) return;
        setPlaying(false);
        throw error;
      }).finally(() => {
        if (pendingStart.current?.promise === promise) pendingStart.current = null;
      });
      pendingStart.current = { player, token, promise };
      return promise;
    } catch (error) {
      if (disposed.current || token !== epoch.current) return Promise.resolve();
      setPlaying(false);
      return Promise.reject(error);
    }
  }, [fade]);

  // 在推门点击中解锁两轨，门槛处的异步切换不会再被自动播放策略阻断。
  const prepare = useCallback(() => {
    if (disposed.current || !enabledRef.current) return;
    void start().catch(() => {});
    const player = inside.current ? outdoorRef.current : indoorRef.current;
    if (player && player.paused && !pendingUnlock.current.has(player)) {
      player.volume = 0;
      try {
        const promise = player
          .play()
          .then(() => {
            const active = inside.current
              ? indoorRef.current
              : outdoorRef.current;
            if (disposed.current || player !== active || !enabledRef.current) player.pause();
          })
          .catch(() => {})
          .finally(() => {
            if (pendingUnlock.current.get(player) === promise) pendingUnlock.current.delete(player);
          });
        pendingUnlock.current.set(player, promise);
      } catch { /* 非活跃轨解锁失败不阻断当前环境音，下次手势可重试。 */ }
    }
  }, [start]);

  const stop = useCallback(() => {
    epoch.current++;
    pendingStart.current = null;
    pendingUnlock.current.clear();
    enabledRef.current = false;
    setEnabled(false);
    setPlaying(false);
    fade(0, 0);
  }, [fade]);

  const setRoom = useCallback(
    async (value: boolean) => {
      if (inside.current !== value) {
        epoch.current++;
        pendingStart.current = null;
        pendingUnlock.current.clear();
      }
      inside.current = value;
      if (enabledRef.current) await start();
    },
    [start],
  );

  const toggle = useCallback(async () => {
    if (enabledRef.current && activated.current) stop();
    else await start();
  }, [start, stop]);

  useEffect(() => {
    disposed.current = false;
    const outside = outdoorRef.current;
    const room = indoorRef.current;
    if (!outside || !room) return;
    outside.volume = room.volume = 0;
    const activate = (event: Event) => {
      if (activated.current || !enabledRef.current) return;
      if (
        event.target instanceof HTMLElement &&
        event.target.closest('button,input,a')
      )
        return;
      void start().catch(() => {});
    };
    const pauseWhenHidden = () => {
      if (!document.hidden && activated.current && enabledRef.current)
        void start().catch(() => {});
    };
    window.addEventListener('pointerdown', activate);
    window.addEventListener('keydown', activate);
    document.addEventListener('visibilitychange', pauseWhenHidden);
    return () => {
      disposed.current = true;
      epoch.current++;
      pendingStart.current = null;
      pendingUnlock.current.clear();
      if (fadeTimer.current) clearInterval(fadeTimer.current);
      fadeTimer.current = null;
      outside.pause();
      room.pause();
      window.removeEventListener('pointerdown', activate);
      window.removeEventListener('keydown', activate);
      document.removeEventListener('visibilitychange', pauseWhenHidden);
    };
  }, [start]);

  return {
    outdoorRef,
    indoorRef,
    playing,
    enabled,
    start,
    stop,
    toggle,
    setRoom,
    prepare,
  };
}
