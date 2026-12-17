import photo01 from '@/assets/memories/couple/photo-01.webp';
import photo02 from '@/assets/memories/couple/photo-02.webp';
import photo03 from '@/assets/memories/couple/photo-03.webp';
import photo04 from '@/assets/memories/couple/photo-04.webp';
import photo05 from '@/assets/memories/couple/photo-05.webp';
import photo06 from '@/assets/memories/couple/photo-06.webp';
import photo07 from '@/assets/memories/couple/photo-07.webp';
import photo08 from '@/assets/memories/couple/photo-08.webp';
import photo09 from '@/assets/memories/couple/photo-09.webp';
import photo10 from '@/assets/memories/couple/photo-10.webp';
import photo11 from '@/assets/memories/couple/photo-11.webp';
import photo12 from '@/assets/memories/couple/photo-12.webp';
import photo13 from '@/assets/memories/couple/photo-13.webp';
import photo14 from '@/assets/memories/couple/photo-14.webp';
import photo15 from '@/assets/memories/couple/photo-15.webp';
import photo16 from '@/assets/memories/couple/photo-16.webp';
import photo17 from '@/assets/memories/couple/photo-17.webp';
import photo18 from '@/assets/memories/couple/photo-18.webp';
import photo19 from '@/assets/memories/couple/photo-19.webp';
import photo20 from '@/assets/memories/couple/photo-20.webp';
import photo21 from '@/assets/memories/couple/photo-21.webp';
import photo22 from '@/assets/memories/couple/photo-22.webp';
import photo23 from '@/assets/memories/couple/photo-23.webp';
import photo24 from '@/assets/memories/couple/photo-24.webp';
import photo25 from '@/assets/memories/couple/photo-25.webp';
import photo26 from '@/assets/memories/couple/photo-26.webp';
import photo27 from '@/assets/memories/couple/photo-27.webp';
import photo28 from '@/assets/memories/couple/photo-28.webp';
import photo29 from '@/assets/memories/couple/photo-29.webp';
import photo30 from '@/assets/memories/couple/photo-30.webp';
import photo31 from '@/assets/memories/couple/photo-31.webp';
import photo32 from '@/assets/memories/couple/photo-32.webp';
import photo33 from '@/assets/memories/couple/photo-33.webp';
import photo34 from '@/assets/memories/couple/photo-34.webp';
import photo35 from '@/assets/memories/couple/photo-35.webp';
import photo36 from '@/assets/memories/couple/photo-36.webp';
import photo37 from '@/assets/memories/couple/photo-37.webp';
import photo38 from '@/assets/memories/couple/photo-38.webp';
import photo39 from '@/assets/memories/couple/photo-39.webp';
import photo40 from '@/assets/memories/couple/photo-40.webp';
import photo41 from '@/assets/memories/couple/photo-41.webp';
import photo42 from '@/assets/memories/couple/photo-42.webp';
import photo43 from '@/assets/memories/couple/photo-43.webp';
import photo44 from '@/assets/memories/couple/photo-44.webp';
import photo45 from '@/assets/memories/couple/photo-45.webp';
import photo46 from '@/assets/memories/couple/photo-46.webp';
import photo47 from '@/assets/memories/couple/photo-47.webp';
import photo48 from '@/assets/memories/couple/photo-48.webp';
import photo49 from '@/assets/memories/couple/photo-49.webp';
import photo50 from '@/assets/memories/couple/photo-50.webp';
export const EXAMPLE_PHOTOS = [
  photo01, photo02, photo03, photo04, photo05,
  photo06, photo07, photo08, photo09, photo10,
  photo11, photo12, photo13, photo14, photo15,
  photo16, photo17, photo18, photo19, photo20,
  photo21, photo22, photo23, photo24, photo25,
  photo26, photo27, photo28, photo29, photo30,
  photo31, photo32, photo33, photo34, photo35,
  photo36, photo37, photo38, photo39, photo40,
  photo41, photo42, photo43, photo44, photo45,
  photo46, photo47, photo48, photo49, photo50,
];

