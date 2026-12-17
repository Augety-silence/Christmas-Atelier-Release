/** 60Hz提交使用小幅时钟容差；长停顿后重建基准，避免补交过期画面。 */
export function frameDeadline(previous: number, timestamp: number): number | null {
  if (!Number.isFinite(timestamp) || timestamp < 0) return null;
  const interval = 1000 / 60;
  if (!Number.isFinite(previous) || previous <= 0 || timestamp - previous > interval * 4)
    return timestamp + interval;
  if (timestamp + 1.25 < previous) return null;
  return previous + interval;
}
