import { parseCsv, serializeCsvRow } from '../../engine/csv';
import {
  FB_MARKETPLACE_URLS,
  type FbListingAvailability,
  type FbListingCondition,
  type FbMarketplaceListingDraft,
  type FbUpdateActionType,
} from '../../shared/fb-marketplace';
import type {
  FbListingCreateInput,
  FbUpdateTaskCreateInput,
} from '../../shared/fb-storage';
import type { FbCsvParseResult } from './types';

function normalizeHeaderKey(header: string): string {
  return header.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function buildColumnMap(
  headers: string[],
  aliases: Record<string, readonly string[]>,
): Record<string, number> {
  const normalizedHeaders = headers.map(normalizeHeaderKey);
  const map: Record<string, number> = {};

  for (const [canonical, candidates] of Object.entries(aliases)) {
    const idx = normalizedHeaders.findIndex((h) => candidates.includes(h));
    if (idx !== -1) {
      map[canonical] = idx;
    }
  }
  return map;
}

function readCell(row: string[], index: number | undefined): string {
  if (index === undefined || index < 0 || index >= row.length) {
    return '';
  }
  return row[index] ?? '';
}

const LISTING_COLUMN_ALIASES = {
  title: ['title', 'judul', 'judul_iklan', 'nama', 'nama_produk', 'produk'],
  price: ['price', 'harga'],
  category: ['category', 'kategori'],
  condition: ['condition', 'kondisi'],
  description: ['description', 'deskripsi', 'keterangan'],
  location: ['location', 'lokasi', 'kota'],
  tags: ['tags', 'tag', 'label'],
  sku: ['sku', 'kode_sku', 'kode'],
  availability: ['availability', 'ketersediaan', 'stok'],
  targetGroups: ['target_groups', 'target_grup', 'groups', 'grup', 'grup_fb'],
  photo_ids: ['photo_ids', 'foto_id', 'fotos', 'gambar_id', 'photo_id'],
} as const;

const CONDITION_MAP: Record<string, FbListingCondition> = {
  new: 'NEW',
  baru: 'NEW',
  brand_new: 'NEW',
  like_new: 'USED_LIKE_NEW',
  used_like_new: 'USED_LIKE_NEW',
  seperti_baru: 'USED_LIKE_NEW',
  bekas_seperti_baru: 'USED_LIKE_NEW',
  good: 'USED_GOOD',
  used_good: 'USED_GOOD',
  baik: 'USED_GOOD',
  bagus: 'USED_GOOD',
  bekas_baik: 'USED_GOOD',
  fair: 'USED_FAIR',
  used_fair: 'USED_FAIR',
  cukup: 'USED_FAIR',
  bekas_cukup: 'USED_FAIR',
};

const AVAILABILITY_MAP: Record<string, FbListingAvailability> = {
  in_stock: 'IN_STOCK',
  instock: 'IN_STOCK',
  tersedia: 'IN_STOCK',
  banyak: 'IN_STOCK',
  available: 'IN_STOCK',
  multiple: 'IN_STOCK',
  single: 'SINGLE',
  tunggal: 'SINGLE',
  satu: 'SINGLE',
};

function normalizeCondition(raw: string): FbListingCondition {
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!key) {
    return 'NEW';
  }
  return CONDITION_MAP[key] ?? 'NEW';
}

function normalizeAvailability(raw: string): FbListingAvailability {
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!key) {
    return 'SINGLE';
  }
  return AVAILABILITY_MAP[key] ?? 'SINGLE';
}

/**
 * Parses a CSV of Facebook Marketplace listing drafts supporting both English
 * and Indonesian headers without aborting valid rows when individual rows error.
 */
