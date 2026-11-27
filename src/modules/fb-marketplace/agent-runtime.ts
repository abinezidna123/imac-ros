import type {
  FbAgentLogEntry,
  FbAgentMode,
  FbAgentProgress,
  FbMarketplaceHostAdapter,
  FbPageGuardResult,
} from '../../shared/fb-marketplace';

export type AgentModuleName = FbAgentLogEntry['module'];
export type AgentLogLevel = FbAgentLogEntry['level'];

const SLEEP_SLICE_MS = 100;

function createLogId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `fb-log-${crypto.randomUUID()}`;
  }
  return `fb-log-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Creates a clean initial progress snapshot for an FB Marketplace agent.
 */
export function createInitialProgress(mode: FbAgentMode): FbAgentProgress {
  return {
    mode,
    status: 'idle',
    currentIndex: 0,
    totalItems: 0,
    currentLabel: '',
    succeeded: 0,
    failed: 0,
    skipped: 0,
  };
}

/**
 * Formats a clear bilingual (English + Indonesian) warning when a Facebook page guard triggers.
 */
export function formatGuardWarning(guard: FbPageGuardResult): string {
  const reason = guard.reason ?? 'checkpoint';
  const detail = guard.message ? ` — ${guard.message}` : '';
  return (
    `Page guard triggered (${reason}${detail}) at ${guard.currentUrl}. ` +
    `Complete login/checkpoint/CAPTCHA manually in the browser tab and press Resume. | ` +
    `Halaman tertahan (${reason}): selesaikan login/checkpoint/CAPTCHA secara manual di tab browser lalu klik Resume.`
  );
}

/**
 * Shared execution lifecycle controller for FB Marketplace automation agents
 * handling progress updates, structured logging, pause/resume, guard waits,
 * cooperative stop, and interruptible cooldown sleeps.
 */
export class FbAgentRuntime {
  private readonly adapter: FbMarketplaceHostAdapter;
  private readonly moduleName: AgentModuleName;
  private progress: FbAgentProgress = createInitialProgress('idle');
  private stopRequested = false;
  private waiters: Array<() => void> = [];
  private activeSleepCancel: (() => void) | null = null;

  constructor(adapter: FbMarketplaceHostAdapter, moduleName: AgentModuleName) {
    this.adapter = adapter;
    this.moduleName = moduleName;
  }

  startRun(mode: FbAgentMode, totalItems: number, currentLabel = ''): void {
    this.stopRequested = false;
    this.wakeWaiters();
    this.progress = {
      mode,
      status: 'running',
      currentIndex: 0,
      totalItems,
      currentLabel,
      succeeded: 0,
      failed: 0,
      skipped: 0,
    };
    this.emitProgress();
  }

  getProgress(): FbAgentProgress {
    return { ...this.progress };
  }

  isStopped(): boolean {
    return this.stopRequested;
  }

  updateProgress(patch: Partial<FbAgentProgress>): void {
    const next: FbAgentProgress = {
      ...this.progress,
      ...patch,
    };
    if ('guardReason' in patch && patch.guardReason === undefined) {
      delete next.guardReason;
    }
    if ('errorMessage' in patch && patch.errorMessage === undefined) {
      delete next.errorMessage;
    }
    this.progress = next;
    this.emitProgress();
  }

  log(level: AgentLogLevel, message: string): void {
    this.adapter.onLog({
      id: createLogId(),
      timestamp: Date.now(),
      level,
      module: this.moduleName,
      message,
    });
  }

  pause(): void {
    if (this.progress.status === 'running') {
      this.updateProgress({ status: 'paused' });
      this.log('info', 'Agent paused by user.');
      this.activeSleepCancel?.();
    }
  }

  resume(): void {
    if (
      this.progress.status === 'paused' ||
      this.progress.status === 'guard_paused'
    ) {
      this.updateProgress({ status: 'running', guardReason: undefined });
      this.log('info', 'Agent resumed.');
      this.wakeWaiters();
    }
  }

  stop(): void {
    this.stopRequested = true;
    this.updateProgress({ status: 'stopped', guardReason: undefined });
    this.activeSleepCancel?.();
    this.wakeWaiters();
  }

  /**
   * Suspends execution while status is `paused` or `guard_paused`, waking
   * immediately when `resume()` or `stop()` is called.
   */
  async waitIfPaused(): Promise<'continue' | 'stopped'> {
    while (
      !this.stopRequested &&
      (this.progress.status === 'paused' ||
        this.progress.status === 'guard_paused')
    ) {
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
      });
    }
    return this.stopRequested ? 'stopped' : 'continue';
  }

  /**
   * Runs `CHECK_PAGE_GUARD`. When blocked, transitions to `guard_paused`, logs
   * manual recovery instructions, waits for `resume()` or `stop()`, and
   * re-runs `CHECK_PAGE_GUARD` on resume until the page is unblocked.
   */
  async ensurePageUnblocked(): Promise<'ok' | 'stopped'> {
    while (!this.stopRequested) {
      if ((await this.waitIfPaused()) === 'stopped') {
        return 'stopped';
      }

      const response = await this.adapter.execAction({
        kind: 'CHECK_PAGE_GUARD',
      });
      if (this.stopRequested) {
        return 'stopped';
      }
      if (!response.ok) {
        throw new Error(response.error || 'Page guard check failed.');
      }

      const guard = response.guard;
      if (!guard || !guard.blocked) {
        if (this.progress.guardReason !== undefined) {
          this.updateProgress({ guardReason: undefined });
        }
        return 'ok';
      }

      this.updateProgress({
        status: 'guard_paused',
        guardReason: guard.reason ?? 'checkpoint',
      });
      this.log('warn', formatGuardWarning(guard));

      const waitOutcome = await this.waitIfPaused();
      if (waitOutcome === 'stopped') {
        return 'stopped';
      }
      this.log(
        'info',
        'Re-checking Facebook Marketplace page guard after resume...',
      );
    }

    return 'stopped';
  }

  /**
   * Sleeps for `totalMs` in <=100ms increments, honoring pause and stop signals.
   */
  async sleepInterruptible(totalMs: number): Promise<'continue' | 'stopped'> {
    if (this.stopRequested) {
      return 'stopped';
    }
    if (totalMs <= 0) {
      return this.waitIfPaused();
    }

    let elapsed = 0;
    while (elapsed < totalMs) {
      if (this.stopRequested) {
        return 'stopped';
      }
      if ((await this.waitIfPaused()) === 'stopped') {
        return 'stopped';
      }

      const slice = Math.min(SLEEP_SLICE_MS, totalMs - elapsed);
      const startedAt = Date.now();
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          this.activeSleepCancel = null;
          resolve();
        }, slice);
        this.activeSleepCancel = () => {
          clearTimeout(timer);
          this.activeSleepCancel = null;
          resolve();
        };
      });

      if (this.stopRequested) {
        return 'stopped';
      }
      if (
        this.progress.status === 'paused' ||
        this.progress.status === 'guard_paused'
      ) {
        // Do not advance cooldown clock while paused.
        continue;
      }
      const delta = Date.now() - startedAt;
      elapsed += delta > 0 ? Math.min(slice, delta) : slice;
    }

    return this.stopRequested ? 'stopped' : 'continue';
  }

  /**
   * Runs an interruptible inter-item cooldown when more items remain in the batch.
   */
  async waitCooldownBetweenItems(
    index: number,
    total: number,
    delaySec: number,
    itemNoun: string,
  ): Promise<'continue' | 'stopped'> {
    const delayMs = Math.max(0, delaySec) * 1000;
    if (index >= total - 1 || delayMs <= 0) {
      return this.stopRequested ? 'stopped' : 'continue';
    }
    this.log('info', `Waiting ${delaySec}s before next ${itemNoun}...`);
    return this.sleepInterruptible(delayMs);
  }

  finishStopped(message: string): FbAgentProgress {
    this.log('info', message);
    this.updateProgress({ status: 'stopped', guardReason: undefined });
    return this.getProgress();
  }

  finishCompleted(message: string): FbAgentProgress {
    this.log('info', message);
    this.updateProgress({ status: 'completed', guardReason: undefined });
    return this.getProgress();
  }

  private emitProgress(): void {
    this.adapter.onProgress(this.getProgress());
  }

  private wakeWaiters(): void {
    if (this.waiters.length === 0) {
      return;
    }
    const pending = this.waiters;
    this.waiters = [];
    for (const resolve of pending) {
      resolve();
    }
  }
}
