import annotated01 from '@/assets/desk/cet6-annotated-01.jpg';
import annotated02 from '@/assets/desk/cet6-annotated-02.jpg';
import annotated03 from '@/assets/desk/cet6-annotated-03.jpg';
import annotated04 from '@/assets/desk/cet6-annotated-04.jpg';
import examPage from '@/assets/desk/cet6-june-2026.png';
import writingNotes from '@/assets/desk/cet6-writing-notes.jpg';
import desktopImage from '@/assets/desk/study-desktop-blurred.png';
import type { DeskContentKind } from '@/lib/scene/home/DeskExam';
import { ArrowLeft, Minus, Plus, X } from 'lucide-react';
import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, Ref } from 'react';
import './exam-viewer.css';

const pages = [
  {
    src: examPage,
    alt: '六级真题第2套，写作及听力理解',
    x: 31,
    y: 35,
    angle: -14,
  },
  {
    src: annotated01,
    alt: '手写批注试卷，写作与听力第1至4题',
    x: 48,
    y: 47,
    angle: 7,
  },
  {
    src: annotated02,
    alt: '手写批注试卷，听力第5至11题',
    x: 63,
    y: 31,
    angle: -8,
  },
  {
    src: annotated03,
    alt: '手写批注试卷，听力第12至18题',
    x: 29,
    y: 67,
    angle: 11,
  },
  {
    src: annotated04,
    alt: '手写批注试卷，听力第19至25题',
    x: 52,
    y: 72,
    angle: -10,
  },
  { src: writingNotes, alt: '手写作文笔记', x: 71, y: 59, angle: 15 },
];

type ImageView = { zoom: number; x: number; y: number };
const IMAGE_SOFTNESS = 1.6;
type ImageBounds = {
  width: number;
  height: number;
  imageWidth: number;
  imageHeight: number;
};

/** 以 contain 的实际图片边界限制平移，原比例时始终完整居中。 */
export function clampImageView(
  view: ImageView,
  bounds: ImageBounds,
): ImageView {
  const zoom = Math.max(
    1,
    Math.min(4, Number.isFinite(view.zoom) ? view.zoom : 1),
  );
  const ratio = Math.min(
    bounds.width / (bounds.imageWidth || 1),
    bounds.height / (bounds.imageHeight || 1),
  );
  const maxX = Math.max(
    0,
    (bounds.imageWidth * ratio * zoom - bounds.width) / 2,
  );
  const maxY = Math.max(
    0,
    (bounds.imageHeight * ratio * zoom - bounds.height) / 2,
  );
  return {
    zoom,
    x: Math.max(-maxX, Math.min(maxX, view.x)),
    y: Math.max(-maxY, Math.min(maxY, view.y)),
  };
}

export function zoomImageAt(
  view: ImageView,
  zoom: number,
  x: number,
  y: number,
  bounds: ImageBounds,
): ImageView {
  const next = Math.max(1, Math.min(4, zoom));
  const ratio = next / view.zoom;
  return clampImageView(
    { zoom: next, x: x - (x - view.x) * ratio, y: y - (y - view.y) * ratio },
    bounds,
  );
}

export type ImageDetailHandle = {
  handleKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
};