export function parseListingsCsv(
  rawCsv: string,
): FbCsvParseResult<FbListingCreateInput> {
  const parsed = parseCsv(rawCsv);
  if (parsed.headers.length === 0) {
    return { items: [], errors: [] };
  }

  const cols = buildColumnMap(parsed.headers, LISTING_COLUMN_ALIASES);
  const items: FbListingCreateInput[] = [];
  const errors: string[] = [];

  if (parsed.rows.length === 0) {
    const missingCols: string[] = [];
    if (cols.title === undefined) {
      missingCols.push('title');
    }
    if (cols.price === undefined) {
      missingCols.push('price');
    }
    if (missingCols.length > 0) {
      errors.push(`Missing required CSV column(s): ${missingCols.join(', ')}.`);
    }
    return { items, errors };
  }

  for (let i = 0; i < parsed.rows.length; i += 1) {
    const row = parsed.rows[i];
    const rowNumber = i + 2;
    const title = readCell(row, cols.title).trim();
    const price = readCell(row, cols.price).trim();

    const missingFields: string[] = [];
    if (!title) {
      missingFields.push('title');
    }
    if (!price) {
      missingFields.push('price');
    }
    if (missingFields.length > 0) {
      errors.push(
        `Row ${rowNumber}: missing required field(s): ${missingFields.join(', ')}.`,
      );
      continue;
    }

    const rawTags = readCell(row, cols.tags);
    const tags = rawTags
      ? rawTags
          .split(/[,;|]/)
          .map((tag) => tag.trim())
          .filter((tag) => tag.length > 0)
      : [];
    const sku = readCell(row, cols.sku).trim();
    const rawGroups = readCell(row, cols.targetGroups);
    const targetGroups = rawGroups
      ? rawGroups
          .split(/[,;|]/)
          .map((group) => group.trim())
          .filter((group) => group.length > 0)
      : [];
    const rawPhotoIds = readCell(row, cols.photo_ids);
    const photoIds = rawPhotoIds
      ? rawPhotoIds
          .split(/[,;|]/)
          .map((id) => id.trim())
          .filter((id) => id.length > 0)
      : [];

    const item: FbListingCreateInput = {
      title,
      price,
      category: readCell(row, cols.category).trim(),
      condition: normalizeCondition(readCell(row, cols.condition)),
      description: readCell(row, cols.description),
      location: readCell(row, cols.location).trim(),
      tags,
      availability: normalizeAvailability(readCell(row, cols.availability)),
    };
    if (photoIds.length > 0) {
      item.photoIds = photoIds;
    }
    if (targetGroups.length > 0) {
      item.targetGroups = targetGroups;
    }
    if (sku) {
      item.sku = sku;
    }
    items.push(item);
  }

  return { items, errors };
}

const UPDATE_COLUMN_ALIASES = {
  action: ['action', 'aksi', 'type', 'tipe'],
  matchQuery: ['match', 'match_query', 'matchquery', 'judul', 'title', 'keyword'],
  listingUrl: ['url', 'listing_url', 'listingurl', 'link'],
  newTitle: ['new_title', 'newtitle', 'judul_baru'],
  newPrice: ['new_price', 'newprice', 'harga_baru'],
  newDescription: ['new_description', 'newdescription', 'deskripsi_baru'],
} as const;

const UPDATE_ACTION_MAP: Record<string, FbUpdateActionType> = {
  RENEW: 'RENEW',
  PERBARUI: 'RENEW',
  DELETE_AND_RELIST: 'DELETE_AND_RELIST',
  RELIST: 'DELETE_AND_RELIST',
  HAPUS_TAWARKAN_ULANG: 'DELETE_AND_RELIST',
  HAPUS_DAN_TAWARKAN_ULANG: 'DELETE_AND_RELIST',
  EDIT: 'EDIT',
  UBAH: 'EDIT',
  MARK_SOLD: 'MARK_SOLD',
  SOLD: 'MARK_SOLD',
  TERJUAL: 'MARK_SOLD',
  TANDAI_TERJUAL: 'MARK_SOLD',
  MARK_AVAILABLE: 'MARK_AVAILABLE',
  AVAILABLE: 'MARK_AVAILABLE',
  TERSEDIA: 'MARK_AVAILABLE',
  TANDAI_TERSEDIA: 'MARK_AVAILABLE',
};

function normalizeUpdateAction(raw: string): FbUpdateActionType | null {
  const key = raw.trim().toUpperCase().replace(/[\s-]+/g, '_');
  return UPDATE_ACTION_MAP[key] ?? null;
}

