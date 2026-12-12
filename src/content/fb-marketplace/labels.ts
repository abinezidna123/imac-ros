import type {
  FbListingAvailability,
  FbListingCondition,
} from '../../shared/fb-marketplace';

export const FIELD_LABELS = {
  title: ['title', 'judul'],
  price: ['price', 'harga'],
  category: ['category', 'kategori'],
  condition: ['condition', 'kondisi'],
  description: ['description', 'keterangan', 'deskripsi'],
  location: ['location', 'lokasi'],
  tags: ['product tags', 'tag produk', 'tags', 'tag'],
  availability: ['availability', 'ketersediaan'],
  sku: ['sku'],
} as const;

export const CONDITION_LABELS: Record<FbListingCondition, readonly string[]> = {
  NEW: ['new', 'baru'],
  USED_LIKE_NEW: [
    'used - like new',
    'used – like new',
    'bekas - seperti baru',
    'seperti baru',
  ],
  USED_GOOD: [
    'used - good',
    'used – good',
    'bekas - baik',
    'bekas - bagus',
  ],
  USED_FAIR: [
    'used - fair',
    'used – fair',
    'bekas - cukup',
    'bekas - layak',
  ],
};

export const AVAILABILITY_LABELS: Record<FbListingAvailability, readonly string[]> = {
  SINGLE: [
    'list as single item',
    'single item',
    'tawarkan sebagai satu item',
    'satu item',
    'single',
  ],
  IN_STOCK: [
    'list as in stock',
    'in stock',
    'tawarkan sebagai tersedia',
    'stok tersedia',
    'tersedia',
  ],
};

export const CATEGORY_FALLBACK_ALIASES: ReadonlyArray<readonly string[]> = [
  ['lain-lain', 'lainnya', 'miscellaneous', 'other'],
];

export function resolveCategoryTargets(rawCategory: string): string[] {
  const trimmed = rawCategory.trim();
  if (!trimmed) {
    return [];
  }
  const norm = normalizeLabel(trimmed);
  for (const group of CATEGORY_FALLBACK_ALIASES) {
    if (group.includes(norm)) {
      const rest = group.filter((item) => item !== norm);
      return [trimmed, ...rest];
    }
  }
  return [trimmed];
}

export const ACTION_LABELS = {
  next: ['next', 'selanjutnya', 'berikutnya'],
  publish: ['publish', 'terbitkan', 'posting'],
  update: ['update', 'perbarui', 'simpan', 'save'],
  renew: ['renew', 'perbarui tawaran', 'perbarui listing', 'perbarui'],
  deleteAndRelist: [
    'delete & relist',
    'delete and relist',
    'hapus & tawarkan ulang',
    'hapus dan tawarkan ulang',
    'hapus & posting ulang',
  ],
  editListing: ['edit listing', 'edit tawaran', 'sunting tawaran'],
  markSold: ['mark as sold', 'tandai terjual', 'tandai sebagai terjual'],
  markAvailable: [
    'mark as available',
    'tandai tersedia',
    'tandai sebagai tersedia',
  ],
  moreMenu: [
    'more',
    'more options',
    'lainnya',
    'opsi lainnya',
    'tindakan lainnya',
  ],
  confirm: [
    'confirm',
    'konfirmasi',
    'delete & relist',
    'hapus & tawarkan ulang',
    'ok',
    'yes',
    'ya',
  ],
  closeDialog: ['tutup', 'close', 'selesai', 'done'],
  copyLink: ['salin tautan', 'copy link', 'salin link'],
} as const;

const INDONESIAN_MARKERS = [
  'judul',
  'harga',
  'kategori',
  'kondisi',
  'keterangan',
  'deskripsi',
  'lokasi',
  'tag produk',
  'ketersediaan',
  'baru',
  'bekas',
  'seperti baru',
  'baik',
  'bagus',
  'cukup',
  'layak',
  'selanjutnya',
  'berikutnya',
  'terbitkan',
  'perbarui',
  'simpan',
  'hapus',
  'tawarkan',
  'sunting',
  'tandai',
  'terjual',
  'tersedia',
  'lainnya',
  'opsi',
  'tindakan',
  'konfirmasi',
  'tutup',
  'salin tautan',
  'salin link',
  'satu item',
  'stok',
  'ya',
];

export function normalizeLabel(raw: string | null | undefined): string {
  if (!raw) {
    return '';
  }
  return raw
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[:*\s]+$/g, '')
    .toLowerCase();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function looksIndonesian(label: string): boolean {
  const norm = normalizeLabel(label);
  return INDONESIAN_MARKERS.some((marker) => norm.includes(marker));
}

export function prioritizeLabels(
  labels: readonly string[],
  languageHint: 'auto' | 'id' | 'en' = 'auto',
): string[] {
  if (languageHint === 'auto') {
    return [...labels];
  }
  const preferred: string[] = [];
  const fallback: string[] = [];
  for (const label of labels) {
    const isId = looksIndonesian(label);
    if ((languageHint === 'id' && isId) || (languageHint === 'en' && !isId)) {
      preferred.push(label);
    } else {
      fallback.push(label);
    }
  }
  return [...preferred, ...fallback];
}

export function scoreLabelMatch(
  candidates: readonly string[],
  targetLabels: readonly string[],
): number {
  const normalizedTargets = targetLabels
    .map((label) => normalizeLabel(label))
    .filter(Boolean);
  if (normalizedTargets.length === 0) {
    return 0;
  }

  let bestScore = 0;

  for (const rawCandidate of candidates) {
    const candidate = normalizeLabel(rawCandidate);
    if (!candidate) {
      continue;
    }

    for (let i = 0; i < normalizedTargets.length; i += 1) {
      const target = normalizedTargets[i];
      const priorityBonus = Math.max(0, 10 - i);

      if (candidate === target) {
        bestScore = Math.max(bestScore, 300 + priorityBonus);
        continue;
      }

      const boundaryRegex = new RegExp(
        `(^|[^a-z0-9])${escapeRegExp(target)}([^a-z0-9]|$)`,
      );
      if (boundaryRegex.test(candidate)) {
        bestScore = Math.max(bestScore, 200 + priorityBonus);
        continue;
      }

      if (target.length >= 4 && candidate.includes(target)) {
        bestScore = Math.max(bestScore, 100 + priorityBonus);
      }
    }
  }

  return bestScore;
}
