import {
  FB_MARKETPLACE_URLS,
  type FbAgentProgress,
  type FbAgentSettings,
  type FbDetectedListing,
  type FbListingUpdateTask,
  type FbMarketplaceHostAdapter,
} from '../../shared/fb-marketplace';
import { FbAgentRuntime } from './agent-runtime';
import type {
  FbBulkRenewOptions,
  FbRenewDialogLoopOptions,
  FbScanSellingOptions,
  FbUpdaterRunCallbacks,
} from './types';

function formatTaskLabel(task: FbListingUpdateTask): string {
  const target = task.matchQuery || task.listingUrl || task.id;
  return `${task.action}: ${target}`;
}

/**
 * Automates scanning, bulk renew/relist, and single-listing updates on
 * Facebook Marketplace's Seller Dashboard.
 */
export class FbMarketplaceUpdaterAgent {
  private readonly adapter: FbMarketplaceHostAdapter;
  private readonly runtime: FbAgentRuntime;

  constructor(adapter: FbMarketplaceHostAdapter) {
    this.adapter = adapter;
    this.runtime = new FbAgentRuntime(adapter, 'updater');
  }

  /**
   * Navigates to the seller listings page, checks the page guard, and returns
   * detected listings. Throws a descriptive error if blocked by a guard.
   */
  async scanSellingListings(
    options?: FbScanSellingOptions,
  ): Promise<FbDetectedListing[]> {
    const sellingUrl = options?.sellingUrl ?? FB_MARKETPLACE_URLS.SELLING;
    this.runtime.log('info', `Scanning selling listings at ${sellingUrl}...`);

    await this.adapter.navigate(sellingUrl);

    const guardRes = await this.adapter.execAction({
      kind: 'CHECK_PAGE_GUARD',
    });
    if (!guardRes.ok) {
      throw new Error(guardRes.error || 'Failed to check page guard.');
    }
    if (guardRes.guard?.blocked) {
      const reason = guardRes.guard.reason ?? 'checkpoint';
      const detail = guardRes.guard.message
        ? ` (${guardRes.guard.message})`
        : '';
      const message =
        `Cannot scan selling listings: blocked by ${reason}${detail} at ${guardRes.guard.currentUrl}. ` +
        `Complete login/checkpoint/CAPTCHA manually first.`;
      this.runtime.log('warn', message);
      throw new Error(message);
    }

    const scanRes = await this.adapter.execAction({
      kind: 'SCAN_SELLING_LISTINGS',
      maxScrolls: options?.maxScrolls,
      filterQuery: options?.filterQuery,
    });
    if (!scanRes.ok) {
      const message = scanRes.error || 'Failed to scan selling listings.';
      this.runtime.log('error', message);
      throw new Error(message);
    }

    const listings = scanRes.listings ?? [];
    this.runtime.log(
      'success',
      `Detected ${listings.length} selling listing(s).`,
    );
    return listings;
  }

  /**
   * Executes a bulk `RENEW` or `DELETE_AND_RELIST` sweep on the seller dashboard
   * with `guard_paused` / `resume()` recovery support.
   */
  async runBulkAction(
    options: FbBulkRenewOptions,
    settings: FbAgentSettings,
  ): Promise<FbAgentProgress> {
    const sellingUrl = options.sellingUrl ?? FB_MARKETPLACE_URLS.SELLING;
    const maxCount = Math.max(
      1,
      Math.min(
        options.maxCount ?? settings.maxActionsPerRun,
        settings.maxActionsPerRun,
      ),
    );

    this.runtime.startRun('updating', maxCount, options.mode);
    this.runtime.log(
      'info',
      `Starting bulk ${options.mode} action (maxCount=${maxCount}, dryRun=${settings.dryRun}).`,
    );

    try {
      if ((await this.runtime.waitIfPaused()) === 'stopped') {
        return this.runtime.finishStopped('Bulk action stopped by user.');
      }

      await this.adapter.navigate(sellingUrl);
      if (this.runtime.isStopped()) {
        return this.runtime.finishStopped('Bulk action stopped during navigation.');
      }

      if ((await this.runtime.ensurePageUnblocked()) === 'stopped') {
        return this.runtime.finishStopped(
          'Bulk action stopped while waiting on page guard.',
        );
      }

      if ((await this.runtime.waitIfPaused()) === 'stopped') {
        return this.runtime.finishStopped('Bulk action stopped by user.');
      }

      const actionRes = await this.adapter.execAction({
        kind: 'RENEW_OR_RELIST_LISTINGS',
        mode: options.mode,
        filterQuery: options.filterQuery,
        maxCount,
        dryRun: settings.dryRun,
        minDelayMs: settings.minActionDelayMs,
        maxDelayMs: settings.maxActionDelayMs,
      });

      if (!actionRes.ok) {
        throw new Error(actionRes.error || `Bulk ${options.mode} failed.`);
      }

      const processedTitles = actionRes.processedTitles ?? [];
      const processedCount = actionRes.processedCount ?? processedTitles.length;

      for (const title of processedTitles) {
        this.runtime.log('success', `[${options.mode}] Processed: ${title}`);
      }

      this.runtime.updateProgress({
        currentIndex: processedCount,
        totalItems: processedCount,
        succeeded: processedCount,
      });

      if (this.runtime.isStopped()) {
        return this.runtime.finishStopped('Bulk action stopped by user.');
      }

      return this.runtime.finishCompleted(
        `Bulk ${options.mode} finished: ${processedCount} listing(s) processed.`,
      );
    } catch (err) {
      if (this.runtime.isStopped()) {
        return this.runtime.finishStopped('Bulk action stopped by user.');
      }
      const errorMessage = err instanceof Error ? err.message : String(err);
      this.runtime.log('error', `Bulk ${options.mode} error: ${errorMessage}`);
      this.runtime.updateProgress({
        status: 'error',
        failed: 1,
        errorMessage,
      });
      return this.getProgress();
    }
  }