import type { ChristmasScene } from './engine';
import type { MemoryRecord } from './memories';
import type { PhotoStartupStage, PhotoStartupTrace } from './PhotoStartupTrace';
export async function loadExampleMemories(
  engine: ChristmasScene,
  accept: (record: MemoryRecord) => void,
  isCurrent: () => boolean,
  trace?: PhotoStartupTrace,
) {
  // 有界预取保留原件和附件顺序；当前解码与尚未消费的图片合计最多六张。
  const contexts = trace ? EXAMPLE_PHOTOS.map((_url, index) => trace.forPhoto(index + 1)) : undefined;
  const windowSize = 6, requestTimeout = 15_000;
  const blobs = new Map<number, Promise<Blob | null>>();
  const controllers = new Set<AbortController>();
  let closed = false, next = 0;
  let resolveCancelled!: (value: null) => void;
  const cancelled = new Promise<null>(resolve => { resolveCancelled = resolve; });
  const cancel = () => {
    if (closed) return;
    closed = true;
    contexts?.forEach(context => context?.cancel());
    for (const controller of controllers) controller.abort();
    blobs.clear();
    resolveCancelled(null);
  };
  if (!isCurrent()) { cancel(); return; }
  // 页面卸载或批次替换时，即便正在等待网络/解码也能退出并中止预取。
  const monitor = setInterval(() => { if (!isCurrent()) cancel(); }, 50);

  const fetchPhoto = async (url: string, index: number): Promise<Blob | null> => {
    const context = contexts?.[index];
    let stage: PhotoStartupStage = 'fetch';
    for (let attempt = 0; attempt < 2; attempt++) {
      if (closed || !isCurrent()) { context?.cancel(); return null; }
      const controller = new AbortController();
      controllers.add(controller);
      let rejectAborted!: (reason: Error) => void;
      const aborted = new Promise<never>((_resolve, reject) => { rejectAborted = reject; });
      const onAbort = () => rejectAborted(new Error('照片请求已中止'));
      controller.signal.addEventListener('abort', onAbort, { once: true });
      const timeout = setTimeout(() => controller.abort(), requestTimeout);
      try {
        const request = async () => {
          stage = 'fetch';
          context?.begin('fetch');
          const response = await fetch(url, { signal: controller.signal });
          if (controller.signal.aborted || closed || !isCurrent()) return null;
          context?.end('fetch');
          if (!response.ok) throw new Error('照片响应未就绪');
          stage = 'blob';
          context?.begin('blob');
          const blob = await response.blob();
          if (controller.signal.aborted || closed || !isCurrent()) return null;
          context?.end('blob');
          return blob;
        };
        return await Promise.race([request(), aborted]);
      } catch {
        if (closed || !isCurrent()) { context?.cancel(); return null; }
        // 网络、读取或超时最多重试一次，单图失败不会堵住整批。
        if (attempt === 1) context?.fail(stage);
      } finally {
        clearTimeout(timeout);
        controller.signal.removeEventListener('abort', onAbort);
        controllers.delete(controller);
      }
    }
    return null;
  };
  const fillWindow = () => {
    while (!closed && blobs.size < windowSize && next < EXAMPLE_PHOTOS.length) {
      const index = next++;
      blobs.set(index, fetchPhoto(EXAMPLE_PHOTOS[index], index));
    }
  };
  fillWindow();
  try {
    for (let i = 0; i < EXAMPLE_PHOTOS.length; i++) {
      const context = contexts?.[i];
      let stage: PhotoStartupStage = 'blob';
      try {
        const blob = await Promise.race([blobs.get(i)!, cancelled]);
        if (closed || !isCurrent()) { cancel(); return; }
        if (!blob) continue;
        stage = 'add';
        const file = new File([blob], `photo-${String(i + 1).padStart(2, '0')}.webp`, { type: 'image/webp' });
        context?.begin('add');
        const added = context ? engine.addPhoto(
          file, false, 'contain', false, EXAMPLE_PHOTOS[i], context,
        ) : engine.addPhoto(file, false, 'contain', false, EXAMPLE_PHOTOS[i]);
        const record = await Promise.race([added, cancelled]);
        if (closed || !isCurrent()) { cancel(); return; }
        context?.end('add');
        if (!record) continue;
        stage = 'accept';
        context?.begin('accept');
        accept(record);
        context?.end('accept');
      } catch {
        if (closed || !isCurrent()) { cancel(); return; }
        context?.fail(stage);
        /* 单张加载失败时继续加载其他照片。 */
      } finally {
        blobs.delete(i);
        fillWindow();
      }
    }
    if (isCurrent()) engine.randomizeTreePhotos();
  } finally {
    clearInterval(monitor);
    if (!isCurrent()) cancel();
    blobs.clear();
  }
}
