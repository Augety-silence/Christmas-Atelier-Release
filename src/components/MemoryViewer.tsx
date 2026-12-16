import frontCover from '@/assets/memories/album/front-cover.webp';
import backCover from '@/assets/memories/album/back-cover.webp';
import type { MemoryRecord } from '@/lib/scene/memories';
import { memoryDate, memoryTimeline } from '@/lib/scene/memoryTimeline';
import { albumSpreads, albumSpreadIndex, albumSpreadRange, albumPositionTarget, type AlbumPosition, type AlbumSpread } from '@/lib/scene/albumSpreads';
import { ArrowLeft, ArrowRight, Images, Pause, Play, TreePine, X } from 'lucide-react';
import { type CSSProperties, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MemoryPhotoReader } from './MemoryPhotoReader';

interface Props {
  memory: MemoryRecord;
  memories: MemoryRecord[];
  initialStage?: 'front' | 'spread';
  onClose: () => void;
  onSelect: (id: string) => void;
}

function Polaroid({ memory, number, onOpen }: {
  memory: MemoryRecord; number: number; onOpen?: (memory: MemoryRecord) => void;
}) {
  const frame = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const card = frame.current;
    const page = card?.parentElement;
    if (!card || !page) return;
    let previousWidth = '';
    const fit = () => {
      const p = getComputedStyle(page), c = getComputedStyle(card);
      const number = (value: string) => parseFloat(value) || 0;
      const width = page.clientWidth - number(p.paddingLeft) - number(p.paddingRight) - 18;
      const height = page.clientHeight - number(p.paddingTop) - number(p.paddingBottom) - 24;
      const px = number(c.paddingLeft) + number(c.paddingRight) + number(c.borderLeftWidth) + number(c.borderRightWidth);
      const py = number(c.paddingTop) + number(c.paddingBottom) + number(c.borderTopWidth) + number(c.borderBottomWidth);
      const matrix = new DOMMatrixReadOnly(c.transform === 'none' ? undefined : c.transform);
      const angle = Math.abs(Math.atan2(matrix.b, matrix.a));
      const cos = Math.cos(angle), sin = Math.sin(angle), aspect = memory.aspect || 0.8;
      const imageHeight = Math.max(8, Math.min(
        (width - px * cos - py * sin) / (aspect * cos + sin),
        (height - px * sin - py * cos) / (aspect * sin + cos),
      ));
      const nextWidth = `${imageHeight * aspect + px}px`;
      if (nextWidth !== previousWidth) {
        card.style.setProperty('--polaroid-width', nextWidth);
        previousWidth = nextWidth;
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(page);
    return () => observer.disconnect();
  }, [memory.aspect]);
  return (
    <figure ref={frame} className="polaroid-photo" data-memory-id={memory.id} style={{ '--photo-aspect': memory.aspect || 0.8 } as CSSProperties}>
      <span className="photo-tape tape-left" aria-hidden="true" />
      <span className="photo-tape tape-right" aria-hidden="true" />
      {onOpen ? <button type="button" className="polaroid-open" aria-label={`放大第 ${number} 张照片`}
        onClick={() => onOpen(memory)}>
        <img src={memory.src} alt={memory.example ? '冬日风景' : '收藏照片'} />
      </button> : <img src={memory.src} alt={memory.example ? '冬日风景' : '收藏照片'} />}
    </figure>
  );
}

function SpreadPages({ spread, onOpen }: { spread: AlbumSpread; onOpen?: (memory: MemoryRecord) => void }) {
  const date = memoryDate(spread.left);
  return <>
    <div className="book-page photo-page">
      <Polaroid memory={spread.left} number={spread.firstPhoto} onOpen={onOpen} />
      <div className="book-page-number">{String(spread.firstPhoto).padStart(2, '0')}</div>
    </div>
    <div className={`book-page ${spread.hasStory ? 'story-page' : 'photo-page companion-page'}`}>
      {spread.hasStory ? <>
        <span className="book-chapter">{String(spread.firstPhoto).padStart(2, '0')}</span>
        <div className="memory-story">
          <span className="story-tape" aria-hidden="true" />
          {date && <time dateTime={spread.left.takenAt}>{date}</time>}
          {spread.left.story?.trim() && <p>{spread.left.story}</p>}
        </div>
      </> : spread.right ? <>
        <Polaroid memory={spread.right} number={spread.lastPhoto} onOpen={onOpen} />
        <div className="book-page-number">{String(spread.lastPhoto).padStart(2, '0')}</div>
      </> : <span className="book-empty-page" aria-label="空白页" />}
    </div>
  </>;
}