export function ImageDetail({
  ref,
  src,
  alt,
  softness = IMAGE_SOFTNESS,
  onSwipe,
}: { ref?: Ref<ImageDetailHandle>; src: string; alt: string; softness?: number; onSwipe?: (direction: -1 | 1) => void }) {
  const viewport = useRef<HTMLButtonElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  const [view, setView] = useState<ImageView>({ zoom: 1, x: 0, y: 0 });
  const current = useRef(view);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const swipe = useRef<{ pointerId: number; x: number; y: number; startedAt: number } | null>(null);
  const pan = useRef<{ x: number; y: number; view: ImageView } | null>(null);
  const pinch = useRef<{
    distance: number;
    x: number;
    y: number;
    view: ImageView;
  } | null>(null);
  const bounds = (): ImageBounds => ({
    width: viewport.current?.clientWidth || 1,
    height: viewport.current?.clientHeight || 1,
    imageWidth: picture.current?.naturalWidth || 1,
    imageHeight: picture.current?.naturalHeight || 1,
  });
  const apply = (value: ImageView) => {
    const next = clampImageView(value, bounds());
    if (next.zoom > 1) swipe.current = null;
    current.current = next;
    setView(next);
  };
  const zoom = (value: number, clientX?: number, clientY?: number) => {
    const rect = viewport.current!.getBoundingClientRect();
    apply(
      zoomImageAt(
        current.current,
        value,
        (clientX ?? rect.left + rect.width / 2) - rect.left - rect.width / 2,
        (clientY ?? rect.top + rect.height / 2) - rect.top - rect.height / 2,
        bounds(),
      ),
    );
  };
  useEffect(() => {
    const host = viewport.current;
    if (!host) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const delta =
        event.deltaY *
        (event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? host.clientHeight
            : 1);
      zoom(
        current.current.zoom *
          Math.exp(Math.max(-0.2, Math.min(0.2, -delta * 0.002))),
        event.clientX,
        event.clientY,
      );
    };
    const observer = new ResizeObserver(() => apply(current.current));
    observer.observe(host);
    host.addEventListener('wheel', wheel, { passive: false });
    return () => {
      observer.disconnect();
      host.removeEventListener('wheel', wheel);
    };
  }, []);
  const begin = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    swipe.current = onSwipe && event.pointerType === 'touch' && pointers.current.size === 0 && current.current.zoom === 1
      ? { pointerId: event.pointerId, x: event.clientX, y: event.clientY, startedAt: event.timeStamp }
      : null;
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    const points = [...pointers.current.values()];
    if (points.length === 1)
      pan.current = { ...points[0], view: { ...current.current } };
    if (points.length === 2)
      pinch.current = {
        distance: Math.max(
          1,
          Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y),
        ),
        x: (points[0].x + points[1].x) / 2,
        y: (points[0].y + points[1].y) / 2,
        view: { ...current.current },
      };
  };
  const move = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    const points = [...pointers.current.values()];
    const origin = pinch.current;
    if (points.length >= 2 && origin) {
      const nextZoom = Math.max(
        1,
        Math.min(
          4,
          (origin.view.zoom *
            Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)) /
            origin.distance,
        ),
      );
      const rect = viewport.current!.getBoundingClientRect();
      const ratio = nextZoom / origin.view.zoom;
      apply({
        zoom: nextZoom,
        x:
          (points[0].x + points[1].x) / 2 -
          rect.left -
          rect.width / 2 -
          (origin.x - rect.left - rect.width / 2 - origin.view.x) * ratio,
        y:
          (points[0].y + points[1].y) / 2 -
          rect.top -
          rect.height / 2 -
          (origin.y - rect.top - rect.height / 2 - origin.view.y) * ratio,
      });
    } else if (pan.current)
      apply({
        ...pan.current.view,
        x: pan.current.view.x + event.clientX - pan.current.x,
        y: pan.current.view.y + event.clientY - pan.current.y,
      });
  };
  const end = (event: ReactPointerEvent<HTMLButtonElement>, allowSwipe = false) => {
    if (!pointers.current.has(event.pointerId)) return;
    const gesture = swipe.current;
    swipe.current = null;
    const dx = gesture ? event.clientX - gesture.x : 0;
    const dy = gesture ? event.clientY - gesture.y : 0;
    const elapsed = gesture ? event.timeStamp - gesture.startedAt : 0;
    const navigate = allowSwipe && gesture?.pointerId === event.pointerId && pointers.current.size === 1 &&
      current.current.zoom === 1 && elapsed >= 0 && elapsed <= 700 && Math.abs(dx) >= 56 && Math.abs(dx) > Math.abs(dy) * 1.5;
    pointers.current.delete(event.pointerId);
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
    pinch.current = null;
    const remaining = [...pointers.current.values()][0];
    pan.current = remaining
      ? { ...remaining, view: { ...current.current } }
      : null;
    if (navigate) onSwipe?.(dx < 0 ? 1 : -1);
  };
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoom(current.current.zoom + 0.4);
    } else if (event.key === '-') {
      event.preventDefault();
      zoom(current.current.zoom - 0.4);
    } else if (event.key === '0') {
      event.preventDefault();
      apply({ zoom: 1, x: 0, y: 0 });
    } else if (current.current.zoom > 1 && event.key.startsWith('Arrow')) {
      event.preventDefault();
      apply({
        ...current.current,
        x: current.current.x + (event.key === 'ArrowRight' ? -45 : event.key === 'ArrowLeft' ? 45 : 0),
        y: current.current.y + (event.key === 'ArrowDown' ? -45 : event.key === 'ArrowUp' ? 45 : 0),
      });
    }
  };
  useImperativeHandle(ref, () => ({ handleKeyDown }));
  return (
    <>
      <button
        type="button"
        ref={viewport}
        className="exam-image-viewport"
        aria-label={`${alt}，可缩放拖动`}
        aria-description={onSwipe ? '原尺寸可左右滑动切换照片；放大后拖动图片，双指可缩放' : undefined}
        data-image-zoom={view.zoom.toFixed(2)}
        onClick={event => {
          if (event.detail === 0) zoom(current.current.zoom > 1 ? 1 : 2);
        }}
        onPointerDown={begin}
        onPointerMove={move}
        onPointerUp={event => end(event, true)}
        onPointerCancel={event => end(event)}
        onLostPointerCapture={event => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) end(event);
        }}
        onDoubleClick={event =>
          zoom(current.current.zoom > 1 ? 1 : 2, event.clientX, event.clientY)
        }
        onKeyDown={handleKeyDown}
      >
        <img
          ref={picture}
          src={src}
          alt={alt}
          draggable={false}
          onLoad={() => apply(current.current)}
          style={{
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
            // 草稿纸保持轻柔化；电脑源图已经脱敏，直接显示文件里的像素。
            filter: softness > 0 ? `blur(${softness / view.zoom}px)` : 'none',
          }}
        />
      </button>
      <div className="exam-image-controls" aria-label="图片缩放">
        <button
          type="button"
          aria-label="缩小图片"
          disabled={view.zoom <= 1}
          onClick={() => zoom(current.current.zoom - 0.4)}
        >
          <Minus size={18} />
        </button>
        <button
          type="button"
          aria-label="还原图片大小"
          onClick={() => apply({ zoom: 1, x: 0, y: 0 })}
        >
          {Math.round(view.zoom * 100)}%
        </button>
        <button
          type="button"
          aria-label="放大图片"
          disabled={view.zoom >= 4}
          onClick={() => zoom(current.current.zoom + 0.4)}
        >
          <Plus size={18} />
        </button>
      </div>
    </>
  );
}