/**
 * Parses a CSV of Facebook Marketplace update tasks supporting English and
 * Indonesian action/column aliases, isolating row-level validation errors.
 */
export function parseUpdateTasksCsv(
  rawCsv: string,
): FbCsvParseResult<FbUpdateTaskCreateInput> {
  const parsed = parseCsv(rawCsv);
  if (parsed.headers.length === 0) {
    return { items: [], errors: [] };
  }

  const cols = buildColumnMap(parsed.headers, UPDATE_COLUMN_ALIASES);
  const items: FbUpdateTaskCreateInput[] = [];
  const errors: string[] = [];

  if (parsed.rows.length === 0) {
    if (cols.action === undefined) {
      errors.push('Missing required CSV column: action.');
    }
    return { items, errors };
  }

  for (let i = 0; i < parsed.rows.length; i += 1) {
    const row = parsed.rows[i];
    const rowNumber = i + 2;
    const rawAction = readCell(row, cols.action);
    const action = normalizeUpdateAction(rawAction);

    if (!action) {
      errors.push(
        `Row ${rowNumber}: invalid or missing action "${rawAction.trim()}".`,
      );
      continue;
    }

    const matchQuery = readCell(row, cols.matchQuery).trim();
    const listingUrl = readCell(row, cols.listingUrl).trim();
    if (!matchQuery && !listingUrl) {
      errors.push(
        `Row ${rowNumber}: missing match query or listing URL.`,
      );
      continue;
    }

    const item: FbUpdateTaskCreateInput = {
      action,
      matchQuery,
    };
    if (listingUrl) {
      item.listingUrl = listingUrl;
    }
    const newTitle = readCell(row, cols.newTitle).trim();
    if (newTitle) {
      item.newTitle = newTitle;
    }
    const newPrice = readCell(row, cols.newPrice).trim();
    if (newPrice) {
      item.newPrice = newPrice;
    }
    const newDescription = readCell(row, cols.newDescription);
    if (newDescription.trim()) {
      item.newDescription = newDescription;
    }
    items.push(item);
  }

  return { items, errors };
}

function sanitizeComment(text: string): string {
  return text.replace(/\r?\n/g, ' ').trim();
}

function encodeIimContent(value: string): string {
  const normalized = value
    .replace(/\r\n/g, '<BR>')
    .replace(/\r/g, '<BR>')
    .replace(/\n/g, '<BR>')
    .replace(/\t/g, '<TAB>')
    .replace(/ /g, '<SP>');

  if (normalized.length === 0) {
    return '""';
  }
  if (normalized.includes('"') || normalized.includes('\\')) {
    const escaped = normalized.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return `"${escaped}"`;
  }
  return normalized;
}

/**
 * Exports a Marketplace listing draft into an editable `.iim` macro script
 * with `<SP>` / `<BR>` escaping and manual photo/category selector notes.
 */