  /**
   * Executes queued (`pending` or `failed`) update tasks sequentially up to
   * `settings.maxActionsPerRun`, supporting pause, guard recovery, and cooldowns.
   */
  async runTasks(
    tasks: FbListingUpdateTask[],
    settings: FbAgentSettings,
    callbacks?: FbUpdaterRunCallbacks,
  ): Promise<FbAgentProgress> {
    const defaultSellingUrl =
      callbacks?.sellingUrl ?? FB_MARKETPLACE_URLS.SELLING;
    const cap = Math.max(1, settings.maxActionsPerRun);
    const queue = tasks
      .filter((task) => task.status === 'pending' || task.status === 'failed')
      .slice(0, cap);

    this.runtime.startRun(
      'updating',
      queue.length,
      queue[0] ? formatTaskLabel(queue[0]) : '',
    );

    if (queue.length === 0) {
      return this.runtime.finishCompleted(
        'No pending or failed update tasks to run.',
      );
    }

    this.runtime.log(
      'info',
      `Starting FB Marketplace updater for ${queue.length} task(s) (dryRun=${settings.dryRun}).`,
    );

    let succeeded = 0;
    let failed = 0;
    let skipped = 0;

    for (let index = 0; index < queue.length; index += 1) {
      const task = queue[index];
      const label = formatTaskLabel(task);

      if ((await this.runtime.waitIfPaused()) === 'stopped') {
        return this.runtime.finishStopped('Update run stopped by user.');
      }

      this.runtime.updateProgress({
        currentIndex: index + 1,
        currentLabel: label,
      });
      this.runtime.log(
        'info',
        `[${index + 1}/${queue.length}] Executing ${label}...`,
      );
      await callbacks?.onTaskUpdated?.(task.id, {
        status: 'running',
        lastError: undefined,
      });

      let actionDispatched = false;
      try {
        const targetUrl = task.listingUrl?.trim() || defaultSellingUrl;
        await this.adapter.navigate(targetUrl);
        if (this.runtime.isStopped()) {
          await callbacks?.onTaskUpdated?.(task.id, { status: task.status });
          return this.runtime.finishStopped(
            'Update run stopped during navigation.',
          );
        }

        const guardStatus = await this.runtime.ensurePageUnblocked();
        if (guardStatus === 'stopped') {
          await callbacks?.onTaskUpdated?.(task.id, { status: task.status });
          return this.runtime.finishStopped(
            'Update run stopped while waiting on page guard.',
          );
        }

        if ((await this.runtime.waitIfPaused()) === 'stopped') {
          await callbacks?.onTaskUpdated?.(task.id, { status: task.status });
          return this.runtime.finishStopped('Update run stopped by user.');
        }

        actionDispatched = true;
        const execRes = await this.adapter.execAction({
          kind: 'UPDATE_SINGLE_LISTING',
          task,
          dryRun: settings.dryRun,
          minDelayMs: settings.minActionDelayMs,
          maxDelayMs: settings.maxActionDelayMs,
        });
        if (!execRes.ok) {
          throw new Error(
            execRes.error || `Update action "${task.action}" failed.`,
          );
        }

        const executedAt = Date.now();
        if (execRes.outcome === 'skipped') {
          skipped += 1;
          await callbacks?.onTaskUpdated?.(task.id, {
            status: 'skipped',
            executedAt,
            lastError: undefined,
          });
          this.runtime.updateProgress({ skipped });
          this.runtime.log('warn', `Skipped task ${label}.`);
        } else if (settings.dryRun || execRes.outcome === 'review_ready') {
          succeeded += 1;
          await callbacks?.onTaskUpdated?.(task.id, {
            status: 'review_ready',
            executedAt,
            lastError: undefined,
          });
          this.runtime.updateProgress({ succeeded });
          this.runtime.log(
            'success',
            `Task ${label} prepared for review (dryRun).`,
          );
        } else {
          succeeded += 1;
          await callbacks?.onTaskUpdated?.(task.id, {
            status: 'updated',
            executedAt,
            lastError: undefined,
          });
          this.runtime.updateProgress({ succeeded });
          this.runtime.log('success', `Completed task ${label}.`);
        }
      } catch (err) {
        if (this.runtime.isStopped() && !actionDispatched) {
          await callbacks?.onTaskUpdated?.(task.id, { status: task.status });
          return this.runtime.finishStopped('Update run stopped by user.');
        }

        const errorMessage = err instanceof Error ? err.message : String(err);
        failed += 1;
        await callbacks?.onTaskUpdated?.(task.id, {
          status: 'failed',
          lastError: errorMessage,
        });
        this.runtime.updateProgress({ failed });
        this.runtime.log('error', `Failed task ${label}: ${errorMessage}`);
      }

      if (this.runtime.isStopped()) {
        return this.runtime.finishStopped('Update run stopped by user.');
      }

      const sleepResult = await this.runtime.waitCooldownBetweenItems(
        index,
        queue.length,
        settings.betweenListingsDelaySec,
        'update task',
      );
      if (sleepResult === 'stopped') {
        return this.runtime.finishStopped(
          'Update run stopped during cooldown.',
        );
      }
    }

    return this.runtime.finishCompleted(
      `Update tasks finished: ${succeeded} succeeded, ${failed} failed, ${skipped} skipped.`,
    );
  }