export function MemoryViewer({ memory, memories, initialStage = 'front', onClose, onSelect }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const timelineToggle = useRef<HTMLButtonElement>(null);
  const timelineId = useId();
  const [timelineOpen, setTimelineOpen] = useState(false);
  const transitionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ordered = useMemo(() => memoryTimeline(memories), [memories]);
  const spreads = useMemo(() => albumSpreads(ordered), [ordered]);
  const index = Math.max(0, albumSpreadIndex(spreads, memory.id));
  const spread = spreads[index];
  const [stage, setStage] = useState<'front' | 'spread' | 'back'>(initialStage);
  const previous = useRef({ spread, index, stage });
  const [playing, setPlaying] = useState(false);
  const [visible, setVisible] = useState(!document.hidden);
  const [enlarged, setEnlarged] = useState<MemoryRecord | null>(null);
  const photoReturnId = useRef<string | null>(null);
  const [turn, setTurn] = useState<{
    spread: AlbumSpread;
    direction: number;
  } | null>(null);

  useEffect(() => {
    if (enlarged || !photoReturnId.current) return;
    const origin = Array.from(dialog.current?.querySelectorAll<HTMLElement>('[data-memory-id]') || [])
      .find(card => card.dataset.memoryId === photoReturnId.current);
    origin?.querySelector<HTMLButtonElement>('.polaroid-open')?.focus({ preventScroll: true });
    photoReturnId.current = null;
  }, [enlarged]);

  const openPhoto = (photo: MemoryRecord) => {
    setPlaying(false);
    if (transitionTimer.current !== null) clearTimeout(transitionTimer.current);
    transitionTimer.current = null;
    setTurn(null);
    photoReturnId.current = photo.id;
    setEnlarged(photo);
  };
  const enlargedIndex = enlarged ? ordered.findIndex(photo => photo.id === enlarged.id) : -1;
  const returnToAlbum = () => {
    if (enlarged) {
      const target = albumSpreadIndex(spreads, enlarged.id);
      if (target >= 0) onSelect(spreads[target].left.id);
    }
    setEnlarged(null);
  };

  useEffect(() => {
    const focused = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const resetTurn = () => {
      if (transitionTimer.current !== null) clearTimeout(transitionTimer.current);
      transitionTimer.current = null;
      setTurn(null);
    };
    const visibility = () => {
      setVisible(!document.hidden);
      if (document.hidden) resetTurn();
    };
    const motion = () => { if (reducedMotion.matches) resetTurn(); };
    document.addEventListener('visibilitychange', visibility);
    reducedMotion.addEventListener('change', motion);
    return () => {
      if (transitionTimer.current !== null) clearTimeout(transitionTimer.current);
      document.removeEventListener('visibilitychange', visibility);
      reducedMotion.removeEventListener('change', motion);
      focused?.focus();
    };
  }, []);

  useLayoutEffect(() => {
    const modal = dialog.current;
    if (!modal?.open) return;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && modal.contains(focused) &&
      !(focused instanceof HTMLButtonElement && focused.disabled)) return;
    const selector = stage === 'front'
      ? '.book-cover-page'
      : stage === 'back'
        ? '.book-controls button[aria-label="上一页"]'
        : '.book-controls button[aria-label="下一页"]';
    modal.querySelector<HTMLButtonElement>(selector)?.focus({ preventScroll: true });
  }, [stage]);

  useEffect(() => {
    if (stage === 'spread' && previous.current.stage === 'spread' && previous.current.spread?.left.id !== spread?.left.id) {
      if (transitionTimer.current !== null) clearTimeout(transitionTimer.current);
      transitionTimer.current = null;
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setTurn({
          spread: previous.current.spread,
          direction: index > previous.current.index ? 1 : -1,
        });
        transitionTimer.current = setTimeout(() => {
          transitionTimer.current = null;
          setTurn(null);
        }, 420);
      } else setTurn(null);
    }
    if (stage !== 'spread') {
      if (transitionTimer.current !== null) clearTimeout(transitionTimer.current);
      transitionTimer.current = null;
      setTurn(null);
    }
    previous.current = { spread, index, stage };
  }, [spread, index, stage]);

  useLayoutEffect(() => {
    const timeline = strip.current;
    if (!timelineOpen || enlarged || !timeline) return;
    const selected = Array.from(timeline.querySelectorAll<HTMLElement>('[aria-current="true"]'));
    if (!selected.length) return;
    const start = Math.min(...selected.map(item => item.offsetLeft)) - 12;
    const end = Math.max(...selected.map(item => item.offsetLeft + item.offsetWidth)) + 12;
    if (start < timeline.scrollLeft) timeline.scrollLeft = Math.max(0, start);
    else if (end > timeline.scrollLeft + timeline.clientWidth)
      timeline.scrollLeft = end - timeline.clientWidth;
  }, [spread, index, stage, timelineOpen, enlarged]);

  useEffect(() => {
    const modal = dialog.current;
    if (!modal?.open) return;
    modal.scrollTop = 0;
  }, [timelineOpen]);

  useEffect(() => {
    const timeline = strip.current;
    if (!timelineOpen || enlarged || !timeline) return;
    const wheel = (event: WheelEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
        !event.cancelable || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? timeline.clientWidth : 1;
      const maximum = Math.max(0, timeline.scrollWidth - timeline.clientWidth);
      const next = Math.max(0, Math.min(maximum, timeline.scrollLeft + event.deltaY * unit));
      if (Math.abs(next - timeline.scrollLeft) < 0.5) return;
      event.preventDefault();
      timeline.scrollLeft = next;
    };
    timeline.addEventListener('wheel', wheel, { passive: false });
    return () => timeline.removeEventListener('wheel', wheel);
  }, [timelineOpen, enlarged]);

  const move = useCallback(
    (direction: -1 | 1) => {
      const position: AlbumPosition = stage === 'spread' ? { kind: stage, index } : { kind: stage };
      const target = albumPositionTarget(position, spreads.length, direction, index);
      if (!target) return;
      setStage(target.kind);
      if (target.kind === 'spread') onSelect(spreads[target.index].left.id);
      if (target.kind === 'back') setPlaying(false);
    },
    [stage, spreads, index, onSelect],
  );

  const navigate = (direction: -1 | 1) => {
    setPlaying(false);
    move(direction);
  };

  useEffect(() => {
    if (!visible || !playing || stage === 'back') return;
    const timer = setTimeout(() => move(1), stage === 'front' ? 2400 : 5600);
    return () => clearTimeout(timer);
  }, [visible, playing, stage, index, move]);

  const togglePlaying = () => {
    if (!playing && stage !== 'spread' && spreads.length) {
      onSelect(spreads[0].left.id);
      if (stage === 'back') setStage('front');
    }
    setPlaying(value => !value);
  };

  const selectSpread = (id: string) => {
    const selectedIndex = albumSpreadIndex(spreads, id);
    if (selectedIndex < 0) return;
    setPlaying(false);
    setStage('spread');
    onSelect(spreads[selectedIndex].left.id);
  };

  const selectCover = (side: 'front' | 'back') => {
    setPlaying(false);
    setStage(side);
  };

  return (
    <dialog
      ref={dialog}
      className="memory-viewer album-book-viewer"
      aria-label="回忆相册"
      data-book-open={stage === 'spread'}
      data-album-stage={stage}
      data-timeline-open={timelineOpen}
      data-photo-detail-open={Boolean(enlarged)}
      onCancel={event => {
        event.preventDefault();
        if (enlarged) returnToAlbum();
        else onClose();
      }}
      onKeyDown={event => {
        if (enlarged) return;
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          event.preventDefault();
          navigate(event.key === 'ArrowRight' ? 1 : -1);
        }
        if (
          event.code === 'Space' &&
          !(
            event.target instanceof HTMLElement &&
            event.target.closest('button')
          )
        ) {
          event.preventDefault();
          togglePlaying();
        }
      }}
    >
      {enlarged ? <MemoryPhotoReader memory={enlarged}
        number={enlargedIndex + 1} total={ordered.length}
        onPrevious={enlargedIndex > 0 ? () => openPhoto(ordered[enlargedIndex - 1]) : undefined}
        onNext={enlargedIndex < ordered.length - 1 ? () => openPhoto(ordered[enlargedIndex + 1]) : undefined}
        onReturn={returnToAlbum} onClose={onClose} /> : <>
      <header className="album-header">
        <h2><TreePine size={19} strokeWidth={1.4} aria-hidden="true" />冬日来信</h2>
        <span>
          {stage === 'front' ? '封面' : stage === 'back' ? '封底' : spread ? albumSpreadRange(spread) : ''} / {ordered.length}
        </span>
        <button
          type="button"
          className="studio-icon"
          onClick={onClose}
          aria-label="关闭相册"
        >
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div className="keepsake-book" data-album-stage={stage}>
        {stage === 'front' ? (
          <button type="button" className="book-cover-page" onClick={() => navigate(1)} aria-label="打开相册">
            <img src={frontCover} alt="相册封面" />
          </button>
        ) : stage === 'back' ? (
          <div className="book-cover-page book-back-cover">
            <img src={backCover} alt="相册封底" />
          </div>
        ) : spread ? <>
          <div className="book-spread" data-spread-index={index}>
            <SpreadPages spread={spread} onOpen={openPhoto} />
          </div>
          {turn && <div
            key={turn.spread.left.id}
            className={`book-spread turning-spread ${turn.direction > 0 ? 'turn-forward' : 'turn-backward'}`}
            aria-hidden="true"
          ><SpreadPages spread={turn.spread} /></div>}
        </> : null}
      </div>
      <div className="book-controls">
        <button
          type="button"
          className="studio-icon"
          disabled={stage === 'front'}
          onClick={() => navigate(-1)}
          aria-label="上一页"
        >
          <ArrowLeft size={19} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="book-play"
          onClick={togglePlaying}
          disabled={!spreads.length}
          aria-label={playing ? '暂停自动翻页' : '按时间线播放'}
          aria-pressed={playing}
        >
          {playing ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
        </button>
        <button
          type="button"
          className="studio-icon"
          disabled={stage === 'back'}
          onClick={() => navigate(1)}
          aria-label="下一页"
        >
          <ArrowRight size={19} aria-hidden="true" />
        </button>
        <button
          ref={timelineToggle}
          type="button"
          className="studio-icon book-index-toggle"
          onClick={() => {
            if (timelineOpen) timelineToggle.current?.focus({ preventScroll: true });
            setTimelineOpen(value => !value);
          }}
          aria-label="照片目录"
          aria-expanded={timelineOpen}
          aria-controls={timelineId}
        >
          <Images size={19} aria-hidden="true" />
        </button>
      </div>
      <div ref={strip} id={timelineId} className="book-timeline" hidden={!timelineOpen} aria-label="照片时间线">
        <button type="button" className="book-moment cover-moment" aria-current={stage === 'front'}
          onClick={() => selectCover('front')} aria-label="相册封面">
          <img src={frontCover} alt="" loading="lazy" decoding="async" /><span>封面</span>
        </button>
        {ordered.map((item, i) => (
          <button
            key={item.id}
            type="button"
            aria-current={stage === 'spread' && (item.id === spread?.left.id || item.id === spread?.right?.id)}
            className="book-moment"
            onClick={() => selectSpread(item.id)}
            aria-label={`第 ${i + 1} 张照片${memoryDate(item) ? `，${memoryDate(item)}` : ''}`}
          >
            <img src={item.src} alt="" loading="lazy" decoding="async" />
            <span>{memoryDate(item) || String(i + 1).padStart(2, '0')}</span>
            {stage === 'spread' && (item.id === spread?.left.id || item.id === spread?.right?.id) && (
              <i
                key={`${spread.left.id}-${playing}-${visible}`}
                className="moment-progress"
                data-playing={playing && visible}
              />
            )}
          </button>
        ))}
        <button type="button" className="book-moment cover-moment" aria-current={stage === 'back'}
          onClick={() => selectCover('back')} aria-label="相册封底">
          <img src={backCover} alt="" loading="lazy" decoding="async" /><span>封底</span>
        </button>
      </div>
      </>}
    </dialog>
  );
}
