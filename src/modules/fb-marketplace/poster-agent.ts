import {
  FB_MARKETPLACE_URLS,
  type FbAgentProgress,
  type FbAgentSettings,
  type FbMarketplaceHostAdapter,
  type FbMarketplaceListingDraft,
} from '../../shared/fb-marketplace';
import { FbAgentRuntime } from './agent-runtime';
import type { FbPosterRunCallbacks } from './types';

function stripPhotoIds(
  draft: FbMarketplaceListingDraft,
): Omit<FbMarketplaceListingDraft, 'photoIds'> {
  const copy: Omit<FbMarketplaceListingDraft, 'photoIds'> & {
    photoIds?: string[];
  } = { ...draft };
  delete copy.photoIds;
  return copy;
}

/**
 * Automates sequential Facebook Marketplace listing creation from queued drafts
 * with page guard protection, photo uploads, dry-run review support, and cooldowns.
 */
export class FbMarketplacePosterAgent {
  private readonly adapter: FbMarketplaceHostAdapter;
  private readonly runtime: FbAgentRuntime;

  constructor(adapter: FbMarketplaceHostAdapter) {
    this.adapter = adapter;
    this.runtime = new FbAgentRuntime(adapter, 'poster');
  }

  /**
   * Executes posting for eligible (`pending` or `failed`) drafts up to
   * `settings.maxActionsPerRun`.
   */
  async run(
    drafts: FbMarketplaceListingDraft[],
    settings: FbAgentSettings,
    callbacks?: FbPosterRunCallbacks,
  ): Promise<FbAgentProgress> {
    const createUrl = callbacks?.createUrl ?? FB_MARKETPLACE_URLS.CREATE_ITEM;
    const cap = Math.max(1, settings.maxActionsPerRun);
    const queue = drafts
      .filter((draft) => draft.status === 'pending' || draft.status === 'failed')
      .slice(0, cap);

    this.runtime.startRun('posting', queue.length, queue[0]?.title ?? '');

    if (queue.length === 0) {
      return this.runtime.finishCompleted(
        'No pending or failed listing drafts to post.',
      );
    }

    this.runtime.log(
      'info',
      `Starting FB Marketplace poster for ${queue.length} draft(s) (dryRun=${settings.dryRun}).`,
    );

    let succeeded = 0;
    let failed = 0;
    let skipped = 0;

    for (let index = 0; index < queue.length; index += 1) {
      const draft = queue[index];

      if ((await this.runtime.waitIfPaused()) === 'stopped') {
        return this.runtime.finishStopped('Posting run stopped by user.');
      }

      this.runtime.updateProgress({
        currentIndex: index + 1,
        currentLabel: draft.title,
      });
      this.runtime.log(
        'info',
        `[${index + 1}/${queue.length}] Processing draft "${draft.title}"...`,
      );
      await callbacks?.onDraftUpdated?.(draft.id, {
        status: 'posting',
        lastError: undefined,
      });

      let formDispatched = false;
      try {
        await this.adapter.navigate(createUrl);
        if (this.runtime.isStopped()) {
          await callbacks?.onDraftUpdated?.(draft.id, { status: draft.status });
          return this.runtime.finishStopped('Posting run stopped during navigation.');
        }

        const guardStatus = await this.runtime.ensurePageUnblocked();
        if (guardStatus === 'stopped') {
          await callbacks?.onDraftUpdated?.(draft.id, { status: draft.status });
          return this.runtime.finishStopped(
            'Posting run stopped while waiting on page guard.',
          );
        }

        if ((await this.runtime.waitIfPaused()) === 'stopped') {
          await callbacks?.onDraftUpdated?.(draft.id, { status: draft.status });
          return this.runtime.finishStopped('Posting run stopped by user.');
        }

        if (draft.photoIds.length > 0) {
          const photos = await this.adapter.loadPhotoPayloads(draft.photoIds);
          if (this.runtime.isStopped()) {
            await callbacks?.onDraftUpdated?.(draft.id, { status: draft.status });
            return this.runtime.finishStopped(
              'Posting run stopped while loading photos.',
            );
          }

          const uploadRes = await this.adapter.execAction({
            kind: 'UPLOAD_PHOTOS',
            photos,
          });
          if (!uploadRes.ok) {
            throw new Error(
              uploadRes.error || 'Failed to upload listing photos.',
            );
          }
          this.runtime.log(
            'info',
            `Uploaded ${uploadRes.uploadedCount ?? photos.length} photo(s) for "${draft.title}".`,
          );
        }

        if ((await this.runtime.waitIfPaused()) === 'stopped') {
          await callbacks?.onDraftUpdated?.(draft.id, { status: draft.status });
          return this.runtime.finishStopped('Posting run stopped by user.');
        }

        formDispatched = true;
        const fillRes = await this.adapter.execAction({
          kind: 'FILL_CREATE_FORM',
          draft: stripPhotoIds(draft),
          dryRun: settings.dryRun,
          minDelayMs: settings.minActionDelayMs,
          maxDelayMs: settings.maxActionDelayMs,
          languageHint: settings.languageHint,
        });
        if (!fillRes.ok) {
          throw new Error(
            fillRes.error || 'Failed to fill Facebook Marketplace listing form.',
          );
        }

        if (fillRes.outcome === 'skipped') {
          skipped += 1;
          await callbacks?.onDraftUpdated?.(draft.id, {
            status: 'skipped',
            lastError: undefined,
          });
          this.runtime.updateProgress({ skipped });
          this.runtime.log('warn', `Skipped listing "${draft.title}".`);
        } else if (settings.dryRun || fillRes.outcome === 'review_ready') {
          succeeded += 1;
          await callbacks?.onDraftUpdated?.(draft.id, {
            status: 'review_ready',
            lastError: undefined,
          });
          this.runtime.updateProgress({ succeeded });
          this.runtime.log(
            'success',
            `Draft "${draft.title}" filled and ready for review (dryRun).`,
          );
        } else {
          succeeded += 1;
          await callbacks?.onDraftUpdated?.(draft.id, {
            status: 'published',
            postedAt: Date.now(),
            lastError: undefined,
          });
          this.runtime.updateProgress({ succeeded });
          this.runtime.log('success', `Published listing "${draft.title}".`);

          if (settings.capturePublishedLink) {
            try {
              const captureRes = await this.adapter.execAction({
                kind: 'CAPTURE_PUBLISHED_LINK',
                title: draft.title,
                minDelayMs: settings.minActionDelayMs,
                maxDelayMs: settings.maxActionDelayMs,
                languageHint: settings.languageHint,
              });
              if (captureRes.ok && captureRes.publishedUrl) {
                await callbacks?.onDraftUpdated?.(draft.id, {
                  publishedUrl: captureRes.publishedUrl,
                });
                this.runtime.log(
                  'info',
                  `Captured link for "${draft.title}": ${captureRes.publishedUrl}`,
                );
              } else {
                this.runtime.log(
                  'warn',
                  `Could not capture link for "${draft.title}": ${captureRes.error ?? 'not found'}`,
                );
              }
            } catch (captureErr) {
              const message =
                captureErr instanceof Error ? captureErr.message : String(captureErr);
              this.runtime.log(
                'warn',
                `Could not capture link for "${draft.title}": ${message}`,
              );
            }
          }
        }
      } catch (err) {
        if (this.runtime.isStopped() && !formDispatched) {
          await callbacks?.onDraftUpdated?.(draft.id, { status: draft.status });
          return this.runtime.finishStopped('Posting run stopped by user.');
        }

        const errorMessage = err instanceof Error ? err.message : String(err);
        failed += 1;
        await callbacks?.onDraftUpdated?.(draft.id, {
          status: 'failed',
          lastError: errorMessage,
        });
        this.runtime.updateProgress({ failed });
        this.runtime.log(
          'error',
          `Failed listing "${draft.title}": ${errorMessage}`,
        );
      }

      if (this.runtime.isStopped()) {
        return this.runtime.finishStopped('Posting run stopped by user.');
      }

      const sleepResult = await this.runtime.waitCooldownBetweenItems(
        index,
        queue.length,
        settings.betweenListingsDelaySec,
        'listing',
      );
      if (sleepResult === 'stopped') {
        return this.runtime.finishStopped('Posting run stopped during cooldown.');
      }
    }

    return this.runtime.finishCompleted(
      `Posting finished: ${succeeded} succeeded, ${failed} failed, ${skipped} skipped.`,
    );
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
