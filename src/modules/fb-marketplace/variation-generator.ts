import type {
  FbListingAvailability,
  FbListingCondition,
} from '../../shared/fb-marketplace';
import type { FbListingCreateInput } from '../../shared/fb-storage';

export interface FbVariationPhotoPool {
  /** Photo IDs used as the unique first/cover image, one per variant. */
  coverPhotoIds?: string[];
  /** Photo IDs appended after the cover, rotated across variants. */
  galleryPhotoIds?: string[];
}

export interface FbVariationConfig {
  /** Number of listing variants to generate. */
  count: number;
  price: string;
  category: string;
  condition?: FbListingCondition;
  availability?: FbListingAvailability;
  tags?: string[];
  skuPrefix?: string;
  targetGroups?: string[];
  /**
   * Title patterns, one per entry. Supports `{n}` (variant number),
   * `{kota}` / `{lokasi}` (variant location).
   */
  titlePatterns: string[];
  /**
   * Description templates, one per entry. Supports `{judul}` (expanded title),
   * `{lokasi}` / `{kota}` (variant location), `{harga}` (formatted price),
   * and `{n}` (variant number).
   */
  descriptionTemplates?: string[];
  /** Target locations; each variant gets one. */
  locations?: string[];
  photos?: FbVariationPhotoPool;
  /** Deterministic seed so the same input produces the same variants. */
  seed?: number;
}

export interface FbVariationResult {
  items: FbListingCreateInput[];
  warnings: string[];
}

const TOKEN_PATTERN = /\{([a-zA-Z0-9_]+)\}/g;

/**
 * Replaces `{token}` placeholders with the supplied values. Unknown tokens are
 * left untouched so a typo is visible instead of silently disappearing.
 */
export function expandVariationTemplate(
  template: string,
  vars: Record<string, string>,
): string {
  return template.replace(TOKEN_PATTERN, (match, key: string) => {
    const value = vars[key];
    return value === undefined ? match : value;
  });
}

/** Splits a textarea into trimmed, non-empty lines. */
export function parseVariationLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const next = copy[i];
    copy[i] = copy[j];
    copy[j] = next;
  }
  return copy;
}

function normalizeList(values?: string[]): string[] {
  if (!values) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    const trimmed = raw.trim();
    if (!trimmed) {
      continue;
    }
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result;
}

function formatPriceLabel(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) {
    return raw.trim();
  }
  return `Rp ${Number(digits).toLocaleString('id-ID')}`;
}

/**
 * Generates a batch of listing variants from one template: distinct
 * title x location combinations, rotating description templates, and a unique
 * cover photo per variant when enough covers are supplied.
 *
 * Pure and deterministic (given the same seed), so it can be unit tested and
 * previewed before anything is written to storage.
 */
export function generateListingVariations(
  config: FbVariationConfig,
): FbVariationResult {
  const warnings: string[] = [];
  const count = Math.max(0, Math.floor(config.count || 0));

  if (count === 0) {
    return { items: [], warnings: ['Jumlah variasi minimal 1.'] };
  }

  const titlePatterns = config.titlePatterns
    .map((pattern) => pattern.trim())
    .filter((pattern) => pattern.length > 0);
  if (titlePatterns.length === 0) {
    return { items: [], warnings: ['Isi minimal satu pola judul.'] };
  }

  const locations = normalizeList(config.locations);
  const descriptionTemplates = (config.descriptionTemplates ?? [])
    .map((template) => template.trim())
    .filter((template) => template.length > 0);

  if (locations.length === 0) {
    warnings.push('Daftar lokasi kosong; variasi akan dibuat tanpa lokasi.');
  }
  if (descriptionTemplates.length === 0) {
    warnings.push('Daftar deskripsi kosong; variasi akan dibuat tanpa deskripsi.');
  }

  const locationPool = locations.length > 0 ? locations : [''];
  const pairs: Array<{ titlePattern: string; location: string }> = [];
  for (const titlePattern of titlePatterns) {
    for (const location of locationPool) {
      pairs.push({ titlePattern, location });
    }
  }

  const rng = createRng(config.seed ?? 20260101);
  const orderedPairs = shuffle(pairs, rng);

  if (pairs.length < count) {
    warnings.push(
      `Kombinasi judul x lokasi hanya ${pairs.length}; ${count - pairs.length} variasi akan mengulang kombinasi. Tambah pola judul/lokasi.`,
    );
  }

  const covers = normalizeList(config.photos?.coverPhotoIds);
  const gallery = normalizeList(config.photos?.galleryPhotoIds);

  if (covers.length === 0) {
    warnings.push('Belum ada foto cover; listing akan dibuat tanpa foto sampul.');
  } else if (covers.length < count) {
    warnings.push(
      `Foto cover hanya ${covers.length} untuk ${count} variasi; sebagian cover akan dipakai ulang. Tambah foto cover atau buat variasi cover.`,
    );
  }

  const price = config.price.trim();
  const priceLabel = formatPriceLabel(price);
  const tags = normalizeList(config.tags);
  const targetGroups = normalizeList(config.targetGroups);
  const skuPrefix = config.skuPrefix?.trim() ?? '';
  const items: FbListingCreateInput[] = [];

  for (let index = 0; index < count; index += 1) {
    const n = index + 1;
    const pair = orderedPairs[index % orderedPairs.length];
    const location = pair.location;

    const title =
      expandVariationTemplate(pair.titlePattern, {
        n: String(n),
        kota: location,
        lokasi: location,
        judul: pair.titlePattern,
      }).trim() || pair.titlePattern.trim();

    const descriptionTemplate =
      descriptionTemplates.length > 0
        ? descriptionTemplates[index % descriptionTemplates.length]
        : '';
    const description = expandVariationTemplate(descriptionTemplate, {
      n: String(n),
      judul: title,
      kota: location,
      lokasi: location,
      harga: priceLabel,
    }).trim();

    const photoIds: string[] = [];
    if (covers.length > 0) {
      photoIds.push(covers[index % covers.length]);
    }
    if (gallery.length > 0) {
      const offset = index % gallery.length;
      const rotated = [...gallery.slice(offset), ...gallery.slice(0, offset)];
      for (const galleryId of rotated) {
        if (!photoIds.includes(galleryId)) {
          photoIds.push(galleryId);
        }
      }
    }

    const item: FbListingCreateInput = {
      title,
      price,
      category: config.category.trim(),
      condition: config.condition ?? 'NEW',
      description,
      location,
      tags: [...tags],
      availability: config.availability ?? 'SINGLE',
      photoIds,
    };

    if (targetGroups.length > 0) {
      item.targetGroups = [...targetGroups];
    }
    if (skuPrefix) {
      item.sku = `${skuPrefix}-${String(n).padStart(2, '0')}`;
    }

    items.push(item);
  }

  return { items, warnings };
}
