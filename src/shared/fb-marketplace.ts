export type FbListingCondition =
  | 'NEW'
  | 'USED_LIKE_NEW'
  | 'USED_GOOD'
  | 'USED_FAIR';

export type FbListingAvailability = 'SINGLE' | 'IN_STOCK';

export type FbPostingStatus =
  | 'pending'
  | 'posting'
  | 'review_ready'
  | 'published'
  | 'failed'
  | 'skipped';

export interface FbPhotoRef {
  id: string;
  name: string;
  mimeType: string;
  size: number;
}

export interface FbPhotoPayload {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
}

export interface FbMarketplaceListingDraft {
  id: string;
  title: string;
  price: string;
  category: string;
  condition: FbListingCondition;
  description: string;
  location: string;
  tags: string[];
  sku?: string;
  availability: FbListingAvailability;
  targetGroups?: string[];
  publishedUrl?: string;
  photoIds: string[];
  status: FbPostingStatus;
  lastError?: string;
  postedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export type FbUpdateActionType =
  | 'RENEW'
  | 'DELETE_AND_RELIST'
  | 'EDIT'
  | 'MARK_SOLD'
  | 'MARK_AVAILABLE';

export type FbUpdateTaskStatus =
  | 'pending'
  | 'running'
  | 'review_ready'
  | 'updated'
  | 'failed'
  | 'skipped';

export interface FbListingUpdateTask {
  id: string;
  action: FbUpdateActionType;
  matchQuery: string;
  listingUrl?: string;
  newTitle?: string;
  newPrice?: string;
  newDescription?: string;
  status: FbUpdateTaskStatus;
  lastError?: string;
  executedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface FbLocationSuggestion {
  /** Main label shown by Facebook, e.g. "Bogor, Jawa Barat" or "Kota Bogor". */
  label: string;
  /** Secondary line (region/type) when FB shows two lines, if any. */
  subLabel?: string;
  /** Full normalized text of the autocomplete option. */
  rawText: string;
}

export interface FbDetectedListing {
  id: string;
  title: string;
  priceText: string;
  statusText: string;
  canRenew: boolean;
  canDeleteAndRelist: boolean;
  listingUrl?: string;
}

export interface FbAgentSettings {
  minActionDelayMs: number;
  maxActionDelayMs: number;
  betweenListingsDelaySec: number;
  maxActionsPerRun: number;
  dryRun: boolean;
  languageHint: 'auto' | 'id' | 'en';
  capturePublishedLink?: boolean;
}

export interface FbPageGuardResult {
  blocked: boolean;
  reason?: 'login' | 'checkpoint' | 'captcha' | 'wrong_site';
  message?: string;
  currentUrl: string;
}

export type FbAgentMode = 'idle' | 'posting' | 'updating';

export type FbAgentStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'guard_paused'
  | 'stopped'
  | 'completed'
  | 'error';

export interface FbAgentProgress {
  mode: FbAgentMode;
  status: FbAgentStatus;
  currentIndex: number;
  totalItems: number;
  currentLabel: string;
  succeeded: number;
  failed: number;
  skipped: number;
  guardReason?: FbPageGuardResult['reason'];
  errorMessage?: string;
}

export interface FbAgentLogEntry {
  id: string;
  timestamp: number;
  level: 'info' | 'success' | 'warn' | 'error';
  module: 'poster' | 'updater';
  message: string;
}

export type FbMarketplaceContentAction =
  | { kind: 'CHECK_PAGE_GUARD' }
  | { kind: 'UPLOAD_PHOTOS'; photos: FbPhotoPayload[] }
  | {
      kind: 'FILL_CREATE_FORM';
      draft: Omit<FbMarketplaceListingDraft, 'photoIds'>;
      dryRun: boolean;
      minDelayMs: number;
      maxDelayMs: number;
      languageHint: 'auto' | 'id' | 'en';
    }
  | {
      kind: 'CAPTURE_PUBLISHED_LINK';
      title: string;
      minDelayMs: number;
      maxDelayMs: number;
      languageHint: 'auto' | 'id' | 'en';
    }
  | {
      kind: 'SEARCH_LOCATIONS';
      query: string;
      /** Optional context used to reveal the Location field (filled only if empty). */
      title?: string;
      price?: string;
      category?: string;
      minDelayMs?: number;
      maxDelayMs?: number;
      languageHint?: 'auto' | 'id' | 'en';
    }
  | { kind: 'SCAN_SELLING_LISTINGS'; maxScrolls?: number; filterQuery?: string }
  | {
      kind: 'RENEW_OR_RELIST_LISTINGS';
      mode: 'RENEW' | 'DELETE_AND_RELIST';
      filterQuery?: string;
      maxCount: number;
      dryRun: boolean;
      minDelayMs: number;
      maxDelayMs: number;
    }
  | {
      kind: 'UPDATE_SINGLE_LISTING';
      task: FbListingUpdateTask;
      dryRun: boolean;
      minDelayMs: number;
      maxDelayMs: number;
    }
  | {
      kind: 'RENEW_NEXT_DIALOG_LISTING';
      runId: string;
      dryRun: boolean;
      dryRunIndex?: number;
      timeoutMs?: number;
    };

export interface FbMarketplaceContentResponse {
  ok: boolean;
  guard?: FbPageGuardResult;
  uploadedCount?: number;
  outcome?: 'published' | 'review_ready' | 'updated' | 'skipped';
  listings?: FbDetectedListing[];
  processedCount?: number;
  processedTitles?: string[];
  publishedUrl?: string;
  /** Location suggestions scraped from the FB location autocomplete. */
  locations?: FbLocationSuggestion[];
  error?: string;
}

export interface FbMarketplaceHostAdapter {
  navigate(
    url: string,
    timeoutPageSec?: number,
    options?: { forceReload?: boolean },
  ): Promise<void>;
  execAction(action: FbMarketplaceContentAction): Promise<FbMarketplaceContentResponse>;
  loadPhotoPayloads(photoIds: string[]): Promise<FbPhotoPayload[]>;
  onLog(entry: FbAgentLogEntry): void;
  onProgress(progress: FbAgentProgress): void;
}

export const FB_MARKETPLACE_URLS = {
  CREATE_ITEM: 'https://www.facebook.com/marketplace/create/item',
  SELLING: 'https://www.facebook.com/marketplace/you/selling',
  RENEW_LISTINGS:
    'https://www.facebook.com/marketplace/selling/renew_listings/?is_routable_dialog=true',
} as const;

export const FB_STORAGE_KEYS = {
  LISTINGS: 'imacros_fb_v1_listings',
  UPDATE_TASKS: 'imacros_fb_v1_update_tasks',
  SETTINGS: 'imacros_fb_v1_settings',
  SEEDED: 'imacros_fb_v1_seeded',
} as const;

export const DEFAULT_FB_AGENT_SETTINGS: FbAgentSettings = {
  minActionDelayMs: 1200,
  maxActionDelayMs: 2600,
  betweenListingsDelaySec: 15,
  maxActionsPerRun: 20,
  dryRun: true,
  languageHint: 'auto',
  capturePublishedLink: false,
};

const FB_SEED_TIMESTAMP = 1700000000000;

export const DEFAULT_FB_LISTING_DRAFTS: FbMarketplaceListingDraft[] = [
  {
    id: 'fb-draft-thinkpad-x1',
    title: 'Lenovo ThinkPad X1 Carbon Gen 9 i7 16GB/512GB Mulus',
    price: '9850000',
    category: 'Elektronik & Komputer',
    condition: 'USED_LIKE_NEW',
    description:
      'Dijual Lenovo ThinkPad X1 Carbon Gen 9 pemakaian pribadi terawat.\n' +
      '- Prosesor Intel Core i7 Gen 11, RAM 16GB, SSD 512GB NVMe\n' +
      '- Layar 14 inci FHD IPS bersih, baterai awet 6-8 jam\n' +
      '- Kelengkapan unit + charger USB-C original\n' +
      'Bisa COD area Jakarta Selatan atau kirim kurir instan.',
    location: 'Jakarta Selatan',
    tags: ['laptop', 'thinkpad', 'lenovo', 'kerja'],
    sku: 'TP-X1G9-01',
    availability: 'SINGLE',
    photoIds: [],
    status: 'pending',
    createdAt: FB_SEED_TIMESTAMP,
    updatedAt: FB_SEED_TIMESTAMP,
  },
  {
    id: 'fb-draft-kursi-ergonomis',
    title: 'Kursi Kerja Ergonomis Mesh Sandaran Kepala Baru',
    price: '1250000',
    category: 'Perabotan',
    condition: 'NEW',
    description:
      'Kursi kerja kantor/WFH ergonomis kondisi baru dalam dus.\n' +
      '- Sandaran punggung jaring mesh adem dengan lumbar support\n' +
      '- Headrest & armrest adjustable, hidrolik naik-turun halus\n' +
      '- Roda nilon kuat, beban maksimal 120 kg\n' +
      'Ready stock warna hitam dan abu-abu, siap kirim area Bandung.',
    location: 'Bandung',
    tags: ['kursi kerja', 'ergonomis', 'wfh', 'furniture'],
    sku: 'KRS-ERG-02',
    availability: 'IN_STOCK',
    photoIds: [],
    status: 'pending',
    createdAt: FB_SEED_TIMESTAMP + 1,
    updatedAt: FB_SEED_TIMESTAMP + 1,
  },
];
