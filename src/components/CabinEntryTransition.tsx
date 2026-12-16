import { useEffect, useState } from 'react';

const FIRST = '或许有一天，我们会住在雪原的木屋';
const SECOND = '那时我希望，柴火的噼啪伴我们入眠';

/** 文案按时间切换，遮罩只在木屋实际完成绘制后退场。 */
export function CabinEntryTransition({ rendered, travelling, onComplete }: {
  rendered: boolean;
  travelling: boolean;
  onComplete: () => void;
}) {
  const [second, setSecond] = useState(false);
  const [secondShown, setSecondShown] = useState(false);
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [read, setRead] = useState(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const change = window.setTimeout(() => setSecond(true), 2000);
    return () => window.clearTimeout(change);
  }, []);
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => setReduced(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    // 动画真正显示第二句后再计时，避免繁忙主线程提前收走文案。
    if (!(reduced ? second : secondShown)) return;
    const finish = window.setTimeout(() => setRead(true), 2000);
    return () => window.clearTimeout(finish);
  }, [second, secondShown, reduced]);
  useEffect(() => {
    if (rendered && !travelling && read) setLeaving(true);
  }, [rendered, travelling, read]);
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(onComplete, 320);
    return () => window.clearTimeout(timer);
  }, [leaving, onComplete]);
  return <div className="cabin-entry-message" data-leaving={leaving}
    role="status" aria-live="polite" aria-atomic="true">
    <span className="cinematic-line cabin-entry-first" aria-hidden={second}>{FIRST}</span>
    <span className="cinematic-line cabin-entry-second" aria-hidden={!second}
      onAnimationEnd={event => {
        if (event.animationName === 'cabin-entry-second') setSecondShown(true);
      }}>{SECOND}</span>
  </div>;
}
