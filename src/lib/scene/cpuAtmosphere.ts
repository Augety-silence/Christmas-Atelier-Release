/** CPU 实时采样；雪与烟共用连续的风场，不依赖 GPU 计算或操作系统接口。 */
export function atmosphereAt(time: number) {
  const t = Math.max(0, Number.isFinite(time) ? time : 0);
  return {
    windX: 0.18 + Math.sin(t * 0.23) * 0.16,
    windZ: Math.sin(t * 0.19) * 0.06,
    driftX: 0.18 * t + (0.16 / 0.23) * (1 - Math.cos(t * 0.23)),
    driftZ: (0.06 / 0.19) * (1 - Math.cos(t * 0.19)),
    fireGlow: 1 + Math.sin(t * 1.5) * 0.024 + Math.sin(t * 2.7) * 0.014,
  };
}

function wrap(value: number, extent: number) {
  return ((value % extent) + extent) % extent;
}

export class CpuSnow {
  private readonly origin: Float32Array;
  private lastTarget: Float32Array | undefined;
  private lastTime = NaN;
  private lastCount = -1;
  private readonly flutterSin: Float64Array;
  private readonly flutterCos: Float64Array;
  constructor(origin: Float32Array) {
    this.origin = origin.slice();
    const count = Math.floor(origin.length / 3);
    this.flutterSin = Float64Array.from({ length: count }, (_, index) =>
      Math.sin(index * 2.4),
    );
    this.flutterCos = Float64Array.from({ length: count }, (_, index) =>
      Math.cos(index * 2.4),
    );
  }

  /** 用绝对时间计算轨迹；返回是否写入，静止期间无需重复上传 GPU 缓冲区。 */
  update(
    target: Float32Array,
    count: number,
    time: number,
    reduced = false,
  ): boolean {
    const t = reduced ? 0 : Math.max(0, Number.isFinite(time) ? time : 0);
    const active = Math.max(
      0,
      Math.min(
        Number.isNaN(count) ? 0 : Math.floor(count),
        Math.floor(this.origin.length / 3),
        Math.floor(target.length / 3),
      ),
    );
    if (
      this.lastTarget === target &&
      this.lastTime === t &&
      this.lastCount === active
    )
      return false;
    this.lastTarget = target;
    this.lastTime = t;
    this.lastCount = active;
    if (!active) return false;
    const wind = atmosphereAt(t);
    // 每个粒子的固定相位只算一次；正弦加法保留原轨迹，每帧只需两次三角函数。
    const phaseSin = Math.sin(t * 0.7);
    const phaseCos = Math.cos(t * 0.7) - 1;
    for (let i = 0; i < active; i++) {
      const p = i * 3;
      const flutter =
        (phaseSin * this.flutterCos[i] + phaseCos * this.flutterSin[i]) * 0.07;
      target[p] = wrap(this.origin[p] + 16 + wind.driftX + flutter, 32) - 16;
      target[p + 1] = wrap(
        this.origin[p + 1] - t * (0.45 + (i % 7) * 0.12),
        16,
      );
      target[p + 2] =
        wrap(this.origin[p + 2] + 16 + wind.driftZ + flutter * 0.4, 32) - 16;
    }
    return true;
  }
}
