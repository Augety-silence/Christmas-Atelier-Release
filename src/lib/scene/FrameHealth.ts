/** 有界帧样本；按实际帧间隔统计，不用 CPU 提交时间冒充完整 GPU 耗时。 */
export class FrameHealth {
  private intervals = new Float32Array(240);
  private index = 0;
  private count = 0;
  sample(interval: number) {
    if (!Number.isFinite(interval) || interval <= 0) return;
    this.intervals[this.index] = interval;
    this.index = (this.index + 1) % this.intervals.length;
    this.count = Math.min(this.count + 1, this.intervals.length);
  }
  snapshot() {
    const ordered = Array.from(this.intervals.subarray(0, this.count)).sort((a, b) => a - b);
    const percentile = (fraction: number) => ordered[Math.max(0, Math.ceil(ordered.length * fraction) - 1)] ?? 0;
    return { samples: ordered.length, p50: percentile(0.50), p95: percentile(0.95),
      p99: percentile(0.99), longFrames: ordered.filter(value => value > 25).length };
  }
}
