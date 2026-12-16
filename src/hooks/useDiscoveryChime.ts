import { useCallback, useEffect, useRef } from 'react';
import { createDiscoveryChime, type DiscoveryChime } from '@/lib/audio/DiscoveryChime';
export function useDiscoveryChime(enabled: boolean) {
  const sound = useRef<DiscoveryChime | null>(null);
  const audible = useRef(enabled);
  audible.current = enabled;
  useEffect(() => {
    const voice = createDiscoveryChime(); sound.current = voice;
    const unlock = (event: Event) => {
      if (event.isTrusted && audible.current) void voice.unlock();
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    return () => {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
      voice.dispose(); sound.current = null;
    };
  }, []);
  useEffect(() => { if (!enabled) sound.current?.play(false); }, [enabled]);
  return useCallback(() => sound.current?.play(audible.current), []);
}
