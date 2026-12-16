import { BookOpen, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState, type MutableRefObject } from 'react';
import type { ChristmasScene } from '@/lib/scene/engine';

type Reading = { open: boolean; index: number; count: number };

export function BookDetailControls({ sceneRef }: {
  sceneRef: MutableRefObject<ChristmasScene | null>;
}) {
  const [reading, setReading] = useState<Reading | null>(() => sceneRef.current?.getGiftBookState() ?? null);
  useEffect(() => {
    const update = (event: Event) => setReading((event as CustomEvent<Reading | null>).detail);
    window.addEventListener('gift-book-change', update);
    return () => window.removeEventListener('gift-book-change', update);
  }, []);
  return <div className="gift-book-controls" aria-label="书籍阅读">
    <button className="studio-icon" type="button" aria-label={reading?.open ? '合上书' : '翻开书'}
      onClick={() => sceneRef.current?.toggleGiftBook()}><BookOpen size={19} /></button>
    {reading?.open && <>
      <button className="studio-icon" type="button" aria-label="上一组双页"
        disabled={reading.index === 0} onClick={() => sceneRef.current?.turnGiftBook(-1)}><ChevronLeft size={19} /></button>
      <span aria-live="polite">{reading.index + 1} / {reading.count}</span>
      <button className="studio-icon" type="button" aria-label="下一组双页"
        disabled={reading.index + 1 >= reading.count} onClick={() => sceneRef.current?.turnGiftBook(1)}><ChevronRight size={19} /></button>
    </>}
  </div>;
}
