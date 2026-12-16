import type { MemoryRecord } from './memories';

// 未注明日期的照片保留原本的编排位置；只按真实日期排列有日期的照片。
export function memoryTimeline(memories: readonly MemoryRecord[]) {
  const dated = memories
    .map((record, index) => ({
      record,
      index,
      time: Date.parse(record.takenAt || ''),
    }))
    .filter(item => Number.isFinite(item.time))
    .sort((a, b) => a.time - b.time || a.index - b.index);
  let next = 0;
  return memories.map(record =>
    Number.isFinite(Date.parse(record.takenAt || ''))
      ? dated[next++].record
      : record,
  );
}

export function memoryDate(record: MemoryRecord) {
  if (!record.takenAt || !Number.isFinite(Date.parse(record.takenAt)))
    return '';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date(record.takenAt));
}
