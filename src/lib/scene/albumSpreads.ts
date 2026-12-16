import type { MemoryRecord } from './memories';

export interface AlbumSpread {
  left: MemoryRecord;
  right: MemoryRecord | null;
  hasStory: boolean;
  firstPhoto: number;
  lastPhoto: number;
}

export type AlbumPosition =
  | { kind: 'front' }
  | { kind: 'spread'; index: number }
  | { kind: 'back' };

/** 封面与封底各是一张独立单册，照片仍按完整双页组前进。 */
export function albumPositionTarget(
  position: AlbumPosition,
  spreadCount: number,
  direction: -1 | 1,
  openingIndex = 0,
): AlbumPosition | null {
  if (position.kind === 'front') {
    if (direction < 0) return null;
    return spreadCount > 0
      ? { kind: 'spread', index: Math.max(0, Math.min(spreadCount - 1, openingIndex)) }
      : { kind: 'back' };
  }
  if (position.kind === 'back') {
    if (direction > 0) return null;
    return spreadCount > 0 ? { kind: 'spread', index: spreadCount - 1 } : { kind: 'front' };
  }
  const index = position.index + direction;
  if (index < 0) return { kind: 'front' };
  if (index >= spreadCount) return { kind: 'back' };
  return { kind: 'spread', index };
}

function hasRealStory(memory: MemoryRecord) {
  return Boolean(memory.story?.trim()) || Number.isFinite(Date.parse(memory.takenAt || ''));
}

// 每张照片只属于一组；真实文字独占右页，末尾空白不补印照片。
export function albumSpreads(ordered: readonly MemoryRecord[]): AlbumSpread[] {
  const spreads: AlbumSpread[] = [];
  for (let index = 0; index < ordered.length;) {
    const left = ordered[index];
    const hasStory = hasRealStory(left);
    const next = ordered[index + 1];
    const right = !hasStory && next && !hasRealStory(next) ? next : null;
    spreads.push({ left, right, hasStory, firstPhoto: index + 1, lastPhoto: index + (right ? 2 : 1) });
    index += right ? 2 : 1;
  }
  return spreads;
}

export function albumSpreadIndex(spreads: readonly AlbumSpread[], memoryId: string) {
  return spreads.findIndex(spread => spread.left.id === memoryId || spread.right?.id === memoryId);
}

export function albumSpreadTarget(spreads: readonly AlbumSpread[], index: number, direction: -1 | 1) {
  return spreads[index + direction] ?? null;
}

export function albumSpreadRange(spread: AlbumSpread) {
  return spread.firstPhoto === spread.lastPhoto
    ? String(spread.firstPhoto)
    : `${spread.firstPhoto}–${spread.lastPhoto}`;
}
