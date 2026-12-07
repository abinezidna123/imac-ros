import type {
  FbListingUpdatePatch,
  FbUpdateTaskUpdatePatch,
} from '../../shared/fb-storage';

export interface FbCsvParseResult<T> {
  items: T[];
  errors: string[];
}

export interface FbPosterRunCallbacks {
  createUrl?: string;
  onDraftUpdated?: (
    draftId: string,
    patch: FbListingUpdatePatch,
  ) => void | Promise<void>;
}

export interface FbUpdaterRunCallbacks {
  sellingUrl?: string;
  onTaskUpdated?: (
    taskId: string,
    patch: FbUpdateTaskUpdatePatch,
  ) => void | Promise<void>;
}

export interface FbScanSellingOptions {
  maxScrolls?: number;
  filterQuery?: string;
  sellingUrl?: string;
}

export interface FbBulkRenewOptions {
  mode: 'RENEW' | 'DELETE_AND_RELIST';
  filterQuery?: string;
  maxCount?: number;
  sellingUrl?: string;
}

export interface FbRenewDialogLoopOptions {
  /** Number of times to load/reload the renew_listings URL. */
  loopCount: number;
  /** Maximum number of "Perbarui" clicks per page load (defaults to 20). */
  clicksPerLoop?: number;
  /** Delay in seconds after page load and between clicks (defaults to 3). */
  delaySec?: number;
  timeoutStepMs?: number;
  dryRun?: boolean;
  renewUrl?: string;
}
