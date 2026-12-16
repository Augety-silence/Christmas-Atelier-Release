interface Milestone {
  name: string;
  timeMs: number;
  hidden: boolean;
}
interface LongTask {
  timeMs: number;
  durationMs: number;
  /** 观察回调执行时的页面状态，并非任务发生时的推断。 */
  hidden: boolean;
}
interface Visibility {
  timeMs: number;
  hidden: boolean;
}

/** 显式开启的 CPU 启动诊断；不采集资源地址、任务归属或用户内容。 */
export class SceneStartupTrace {
  private static traces = new WeakMap<HTMLElement, SceneStartupTrace>();
  private static sequence = 0;
  private readonly prefix = `scene-startup:${++SceneStartupTrace.sequence}:`;
  private readonly milestones: Milestone[] = [];
  private readonly longTasks: LongTask[] = [];
  private readonly visibility: Visibility[];
  private readonly timingMarks = new Set<string>();
  private observer?: PerformanceObserver;
  private disposed = false;

  static create(host: HTMLElement): SceneStartupTrace | undefined {
    const document = host.ownerDocument;
    const view = document?.defaultView;
    if (!view) return;
    try {
      if (new URLSearchParams(view.location.search).get('sceneDiagnostics') !== '1') return;
    } catch {
      return;
    }
    const existing = this.traces.get(host);
    if (existing) return existing;
    const performance = view.performance;
    let started: number;
    try {
      started = performance.now();
    } catch {
      return;
    }
    if (!Number.isFinite(started) || started < 0) return;
    const trace = new SceneStartupTrace(host, document, performance, started);
    this.traces.set(host, trace);
    document.addEventListener('visibilitychange', trace.onVisibility);
    const Observer = view.PerformanceObserver;
    if (typeof Observer === 'function' &&
        (!Observer.supportedEntryTypes || Observer.supportedEntryTypes.includes('longtask'))) {
      try {
        trace.observer = new Observer(entries => trace.recordTasks(entries));
        trace.observer.observe({ type: 'longtask', buffered: false });
      } catch {
        trace.observer?.disconnect();
        trace.observer = undefined;
      }
    }
    trace.publish();
    return trace;
  }

  static forHost(host: HTMLElement): SceneStartupTrace | undefined {
    return this.traces.get(host);
  }

  private constructor(
    private readonly host: HTMLElement,
    private readonly document: Document,
    private readonly performance: Performance,
    private readonly started: number,
  ) {
    this.visibility = [{ timeMs: 0, hidden: Boolean(document.hidden) }];
  }

  mark(name: string): void {
    if (this.disposed || this.milestones.length >= 48 || this.has(name) ||
        !/^[a-zA-Z][a-zA-Z0-9:._-]{0,63}$/.test(name)) return;
    const timeMs = this.relativeNow();
    if (timeMs === undefined) return;
    this.milestones.push({ name, timeMs, hidden: Boolean(this.document.hidden) });
    const timingName = this.prefix + name;
    try {
      this.performance.mark(timingName, { startTime: this.started + timeMs });
      this.timingMarks.add(timingName);
    } catch {
      // UserTiming 不可用时仍保留独立 CPU 时间记录。
    }
    this.publish();
  }

  has(name: string): boolean {
    return this.milestones.some(milestone => milestone.name === name);
  }

  snapshot() {
    return {
      version: 1,
      source: 'CPU/UserTiming; not GPU completion',
      milestones: this.milestones.map(item => ({ ...item })),
      longTasks: this.longTasks.map(item => ({ ...item })),
      visibility: this.visibility.map(item => ({ ...item })),
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.observer?.disconnect();
    this.observer = undefined;
    this.document.removeEventListener('visibilitychange', this.onVisibility);
    for (const name of this.timingMarks) {
      try { this.performance.clearMarks(name); } catch { /* 清理不影响卸载。 */ }
    }
    this.timingMarks.clear();
    if (SceneStartupTrace.traces.get(this.host) === this) SceneStartupTrace.traces.delete(this.host);
    // 保留最后 dataset 供卸载后读取；此后所有回调均禁止写入。
  }

  private relativeNow(): number | undefined {
    try {
      const value = this.performance.now() - this.started;
      return Number.isFinite(value) && value >= 0 ? value : undefined;
    } catch {
      return;
    }
  }

  private onVisibility = (): void => {
    if (this.disposed || this.visibility.length >= 64) return;
    const hidden = Boolean(this.document.hidden);
    if (this.visibility[this.visibility.length - 1].hidden === hidden) return;
    const timeMs = this.relativeNow();
    if (timeMs === undefined) return;
    this.visibility.push({ timeMs, hidden });
    this.publish();
  };

  private recordTasks(entries: PerformanceObserverEntryList): void {
    if (this.disposed || this.longTasks.length >= 128) return;
    const before = this.longTasks.length;
    for (const entry of entries.getEntries()) {
      if (this.longTasks.length >= 128) break;
      const timeMs = entry.startTime - this.started;
      if (entry.entryType !== 'longtask' || !Number.isFinite(timeMs) || timeMs < 0 ||
          !Number.isFinite(entry.duration) || entry.duration < 0) continue;
      this.longTasks.push({ timeMs, durationMs: entry.duration, hidden: Boolean(this.document.hidden) });
    }
    if (this.longTasks.length !== before) this.publish();
  }

  private publish(): void {
    if (this.disposed) return;
    try { this.host.dataset.startupTrace = JSON.stringify(this.snapshot()); } catch { /* 诊断不阻断场景。 */ }
  }
}
