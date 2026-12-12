import type {
  FbAgentProgress,
  FbListingAvailability,
  FbListingCondition,
  FbPageGuardResult,
  FbPostingStatus,
  FbUpdateActionType,
  FbUpdateTaskStatus,
} from '../../../shared/fb-marketplace';

export type MarketplaceSubTab = 'poster' | 'updater' | 'variation';

export interface StatusBadgeMeta {
  label: string;
  classes: string;
}

export const INITIAL_FB_PROGRESS: FbAgentProgress = {
  mode: 'idle',
  status: 'idle',
  currentIndex: 0,
  totalItems: 0,
  currentLabel: '',
  succeeded: 0,
  failed: 0,
  skipped: 0,
};

export const CONDITION_OPTIONS: Array<{
  value: FbListingCondition;
  label: string;
}> = [
  { value: 'NEW', label: 'Baru (NEW)' },
  { value: 'USED_LIKE_NEW', label: 'Bekas - Seperti Baru' },
  { value: 'USED_GOOD', label: 'Bekas - Baik' },
  { value: 'USED_FAIR', label: 'Bekas - Cukup' },
];

export const AVAILABILITY_OPTIONS: Array<{
  value: FbListingAvailability;
  label: string;
}> = [
  { value: 'SINGLE', label: 'Barang Tunggal (1)' },
  { value: 'IN_STOCK', label: 'Tersedia Banyak (Stok)' },
];

export const CATEGORY_SUGGESTIONS: string[] = [
  'Lain-lain',
  'Elektronik & Komputer',
  'Handphone & Aksesoris',
  'Perabotan',
  'Perlengkapan Rumah',
  'Pakaian & Aksesoris',
  'Hobi & Olahraga',
  'Kendaraan',
  'Lainnya',
];

export const POSTING_STATUS_META: Record<FbPostingStatus, StatusBadgeMeta> = {
  pending: {
    label: 'Pending',
    classes:
      'border-slate-200 bg-slate-100 text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  },
  posting: {
    label: 'Posting',
    classes:
      'border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-200',
  },
  review_ready: {
    label: 'Siap Review',
    classes:
      'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-200',
  },
  published: {
    label: 'Terbit',
    classes:
      'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-200',
  },
  failed: {
    label: 'Gagal',
    classes:
      'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-200',
  },
  skipped: {
    label: 'Dilewati',
    classes:
      'border-slate-200 bg-slate-100 text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400',
  },
};

export const UPDATE_ACTION_OPTIONS: Array<{
  value: FbUpdateActionType;
  label: string;
}> = [
  { value: 'RENEW', label: 'Renew (Perbarui)' },
  { value: 'DELETE_AND_RELIST', label: 'Delete & Relist' },
  { value: 'EDIT', label: 'Edit Listing' },
  { value: 'MARK_SOLD', label: 'Tandai Terjual' },
  { value: 'MARK_AVAILABLE', label: 'Tandai Tersedia' },
];

export const UPDATE_ACTION_SHORT_LABELS: Record<FbUpdateActionType, string> = {
  RENEW: 'Renew',
  DELETE_AND_RELIST: 'Delete & Relist',
  EDIT: 'Edit',
  MARK_SOLD: 'Terjual',
  MARK_AVAILABLE: 'Tersedia',
};

export const UPDATE_STATUS_META: Record<FbUpdateTaskStatus, StatusBadgeMeta> = {
  pending: {
    label: 'Pending',
    classes:
      'border-slate-200 bg-slate-100 text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  },
  running: {
    label: 'Berjalan',
    classes:
      'border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-200',
  },
  review_ready: {
    label: 'Siap Review',
    classes:
      'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-200',
  },
  updated: {
    label: 'Selesai',
    classes:
      'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-200',
  },
  failed: {
    label: 'Gagal',
    classes:
      'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-200',
  },
  skipped: {
    label: 'Dilewati',
    classes:
      'border-slate-200 bg-slate-100 text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400',
  },
};

export function describeGuardReason(
  reason?: FbPageGuardResult['reason'],
): { title: string; detail: string } {
  switch (reason) {
    case 'login':
      return {
        title: 'Login Facebook',
        detail:
          'Akun Facebook belum login di browser. Silakan masuk terlebih dahulu lalu klik Lanjutkan.',
      };
    case 'checkpoint':
      return {
        title: 'Checkpoint Keamanan',
        detail:
          'Facebook meminta verifikasi keamanan/checkpoint. Selesaikan di tab aktif sebelum melanjutkan.',
      };
    case 'captcha':
      return {
        title: 'CAPTCHA',
        detail:
          'Tantangan CAPTCHA terdeteksi. Selesaikan verifikasi secara manual di tab browser lalu klik Lanjutkan.',
      };
    case 'wrong_site':
      return {
        title: 'Halaman Tidak Sesuai',
        detail:
          'Tab aktif tidak berada di Facebook Marketplace. Buka halaman Marketplace lalu klik Lanjutkan.',
      };
    default:
      return {
        title: 'Verifikasi Manual Diperlukan',
        detail:
          'Agen berhenti sementara demi keamanan akun. Periksa tab Facebook sebelum melanjutkan.',
      };
  }
}

export function formatRupiah(rawPrice: string): string {
  const trimmed = rawPrice.trim();
  if (!trimmed) return 'Rp 0';
  const digitsOnly = trimmed.replace(/[.,\s]/g, '');
  if (!/^\d+$/.test(digitsOnly)) {
    return trimmed;
  }
  const num = Number.parseInt(digitsOnly, 10);
  if (Number.isNaN(num)) return trimmed;
  return `Rp ${num.toLocaleString('id-ID')}`;
}

export function buildIimFilename(title: string): string {
  const slug = title
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 42);
  return `FB_${slug || 'Listing'}.iim`;
}
