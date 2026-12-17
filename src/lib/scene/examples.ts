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
  // 图片请求并行发起，仍按附件顺序加入相册；单张失败不影响其余照片。
  const contexts = trace ? EXAMPLE_PHOTOS.map((_url, index) => trace.forPhoto(index + 1)) : undefined;
  const blobs = EXAMPLE_PHOTOS.map(async (url, index) => {
    const context = contexts?.[index];
    let stage: PhotoStartupStage = 'fetch';
    try {
      context?.begin('fetch');
      const response = await fetch(url);
      context?.end('fetch');
      if (!response.ok) { context?.fail('fetch'); return null; }
      stage = 'blob';
      context?.begin('blob');
      const blob = await response.blob();
      context?.end('blob');
      return blob;
    } catch {
      context?.fail(stage);
      return null;
    }
  });
  for (let i = 0; i < EXAMPLE_PHOTOS.length; i++) {
    const context = contexts?.[i];
    let stage: PhotoStartupStage = 'blob';
    try {
      const blob = await blobs[i];
      if (!isCurrent()) { context?.cancel(); return; }
      if (!blob) continue;
      stage = 'add';
      const file = new File([blob], `photo-${String(i + 1).padStart(2, '0')}.webp`, { type: 'image/webp' });
      context?.begin('add');
      const record = context ? await engine.addPhoto(
        file, false, 'contain', false, EXAMPLE_PHOTOS[i], context,
      ) : await engine.addPhoto(
        file,
        false,
        'contain',
        false,
        EXAMPLE_PHOTOS[i],
      );
      context?.end('add');
      if (!isCurrent()) { context?.cancel(); return; }
      stage = 'accept';
      context?.begin('accept');
      accept(record);
      context?.end('accept');
    } catch {
      context?.fail(stage);
      /* 单张加载失败时继续加载其他照片。 */
    }
  }
  if (isCurrent()) engine.randomizeTreePhotos();
}
