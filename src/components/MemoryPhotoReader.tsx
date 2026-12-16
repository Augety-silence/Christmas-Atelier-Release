import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { MemoryRecord } from '@/lib/scene/memories';
import { ImageDetail, type ImageDetailHandle } from './ExamViewer';
import './memory-photo-reader.css';

export function MemoryPhotoReader({ memory, number, total, onPrevious, onNext, onReturn, onClose }: {
  memory: MemoryRecord;
  number: number;
  total: number;
  onPrevious?: () => void;
  onNext?: () => void;
  onReturn: () => void;
  onClose: () => void;
}) {
  const back = useRef<HTMLButtonElement>(null);
  const image = useRef<ImageDetailHandle>(null);
  useEffect(() => { back.current?.focus({ preventScroll: true }); }, []);
  return <section className="memory-photo-reader" aria-label={`第 ${number} 张照片原图`}
    onKeyDown={event => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      image.current?.handleKeyDown(event);
      if (event.defaultPrevented) return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        if (event.key === 'ArrowLeft') onPrevious?.();
        else onNext?.();
      }
    }}>
    <button ref={back} type="button" className="memory-photo-back" onClick={onReturn}
      aria-label="返回相册"><ArrowLeft size={22} /><span>返回相册</span></button>
    <button type="button" className="memory-photo-close" onClick={onClose}
      aria-label="关闭相册"><X size={24} /></button>
    <nav className="memory-photo-navigation" aria-label="原图浏览">
      <button type="button" onClick={onPrevious} disabled={!onPrevious}
        aria-label="上一张照片"><ArrowLeft size={20} /></button>
      <span aria-live="polite" aria-atomic="true">{number} / {total}</span>
      <button type="button" onClick={onNext} disabled={!onNext}
        aria-label="下一张照片"><ArrowRight size={20} /></button>
    </nav>
    <ImageDetail ref={image} key={memory.id} src={memory.src} alt={`第 ${number} 张照片`} softness={0}
      onSwipe={direction => { if (direction > 0) onNext?.(); else onPrevious?.(); }} />
  </section>;
}
