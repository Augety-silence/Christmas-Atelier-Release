import { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import type { ArrivalPhase } from '@/hooks/useCabinArrival';
import { ScenePreparationRetry } from './ScenePreparationRetry';

interface Props {
  phase: ArrivalPhase;
  onStart: () => void;
  onFullscreen?: () => void;
  fullscreen?: boolean;
  onRetry?: () => void;
}

const PAGES = [
  'Hi',
  '在2026年的末尾，为你准备了一份礼物',
  '让我们开启这一段回忆吧～',
] as const;

export function StudioArrival({ phase, onStart, onFullscreen, fullscreen = false, onRetry }: Props) {
  const [page, setPage] = useState(0);
  const [requested, setRequested] = useState(false);
  const content = useRef<HTMLElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const fullscreenButton = useRef<HTMLButtonElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (phase === 'open') {
      setPage(0);
      setRequested(false);
    } else content.current?.focus({ preventScroll: true });
  }, [phase, requested]);
  useEffect(() => {
    if (requested && phase === 'invitation') {
      setRequested(false);
      onStart();
    }
  }, [requested, phase, onStart]);
  if (phase === 'open') return null;
  return (
    <section ref={content} className="studio-arrival" data-phase={phase}
      tabIndex={-1}
      role="dialog" aria-modal="true" aria-labelledby="arrival-title"
      onKeyDown={event => {
        if (event.key === 'Tab') {
          event.preventDefault();
          const buttons = [next.current, retryButton.current, fullscreenButton.current]
            .filter((button): button is HTMLButtonElement => Boolean(button && !button.disabled));
          const focused = buttons.findIndex(button => button === event.target);
          if (!buttons.length) content.current?.focus();
          else buttons[focused < 0 ? (event.shiftKey ? buttons.length - 1 : 0)
            : (focused + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
        }
        if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
        else if (event.target === content.current && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          next.current?.click();
        }
      }}>
      <div className="arrival-backdrop" />
      <button ref={next} type="button" className="arrival-pages" data-page={page}
        disabled={requested || phase === 'arriving'} aria-busy={requested && phase === 'loading'}
        onClick={() => {
          if (page < PAGES.length - 1) setPage(page + 1);
          else setRequested(true);
        }}>
        <span key={page} id="arrival-title" className="arrival-line cinematic-line" aria-live="polite">{PAGES[page]}</span>
      </button>
      {(phase === 'loading' || requested) && <span className="arrival-loading" role="status" aria-label="正在加载场景">
        <span className="arrival-spinner" aria-hidden="true" />
      </span>}
      {onRetry && <ScenePreparationRetry active={phase === 'loading'} onRetry={onRetry} buttonRef={retryButton} />}
      {onFullscreen && <button ref={fullscreenButton} type="button" className="arrival-fullscreen"
        disabled={phase === 'arriving'} onClick={onFullscreen}
        aria-pressed={fullscreen}
        aria-label={fullscreen ? '退出全屏' : '进入全屏'} title={fullscreen ? '退出全屏' : '进入全屏'}>
        {fullscreen ? <Minimize2 size={21} /> : <Maximize2 size={21} />}
      </button>}
    </section>
  );
}
