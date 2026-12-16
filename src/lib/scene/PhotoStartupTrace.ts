export type PhotoStartupStage = 'fetch' | 'blob' | 'add' | 'decode' | 'canvas' | 'accept';
type Status = 'pending' | 'complete' | 'failed' | 'cancelled';
type Phase = PhotoStartupStage | 'queued' | 'complete' | 'failed' | 'cancelled';
type StageTiming = { startMs: number; endMs?: number; durationMs?: number };
type PhotoTiming = {
  index: number;
  status: Status;
  phase: Phase;
  stages: Partial<Record<PhotoStartupStage, StageTiming>>;
  failureStage?: PhotoStartupStage;
};
const STAGES: readonly PhotoStartupStage[] = ['fetch', 'blob', 'add', 'decode', 'canvas', 'accept'];

export interface PhotoStartupContext {
  readonly index: number;
  begin(stage: PhotoStartupStage): void;
  end(stage: PhotoStartupStage): void;
  fail(stage: PhotoStartupStage): void;
  cancel(): void;
}

/** 独立的50张照片阶段记录；只保存序号与墙钟时间，不创建Observer或Promise任务。 */
export class PhotoStartupTrace {
  private static readonly traces = new WeakMap<HTMLElement, PhotoStartupTrace>();
  private readonly records = new Map<number, PhotoTiming>();
  private readonly contexts = new Map<number, PhotoStartupContext>();
  private disposed = false;

  static create(host: HTMLElement): PhotoStartupTrace | undefined {
    let performance: Performance;
    let started: number;
    try {
      const view = host.ownerDocument?.defaultView;
      if (!view) return;
      if (new URLSearchParams(view.location.search).get('sceneDiagnostics') !== '1') return;
      const existing = this.traces.get(host);
      if (existing) return existing;
      performance = view.performance;
      started = performance.now();
    } catch {
      return;
    }
    if (!Number.isFinite(started) || started < 0) return;
    const trace = new PhotoStartupTrace(host, performance, started);
    this.traces.set(host, trace);
    trace.publish();
    return trace;
  }

  private constructor(
    private readonly host: HTMLElement,
    private readonly performance: Performance,
    private readonly started: number,
  ) {}

  forPhoto(index: number): PhotoStartupContext | undefined {
    if (this.disposed || !Number.isInteger(index) || index < 1 || index > 50) return;
    const existing = this.contexts.get(index);
    if (existing) return existing;
    const context: PhotoStartupContext = {
      index,
      begin: stage => this.begin(index, stage),
      end: stage => this.end(index, stage),
      fail: stage => this.finish(index, 'failed', stage),
      cancel: () => this.finish(index, 'cancelled'),
    };
    this.records.set(index, { index, status: 'pending', phase: 'queued', stages: {} });
    this.contexts.set(index, context);
    this.publish();
    return context;
  }

  snapshot() {
    const records = [...this.records.values()].sort((a, b) => a.index - b.index).map(record => ({
      ...record,
      stages: Object.fromEntries(Object.entries(record.stages).map(([stage, timing]) =>
        [stage, { ...timing }])),
    }));
    const summary = { registered: records.length, pending: 0, complete: 0, failed: 0, cancelled: 0 };
    for (const record of records) summary[record.status]++;
    return {
      version: 1,
      disposed: this.disposed,
      source: 'CPU墙钟与异步等待；不代表GPU耗时或争用归因',
      startedPerformanceMs: this.started,
      limit: 50,
      summary,
      records,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.publish(true);
    if (PhotoStartupTrace.traces.get(this.host) === this) PhotoStartupTrace.traces.delete(this.host);
    // 保留最终快照及dataset，所有已发出的context此后均拒绝晚写。
  }

  private active(index: number, stage?: PhotoStartupStage) {
    if (this.disposed || (stage !== undefined && !STAGES.includes(stage))) return;
    const record = this.records.get(index);
    return record?.status === 'pending' ? record : undefined;
  }

  private begin(index: number, stage: PhotoStartupStage): void {
    if (!STAGES.includes(stage)) return;
    const record = this.active(index, stage);
    if (!record || record.stages[stage]) return;
    const time = this.relativeNow();
    if (time === undefined) return;
    record.stages[stage] = { startMs: time };
    record.phase = stage;
    this.publish();
  }

  private end(index: number, stage: PhotoStartupStage): void {
    if (!STAGES.includes(stage)) return;
    const record = this.active(index, stage);
    const timing = record?.stages[stage];
    if (!record || !timing || timing.endMs !== undefined) return;
    const time = this.relativeNow();
    if (time === undefined || time < timing.startMs) return;
    timing.endMs = time;
    timing.durationMs = time - timing.startMs;
    if (stage === 'accept') {
      record.status = 'complete';
      record.phase = 'complete';
    } else {
      record.phase = stage === 'blob' ? 'queued' : stage === 'fetch' ? 'blob'
        : stage === 'add' ? 'accept' : 'add';
    }
    this.publish();
  }

  private finish(index: number, status: 'failed' | 'cancelled', stage?: PhotoStartupStage): void {
    if (this.disposed || (stage !== undefined && !STAGES.includes(stage))) return;
    const record = this.records.get(index);
    if (!record || record.status === 'complete' || record.status === 'cancelled' ||
        (record.status === 'failed' && status === 'cancelled')) return;
    let changed = record.status === 'pending';
    if (stage !== undefined) {
      record.failureStage ??= stage;
      const timing = record.stages[stage];
      const time = this.relativeNow();
      if (timing && timing.endMs === undefined && time !== undefined && time >= timing.startMs) {
        timing.endMs = time;
        timing.durationMs = time - timing.startMs;
        changed = true;
      }
    }
    record.status = status;
    record.phase = status;
    if (changed) this.publish();
  }

  private relativeNow(): number | undefined {
    try {
      const time = this.performance.now() - this.started;
      return Number.isFinite(time) && time >= 0 ? time : undefined;
    } catch {
      return;
    }
  }

  private publish(final = false): void {
    if (this.disposed && !final) return;
    try { this.host.dataset.photoStartupTrace = JSON.stringify(this.snapshot()); }
    catch { /* 诊断不可用时不影响照片批次。 */ }
  }
}