export function exportListingToIim(draft: FbMarketplaceListingDraft): string {
  const safeTitle = sanitizeComment(draft.title) || 'Untitled Listing';
  const safeCategory = sanitizeComment(draft.category) || '(set manually)';
  const safeTags = draft.tags.map(sanitizeComment).filter(Boolean).join(', ');
  const photoCount = draft.photoIds.length;

  const lines: string[] = [
    'VERSION BUILD=1011 RECORDER=CR',
    `' Facebook Marketplace draft: ${safeTitle}`,
    `' Note: Photos (${photoCount} attached in draft) and React dropdowns (Category / Condition / Availability) require manual selection or the Extension Poster Agent.`,
    `' Category: ${safeCategory} | Condition: ${draft.condition} | Availability: ${draft.availability}`,
  ];

  if (safeTags) {
    lines.push(`' Tags: ${safeTags}`);
  }
  const safeGroups = (draft.targetGroups ?? [])
    .map(sanitizeComment)
    .filter(Boolean)
    .join(', ');
  if (safeGroups) {
    lines.push(`' Target Groups: ${safeGroups}`);
  }
  if (draft.sku) {
    lines.push(`' SKU: ${sanitizeComment(draft.sku)}`);
  }

  lines.push(
    'TAB T=1',
    `URL GOTO=${FB_MARKETPLACE_URLS.CREATE_ITEM}`,
    'WAIT SECONDS=2',
    `' Title`,
    `TAG POS=1 TYPE=INPUT:TEXT ATTR=ARIA-LABEL:Title CONTENT=${encodeIimContent(draft.title)}`,
    `' Price`,
    `TAG POS=1 TYPE=INPUT:TEXT ATTR=ARIA-LABEL:Price CONTENT=${encodeIimContent(draft.price)}`,
    `' Description`,
    `TAG POS=1 TYPE=TEXTAREA ATTR=ARIA-LABEL:Description CONTENT=${encodeIimContent(draft.description)}`,
    `' Location`,
    `TAG POS=1 TYPE=INPUT:TEXT ATTR=ARIA-LABEL:Location CONTENT=${encodeIimContent(draft.location)}`,
    `' Manual step: select Category ("${safeCategory}"), Condition ("${draft.condition}"), upload ${photoCount} photo(s), then review and click Publish.`,
    'WAIT SECONDS=1',
  );

  return lines.join('\n');
}

/**
 * Serializes Marketplace listing drafts (including published URLs and target groups)
 * into an RFC-4180 CSV document.
 */
export function formatListingsToCsv(
  drafts: FbMarketplaceListingDraft[],
): string {
  if (drafts.length === 0) {
    return '';
  }

  const headers = [
    'title',
    'price',
    'category',
    'condition',
    'description',
    'location',
    'tags',
    'sku',
    'availability',
    'target_groups',
    'status',
    'published_url',
    'photo_ids',
  ];

  const lines = [serializeCsvRow(headers, ',')];
  for (const draft of drafts) {
    lines.push(
      serializeCsvRow(
        [
          draft.title,
          draft.price,
          draft.category,
          draft.condition,
          draft.description,
          draft.location,
          draft.tags.join('; '),
          draft.sku ?? '',
          draft.availability,
          (draft.targetGroups ?? []).join('; '),
          draft.status,
          draft.publishedUrl ?? '',
          draft.photoIds?.join('; ') ?? '',
        ],
        ',',
      ),
    );
  }
  return lines.join('\n');
}

/**
 * Generates an iMacros (`.iim`) script for the FB Marketplace renew listings
 * dialog: each loop opens/reloads `renew_listings`, waits `delaySec`, and
 * clicks `Perbarui` up to `clicksPerLoop` times (default 20).
 */
export function exportRenewLoopToIim(
  loopCount: number,
  delaySec = 3,
  clicksPerLoop = 20,
): string {
  const loops = Math.min(999, Math.max(1, Math.floor(loopCount || 1)));
  const clicks = Math.min(100, Math.max(1, Math.floor(clicksPerLoop || 20)));
  const waitSec = Math.min(60, Math.max(1, Math.floor(delaySec || 3)));

  const lines: string[] = [
    'VERSION BUILD=1011 RECORDER=CR',
    `' Facebook Marketplace Perbarui Cepat (${loops}x reload, ${clicks} klik/loop, jeda ${waitSec} detik)`,
    'SET !ERRORIGNORE YES',
    'SET !TIMEOUT_STEP 3',
  ];

  for (let loop = 1; loop <= loops; loop += 1) {
    if (loops > 1) {
      lines.push(`' --- Loop ${loop}/${loops} ---`);
    }
    lines.push(`URL GOTO=${FB_MARKETPLACE_URLS.RENEW_LISTINGS}`);
    lines.push(`WAIT SECONDS=${waitSec}`);
    for (let click = 0; click < clicks; click += 1) {
      if (click > 0) {
        lines.push(`WAIT SECONDS=${waitSec}`);
      }
      lines.push('TAG POS=1 TYPE=DIV ATTR=ARIA-LABEL:Perbarui');
    }
    if (loop < loops) {
      lines.push(`WAIT SECONDS=${waitSec}`);
    }
  }

  return lines.join('\n');
}
