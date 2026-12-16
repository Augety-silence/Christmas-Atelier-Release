import React, { useEffect, useState, type RefObject } from 'react';

/** 长时间准备时提供手动恢复入口，资源等待仍由场景控制。 */
export function ScenePreparationRetry({ active, onRetry, buttonRef }: {
  active: boolean;
  onRetry: () => void;
  buttonRef?: RefObject<HTMLButtonElement | null>;
}) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setShown(false);
    if (!active) return;
    const timer = window.setTimeout(() => {
      if (!cancelled) setShown(true);
    }, 30000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [active]);
  if (!active || !shown) return null;
  return <button ref={buttonRef} type="button" className="scene-preparation-retry" onClick={onRetry}>
    重新加载
  </button>;
}
