import interior from '@/assets/audio/warm-cabin.mp3';
import exterior from '@/assets/audio/winter-cabin.mp3';
import type { RefObject } from 'react';

interface Props {
  outdoorRef: RefObject<HTMLAudioElement | null>;
  indoorRef: RefObject<HTMLAudioElement | null>;
}
export function StudioMedia({ outdoorRef, indoorRef }: Props) {
  return (
    <>
      {/* biome-ignore lint/a11y/useMediaCaption: 隐藏的纯环境音，无对白；声音开关已有可访问名称。 */}
      <audio
        hidden
        ref={outdoorRef}
        src={exterior}
        loop
        preload="none"
        data-scene-audio="exterior"
      />
      {/* biome-ignore lint/a11y/useMediaCaption: 隐藏的纯环境音，无对白；声音开关已有可访问名称。 */}
      <audio
        hidden
        ref={indoorRef}
        src={interior}
        loop
        preload="none"
        data-scene-audio="interior"
      />
    </>
  );
}
