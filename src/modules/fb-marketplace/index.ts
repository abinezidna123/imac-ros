import {
  FB_MARKETPLACE_URLS,
  type FbAgentProgress,
  type FbAgentSettings,
  type FbDetectedListing,
  type FbListingUpdateTask,
  type FbMarketplaceHostAdapter,
  type FbMarketplaceListingDraft,
} from '../../shared/fb-marketplace';
import type {
  FbListingCreateInput,
  FbListingUpdatePatch,
  FbUpdateTaskCreateInput,
  FbUpdateTaskUpdatePatch,
} from '../../shared/fb-storage';

export interface FbCsvParseResult<T> {
  items: T[];
  errors: string[];
}

export interface FbPosterRunCallbacks {
  onDraftUpdated?: (
    draftId: string,
    patch: FbListingUpdatePatch,
  ) => void | Promise<void>;
}

export interface FbUpdaterRunCallbacks {
  onTaskUpdated?: (
    taskId: string,
    patch: FbUpdateTaskUpdatePatch,
  ) => void | Promise<void>;
}

export interface FbScanSellingOptions {
  maxScrolls?: number;
  filterQuery?: string;
}

export interface FbBulkRenewOptions {
  mode: 'RENEW' | 'DELETE_AND_RELIST';
  filterQuery?: string;
  maxCount?: number;
}

function createInitialProgress(mode: FbAgentProgress['mode']): FbAgentProgress {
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

export class FbMarketplacePosterAgent {
  private readonly adapter: FbMarketplaceHostAdapter;
  private progress: FbAgentProgress = createInitialProgress('idle');

  constructor(adapter: FbMarketplaceHostAdapter) {
    this.adapter = adapter;
  }

  async run(
    drafts: FbMarketplaceListingDraft[],
    _settings: FbAgentSettings,
    _callbacks?: FbPosterRunCallbacks,
  ): Promise<FbAgentProgress> {
    this.progress = {
      mode: 'posting',
      status: 'error',
      currentIndex: 0,
      totalItems: drafts.length,
      currentLabel: drafts[0]?.title ?? '',
      succeeded: 0,
      failed: 0,
      skipped: 0,
      errorMessage: 'FbMarketplacePosterAgent is a Phase A stub.',
    };
    this.adapter.onProgress(this.getProgress());
    return this.getProgress();
  }

  pause(): void {
    if (this.progress.status === 'running') {
      this.progress = { ...this.progress, status: 'paused' };
      this.adapter.onProgress(this.getProgress());
    }
  }

  resume(): void {
    if (this.progress.status === 'paused' || this.progress.status === 'guard_paused') {
      this.progress = { ...this.progress, status: 'running', guardReason: undefined };
      this.adapter.onProgress(this.getProgress());
    }
  }

  stop(): void {
    this.progress = { ...this.progress, status: 'stopped' };
    this.adapter.onProgress(this.getProgress());
  }

  getProgress(): FbAgentProgress {
    return { ...this.progress };
  }
}

export class FbMarketplaceUpdaterAgent {
  private readonly adapter: FbMarketplaceHostAdapter;
  private progress: FbAgentProgress = createInitialProgress('idle');

  constructor(adapter: FbMarketplaceHostAdapter) {
    this.adapter = adapter;
  }

  async scanSellingListings(
    _options?: FbScanSellingOptions,
  ): Promise<FbDetectedListing[]> {
    return [];
  }

  async runBulkAction(
    options: FbBulkRenewOptions,
    _settings: FbAgentSettings,
  ): Promise<FbAgentProgress> {
    this.progress = {
      mode: 'updating',
      status: 'error',
      currentIndex: 0,
      totalItems: options.maxCount ?? 0,
      currentLabel: options.mode,
      succeeded: 0,
      failed: 0,
      skipped: 0,
      errorMessage: 'FbMarketplaceUpdaterAgent is a Phase A stub.',
    };
    this.adapter.onProgress(this.getProgress());
    return this.getProgress();
  }

  async runTasks(
    tasks: FbListingUpdateTask[],
    _settings: FbAgentSettings,
    _callbacks?: FbUpdaterRunCallbacks,
  ): Promise<FbAgentProgress> {
    this.progress = {
      mode: 'updating',
      status: 'error',
      currentIndex: 0,
      totalItems: tasks.length,
      currentLabel: tasks[0]?.matchQuery ?? '',
      succeeded: 0,
      failed: 0,
      skipped: 0,
      errorMessage: 'FbMarketplaceUpdaterAgent is a Phase A stub.',
    };
    this.adapter.onProgress(this.getProgress());
    return this.getProgress();
  }

  pause(): void {
    if (this.progress.status === 'running') {
      this.progress = { ...this.progress, status: 'paused' };
      this.adapter.onProgress(this.getProgress());
    }
  }

  resume(): void {
    if (this.progress.status === 'paused' || this.progress.status === 'guard_paused') {
      this.progress = { ...this.progress, status: 'running', guardReason: undefined };
      this.adapter.onProgress(this.getProgress());
    }
  }

  stop(): void {
    this.progress = { ...this.progress, status: 'stopped' };
    this.adapter.onProgress(this.getProgress());
  }

  getProgress(): FbAgentProgress {
    return { ...this.progress };
  }
}

export function parseListingsCsv(
  _rawCsv: string,
): FbCsvParseResult<FbListingCreateInput> {
  return { items: [], errors: [] };
}

export function parseUpdateTasksCsv(
  _rawCsv: string,
): FbCsvParseResult<FbUpdateTaskCreateInput> {
  return { items: [], errors: [] };
}

export function exportListingToIim(draft: FbMarketplaceListingDraft): string {
  return [
    'VERSION BUILD=1011 RECORDER=CR',
    `' Facebook Marketplace draft: ${draft.title}`,
    'TAB T=1',
    `URL GOTO=${FB_MARKETPLACE_URLS.CREATE_ITEM}`,
    'WAIT SECONDS=2',
  ].join('\n');
}
