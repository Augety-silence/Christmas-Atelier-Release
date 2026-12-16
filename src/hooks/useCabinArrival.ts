import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { ChristmasScene } from '@/lib/scene/engine';

export type ArrivalPhase = 'loading' | 'invitation' | 'arriving' | 'open';
const SEEN = 'christmas-atelier-arrival-v2';

function initialPhase(): ArrivalPhase {
  try { return localStorage.getItem(SEEN) ? 'open' : 'loading'; }
  catch { return 'loading'; }
}

export function useCabinArrival(scene: MutableRefObject<ChristmasScene | null>, prepared: boolean) {
  const [phase, setPhase] = useState<ArrivalPhase>(initialPhase);
  const wasActive = useRef(phase !== 'open');
  const remember = useCallback(() => {
    try { localStorage.setItem(SEEN, 'seen'); } catch { /* 隐私模式不阻断浏览。 */ }
    setPhase('open');
  }, []);
  useEffect(() => {
    if (prepared && phase === 'loading') setPhase('invitation');
  }, [prepared, phase]);
  useEffect(() => {
    if (phase !== 'open') { wasActive.current = true; return; }
    if (!wasActive.current) return;
    wasActive.current = false;
    const frame = requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.studio-dock .room-action')?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [phase]);
  const start = useCallback(() => {
    if (!prepared || phase !== 'invitation' || !scene.current) return;
    setPhase('arriving');
    if (!scene.current.beginArrival(remember)) setPhase('invitation');
  }, [prepared, phase, scene, remember]);
  const skip = useCallback(() => {
    scene.current?.finishArrival();
    remember();
  }, [scene, remember]);
  useEffect(() => {
    if (phase === 'open') return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.fullscreenElement) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      skip();
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [phase, skip]);
  const replay = () => {
    if (!scene.current?.canReplayArrival) return false;
    setPhase(prepared ? 'invitation' : 'loading');
    return true;
  };
  return { phase, active: phase !== 'open', start, skip, replay };
}
