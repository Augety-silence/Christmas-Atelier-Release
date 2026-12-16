import { useEffect, type RefObject } from 'react';

type KeyboardAccess = { lock(keys: string[]): Promise<void>; unlock(): void };

/** 支持 Keyboard Lock 的浏览器让短按 Esc 留给详情，长按仍保留浏览器退出。 */
export function useFullscreenKeyboard(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const keyboard = (navigator as Navigator & { keyboard?: KeyboardAccess }).keyboard;
    let generation = 0;
    const sync = async () => {
      const token = ++generation;
      if (!document.fullscreenElement) {
        keyboard?.unlock();
        if (root.current) root.current.dataset.escapeLock = 'off';
        return;
      }
      if (!keyboard?.lock) {
        if (root.current) root.current.dataset.escapeLock = 'unsupported';
        return;
      }
      try {
        await keyboard.lock(['Escape']);
        if (!document.fullscreenElement) { keyboard.unlock(); return; }
        if (token !== generation) return;
        if (root.current) root.current.dataset.escapeLock = 'locked';
      } catch {
        if (token === generation && root.current) root.current.dataset.escapeLock = 'denied';
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !document.fullscreenElement) return;
      // 原生 dialog 和三维详情各自消费 Escape，保持既有关闭与相机恢复路径。
      if (document.querySelector('dialog[open]') || root.current?.classList.contains('gift-viewing') ||
          root.current?.querySelector('[data-exhibit-state="moving"]')) return;
      if (root.current?.querySelector('.studio-panel')) {
        event.preventDefault();
        return;
      }
      if (root.current?.dataset.escapeLock === 'locked') {
        event.preventDefault();
        void document.exitFullscreen().catch(() => {});
      }
    };
    document.addEventListener('fullscreenchange', sync);
    window.addEventListener('keydown', escape);
    void sync();
    return () => {
      generation++;
      document.removeEventListener('fullscreenchange', sync);
      window.removeEventListener('keydown', escape);
      keyboard?.unlock();
    };
  }, [root]);
}