  /**
   * Loads/reloads the FB Marketplace renew listings dialog `loopCount` times,
   * clicking up to `clicksPerLoop` (default 20) unclicked "Perbarui" / "Renew"
   * buttons on each page load with configurable delay, guard recovery, and
   * interruptible pause/stop.
   */
  async runRenewDialogLoop(
    options: FbRenewDialogLoopOptions,
    _settings?: FbAgentSettings,
  ): Promise<FbAgentProgress> {
    const totalLoops = Math.min(
      999,
      Math.max(1, Math.floor(options.loopCount || 1)),
    );
    const clicksPerLoop = Math.min(
      100,
      Math.max(1, Math.floor(options.clicksPerLoop ?? 20)),
    );
    const delaySec = Math.min(60, Math.max(0, options.delaySec ?? 3));
    const timeoutMs = Math.max(0, options.timeoutStepMs ?? 3000);
    const dryRun = options.dryRun ?? false;
    const renewUrl = options.renewUrl ?? FB_MARKETPLACE_URLS.RENEW_LISTINGS;
    const baseRunId = `renew-loop-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const totalSteps = totalLoops * clicksPerLoop;

    this.runtime.startRun(
      'updating',
      totalSteps,
      `Loop 0/${totalLoops} · Klik 0/${clicksPerLoop}`,
    );
    this.runtime.log(
      'info',
      `Memulai Perbarui Cepat (${totalLoops}x reload, maks ${clicksPerLoop} klik/loop, jeda ${delaySec}d${dryRun ? ', simulasi' : ''})...`,
    );

    let succeeded = 0;
    const failed = 0;
    let skipped = 0;

    try {
      for (let loop = 1; loop <= totalLoops; loop += 1) {
        if ((await this.runtime.waitIfPaused()) === 'stopped') {
          return this.runtime.finishStopped('Loop Perbarui dihentikan oleh pengguna.');
        }

        const loopBaseIndex = (loop - 1) * clicksPerLoop;
        this.runtime.updateProgress({
          currentIndex: loopBaseIndex,
          totalItems: totalSteps,
          currentLabel: `Loop ${loop}/${totalLoops} · Memuat halaman...`,
        });
        this.runtime.log(
          'info',
          `[Loop ${loop}/${totalLoops}] Memuat ulang ${renewUrl}...`,
        );

        await this.adapter.navigate(renewUrl, undefined, { forceReload: true });
        if (this.runtime.isStopped()) {
          return this.runtime.finishStopped(
            'Loop Perbarui dihentikan saat navigasi.',
          );
        }

        if ((await this.runtime.ensurePageUnblocked()) === 'stopped') {
          return this.runtime.finishStopped(
            'Loop Perbarui dihentikan saat menunggu verifikasi halaman.',
          );
        }

        if ((await this.runtime.waitIfPaused()) === 'stopped') {
          return this.runtime.finishStopped('Loop Perbarui dihentikan oleh pengguna.');
        }

        if (delaySec > 0) {
          const loadWait = await this.runtime.sleepInterruptible(delaySec * 1000);
          if (loadWait === 'stopped') {
            return this.runtime.finishStopped(
              'Loop Perbarui dihentikan saat jeda muat halaman.',
            );
          }
        }

        let clickedInThisLoop = 0;
        const loopRunId = `${baseRunId}-L${loop}`;

        for (let click = 1; click <= clicksPerLoop; click += 1) {
          if ((await this.runtime.waitIfPaused()) === 'stopped') {
            return this.runtime.finishStopped(
              'Loop Perbarui dihentikan oleh pengguna.',
            );
          }

          const stepIndex = loopBaseIndex + click;
          this.runtime.updateProgress({
            currentIndex: stepIndex,
            totalItems: totalSteps,
            currentLabel: `Loop ${loop}/${totalLoops} · Klik ${click}/${clicksPerLoop}`,
          });

          const res = await this.adapter.execAction({
            kind: 'RENEW_NEXT_DIALOG_LISTING',
            runId: loopRunId,
            dryRun,
            dryRunIndex: dryRun ? click - 1 : undefined,
            timeoutMs,
          });

          if (this.runtime.isStopped()) {
            return this.runtime.finishStopped(
              'Loop Perbarui dihentikan oleh pengguna.',
            );
          }

          if (!res.ok) {
            throw new Error(
              res.error ||
                `Gagal menjalankan klik #${click} pada loop #${loop}.`,
            );
          }

          if (res.outcome === 'skipped' || (res.processedCount ?? 0) === 0) {
            if (clickedInThisLoop === 0) {
              skipped += 1;
              this.runtime.updateProgress({ skipped });
              this.runtime.log(
                'warn',
                `[Loop ${loop}/${totalLoops}] Tidak ada lagi tombol Perbarui yang tersedia. Menghentikan sisa loop.`,
              );
            } else {
              this.runtime.log(
                'info',
                `[Loop ${loop}/${totalLoops}] Selesai ${clickedInThisLoop} klik (tombol di halaman ini habis).`,
              );
            }
            break;
          }

          clickedInThisLoop += 1;
          succeeded += 1;
          this.runtime.updateProgress({ succeeded });
          const title = res.processedTitles?.[0] || 'Listing Marketplace';
          const prefix = dryRun
            ? `[Simulasi L${loop}/${totalLoops} #${click}/${clicksPerLoop}]`
            : `[Loop ${loop}/${totalLoops} #${click}/${clicksPerLoop}]`;
          this.runtime.log('success', `${prefix} Perbarui: ${title}`);

          if (click < clicksPerLoop && delaySec > 0) {
            const sleepResult = await this.runtime.sleepInterruptible(
              delaySec * 1000,
            );
            if (sleepResult === 'stopped') {
              return this.runtime.finishStopped(
                'Loop Perbarui dihentikan saat jeda.',
              );
            }
          }
        }

        if (clickedInThisLoop === 0) {
          break;
        }

        if (loop < totalLoops && delaySec > 0) {
          const reloadWait = await this.runtime.sleepInterruptible(
            delaySec * 1000,
          );
          if (reloadWait === 'stopped') {
            return this.runtime.finishStopped(
              'Loop Perbarui dihentikan sebelum reload berikutnya.',
            );
          }
        }
      }

      return this.runtime.finishCompleted(
        `Perbarui Cepat selesai: ${succeeded} berhasil, ${skipped} dilewati.`,
      );
    } catch (err) {
      if (this.runtime.isStopped()) {
        return this.runtime.finishStopped('Loop Perbarui dihentikan oleh pengguna.');
      }
      const errorMessage = err instanceof Error ? err.message : String(err);
      this.runtime.log('error', `Perbarui Cepat error: ${errorMessage}`);
      this.runtime.updateProgress({
        status: 'error',
        failed: failed + 1,
        errorMessage,
      });
      return this.getProgress();
    }
  }

  pause(): void {
    this.runtime.pause();
  }

  resume(): void {
    this.runtime.resume();
  }

  stop(): void {
    this.runtime.stop();
  }

  getProgress(): FbAgentProgress {
    return this.runtime.getProgress();
  }
}