export function ExamViewer({
  kind,
  onClose,
}: { kind: DeskContentKind; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [offsets, setOffsets] = useState(() =>
    pages.map(() => ({ x: 0, y: 0, z: 0 })),
  );
  const order = useRef(7);
  const drag = useRef<{
    pointerId: number;
    active: boolean;
    index: number;
    x: number;
    y: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const isComputer = kind === 'computer';
  const startDrag = (
    event: ReactPointerEvent<HTMLButtonElement>,
    index: number,
  ) => {
    if (event.button !== 0 || !event.isPrimary) return;
    if (drag.current?.active && drag.current.pointerId !== event.pointerId) return;
    drag.current = {
      pointerId: event.pointerId,
      active: true,
      index,
      x: event.clientX,
      y: event.clientY,
      originX: offsets[index].x,
      originY: offsets[index].y,
      moved: false,
    };
    const z = ++order.current;
    setOffsets(values =>
      values.map((value, i) => (i === index ? { ...value, z } : value)),
    );
    event.currentTarget.focus({ preventScroll: true });
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      drag.current.moved = false;
    }
  };
  const movePaper = (
    event: ReactPointerEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const current = drag.current;
    if (!current?.active || current.pointerId !== event.pointerId || current.index !== index || event.buttons !== 1) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (Math.hypot(dx, dy) < 5 && !current.moved) return;
    current.moved = true;
    const bounds = board.current!.getBoundingClientRect();
    const card = event.currentTarget.getBoundingClientRect();
    const originX = (pages[index].x / 100) * bounds.width;
    const originY = (pages[index].y / 100) * bounds.height;
    const x = Math.max(
      card.width / 2 - originX,
      Math.min(bounds.width - card.width / 2 - originX, current.originX + dx),
    );
    const y = Math.max(
      card.height / 2 - originY,
      Math.min(bounds.height - card.height / 2 - originY, current.originY + dy),
    );
    setOffsets(values =>
      values.map((value, i) => (i === index ? { ...value, x, y } : value)),
    );
  };
  useEffect(() => {
    const focused = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    close.current?.focus();
    return () => focused?.focus();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={`exam-viewer ${isComputer ? 'computer-viewer' : 'paper-viewer'}`}
      aria-label={isComputer ? '电脑界面' : '2026年6月六级草稿纸'}
      onCancel={event => {
        event.preventDefault();
        if (selected !== null) setSelected(null);
        else onClose();
      }}
    >
      <section className="exam-reader">
        <button
          ref={close}
          type="button"
          className="exam-close"
          aria-label="关闭书桌内容"
          onClick={onClose}
        >
          <X size={27} strokeWidth={1.5} />
        </button>
        {!isComputer && selected !== null && (
          <button
            type="button"
            className="exam-back"
            aria-label="回到散落的草稿纸"
            onClick={() => setSelected(null)}
          >
            <ArrowLeft size={23} strokeWidth={1.5} />
          </button>
        )}
        {isComputer ? (
          <ImageDetail src={desktopImage} alt="电脑上的冬日木屋界面" softness={0} />
        ) : selected !== null ? (
          <ImageDetail
            key={selected}
            src={pages[selected].src}
            alt={pages[selected].alt}
          />
        ) : (
          <div className="paper-collage">
            <div
              ref={board}
              className="paper-board"
              aria-label="六张散落的草稿纸"
            >
              {pages.map((page, index) => (
                <button
                  key={page.src}
                  type="button"
                  className="paper-card"
                  aria-label={`查看${page.alt}`}
                  style={{
                    left: `${page.x}%`,
                    top: `${page.y}%`,
                    zIndex: offsets[index].z || index + 1,
                    transform: `translate(-50%, -50%) translate(${offsets[index].x}px, ${offsets[index].y}px) rotate(${page.angle}deg)`,
                  }}
                  onPointerDown={event => startDrag(event, index)}
                  onPointerMove={event => movePaper(event, index)}
                  onPointerUp={event => {
                    if (drag.current?.pointerId === event.pointerId)
                      drag.current.active = false;
                    if (event.currentTarget.hasPointerCapture(event.pointerId))
                      event.currentTarget.releasePointerCapture(
                        event.pointerId,
                      );
                  }}
                  onLostPointerCapture={event => {
                    if (drag.current?.pointerId !== event.pointerId ||
                        event.currentTarget.hasPointerCapture(event.pointerId)) return;
                    drag.current.active = false;
                  }}
                  onPointerCancel={event => {
                    if (drag.current?.pointerId !== event.pointerId) return;
                    if (event.currentTarget.hasPointerCapture(event.pointerId))
                      event.currentTarget.releasePointerCapture(event.pointerId);
                    drag.current = null;
                  }}
                  onClick={event => {
                    if (event.detail === 0 || !drag.current?.moved)
                      setSelected(index);
                  }}
                >
                  <img src={page.src} alt={page.alt} draggable={false} />
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    </dialog>
  );
}
